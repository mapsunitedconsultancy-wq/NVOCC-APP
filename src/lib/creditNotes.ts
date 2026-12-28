/**
 * Round 11c fix 5 (D4 / D5): credit notes mirror the invoice lines they reverse, and an invoice that has been fully
 * credited is shown as "Credited" (never PAID) and is left out of collections and outstanding.
 */
import type { Invoice } from '../types';
import { candidates } from './listIndex';

type Inv = Invoice & Record<string, any>;
const r2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** The saved fields of a credit note that reverse `orig` by `creditAmountINR` (the grand total being credited). */
export function mirrorCreditNoteFields(orig: Inv, creditAmountINR: number, reason: string, stamp: string) {
  const origTotal = Number(orig.grandTotal || 0);
  const full = origTotal > 0 && Math.abs(origTotal - creditAmountINR) <= 1.01;
  const f = full ? 1 : origTotal > 0 ? creditAmountINR / origTotal : 1;
  const lines = (orig.lineItems || []).map((li, i) => ({
    ...li,
    id: `cn-li-${stamp}-${i}`,
    description: i === 0 ? `Credit against ${orig.invoiceNumber}: ${li.description}` : `Credit against ${orig.invoiceNumber}: ${li.description}`,
    amount: full ? Number(li.amount || 0) : r2(Number(li.amount || 0) * f),
    gstAmount: full ? Number(li.gstAmount || 0) : r2(Number(li.gstAmount || 0) * f),
    totalAmount: full ? Number(li.totalAmount || 0) : r2(Number(li.totalAmount || 0) * f),
    ...(li as any).taxableAmountINR !== undefined ? { taxableAmountINR: full ? (li as any).taxableAmountINR : r2(Number((li as any).taxableAmountINR) * f) } : {},
  }));
  let subtotal = full ? Number(orig.subtotal || 0) : r2(Number(orig.subtotal || 0) * f);
  const cgst = full ? Number(orig.cgstAmount || 0) : r2(Number(orig.cgstAmount || 0) * f);
  const sgst = full ? Number(orig.sgstAmount || 0) : r2(Number(orig.sgstAmount || 0) * f);
  const igst = full ? Number(orig.igstAmount || 0) : r2(Number(orig.igstAmount || 0) * f);
  const totalTax = r2(cgst + sgst + igst);
  let roundOff = full ? Number(orig.roundOff || 0) : 0;
  // taxable + tax + round-off must equal the credited total; any rounding difference is absorbed in the round-off
  roundOff = r2(creditAmountINR - subtotal - totalTax);
  if (Math.abs(roundOff) > 1.01) { subtotal = r2(creditAmountINR - totalTax); roundOff = 0; }
  return { lineItems: lines, subtotal, cgstAmount: cgst, sgstAmount: sgst, igstAmount: igst, totalTax, roundOff, grandTotal: r2(creditAmountINR) };
}

/**
 * Fix 11 D16: the invoice fields a credit note carries over, by name (never a copy of the whole invoice). Receipts,
 * TDS, e-invoice (IRN / ack / QR), D&D days, cancellation and payment-link fields stay on the invoice only.
 */
export const CREDIT_NOTE_COPIED_FIELDS = [
  'copyLabel', 'shipmentId', 'hblId', 'houseBlNo', 'masterBlNo', 'containerInfo', 'vesselVoyage', 'etdDate', 'etaDate',
  'polName', 'podName', 'cargoDescription', 'grossWeight', 'referenceNo',
  'billToPartyId', 'billToPartyName', 'billToAddress', 'billToAttn', 'billToGstin', 'billToPan', 'billToState', 'billToStateCode',
  'billToCountry', 'billToVatId', 'shipToPartyName', 'shipToAddress', 'shipToAttn', 'shipToGstin', 'shipToVatId', 'shipToCountry', 'shipToEori',
  'placeOfSupply', 'isExport', 'isReverseCharge', 'currencyMode', 'exchangeRate', 'exchangeRateRefDate', 'lutArn',
  'bankAccountName', 'bankAccountNumber', 'bankName', 'bankIfsc', 'bankSwift', 'bankUpi', 'bankSnapshot', 'paymentTerms',
] as const;

/** The base of a new credit note against `orig`: only the copied fields, nothing paid, no e-invoice, no D&D. */
export function creditNoteBase(orig: Inv): Partial<Inv> {
  const out: Record<string, any> = {};
  for (const k of CREDIT_NOTE_COPIED_FIELDS) if ((orig as any)[k] !== undefined) out[k] = (orig as any)[k];
  return { ...out, payments: [], tdsDeductedINR: 0, amountPaid: 0, balanceDue: 0, termsConditions: [], creditNoteForInvoiceId: orig.invoiceNumber || orig.id };
}

/** An old credit note kept the whole amount as taxable with no tax heads, while the invoice it reverses carried GST. */
export function creditNoteNeedsMirror(cn: Inv, orig?: Inv | null): boolean {
  if (!cn || cn.invoiceType !== 'Credit Note' || !orig) return false;
  if (Number(orig.totalTax || 0) <= 0 && (orig.lineItems || []).every(l => Number(l.gstRate || 0) === 0)) return false;
  const cnTax = Number(cn.cgstAmount || 0) + Number(cn.sgstAmount || 0) + Number(cn.igstAmount || 0);
  return cnTax === 0 && Number(cn.totalTax || 0) === 0 && Math.abs(Number(cn.subtotal || 0) - Number(cn.grandTotal || 0)) < 1.01;
}

export function findCreditedInvoice(cn: Inv, all: Inv[]): Inv | undefined {
  const key = String(cn.creditNoteForInvoiceId || '').trim();
  if (!key) return undefined;
  return all.find(i => i.invoiceType !== 'Credit Note' && (i.invoiceNumber === key || i.id === key));
}

/** Stored credit notes put right: same tax split as the invoice they reverse (full or part). */
export function normalizeCreditNotes<T extends Inv>(all: T[]): T[] {
  let changed = false;
  const out = all.map(inv => {
    if (inv.invoiceType !== 'Credit Note') return inv;
    const orig = findCreditedInvoice(inv, all);
    if (!creditNoteNeedsMirror(inv, orig)) return inv;
    changed = true;
    const fields = mirrorCreditNoteFields(orig!, Number(inv.grandTotal || 0), String(inv.notes || ''), String(inv.id));
    return { ...inv, ...fields, lineItems: fields.lineItems.map((l, i) => ({ ...l, id: `${inv.id}-li-${i}` })) } as T;
  });
  return changed ? out : all;
}

export function creditedTotalINR(inv: Inv, all: Inv[]): number {
  if (!inv || inv.invoiceType === 'Credit Note') return 0;
  return candidates(all, 'creditFor', c => (c.invoiceType === 'Credit Note' ? [String(c.creditNoteForInvoiceId || '')] : []), [String(inv.invoiceNumber || ''), String(inv.id || '')])
    .filter(c => c.invoiceType === 'Credit Note' && c.status !== 'Cancelled' && (c.creditNoteForInvoiceId === inv.invoiceNumber || c.creditNoteForInvoiceId === inv.id))
    .reduce((s, c) => s + Number(c.grandTotal || 0), 0);
}

export function isFullyCredited(inv: Inv, all: Inv[]): boolean {
  if (!inv || inv.invoiceType === 'Credit Note' || inv.status === 'Cancelled') return false;
  const total = Number(inv.grandTotal || 0);
  return total > 0 && creditedTotalINR(inv, all) >= total - 1.01;
}

/** "Credited", "Credited — refund due" (money was received), or null when the invoice is not fully credited. */
export function creditedLabel(inv: Inv, all: Inv[]): 'Credited' | 'Credited — refund due' | null {
  if (!isFullyCredited(inv, all)) return null;
  return Number(inv.amountPaid || 0) > 0.5 ? 'Credited — refund due' : 'Credited';
}

/** Fix 10 A6: how much of an invoice is still open to credit (grand total less what is already credited). */
export function openToCreditINR(inv: Inv, all: Inv[]): number {
  if (!inv || inv.invoiceType === 'Credit Note') return 0;
  return r2(Math.max(0, Number(inv.grandTotal || 0) - creditedTotalINR(inv, all)));
}

/**
 * Fix 10 A6: the credit standing shown everywhere (Invoicing, lists, Customer Portal):
 * "Credited" / "Credited — refund due" when fully credited, "Partly credited" when some but not all is credited, else null.
 */
export function creditStandingLabel(inv: Inv, all: Inv[]): 'Credited' | 'Credited — refund due' | 'Partly credited' | null {
  if (!inv || inv.invoiceType === 'Credit Note' || inv.status === 'Cancelled') return null;
  const full = creditedLabel(inv, all);
  if (full) return full;
  return creditedTotalINR(inv, all) > 0.5 ? 'Partly credited' : null;
}

/** The status word to show for an invoice: the credited wording (full or partial) wins over a stored "Paid". */
export function invoiceStatusWord(inv: Inv, all: Inv[]): string {
  return creditStandingLabel(inv, all) || inv.status;
}
