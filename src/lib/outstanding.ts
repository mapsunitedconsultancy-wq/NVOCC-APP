/**
 * Fix 14 N3: who owes what, and since when. One row per customer from the ONE ageing rule (ageingOf in customerStatement.ts).
 * The Outstanding report, its Excel, the reminder and Ask ("who owes us the most?") all read this list, and its total is the
 * Dashboard card's total: every open bill is in exactly one row, also the bills of a customer who is not in Party Master.
 */
import type { ChaseMessage } from './cutoffBoard';
import { ageingOf, buildStatement, fyIsoRange, normPartyName, reminderText, type AgeingBuckets } from './customerStatement';
import { creditPosition } from './creditHold';
import { openingInvoices, type OpeningEntry } from './openingBalances';
import { isOpenReceivable } from './invoiceOverdue';
import { paymentsOf } from './invoicePayments';
import { toDate } from './portalMoney';
import { isGstReportable } from './moneyFacts';
import { mailtoLink, waMeLink } from './messagingAdapter';
import { formatDateStandard, getSystemDateISO } from '../utils/systemClock';
import { buildXlsxBytes, type XlsxCell } from '../utils/xlsxExporter';

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();
export const NO_NAME = '(no customer name on the bill)';

export interface OutstandingInput { parties?: Rec[]; invoices?: Rec[]; openingBalances?: OpeningEntry[]; shipments?: Rec[] }
export interface CustomerBills { partyId: string; name: string; party?: Rec; bills: Rec[] }

/** Every bill (invoices, notes and opening balances) under the customer it belongs to: by party id, else by the exact name. */
export function billsByCustomer(st: OutstandingInput): CustomerBills[] {
  const live = (st.parties || []).filter(p => p && !p.deleted_at && !p.deletedAt);
  const byId = new Map(live.filter(p => s(p.id)).map(p => [s(p.id), p]));
  const byName = new Map<string, Rec>(); for (const p of live) { const n = normPartyName(p.name); if (n && !byName.has(n)) byName.set(n, p); }
  const bills = [...(st.invoices || []), ...openingInvoices(st.openingBalances)].filter(Boolean);
  // a customer who was removed from Party Master: a bill typed with only the name joins the bills that carry the old id
  const oldId = new Map<string, string>(); for (const b of bills) { const id = s(b.billToPartyId); const n = normPartyName(b.billToPartyName); if (id && n && !byId.has(id) && !oldId.has(n)) oldId.set(n, id); }
  const out = new Map<string, CustomerBills>();
  for (const b of bills) {
    const n = normPartyName(b.billToPartyName); const own = s(b.billToPartyId);
    const party = own ? byId.get(own) : byName.get(n); const id = own || (party ? '' : oldId.get(n) || '');
    const key = party ? `p:${s(party.id) || normPartyName(party.name)}` : id ? `i:${id}` : `n:${n}`;
    const row = out.get(key) || { partyId: party ? s(party.id) : id, name: s(party?.name) || s(b.billToPartyName) || NO_NAME, party, bills: [] };
    row.bills.push(b); out.set(key, row);
  }
  return [...out.values()];
}

/** Every customer with money open today, most first. (Ask reads this one.) */
export function owedByParty(st: OutstandingInput, today: Date): Array<{ partyId: string; name: string; ageing: AgeingBuckets }> {
  return billsByCustomer(st).map(c => ({ partyId: c.party ? c.partyId : '', name: c.name, ageing: ageingOf(c.bills, today).buckets })).filter(o => o.ageing.total > 0)
    .sort((x, y) => y.ageing.total - x.ageing.total || x.name.localeCompare(y.name));
}
/** Bill-to names on invoices and opening balances that are not in Party Master. */
export const looseBillTos = (st: OutstandingInput): Array<{ id: string; name: string }> => billsByCustomer(st).filter(c => !c.party && c.name !== NO_NAME).map(c => ({ id: c.partyId, name: c.name }));

export type CreditState = 'none' | 'ok' | 'hold';
export interface OutstandingRow {
  key: string; partyId: string; name: string; bills: number;
  b0_30: number; b31_60: number; b61_90: number; b90: number; total: number;
  /** the part of 0-30 that is not due yet */
  notDue: number;
  /** days past due of the oldest open bill; 0 = nothing overdue */
  oldestDays: number;
  /** DD-MMM-YYYY of the last receipt, '—' when none is recorded */
  lastPayment: string; lastPaymentIso: string;
  credit: CreditState; creditText: string;
  salespeople: string[];
}
const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export function buildOutstanding(st: OutstandingInput, today: Date, o: { salesperson?: string; search?: string } = {}): { rows: OutstandingRow[]; total: Omit<OutstandingRow, 'key' | 'partyId' | 'credit' | 'creditText' | 'salespeople'>; salespeople: string[] } {
  const seller = new Map((st.shipments || []).map(j => [s(j.id), s(j.assignedTo)])); const all = new Set<string>(); const rows: OutstandingRow[] = [];
  const q = normPartyName(o.search);
  for (const c of billsByCustomer(st)) {
    const open = c.bills.filter(b => isOpenReceivable(b as any)); if (!open.length) continue;
    const of = (b: Rec) => seller.get(s(b.shipmentId)) || '';
    const people = [...new Set(open.map(of).filter(Boolean))]; people.forEach(p => all.add(p));
    const mine = o.salesperson ? c.bills.filter(b => of(b) === o.salesperson) : c.bills;
    const a = ageingOf(mine, today); if (!(a.buckets.total > 0)) continue;
    // the customer's name, or the number / job of one of their open bills
    if (q && ![c.name, ...open.flatMap(b => [b.invoiceNumber, b.shipmentId])].some(v => normPartyName(v).includes(q))) continue;
    const paid = c.bills.filter(b => isGstReportable(b as any)).flatMap(b => paymentsOf(b as any)).filter(p => !p.reversed).map(p => toDate(p.date)).filter((d): d is Date => Boolean(d)).map(isoOf).sort(); const last = paid[paid.length - 1] || '';
    // the credit limit is the customer's, so it is always checked against everything they owe
    const pos = c.party ? creditPosition(c.party as any, (st.invoices || []) as any, 0, today, st.openingBalances) : null;
    rows.push({
      key: c.partyId || `name:${normPartyName(c.name)}`, partyId: c.partyId, name: c.name, bills: a.open.length,
      b0_30: a.buckets.b0_30, b31_60: a.buckets.b31_60, b61_90: a.buckets.b61_90, b90: a.buckets.b90, total: a.buckets.total, notDue: a.buckets.notDue,
      oldestDays: Math.max(0, ...a.open.map(x => x.daysPastDue)), lastPaymentIso: last, lastPayment: last ? formatDateStandard(last) : '—',
      credit: !pos?.limitSet ? 'none' : pos.overLimit ? 'hold' : 'ok', creditText: !pos?.limitSet ? 'No limit set' : pos.overLimit ? `Over limit by ${inr(Math.round(-pos.available))}` : `Within ${inr(pos.limit)}`, salespeople: people,
    });
  }
  rows.sort((x, y) => y.total - x.total || x.name.localeCompare(y.name));
  const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100; const sum = (f: (r: OutstandingRow) => number) => r2(rows.reduce((n, r) => n + f(r), 0));
  const lastIso = rows.map(r => r.lastPaymentIso).sort().pop() || '';
  return { rows, salespeople: [...all].sort((a, b) => a.localeCompare(b)), total: { name: `Total, ${rows.length} customer${rows.length === 1 ? '' : 's'}`, bills: sum(r => r.bills), b0_30: sum(r => r.b0_30), b31_60: sum(r => r.b31_60), b61_90: sum(r => r.b61_90), b90: sum(r => r.b90), total: sum(r => r.total), notDue: sum(r => r.notDue), oldestDays: Math.max(0, ...rows.map(r => r.oldestDays)), lastPaymentIso: lastIso, lastPayment: lastIso ? formatDateStandard(lastIso) : '—' } };
}

// ─── Excel ───────────────────────────────────────────────────────────────────────────────────────
export const OUTSTANDING_HEADS = ['Customer', 'Open bills', '0-30 days (INR)', '31-60 days (INR)', '61-90 days (INR)', '90+ days (INR)', 'Total (INR)', 'Not due yet (INR)', 'Oldest, days late', 'Last payment', 'Credit'];
export function buildOutstandingWorkbook(r: ReturnType<typeof buildOutstanding>, firmName: string, now: Date, note = ''): Uint8Array {
  const cells: XlsxCell[] = [{ row: 1, col: 1, value: firmName || '—', style: 'title' }, { row: 2, col: 1, value: `Outstanding as on ${formatDateStandard(now)}`, style: 'bold' }, { row: 3, col: 1, value: `Days are counted from the due date; bills not due yet are part of 0-30.${note ? ` ${note}` : ''}` }];
  OUTSTANDING_HEADS.forEach((h, i) => cells.push({ row: 4, col: i + 1, value: h, style: 'header' }));
  const line = (row: number, x: Omit<OutstandingRow, 'key' | 'partyId' | 'credit' | 'creditText' | 'salespeople'>, credit: string, last: boolean) => {
    const plain = last ? 'total' as const : 'default' as const; const money = last ? 'inrTotal' as const : 'inr' as const;
    ([[x.name, plain], [x.bills, plain], [x.b0_30, money], [x.b31_60, money], [x.b61_90, money], [x.b90, money], [x.total, money], [x.notDue, money], [x.oldestDays || '—', plain], [x.lastPayment, plain], [credit, plain]] as Array<[string | number, XlsxCell['style']]>).forEach(([value, style], i) => cells.push({ row, col: i + 1, value, style }));
  };
  r.rows.forEach((x, i) => line(5 + i, x, x.creditText, false)); line(5 + r.rows.length, r.total, '', true);
  return buildXlsxBytes({ sheetName: 'Outstanding', cells, merges: ['A1:K1', 'A2:K2', 'A3:K3'], colWidths: { 1: 34, 2: 11, 3: 17, 4: 17, 5: 17, 6: 17, 7: 18, 8: 18, 9: 17, 10: 14, 11: 26 }, freezeRow: 4, fitWidth: true });
}
export const outstandingFileName = (now: Date): string => `Outstanding_${getSystemDateISO(now)}.xlsx`;

// ─── the reminder ────────────────────────────────────────────────────────────────────────────────
export const REMINDER_TEMPLATE = 'payment_reminder';
/** More open bills than this and the message says so and points to the statement (a longer text does not fit a link). */
export const REMINDER_LINES = 12;
/** A polite draft for one customer. Nothing is sent: the person edits it, then opens it in WhatsApp or mail. */
export function buildReminder(row: Pick<OutstandingRow, 'partyId' | 'name'>, st: OutstandingInput, firm: Parameters<typeof reminderText>[1], today: Date): ChaseMessage | null {
  const c = billsByCustomer(st).find(x => (row.partyId ? x.partyId === row.partyId : !x.partyId && x.name === row.name)); if (!c) return null;
  const statement = buildStatement((st.invoices || []) as Rec[], { id: c.partyId || undefined, name: c.name }, fyIsoRange(today), today, st.openingBalances);
  const text = reminderText(statement, firm, today, REMINDER_LINES); if (!text) return null;
  const p = c.party || {}; const phone = s(p.whatsapp) || s(p.whatsappNumber) || s(p.phone); const email = s(p.email);
  const subject = `Payment reminder: ${inr(statement.ageing.total)} open as on ${formatDateStandard(today)}`;
  const jobs = [...new Set(c.bills.filter(b => isOpenReceivable(b as any)).map(b => s(b.shipmentId)).filter(Boolean))];
  return { key: row.partyId || row.name, partyName: c.name, partyId: c.partyId, contact: s(p.primaryContactName), phone, email, jobIds: jobs, jobNos: jobs, text, subject, templateKey: REMINDER_TEMPLATE, waLink: waMeLink(phone, text), mailLink: email ? mailtoLink({ to: email, subject, body: text }) : '' };
}
