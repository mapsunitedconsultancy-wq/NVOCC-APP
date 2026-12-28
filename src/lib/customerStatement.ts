/**
 * Fix 9 C12 (INV5): customer statement of account.
 *
 * Rows in date order: opening balance, each tax invoice / debit note (debit), each credit note and each receipt (credit),
 * a reversed receipt as a debit on its reversal date, running balance, closing balance. Ageing of what is open uses the
 * same overdue rule as Invoicing (lib/invoiceOverdue.ts). Invoices are grouped by billToPartyId; an invoice without a
 * party id matches by the exact normalised name. Names that only look alike are listed ("Also billed as"), never merged.
 */
import { isGstReportable } from './moneyFacts';
import { getInvoiceDaysOverdue, isOpenReceivable, isInvoiceNotYetDue } from './invoiceOverdue';
import { paymentsOf } from './invoicePayments';
import { toDate } from './portalMoney';
import { formatDateStandard } from '../utils/systemClock';

type Rec = Record<string, any>;

/** trimmed, lower case, spaces collapsed (the A4 rule) */
export const normPartyName = (s: unknown) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

const SUFFIXES = /\b(private|pvt|limited|ltd|llp|co|company|corporation|corp|inc|india|the)\b\.?/g;
/** a looser key, only to SUGGEST other spellings: no punctuation, no Pvt / Ltd / LLP ... */
export const looseNameKey = (s: unknown) => normPartyName(s).replace(/[.,&()'"-]/g, ' ').replace(SUFFIXES, ' ').replace(/\s+/g, ' ').trim();

export interface StatementParty { id?: string; name: string }

// Fix 11 C8: the shared rule (billable invoices and debit notes, live credit notes; never a Draft, Proforma,
// cancelled or deleted document)
const isBillable = (inv: Rec) => isGstReportable(inv);

/** The party's invoices: by billToPartyId, else (no id on the invoice) by the exact normalised name. */
export function partyInvoices<T extends Rec>(invoices: T[], party: StatementParty): T[] {
  const name = normPartyName(party.name);
  return (invoices || []).filter(inv => {
    if (!isBillable(inv)) return false;
    if (inv.billToPartyId && party.id) return inv.billToPartyId === party.id;
    return Boolean(name) && normPartyName(inv.billToPartyName) === name;
  });
}

/** Other bill-to names that look like the same customer (loose match), not included in the statement. */
export function alsoBilledAs(invoices: Rec[], party: StatementParty): string[] {
  const key = looseNameKey(party.name);
  const exact = normPartyName(party.name);
  if (!key) return [];
  const included = new Set(partyInvoices(invoices, party).map(i => i.id));
  const out = new Set<string>();
  for (const inv of invoices || []) {
    if (!isBillable(inv) || included.has(inv.id)) continue;
    const n = String(inv.billToPartyName || '').trim();
    if (!n || (normPartyName(n) === exact && (!inv.billToPartyId || inv.billToPartyId === party.id))) continue;
    const k = looseNameKey(n);
    if (k && (k === key || (k.length >= 4 && key.length >= 4 && (k.startsWith(key) || key.startsWith(k))))) out.add(n);
  }
  return [...out].sort();
}

export type StatementRowKind = 'Invoice' | 'Debit Note' | 'Credit Note' | 'Receipt' | 'Receipt reversed';

export interface StatementRow {
  /** yyyy-mm-dd used for order; '' when the record has no date */
  isoDate: string;
  /** shown date (DD-MMM-YYYY or "—") */
  date: string;
  kind: StatementRowKind;
  ref: string;
  detail: string;
  debit: number;
  credit: number;
  balance: number;
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const r2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const KIND_ORDER: Record<StatementRowKind, number> = { 'Invoice': 0, 'Debit Note': 0, 'Credit Note': 1, 'Receipt': 2, 'Receipt reversed': 3 };

interface RawEvent { isoDate: string; date: string; kind: StatementRowKind; ref: string; detail: string; amount: number }

function eventsFor(invoices: Rec[]): RawEvent[] {
  const ev: RawEvent[] = [];
  for (const inv of invoices) {
    const invDate = toDate(inv.invoiceDate);
    const invIso = invDate ? iso(invDate) : '';
    const total = r2(Math.abs(Number(inv.grandTotal) || 0));
    if (inv.invoiceType === 'Credit Note') {
      ev.push({ isoDate: invIso, date: invDate ? formatDateStandard(invDate) : '—', kind: 'Credit Note', ref: inv.invoiceNumber, detail: inv.creditNoteForInvoiceId ? `Against ${inv.creditNoteForInvoiceId}` : 'Credit note', amount: -total });
      continue;
    }
    ev.push({
      isoDate: invIso, date: invDate ? formatDateStandard(invDate) : '—',
      kind: inv.invoiceType === 'Debit Note' ? 'Debit Note' : 'Invoice', ref: inv.invoiceNumber,
      detail: [inv.shipmentId ? `Job ${inv.shipmentId}` : '', inv.dueDate ? `due ${formatDateStandard(inv.dueDate)}` : ''].filter(Boolean).join(', '),
      amount: total,
    });
    for (const p of paymentsOf(inv)) {
      const settled = r2((Number(p.amount) || 0) + (Number(p.tds) || 0));
      if (settled <= 0) continue;
      const pd = toDate(p.date);
      // an old receipt saved without a date is ordered on the invoice date and shown with "—" (no date is made up)
      const pIso = pd ? iso(pd) : invIso;
      const detail = [`For ${inv.invoiceNumber}`, p.mode ? String(p.mode) : '', p.utr ? `UTR ${p.utr}` : '', Number(p.tds) > 0 ? `incl. TDS ₹${Number(p.tds).toLocaleString('en-IN')}` : '', pd ? '' : 'receipt date not recorded'].filter(Boolean).join(' · ');
      ev.push({ isoDate: pIso, date: pd ? formatDateStandard(pd) : '—', kind: 'Receipt', ref: p.receiptNo || 'Old receipt', detail, amount: -settled });
      if (p.reversed) {
        const rd = toDate(p.reversed.at);
        ev.push({ isoDate: rd ? iso(rd) : pIso, date: rd ? formatDateStandard(rd) : '—', kind: 'Receipt reversed', ref: p.receiptNo || 'Old receipt', detail: `Reversed: ${p.reversed.reason}`, amount: settled });
      }
    }
  }
  return ev.sort((a, b) => (a.isoDate || '').localeCompare(b.isoDate || '') || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || String(a.ref).localeCompare(String(b.ref)));
}

export interface AgeingBuckets {
  b0_30: number; b31_60: number; b61_90: number; b90: number; total: number;
  /**
   * Fix 14 S8: the part of b0_30 that is NOT DUE yet (the due date is still ahead). The four buckets above keep
   * exactly the meaning the statement print depends on — b0_30 still includes this amount — so adding it changes no
   * existing figure. The Party page's "Current Not Due" tab reads this instead of counting the days a second time.
   */
  notDue: number;
}

/**
 * Fix 14 S8: one open bill, with the days worked out ONCE. Screens that list the bills behind a bucket read these
 * instead of counting the days again; `invoice` is the record itself, so a screen can still show anything it needs.
 */
export interface AgeingRow { invoice: Rec; balance: number; daysPastDue: number; notYetDue: boolean }

/** Fix 14 S8: the open bills behind the buckets, grouped the way the Party page shows them. One rule, no second count. */
export interface AgeingGroups {
  notDue: AgeingRow[];
  d1_30: AgeingRow[];
  d31_60: AgeingRow[];
  d61_90: AgeingRow[];
  d90plus: AgeingRow[];
}

export interface Statement {
  party: StatementParty;
  from: string;
  to: string;
  opening: number;
  rows: StatementRow[];
  totalDebit: number;
  totalCredit: number;
  closing: number;
  ageing: AgeingBuckets;
  openInvoices: Array<{ invoiceNumber: string; invoiceDate: string; dueDate: string; balance: number; daysPastDue: number }>;
  alsoBilledAs: string[];
}

/** Ageing of what is open today: 0-30 (incl. not yet due), 31-60, 61-90, 90+ days past due. */
export function ageingOf(invoices: Rec[], today: Date): { buckets: AgeingBuckets; open: Statement['openInvoices']; groups: AgeingGroups } {
  const buckets: AgeingBuckets = { b0_30: 0, b31_60: 0, b61_90: 0, b90: 0, total: 0, notDue: 0 };
  const open: Statement['openInvoices'] = [];
  const groups: AgeingGroups = { notDue: [], d1_30: [], d31_60: [], d61_90: [], d90plus: [] };
  for (const inv of invoices) {
    if (!isOpenReceivable(inv as any)) continue;
    const bal = r2(Math.max(0, Number(inv.balanceDue) || 0));
    const days = getInvoiceDaysOverdue(inv as any, today);
    if (days > 90) buckets.b90 += bal; else if (days > 60) buckets.b61_90 += bal; else if (days > 30) buckets.b31_60 += bal; else buckets.b0_30 += bal;
    buckets.total += bal;
    // Fix 14 S8: counted from the SAME days as the buckets, so the Party page's five tabs can never disagree with
    // the statement print or the Outstanding report.
    const notYetDue = isInvoiceNotYetDue(inv as any, today);
    if (notYetDue) buckets.notDue += bal;
    open.push({ invoiceNumber: inv.invoiceNumber, invoiceDate: formatDateStandard(inv.invoiceDate), dueDate: inv.dueDate ? formatDateStandard(inv.dueDate) : '—', balance: bal, daysPastDue: days });
    const row: AgeingRow = { invoice: inv, balance: bal, daysPastDue: days, notYetDue };
    if (notYetDue) groups.notDue.push(row);
    else if (days > 90) groups.d90plus.push(row);
    else if (days > 60) groups.d61_90.push(row);
    else if (days > 30) groups.d31_60.push(row);
    else groups.d1_30.push(row);
  }
  (Object.keys(buckets) as Array<keyof AgeingBuckets>).forEach(k => { buckets[k] = r2(buckets[k]); });
  const newest = (a: { daysPastDue: number }, b: { daysPastDue: number }) => b.daysPastDue - a.daysPastDue;
  (Object.keys(groups) as Array<keyof AgeingGroups>).forEach(k => { groups[k].sort(newest); });
  return { buckets, open: open.sort(newest), groups };
}

/** Fix 10 D10: an imported opening balance looks like a plain issued invoice to the statement (a carried-forward debit). */
export interface OpeningEntry { partyName: string; invoiceNo: string; date: string; amount: number; dueDate?: string }
function openingAsInvoices(entries: OpeningEntry[] | undefined, party: StatementParty): Rec[] {
  if (!entries || entries.length === 0) return [];
  const name = normPartyName(party.name);
  return entries
    .filter(e => name && normPartyName(e.partyName) === name && (Number(e.amount) || 0) !== 0)
    .map(e => {
      const amt = r2(Number(e.amount) || 0);
      return {
        id: `ob-${e.invoiceNo}`, invoiceNumber: e.invoiceNo, invoiceType: 'Invoice', status: 'Issued',
        billToPartyName: e.partyName, invoiceDate: e.date, dueDate: e.dueDate || e.date,
        grandTotal: amt, balanceDue: amt, amountPaid: 0, payments: [], shipmentId: '',
      } as Rec;
    });
}

/**
 * Fix 14 S8: THE outstanding figure for one customer, used by the Party page, the Outstanding report, credit hold,
 * Ctrl+K, the dashboard card and Ask. It is the ageing of that customer's own open bills, opening balances included,
 * so every screen shows the same number.
 */
export function partyOutstanding(
  invoices: Rec[],
  party: StatementParty,
  today: Date,
  openingEntries?: OpeningEntry[],
): { buckets: AgeingBuckets; open: Statement['openInvoices']; groups: AgeingGroups } {
  return ageingOf([...partyInvoices(invoices, party), ...openingAsInvoices(openingEntries, party)], today);
}

/** The statement for `party` between `from` and `to` (yyyy-mm-dd, both included). */
export function buildStatement(invoices: Rec[], party: StatementParty, range: { from: string; to: string }, today: Date, openingEntries?: OpeningEntry[]): Statement {
  const mine = [...partyInvoices(invoices, party), ...openingAsInvoices(openingEntries, party)];
  const events = eventsFor(mine);
  let opening = 0;
  const rows: StatementRow[] = [];
  for (const e of events) {
    if (e.isoDate && e.isoDate < range.from) { opening = r2(opening + e.amount); continue; }
    if (e.isoDate && e.isoDate > range.to) continue;
    rows.push({ isoDate: e.isoDate, date: e.date, kind: e.kind, ref: e.ref, detail: e.detail, debit: e.amount > 0 ? e.amount : 0, credit: e.amount < 0 ? -e.amount : 0, balance: 0 });
  }
  let bal = opening;
  for (const r of rows) { bal = r2(bal + r.debit - r.credit); r.balance = bal; }
  const totalDebit = r2(rows.reduce((s, r) => s + r.debit, 0));
  const totalCredit = r2(rows.reduce((s, r) => s + r.credit, 0));
  const ageing = ageingOf(mine, today);
  return { party, from: range.from, to: range.to, opening, rows, totalDebit, totalCredit, closing: bal, ageing: ageing.buckets, openInvoices: ageing.open, alsoBilledAs: alsoBilledAs(invoices, party) };
}

const inr = (n: number) => `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/** "Copy reminder text": a polite draft with the open invoices and the total. Nothing is sent (R-f). */
export function reminderText(st: Statement, firm: { name?: string; bank?: { bankName?: string; accountName?: string; accountNumber?: string; ifsc?: string; upiId?: string } | null }, today: Date): string {
  if (st.openInvoices.length === 0) return '';
  const lines = st.openInvoices.map(o => `- ${o.invoiceNumber} dated ${o.invoiceDate}, due ${o.dueDate}: ${inr(o.balance)}${o.daysPastDue > 0 ? ` (${o.daysPastDue} days past due)` : ' (not yet due)'}`);
  const b = firm.bank;
  const payTo = b && (b.accountNumber || b.upiId)
    ? [b.accountNumber ? `Bank: ${[b.bankName, b.accountName ? `A/c ${b.accountName}` : '', `No. ${b.accountNumber}`, b.ifsc ? `IFSC ${b.ifsc}` : ''].filter(Boolean).join(', ')}` : '', b.upiId ? `UPI: ${b.upiId}` : ''].filter(Boolean).join('\n')
    : '';
  return [
    `Dear ${st.party.name},`,
    '',
    `This is a gentle reminder that the following invoice(s) are open as on ${formatDateStandard(today)}:`,
    ...lines,
    '',
    `Total outstanding: ${inr(st.ageing.total)}`,
    '',
    payTo ? `Please arrange the payment to:\n${payTo}` : 'Please arrange the payment at the earliest.',
    'If you have already paid, please share the UTR / cheque number so we can match it.',
    '',
    'Thank you,',
    firm.name || '',
  ].join('\n').trim();
}

/** This financial year as yyyy-mm-dd (1 April to 31 March). */
export function fyIsoRange(today: Date): { from: string; to: string } {
  const y = today.getMonth() < 3 ? today.getFullYear() - 1 : today.getFullYear();
  return { from: `${y}-04-01`, to: `${y + 1}-03-31` };
}

/**
 * Fix 11 B1: the Container Control "Party Ledger" is computed from the company's own invoices, receipts, credit notes
 * and opening balances (the statement rules above), never from sample data. One ledger per party that has any of them.
 * Ageing buckets are counted from days past due of what is open today.
 */
export interface PartyLedgerView {
  customerId: string;
  customerName: string;
  gstin: string;
  openingBalance: number;
  closingBalance: number;
  aging: { current: number; days16to30: number; days31to60: number; days61to90: number; days90plus: number };
  entries: Array<{ id: string; date: string; description: string; refNo: string; debit: number; credit: number; runningBalance: number }>;
}
export function buildPartyLedgers(
  parties: Array<{ id?: string; name?: string; gstin?: string; deleted_at?: string | null }>,
  invoices: Rec[],
  today: Date,
  openingEntries?: OpeningEntry[],
): PartyLedgerView[] {
  const out: PartyLedgerView[] = [];
  const todayIso = iso(today);
  for (const p of parties || []) {
    if (!p || !p.name || p.deleted_at) continue;
    const party = { id: p.id, name: String(p.name) };
    if (partyInvoices(invoices, party).length === 0 && !openingAsInvoices(openingEntries, party).length) continue;
    const st = buildStatement(invoices, party, { from: '0000-01-01', to: todayIso }, today, openingEntries);
    const aging = { current: 0, days16to30: 0, days31to60: 0, days61to90: 0, days90plus: 0 };
    for (const o of st.openInvoices) {
      const d = o.daysPastDue;
      if (d > 90) aging.days90plus += o.balance; else if (d > 60) aging.days61to90 += o.balance;
      else if (d > 30) aging.days31to60 += o.balance; else if (d > 15) aging.days16to30 += o.balance; else aging.current += o.balance;
    }
    (Object.keys(aging) as Array<keyof typeof aging>).forEach(k => { aging[k] = r2(aging[k]); });
    out.push({
      customerId: String(p.id || p.name),
      customerName: String(p.name),
      gstin: String(p.gstin || ''),
      openingBalance: st.opening,
      closingBalance: st.closing,
      aging,
      entries: st.rows.map((r, i) => ({ id: `${p.id || p.name}-${i}`, date: r.date, description: [r.kind, r.detail].filter(Boolean).join(' · '), refNo: r.ref, debit: r.debit, credit: r.credit, runningBalance: r.balance })),
    });
  }
  return out.sort((a, b) => b.closingBalance - a.closingBalance);
}
