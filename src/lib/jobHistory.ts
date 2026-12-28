/**
 * Fix 14 N5: a job's history. Who did what and when, newest first, from every place the app keeps it: the change log,
 * the job's milestones, its documents, invoices, receipts and messages, and the cut-off changes of its voyage.
 * Pure and read only. A row belongs to a job by an exact number: job MT-1 never shows a row of MT-12. What is not known
 * (who typed a very old record) is "—", never a guess.
 */
import type { AuditLogItem, Shipment } from '../types';
import { auditTimeText, formatDateStandard } from '../utils/systemClock';
import { can, canAccessModule, isCustomerLogin } from '../utils/rbac';
import { auditTimeValue } from './auditOrder';
import { auditFieldChanges, isSaveRefusedRow, plainAuditAction, plainAuditDetails, type FieldChange } from './auditWording';
import { CUTOFF_LABELS, type CutoffField } from './cutoffHistory';
import { cutoffText } from './cutoffBoard';
import { recordRoute, SEARCH_CATEGORIES, type SearchCategory, type SearchRoute } from './globalSearch';
import { deliveryOrdersForJobAll } from './importJobStatus';
import { paymentsOf } from './invoicePayments';
import { isCreditNote } from './moneyFacts';
import { findJobSailing } from './sailingKey';
import { formatINR } from '../utils/formatters';

type Rec = Record<string, any>;
type User = { role?: string | null } | null | undefined;
export type HistoryKind = 'documents' | 'money' | 'status' | 'messages' | 'other';
export const HISTORY_FILTERS: Array<{ id: HistoryKind | 'all'; label: string }> = [
  { id: 'all', label: 'All' }, { id: 'documents', label: 'Documents' }, { id: 'money', label: 'Money' }, { id: 'status', label: 'Status' }, { id: 'messages', label: 'Messages' },
];
export interface HistoryRow {
  id: string;
  /** milliseconds; 0 when the record has no date */
  at: number;
  /** "28 Dec 2026 10:05 IST", or a day when only the day was kept */
  when: string;
  who: string;
  what: string;
  detail: string;
  kind: HistoryKind;
  /** opens the record; absent when this login has no such page */
  open?: SearchRoute & { label: string };
}
export interface HistoryState {
  auditLogs: AuditLogItem[];
  shipments?: Rec[]; hbls?: Rec[]; mbls?: Rec[]; managedContainers?: Rec[]; shippingInstructions?: Rec[]; vgmDeclarations?: Rec[]; deliveryOrders?: Rec[]; invoices?: Rec[]; vendorBills?: Rec[];
  documents?: Rec[]; communications?: Rec[]; sailings?: Rec[]; truckingTrips?: Rec[]; chaJobs?: Rec[]; dgShipments?: Rec[]; salesQuotations?: Rec[]; arrivalNotices?: Rec[];
}

const s = (v: unknown) => String(v ?? '').trim();
const key = (v: unknown) => s(v).toUpperCase();
const deleted = (r: Rec) => Boolean(r?.deletedAt || r?.deleted_at || r?.deleted);
const has = (l?: Rec[]) => (l || []).filter(Boolean);

/** Is this number written in the text as a whole word? "MT-1" is not in "MT-12", "MT-1/A" or "XMT-1". */
export function namesExactly(text: string, no: string): boolean {
  const t = key(text), n = key(no); if (!n) return false;
  for (let i = t.indexOf(n); i >= 0; i = t.indexOf(n, i + 1)) {
    const a = t[i - 1] ?? ' ', z = t[i + n.length] ?? ' ', z2 = t[i + n.length + 1] ?? ' ';
    if (!/[A-Z0-9_/-]/.test(a) && !/[A-Z0-9_/-]/.test(z) && !(z === '.' && /[A-Z0-9]/.test(z2))) return true;
  }
  return false;
}

interface Ref { category?: SearchCategory; id?: string; label: string; /** a number that other jobs may carry too (a box, a line's bill number) */ shared?: boolean }
/** Every number this job's records are logged under. */
export function jobRefs(job: Rec, st: HistoryState): Map<string, Ref> {
  const out = new Map<string, Ref>(); const id = s(job.id);
  const put = (no: unknown, ref: Ref) => { const k = key(no); if (k && !out.has(k)) out.set(k, ref); };
  const otherJobs = has(st.shipments).filter(j => s(j.id) !== id);
  put(id, { label: '' }); if (s(job.jobNumber) && !otherJobs.some(j => key(j.jobNumber) === key(job.jobNumber) || key(j.id) === key(job.jobNumber))) put(job.jobNumber, { label: '' });
  const hbls = has(st.hbls).filter(h => s(h.shipmentId) === id); const hblNos = new Set([job.hblNo, ...hbls.map(h => h.hblNumber)].map(key).filter(Boolean));
  for (const h of hbls) for (const n of [h.id, h.hblNumber]) put(n, { category: 'hbl', id: s(h.id), label: `HBL ${s(h.hblNumber)}`.trim() });
  if (!has(st.hbls).some(h => key(h.hblNumber) === key(job.hblNo) && s(h.shipmentId) && s(h.shipmentId) !== id)) put(job.hblNo, { label: `HBL ${s(job.hblNo)}` });
  for (const m of has(st.mbls).filter(m => s(m.shipmentId) === id || (s(job.mblNo) && key(m.mblNumber) === key(job.mblNo)) || (m.linkedHbls || []).some((n: string) => hblNos.has(key(n))))) for (const n of [m.id, m.mblNumber]) put(n, { category: 'mbl', id: s(m.id), label: `MBL ${s(m.mblNumber)}`.trim() });
  put(job.mblNo, { label: `MBL ${s(job.mblNo)}` });
  const onOther = new Set<string>(); for (const j of otherJobs) for (const c of j.containers || []) onOther.add(key(c?.containerNumber)); for (const c of has(st.managedContainers)) if (s(c.shipmentId) && s(c.shipmentId) !== id) onOther.add(key(c.containerNumber));
  for (const c of [...(job.containers || []), ...has(st.managedContainers).filter(c => s(c.shipmentId) === id)]) { const no = s(c?.containerNumber); if (no) put(no, { category: 'container', id: `${id}|${no}`, label: `Box ${no}`, shared: onOther.has(key(no)) }); }
  const add = (list: Rec[] | undefined, mine: (r: Rec) => boolean, category: SearchCategory | undefined, numbers: (r: Rec) => unknown[], label: (r: Rec) => string) => { const all = has(list); for (const r of all.filter(mine)) for (const n of numbers(r)) put(n, { category, id: s(r.id), label: label(r), shared: all.some(o => o !== r && !mine(o) && numbers(o).some(x => key(x) === key(n))) }); };
  const byJob = (r: Rec) => s(r.shipmentId) === id; const byJobOrHbl = (r: Rec) => (s(r.shipmentId) ? byJob(r) : hblNos.has(key(r.hblNumber)));
  add(st.shippingInstructions, r => s(r.matchedShipmentId) === id, 'si', r => [r.id, r.siNumber], r => s(r.siNumber) || 'SI');
  add(st.vgmDeclarations, byJob, 'vgm', r => [r.id, r.vgmNumber], r => s(r.vgmNumber) || 'VGM');
  const dos = new Set(deliveryOrdersForJobAll(job, has(st.deliveryOrders))); add(st.deliveryOrders, r => dos.has(r), 'do', r => [r.id, r.doNumber], r => s(r.doNumber) || 'DO');
  add(st.invoices, byJob, 'invoice', r => [r.id, r.invoiceNumber], r => s(r.invoiceNumber) || 'Draft invoice');
  add(st.vendorBills, byJob, 'vendor_bill', r => [r.id, r.billNumber], r => `Bill ${s(r.billNumber)}`.trim());
  add(st.salesQuotations, r => s(r.bookingCreatedId) === id, 'quote', r => [r.id, r.quoteNumber], r => s(r.quoteNumber) || 'Quote');
  add(st.documents, byJob, 'document', r => [r.id], r => s(r.title) || s(r.fileName));
  add(st.truckingTrips, byJob, undefined, r => [r.id, r.tripNumber], r => s(r.tripNumber)); add(st.chaJobs, byJobOrHbl, undefined, r => [r.id, r.shippingBillNumber], r => (s(r.shippingBillNumber) ? `SB ${s(r.shippingBillNumber)}` : 'Customs job'));
  add(st.dgShipments, byJobOrHbl, undefined, r => [r.id], r => `UN ${s(r.unNumber).replace(/^UN\s*/i, '')}`); add(st.arrivalNotices, byJobOrHbl, undefined, r => [r.id, r.hblNumber], r => `Arrival notice ${s(r.hblNumber)}`);
  return out;
}

const MONEY_WORDS = new Set(['charge', 'charges', 'amount', 'inr', 'usd', 'rate', 'rates', 'roe', 'margin', 'cost', 'costs', 'revenue', 'price', 'buy', 'sell', 'credit', 'purchases', 'payment', 'payments', 'demurrage', 'balance']);
const MONEY_MODULE = /^(invoicing|payables|agent accounting|quotes|quotations)$/i;
const DOC_MODULE = /^(hbl|house b\/l|mbl|si|shipping instructions|solas vgm|vgm|vault|document vault|documents|delivery orders?|delivery_orders|arrival notice|igm|egm|customs \/ cha|dangerous goods|cargo manifest|consolidation|lcl consolidation)$/i;
const isMoneyField = (c: Pick<FieldChange, 'field'>) => c.field.split(/(?=[A-Z][a-z])|(?<=[a-z])(?=[A-Z])|_/).some(w => MONEY_WORDS.has(w.toLowerCase()));
/** Which list a change-log row goes in. `allMoney` = every field it changed is about money. */
export function historyKindOf(log: Pick<AuditLogItem, 'action' | 'module' | 'details' | 'oldValue' | 'newValue'>): HistoryKind {
  const a = s(log.action), text = `${a} ${s(log.details)}`; const changes = auditFieldChanges(log);
  if (/^communication hub$/i.test(s(log.module)) || a === 'WHATSAPP_ALERT_DRAFT' || /\bdraft \((whatsapp|email)/i.test(a)) return 'messages';
  if (MONEY_MODULE.test(s(log.module)) || /charge|payment|credit|\broe\b|cost|slot purchase|invoice/i.test(a) || (changes.length > 0 && changes.every(isMoneyField)) || (!changes.length && /₹|\b(INR|USD) ?\d/.test(text))) return 'money';
  if (changes.some(c => c.field === 'status') && /^shipments$/i.test(s(log.module))) return 'status';
  if (/^(container control|trucking|sailing hub)$/i.test(s(log.module)) || /status|sailed|arrived|delivered|rolled/i.test(a)) return 'status';
  return DOC_MODULE.test(s(log.module)) || /document check/i.test(a) ? 'documents' : 'other';
}

const EVENT_KIND: Record<string, HistoryKind> = { customs: 'documents' };
const minute = (t: number) => Math.floor(t / 60_000);
/** A record that kept only the day shows the day, not a made-up 00:00. */
const time = (raw: unknown) => { const t = s(raw), at = auditTimeValue(t); return { at, when: at && !/\d:\d\d/.test(t) ? formatDateStandard(new Date(at)) : auditTimeText(t) }; };

/** The rows of a job, newest first. A Customer login gets none; a login without the money right gets no money in them. */
export function buildJobHistory(job: Shipment | Rec | null | undefined, st: HistoryState, user: User): HistoryRow[] {
  if (!job || !user?.role || isCustomerLogin(user as any)) return [];
  const id = s(job.id), refs = jobRefs(job, st), money = can(user as any, 'finance.view'), out: HistoryRow[] = [];
  const otherIds = has(st.shipments).map(j => s(j.id)).filter(x => x && x !== id);
  const route = (r: Ref | undefined): HistoryRow['open'] => { if (!r?.category || !r.id) return undefined; const c = SEARCH_CATEGORIES.find(x => x.id === r.category)!; return canAccessModule(user.role as any, c.module) && (!c.money || money) ? { ...recordRoute(r.category, r.id), label: r.label } : undefined; };
  const push = (r: HistoryRow) => { if (r.kind !== 'money' || money) out.push(r); };

  // 1. the change log
  const mine = has(st.auditLogs as Rec[]).filter(l => {
    const ref = refs.get(key(l.entityId)); const text = `${s(l.details)} ${s(l.entityId)}`;
    if (namesExactly(text, id)) return true;
    if (!ref) return s(l.entityId).includes(', ') && s(l.entityId).split(', ').some(n => refs.has(key(n)) && !refs.get(key(n))!.shared);
    const other = s(l.details).match(/\bjob ([A-Z0-9][A-Z0-9/_-]*)/i)?.[1];
    if (other && otherIds.some(o => key(o) === key(other))) return false;
    // the same box or bill number on another job, and the row does not say which: shown on neither
    return !ref.shared;
  }) as AuditLogItem[];
  const statusMinutes = new Set<number>();
  for (const l of mine) {
    const t = time(l.timestamp); let kind = historyKindOf(l); const changes = auditFieldChanges(l);
    if (changes.some(c => c.field === 'status')) statusMinutes.add(minute(t.at));
    const visible = (c: FieldChange) => money || !isMoneyField(c);
    if (!money && changes.length > 0 && !changes.some(visible)) continue;
    if (kind === 'other' && changes.length > 0 && changes.every(isMoneyField)) kind = 'money';
    push({ id: s(l.id), ...t, who: s(l.user) || '—', what: plainAuditAction(l.action) || s(l.module) || 'Change', detail: plainAuditDetails(l.action, s(l.details), isSaveRefusedRow(l.action) ? undefined : l, visible), kind, open: route(refs.get(key(l.entityId))) });
  }
  const logged = (test: (l: AuditLogItem) => boolean) => mine.some(test);
  const at = (l: AuditLogItem, ref: unknown) => key(l.entityId) === key(ref);

  // 2. milestones; a stage line the change log already tells (same minute) is not shown twice
  for (const e of job.events || []) {
    const t = time(e.timestamp); if (/^Stage updated to /.test(s(e.description)) && statusMinutes.has(minute(t.at))) continue;
    push({ id: `event-${e.id}`, ...t, who: s(e.user) || '—', what: s(e.title) || 'Milestone', detail: [s(e.description), s(e.location)].filter(Boolean).join(' · '), kind: EVENT_KIND[s(e.category)] || 'status' });
  }
  if (!logged(l => l.action === 'Created Booking') && s(job.createdDate)) push({ id: 'created', ...time(job.createdDate), who: '—', what: 'Created job', detail: `${s(job.polCode) || '—'} → ${s(job.podCode) || '—'}`, kind: 'status' });

  // 3. documents, invoices, receipts and messages the change log does not hold (older than the log, or read from the record)
  for (const d of has(st.documents).filter(d => s(d.shipmentId) === id && !deleted(d))) {
    if (logged(l => l.action === 'Uploaded Document' && s(l.entityId) === s(d.title) && s(l.details).includes(s(d.fileName)))) continue;
    push({ id: `doc-${d.id}`, ...time(d.uploadedAt), who: s(d.uploadedBy) || '—', what: 'Uploaded Document', detail: [s(d.title), s(d.fileName)].filter((x, i, a) => x && a.indexOf(x) === i).join(' · '), kind: 'documents', open: route({ category: 'document', id: s(d.id), label: s(d.title) || s(d.fileName) }) });
  }
  for (const inv of has(st.invoices).filter(i => s(i.shipmentId) === id && !deleted(i) && s(i.status) !== 'Draft')) {
    const open = route({ category: 'invoice', id: s(inv.id), label: s(inv.invoiceNumber) }); const credit = isCreditNote(inv);
    if (!logged(l => at(l, inv.invoiceNumber) && /^(Generated Invoice|Issued Credit Note)$/.test(l.action))) push({ id: `inv-${inv.id}`, ...time(inv.createdAt || inv.invoiceDate), who: s(inv.createdBy) || '—', what: credit ? 'Issued Credit Note' : 'Generated Invoice', detail: `${s(inv.invoiceNumber)} · ${s(inv.billToPartyName) || '—'} · ${formatINR(Number(inv.grandTotal) || 0)}`, kind: 'money', open });
    // the change log already has this receipt (it was listed twice)
    for (const p of paymentsOf(inv)) if (p.reversed || !p.receiptNo || !logged(l => l.action === 'Payment Received Chain' && at(l, inv.invoiceNumber) && s(l.details).includes(`${s(p.receiptNo)}:`))) push({ id: `rcpt-${inv.id}-${p.id}`, ...time(p.recordedAt || p.date), who: s(p.recordedBy) || '—', what: p.reversed ? 'Receipt (reversed later)' : 'Recorded receipt', detail: [s(p.receiptNo), `${formatINR(p.amount)}${p.tds ? ` + TDS ${formatINR(p.tds)}` : ''}`, s(p.mode), s(p.utr) && `Ref ${s(p.utr)}`, `against ${s(inv.invoiceNumber) || '—'}`].filter(Boolean).join(' · '), kind: 'money', open });
  }
  for (const m of has(st.communications).filter(m => !deleted(m) && (s(m.shipmentId) === id || (m.shipmentIds || []).some((x: unknown) => s(x) === id)))) {
    const state = m.direction === 'Inbound' ? 'Received' : m.status === 'Draft' ? 'Prepared' : m.status === 'Opened' ? 'Opened' : m.status === 'Failed' || m.status === 'Not sent' ? 'Not sent' : 'Sent';
    push({ id: `msg-${m.id}`, ...time(m.timestamp), who: s(m.createdBy) || '—', what: `${state} ${s(m.channel)} ${state === 'Prepared' || state === 'Opened' ? 'draft' : 'message'}`, detail: [`${m.direction === 'Inbound' ? 'From' : 'To'} ${s(m.partyName) || s(m.recipient) || '—'}`, s(m.subject) || s(m.body).split('\n')[0]!.slice(0, 120)].filter(Boolean).join(' · '), kind: 'messages', open: canAccessModule(user.role as any, 'communication') ? { view: 'communication', label: 'Communication Hub' } : undefined });
  }

  // 4. cut-offs of its voyage that moved while the job was open
  const sailing = findJobSailing(job as any, has(st.sailings) as any) as Rec | undefined; const from = auditTimeValue(s(job.createdDate));
  for (const [i, h] of (sailing?.cutoffHistory || []).entries()) { const t = time(h.at); if (from && t.at && t.at < from) continue;
    push({ id: `cutoff-${sailing!.id}-${i}`, ...t, who: s(h.by) || s(h.source) || '—', what: `${CUTOFF_LABELS[h.field as CutoffField] || 'Cut-off'} cut-off changed`, detail: `${cutoffText(h.from)} → ${s(h.to) ? cutoffText(h.to) : 'removed'} · ${s(sailing!.vesselName)} ${s(sailing!.voyageNo)}`.trim(), kind: 'status', open: route({ category: 'sailing', id: s(sailing!.id), label: 'Sailing' }) }); }

  const seen = new Set<string>();
  return out.filter(r => (seen.has(r.id) ? false : seen.add(r.id))).map((r, i) => ({ r, i })).sort((a, b) => b.r.at - a.r.at || a.i - b.i).map(x => x.r);
}

export function filterHistory(rows: HistoryRow[], f: { kind?: HistoryKind | 'all'; who?: string; what?: string; search?: string }): HistoryRow[] {
  const q = s(f.search).toLowerCase();
  return rows.filter(r => (!f.kind || f.kind === 'all' || r.kind === f.kind) && (!f.who || f.who === 'ALL' || r.who === f.who) && (!f.what || f.what === 'ALL' || r.what === f.what) && (!q || `${r.what} ${r.detail} ${r.who} ${r.open?.label || ''}`.toLowerCase().includes(q)));
}
export const NO_HISTORY = 'No changes yet';
export function historyCsv(rows: HistoryRow[]): string {
  // a cell that starts with = + - @ is kept as text when the file is opened in Excel
  const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
  return ['When (IST),Who,What,Details', ...rows.map(r => [r.when, r.who, r.what, r.detail].map(cell).join(','))].join('\n');
}
