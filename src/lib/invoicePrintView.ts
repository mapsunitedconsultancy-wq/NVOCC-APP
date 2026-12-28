/**
 * Round 11c (C9): what the invoice print shows in three places that used to be wrong.
 *
 *  - "Weight (VGM)" is the verified gross mass (VGM) of the job: the VGM declarations (the weighed figure when a
 *    weighbridge reading was entered), else the VGM saved on the job's containers. It is never the cargo weight.
 *    No VGM yet -> "VGM not declared yet".
 *  - The "LUT / 0% IGST" chip shows only when the invoice really charges no GST.
 *  - No fixed LUT number: the invoice's own, else the company's own from Settings, else nothing.
 */
type Rec = Record<string, any>;

export function declaredVgmKg(job: Rec | undefined | null, declarations: Rec[]): number {
  if (!job) return 0;
  const mine = (declarations || []).filter(d => d.shipmentId === job.id && d.status !== 'Rejected');
  if (mine.length > 0) {
    // one declaration per container (the latest wins when a container was declared twice)
    const byBox = new Map<string, Rec>();
    for (const d of mine) byBox.set(String(d.containerNumber || d.id), d);
    let total = 0;
    byBox.forEach(d => {
      const weighed = d.method === 'METHOD_1' ? Number(d.weighbridgeReadingKg) : 0;
      total += weighed > 0 ? weighed : Number(d.vgmWeightKg) || 0;
    });
    if (total > 0) return Math.round(total);
  }
  const fromBoxes = (job.containers || []).reduce((s: number, c: Rec) => s + (Number(c.vgmWeight) || 0), 0);
  return fromBoxes > 0 ? Math.round(fromBoxes) : 0;
}

export function invoiceVgmWeightText(job: Rec | undefined | null, declarations: Rec[]): string {
  const kg = declaredVgmKg(job, declarations);
  return kg > 0 ? `${kg.toLocaleString('en-IN')} KG` : 'VGM not declared yet';
}

export function showLutChip(inv: { isExportZeroRated?: boolean; cgstAmount?: number; sgstAmount?: number; igstAmount?: number; cgstTotal?: number; sgstTotal?: number; igstTotal?: number }): boolean {
  if (!inv?.isExportZeroRated) return false;
  const tax = Number(inv.cgstAmount ?? inv.cgstTotal ?? 0) + Number(inv.sgstAmount ?? inv.sgstTotal ?? 0) + Number(inv.igstAmount ?? inv.igstTotal ?? 0);
  return tax === 0;
}

export function lutReference(inv: { lutArn?: string }, firm: { lutNumber?: string } | undefined | null): string {
  return String(inv?.lutArn || firm?.lutNumber || '').trim();
}

/**
 * Round 11c fix 4 (A1, A5, H4): small decisions the invoice print makes from the saved invoice.
 */

/** A contact name that is really a placeholder is never printed ("Attn: Authorized Representative"). */
export function cleanAttn(v?: string | null): string {
  const t = String(v || '').trim();
  if (!t) return '';
  if (/^(authori[sz]ed representative|authori[sz]ed signatory|accounts? (team|department|payable)|n\/?a|na|-|—|tbd|to be confirmed)$/i.test(t)) return '';
  return t;
}

/** The "Freight in USD settled at RBI rate" line and the exchange-rate block belong only to an invoice with a foreign-currency line. */
export function invoiceHasForeignCurrencyLine(items: Array<{ currency?: string }> | undefined | null): boolean {
  return (items || []).some(it => String(it?.currency || 'INR').toUpperCase() !== 'INR');
}

export function termsWithoutFxLine(lines: string[], hasForeignLine: boolean): string[] {
  if (hasForeignLine) return lines;
  const kept = lines.filter(l => !/freight in usd|rbi (reference )?rate|usd amounts converted/i.test(l));
  // Fix 14 T2: a dropped line must not leave a hole in the numbers (1., 2., 4.)
  let n = 0;
  return kept.length === lines.length ? kept : kept.map(l => (/^\d+\.\s/.test(l) ? l.replace(/^\d+\./, `${++n}.`) : l));
}

/** Fix 14 T2: a credit note gives money back, so it never asks for a payment (no due date, bank details, QR or payment terms). */
export function invoiceDocWords(inv: { invoiceType?: string; invoiceNumber?: string }, againstLine = ''): { asksForPayment: boolean; totalLabel: string; note: string; statusLabel: string; statusText: string; closing: string } {
  const type = String(inv?.invoiceType || ''); const no = String(inv?.invoiceNumber || '');
  const irn = '(IRP e-Invoice Not Generated / Manual Record)';
  if (type === 'Credit Note') return {
    asksForPayment: false, totalLabel: 'Total Amount Credited',
    note: `This amount is credited to your account${againstLine ? `. ${againstLine}` : ''}. Nothing is to be paid on this note.`,
    statusLabel: 'Credit Note Status:', statusText: `Credit Note ${irn}`, closing: `Credit Note ${no}`,
  };
  if (type === 'Debit Note') return { asksForPayment: true, totalLabel: 'Total Amount Due', note: '', statusLabel: 'Debit Note Status:', statusText: `Debit Note ${irn}`, closing: `Debit Note ${no}` };
  if (type === 'Proforma') return { asksForPayment: true, totalLabel: 'Total Amount', note: '', statusLabel: 'Status:', statusText: 'Proforma Invoice. This is not a tax invoice.', closing: `Proforma Invoice ${no}` };
  return { asksForPayment: true, totalLabel: 'Total Amount Due', note: '', statusLabel: 'Tax Invoice Status:', statusText: `Standard Tax Invoice ${irn}`, closing: `Invoice ${no}` };
}

/** GST % of one line: the saved rate, else worked out from the saved GST amount, else 0. */
export function lineGstPercent(item: { gstRate?: number | null; gstAmount?: number | null; amount?: number | null; quantity?: number; rate?: number }): number {
  if (item.gstRate !== undefined && item.gstRate !== null && !Number.isNaN(Number(item.gstRate))) return Number(item.gstRate);
  const amt = Number(item.amount ?? (Number(item.quantity || 0) * Number(item.rate || 0)));
  const gst = Number(item.gstAmount || 0);
  return amt > 0 && gst > 0 ? Math.round((gst / amt) * 10000) / 100 : 0;
}

/** "9%" for CGST / SGST (half of the line rate) and "18%" for IGST; several rates are listed ("2.5% / 9%"). */
export function taxRowRateText(items: Array<{ gstRate?: number | null; gstAmount?: number | null; amount?: number | null; quantity?: number; rate?: number }>, kind: 'CGST' | 'SGST' | 'IGST'): string {
  const rates = Array.from(new Set((items || []).map(lineGstPercent).filter(r => r > 0))).sort((a, b) => a - b);
  if (rates.length === 0) return '';
  const shown = rates.map(r => (kind === 'IGST' ? r : r / 2));
  return shown.map(r => `${Number(r.toFixed(2))}%`).join(' / ');
}

/** Collections on an invoice can never exceed its total; the extra is an advance / excess received (A5). */
export function splitCollected(inv: { amountPaid?: number; grandTotal?: number; tdsDeductedINR?: number }): { collected: number; excess: number } {
  const paid = Math.max(0, Number(inv.amountPaid) || 0);
  const total = Math.max(0, Number(inv.grandTotal) || 0);
  if (total <= 0) return { collected: paid, excess: 0 };
  const collected = Math.min(paid, total);
  return { collected, excess: Math.max(0, Math.round((paid - total) * 100) / 100) };
}

/**
 * Fix 9 (A6): the heading of an invoice print. A credit note prints as "Credit Note" (never "Tax Invoice") with the invoice it
 * reverses and the reason; a debit note likewise. Every other type keeps "Tax Invoice". Same for screen preview, PDF and A4
 * (one render).
 */
export interface InvoiceDocHeading {
  title: string;
  numberLabel: string;
  dateLabel: string;
  /** "Against Tax Invoice MT/26-27/0005 dated 17-Dec-2026", or '' */
  againstLine: string;
  reason: string;
}

export function invoiceDocHeading(
  inv: { invoiceType?: string; creditNoteForInvoiceId?: string; debitNoteForInvoiceId?: string; notes?: string },
  all: Array<{ id?: string; invoiceNumber?: string; invoiceDate?: string; invoiceType?: string }> = [],
  fmtDate: (d: string) => string = d => d,
): InvoiceDocHeading {
  const type = String(inv?.invoiceType || '');
  const isCn = type === 'Credit Note';
  const isDn = type === 'Debit Note';
  // Fix 11 F2: a Proforma is not a tax invoice; it prints its own heading (and has its own PROFORMA number series)
  if (type === 'Proforma') return { title: 'Proforma Invoice', numberLabel: 'PROFORMA NO', dateLabel: 'PROFORMA DATE', againstLine: '', reason: '' };
  if (!isCn && !isDn) return { title: 'Tax Invoice', numberLabel: 'INVOICE NO', dateLabel: 'INVOICE DATE', againstLine: '', reason: '' };
  const key = String((isCn ? inv.creditNoteForInvoiceId : (inv.debitNoteForInvoiceId || inv.creditNoteForInvoiceId)) || '').trim();
  const orig = key ? (all || []).find(i => i.invoiceType !== 'Credit Note' && i.invoiceType !== 'Debit Note' && (i.invoiceNumber === key || i.id === key)) : undefined;
  const origNo = orig?.invoiceNumber || key;
  const origDate = orig?.invoiceDate ? fmtDate(orig.invoiceDate) : '';
  const againstLine = origNo ? `Against Tax Invoice ${origNo}${origDate ? ` dated ${origDate}` : ''}` : '';
  return {
    title: isCn ? 'Credit Note' : 'Debit Note',
    numberLabel: isCn ? 'CREDIT NOTE NO.' : 'DEBIT NOTE NO.',
    dateLabel: isCn ? 'CREDIT NOTE DATE' : 'DEBIT NOTE DATE',
    againstLine,
    reason: String(inv?.notes || '').trim(),
  };
}

/**
 * Fix 11 F2 / H4: the totals an invoice / credit note / debit note prints: the figures saved at issue (subtotals, tax
 * heads, round-off, grand total), the same ones every screen shows. The line sums are used only for an old invoice
 * saved without them.
 */
export function invoicePrintTotals(data: Record<string, any>): {
  usdSubtotal: number; usdInInrSubtotal: number; inrSubtotal: number; taxableTotal: number;
  cgst: number; sgst: number; igst: number; roundOff: number; grandTotal: number;
} {
  const items: any[] = Array.isArray(data?.lineItems) ? data.lineItems : [];
  const fxRate = Number(data?.exchangeRate) || 0;
  const amt = (it: any) => Number(it.amount ?? (Number(it.quantity || 0) * Number(it.rate || 0)));
  const computedUsdSub = items.filter(it => (it.currency || 'INR').toUpperCase() === 'USD').reduce((a, it) => a + amt(it), 0);
  const computedInrSub = items.filter(it => (it.currency || 'INR').toUpperCase() !== 'USD').reduce((a, it) => a + amt(it), 0);
  const savedNum = (v: any) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const usdSubtotal = savedNum(data?.usdSubtotal) ?? r2(computedUsdSub);
  const usdInInrSubtotal = savedNum(data?.usdInInrSubtotal) ?? r2(computedUsdSub * fxRate);
  const inrSubtotal = savedNum(data?.inrSubtotal) ?? r2(computedInrSub);
  const taxableTotal = savedNum(data?.subtotal) ?? r2(usdInInrSubtotal + inrSubtotal);
  const cgst = Number(data?.cgstAmount ?? data?.cgstTotal ?? 0);
  const sgst = Number(data?.sgstAmount ?? data?.sgstTotal ?? 0);
  const igst = Number(data?.igstAmount ?? data?.igstTotal ?? 0);
  const preRound = taxableTotal + cgst + sgst + igst;
  const savedGrand = Number(data?.grandTotal);
  const grandTotal = savedGrand > 0 ? savedGrand : Math.round(preRound);
  const roundOff = data?.roundOff !== undefined && data?.roundOff !== null ? Number(data.roundOff) : r2(grandTotal - preRound);
  return { usdSubtotal, usdInInrSubtotal, inrSubtotal, taxableTotal, cgst, sgst, igst, roundOff, grandTotal };
}
