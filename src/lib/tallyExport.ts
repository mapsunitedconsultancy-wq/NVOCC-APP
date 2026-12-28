/**
 * Fix 10 D3: TallyPrime XML export. Sales vouchers (GST ledgers per rate, party ledger with GSTIN/state),
 * purchase vouchers (with TDS), receipts and payments, plus a ledger-masters XML. No network — a file only.
 * DRAFT (R-m) until the company's accountant confirms one import. Figures come from the saved records; nothing invented.
 */
import { Invoice, VendorBill } from '../types';
import { parseStandardDate } from '../utils/systemClock';
import { paymentsOf } from './invoicePayments';
import { vendorPaymentsOf } from './vendorBills';
import { isBillableInvoice } from './moneyFacts';
import { isOpeningInvoice } from './openingBalances';

export interface TallyLedgerMap {
  salesLedger: string;
  salesExportLedger: string;
  purchaseLedger: string;
  cgstLedger: string;
  sgstLedger: string;
  igstLedger: string;
  roundOffLedger: string;
  bankLedger: string;
  /** Fix 11 F4: input GST on vendor bills (its own ledger, written in the masters too) */
  inputGstLedger: string;
  /** Fix 11 F4: TDS a customer deducted from a receipt: TDS Receivable (an asset), never a TDS payable ledger */
  tdsReceivable: string;
  // TDS payable ledger per section
  tds194C: string;
  tds194J: string;
  tds194I: string;
  tds194H: string;
  tds195: string;
}

export const DEFAULT_TALLY_LEDGERS: TallyLedgerMap = {
  salesLedger: 'Freight & Logistics Income',
  salesExportLedger: 'Export Freight Income (LUT)',
  purchaseLedger: 'Freight & Logistics Expenses',
  cgstLedger: 'Output CGST',
  sgstLedger: 'Output SGST',
  igstLedger: 'Output IGST',
  roundOffLedger: 'Round Off',
  bankLedger: 'Bank Account',
  inputGstLedger: 'Input GST',
  tdsReceivable: 'TDS Receivable',
  tds194C: 'TDS Payable 194C',
  tds194J: 'TDS Payable 194J',
  tds194I: 'TDS Payable 194I',
  tds194H: 'TDS Payable 194H',
  tds195: 'TDS Payable 195',
};

export function mergeTallyLedgers(saved?: Partial<TallyLedgerMap> | null): TallyLedgerMap {
  return { ...DEFAULT_TALLY_LEDGERS, ...(saved || {}) };
}

/** XML-escape a value for a TallyPrime import file. */
export function x(s: any): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

const amt = (n: number) => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);

/** Tally wants dates as YYYYMMDD. Returns '' when the date cannot be read. */
export function tallyDate(display?: string): string {
  const s = String(display || '').trim();
  if (!s) return '';
  const d = parseStandardDate(s);
  if (!d || isNaN(d.getTime())) return '';
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}${mm}${dd}`;
}

function inDateRange(display: string | undefined, fromIso?: string, toIso?: string): boolean {
  // Fix 11 F4: no date = not exported (the date parser reads a blank as "today")
  if (!String(display || '').trim()) return false;
  const d = parseStandardDate(String(display || '').trim());
  if (!d || isNaN(d.getTime())) return false;
  if (fromIso) { const f = new Date(fromIso); if (!isNaN(f.getTime()) && d < new Date(f.getFullYear(), f.getMonth(), f.getDate())) return false; }
  if (toIso) { const t = new Date(toIso); if (!isNaN(t.getTime()) && d > new Date(t.getFullYear(), t.getMonth(), t.getDate(), 23, 59, 59)) return false; }
  return true;
}

// Fix 11 C8 / F2: the one "real bill" rule (no Draft, Proforma, cancelled or deleted document reaches Tally)
const isBillable = (inv: Invoice) => isBillableInvoice(inv as any);
// Fix 11 F4: only approved bills are purchases (not pending approval, disputed, cancelled or deleted)
const isApprovedBill = (vb: VendorBill) => (vb.status === 'Approved' || vb.status === 'Partially Paid' || vb.status === 'Paid') && !(vb as any).deletedAt;
const isoToDisplay = (iso: string) => String(iso || '').slice(0, 10);
const tdsLedgerFor = (m: TallyLedgerMap, section?: string): string => {
  switch (section) {
    case '194C': return m.tds194C;
    case '194J': return m.tds194J;
    case '194I': return m.tds194I;
    case '194H': return m.tds194H;
    case '195': return m.tds195;
    default: return m.tds194C;
  }
};

function ledgerEntry(name: string, deemedPositive: boolean, amount: number): string {
  // AMOUNT sign: a debit is negative when ISDEEMEDPOSITIVE is Yes (Tally convention).
  const value = deemedPositive ? -Math.abs(amount) : Math.abs(amount);
  return `          <LEDGERENTRIES.LIST>
            <LEDGERNAME>${x(name)}</LEDGERNAME>
            <ISDEEMEDPOSITIVE>${deemedPositive ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>
            <AMOUNT>${amt(value)}</AMOUNT>
          </LEDGERENTRIES.LIST>`;
}

function salesVoucher(inv: Invoice, m: TallyLedgerMap): string {
  const date = tallyDate(inv.invoiceDate);
  const taxable = Number(inv.subtotal || 0);
  const cgst = Number(inv.cgstAmount || 0), sgst = Number(inv.sgstAmount || 0), igst = Number(inv.igstAmount || 0);
  const roundOff = Number(inv.roundOff || 0);
  const salesLedger = inv.isExport ? m.salesExportLedger : m.salesLedger;
  const entries: string[] = [
    ledgerEntry(inv.billToPartyName || 'Sundry Debtor', true, inv.grandTotal || 0),
    ledgerEntry(salesLedger, false, taxable),
  ];
  if (cgst > 0) entries.push(ledgerEntry(m.cgstLedger, false, cgst));
  if (sgst > 0) entries.push(ledgerEntry(m.sgstLedger, false, sgst));
  if (igst > 0) entries.push(ledgerEntry(m.igstLedger, false, igst));
  if (roundOff !== 0) entries.push(ledgerEntry(m.roundOffLedger, roundOff < 0, Math.abs(roundOff)));
  return `      <VOUCHER VCHTYPE="Sales" ACTION="Create">
        <DATE>${date}</DATE>
        <VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>
        <VOUCHERNUMBER>${x(inv.invoiceNumber)}</VOUCHERNUMBER>
        <PARTYLEDGERNAME>${x(inv.billToPartyName || '')}</PARTYLEDGERNAME>
        <PARTYGSTIN>${x(inv.billToGstin || '')}</PARTYGSTIN>
        <PLACEOFSUPPLY>${x(inv.billToState || inv.placeOfSupply || '')}</PLACEOFSUPPLY>
        <REFERENCE>${x(inv.invoiceNumber)}</REFERENCE>
${entries.join('\n')}
      </VOUCHER>`;
}

function purchaseVoucher(vb: VendorBill, m: TallyLedgerMap): string {
  const date = tallyDate(vb.billDate);
  const taxable = Number(vb.amountINR ?? (Number(vb.amount) * Number(vb.fxRate || 1)));
  const gst = Number(vb.gstAmountINR || 0);
  const tds = Number(vb.tdsAmountINR || 0);
  const net = Number(vb.netPayableINR ?? (taxable + gst - tds));
  const entries: string[] = [ledgerEntry(m.purchaseLedger, true, taxable)];
  if (gst > 0) entries.push(ledgerEntry(m.inputGstLedger, true, gst));
  if (tds > 0) entries.push(ledgerEntry(tdsLedgerFor(m, vb.tdsSection), false, tds));
  entries.push(ledgerEntry(vb.vendorName || 'Sundry Creditor', false, net));
  return `      <VOUCHER VCHTYPE="Purchase" ACTION="Create">
        <DATE>${date}</DATE>
        <VOUCHERTYPENAME>Purchase</VOUCHERTYPENAME>
        <VOUCHERNUMBER>${x(vb.billNumber)}</VOUCHERNUMBER>
        <PARTYLEDGERNAME>${x(vb.vendorName || '')}</PARTYLEDGERNAME>
        <PARTYGSTIN>${x(vb.vendorGstin || '')}</PARTYGSTIN>
${entries.join('\n')}
      </VOUCHER>`;
}

/**
 * Fix 11 F4: one Receipt voucher per receipt (its RCPT number and its own date; an old receipt saved before receipt
 * numbers keeps its UTR / the invoice number). Bank = the mapped bank ledger; TDS the customer deducted = TDS
 * Receivable. A reversed receipt also gets a reversal voucher on the day it was reversed.
 */
function receiptVouchers(inv: Invoice, m: TallyLedgerMap, opts: TallyExportOpts): string[] {
  const out: string[] = [];
  for (const p of paymentsOf(inv as any)) {
    const received = Number(p.amount || 0);
    const tds = Number(p.tds || 0);
    if (received + tds <= 0) continue;
    const no = p.receiptNo || p.utr || inv.invoiceNumber;
    const party = inv.billToPartyName || 'Sundry Debtor';
    const voucher = (date: string, number: string, reverse: boolean, narration: string) => {
      const entries: string[] = [];
      if (received > 0) entries.push(ledgerEntry(m.bankLedger, !reverse, received));
      if (tds > 0) entries.push(ledgerEntry(m.tdsReceivable, !reverse, tds));
      entries.push(ledgerEntry(party, reverse, received + tds));
      return `      <VOUCHER VCHTYPE="${reverse ? 'Journal' : 'Receipt'}" ACTION="Create">
        <DATE>${date}</DATE>
        <VOUCHERTYPENAME>${reverse ? 'Journal' : 'Receipt'}</VOUCHERTYPENAME>
        <VOUCHERNUMBER>${x(number)}</VOUCHERNUMBER>
        <REFERENCE>${x(inv.invoiceNumber)}</REFERENCE>
        <NARRATION>${x(narration)}</NARRATION>
${entries.join('\n')}
      </VOUCHER>`;
    };
    if (inDateRange(p.date, opts.fromIso, opts.toIso)) out.push(voucher(tallyDate(p.date), no, false, `Receipt against ${inv.invoiceNumber}${p.utr ? ` (UTR ${p.utr})` : ''}`));
    if (p.reversed && inDateRange(isoToDisplay(p.reversed.at), opts.fromIso, opts.toIso)) {
      out.push(voucher(tallyDate(isoToDisplay(p.reversed.at)), `${no}-REV`, true, `Reversal of receipt ${no}: ${p.reversed.reason}`));
    }
  }
  return out;
}

/** Fix 11 F4: one Payment voucher per vendor payment, on the payment's own date (reversals as their own voucher). */
function paymentVouchers(vb: VendorBill, m: TallyLedgerMap, opts: TallyExportOpts): string[] {
  const out: string[] = [];
  for (const p of vendorPaymentsOf(vb as any)) {
    const paid = Number(p.amount || 0);
    if (!(paid > 0)) continue;
    // an old bill paid before payments were recorded has no payment date: its bill date is used (as before)
    const date = p.legacy ? vb.billDate : p.date;
    const no = p.utr || vb.paymentRef || vb.billNumber;
    const voucher = (d: string, number: string, reverse: boolean, narration: string) => `      <VOUCHER VCHTYPE="${reverse ? 'Journal' : 'Payment'}" ACTION="Create">
        <DATE>${d}</DATE>
        <VOUCHERTYPENAME>${reverse ? 'Journal' : 'Payment'}</VOUCHERTYPENAME>
        <VOUCHERNUMBER>${x(number)}</VOUCHERNUMBER>
        <REFERENCE>${x(vb.billNumber)}</REFERENCE>
        <NARRATION>${x(narration)}</NARRATION>
${[ledgerEntry(vb.vendorName || 'Sundry Creditor', !reverse, paid), ledgerEntry(m.bankLedger, reverse, paid)].join('\n')}
      </VOUCHER>`;
    if (inDateRange(date, opts.fromIso, opts.toIso)) out.push(voucher(tallyDate(date), no, false, `Payment of ${vb.billNumber}`));
    if (p.reversed && inDateRange(isoToDisplay(p.reversed.at), opts.fromIso, opts.toIso)) out.push(voucher(tallyDate(isoToDisplay(p.reversed.at)), `${no}-REV`, true, `Reversal of payment ${no}: ${p.reversed.reason}`));
  }
  return out;
}

export interface TallyExportOpts {
  fromIso?: string;
  toIso?: string;
  ledgers?: Partial<TallyLedgerMap>;
  companyName?: string;
}

/** The full TallyPrime vouchers import XML for a date range. */
export function buildTallyVouchersXml(invoices: Invoice[], vendorBills: VendorBill[], opts: TallyExportOpts = {}): string {
  const m = mergeTallyLedgers(opts.ledgers);
  // Fix 14 S8: an opening balance is not a sale of this year (Tally has it already); only the receipts against it go out
  const sales = (invoices || []).filter(i => isBillable(i) && !isOpeningInvoice(i) && i.invoiceType !== 'Credit Note' && inDateRange(i.invoiceDate, opts.fromIso, opts.toIso)).map(i => salesVoucher(i, m));
  const purchases = (vendorBills || []).filter(v => isApprovedBill(v) && inDateRange(v.billDate, opts.fromIso, opts.toIso)).map(v => purchaseVoucher(v, m));
  const receipts = (invoices || []).filter(i => isBillable(i)).flatMap(i => receiptVouchers(i, m, opts));
  const payments = (vendorBills || []).filter(v => !(v as any).deletedAt).flatMap(v => paymentVouchers(v, m, opts));
  const vouchers = [...sales, ...purchases, ...receipts, ...payments].join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Vouchers</REPORTNAME>
        <STATICVARIABLES>
          <SVCURRENTCOMPANY>${x(opts.companyName || '')}</SVCURRENTCOMPANY>
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>
${vouchers}
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}

/** A ledger-masters XML: the mapped ledgers plus one party ledger per bill-to / vendor seen in the range. */
export function buildTallyLedgerMastersXml(invoices: Invoice[], vendorBills: VendorBill[], opts: TallyExportOpts = {}): string {
  const m = mergeTallyLedgers(opts.ledgers);
  const ledger = (name: string, parent: string) => `      <LEDGER NAME="${x(name)}" ACTION="Create">
        <NAME>${x(name)}</NAME>
        <PARENT>${x(parent)}</PARENT>
      </LEDGER>`;
  const partyLedger = (name: string, gstin: string, parent: string) => `      <LEDGER NAME="${x(name)}" ACTION="Create">
        <NAME>${x(name)}</NAME>
        <PARENT>${x(parent)}</PARENT>
        <PARTYGSTIN>${x(gstin)}</PARTYGSTIN>
      </LEDGER>`;
  const masters: string[] = [
    ledger(m.salesLedger, 'Sales Accounts'),
    ledger(m.salesExportLedger, 'Sales Accounts'),
    ledger(m.purchaseLedger, 'Purchase Accounts'),
    ledger(m.cgstLedger, 'Duties & Taxes'),
    ledger(m.sgstLedger, 'Duties & Taxes'),
    ledger(m.igstLedger, 'Duties & Taxes'),
    ledger(m.roundOffLedger, 'Indirect Expenses'),
    ledger(m.bankLedger, 'Bank Accounts'),
    ledger(m.inputGstLedger, 'Duties & Taxes'),
    ledger(m.tdsReceivable, 'Current Assets'),
    ledger(m.tds194C, 'Duties & Taxes'), ledger(m.tds194J, 'Duties & Taxes'),
    ledger(m.tds194I, 'Duties & Taxes'), ledger(m.tds194H, 'Duties & Taxes'), ledger(m.tds195, 'Duties & Taxes'),
  ];
  const seenDebtor = new Set<string>();
  for (const i of invoices || []) { const n = (i.billToPartyName || '').trim(); if (n && !seenDebtor.has(n)) { seenDebtor.add(n); masters.push(partyLedger(n, i.billToGstin || '', 'Sundry Debtors')); } }
  const seenCreditor = new Set<string>();
  for (const v of vendorBills || []) { const n = (v.vendorName || '').trim(); if (n && !seenCreditor.has(n)) { seenCreditor.add(n); masters.push(partyLedger(n, v.vendorGstin || '', 'Sundry Creditors')); } }
  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>All Masters</REPORTNAME>
        <STATICVARIABLES>
          <SVCURRENTCOMPANY>${x(opts.companyName || '')}</SVCURRENTCOMPANY>
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>
${masters.join('\n')}
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}

/** Sum of sales grand totals in the range — used to check the XML totals match Invoicing. */
export function tallySalesTotal(invoices: Invoice[], opts: TallyExportOpts = {}): number {
  return (invoices || [])
    .filter(i => isBillable(i) && !isOpeningInvoice(i) && i.invoiceType !== 'Credit Note' && inDateRange(i.invoiceDate, opts.fromIso, opts.toIso))
    .reduce((s, i) => s + Number(i.grandTotal || 0), 0);
}

export const TALLY_DRAFT_NOTE = 'DRAFT — confirm the ledger mapping with your accountant and test one import into a sandbox company before using this file in your live Tally.';
