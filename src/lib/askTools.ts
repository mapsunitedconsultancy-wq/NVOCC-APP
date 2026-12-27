/**
 * Fix 13 G2: the answers behind Ask NVOCC Pro. Each question runs in the browser on the data the signed-in person already
 * has, with the same functions the screens use, so the numbers are the numbers of the screens. Nothing is ever written.
 */
import type { Party, UserRole } from '../types';
import type { ExchangeRate } from './exchangeRates';
import type { LaneQuery, RateRow, ExpiringRates } from './rateDesk';
import { ASK_TOOLS, checkAskArgs, type AskTool } from '../../supabase/functions/_shared/askTools';
import { buildActiveFleetContainers, ddAccruedText, ddClockLabel, ddGroupOf, fleetRowDnD } from './containerFleet';
import { companyRateFor } from './companyFx';
import { buildStatement, fyIsoRange, looseNameKey, normPartyName, type OpeningEntry } from './customerStatement';
import { buildCutoffBoard, isCutoffJob, jobsDueWithin, type CutoffState } from './cutoffBoard';
import { documentMatcher, jobsWithDifferencesSailing, type DocMatchState } from './docMatch';
import { dsrFactsReader, istDayOf, jobHbls, trackingContext, type DsrState } from './dsrFacts';
import { buildEmptyStock, emptyStockTotals } from './emptyStock';
import { computeJobPnl } from './jobPnl';
import { computeKpiRows, jobCustomer } from './kpiReport';
import { makeRateFor } from './moneyFacts';
import { csnDueHbls, dosToRelease, jobsToInvoice } from './myTasks';
import { getAllPorts } from './portList';
import { portFromWords } from './readBasics';
import { laneResults, RATE_NOT_SET } from './rateDesk';
import { isImportJob } from './importRoute';
import { jobSailingKey } from './sailingKey';
import { buildJobTracking, type JobTrackingView } from './trackingMilestones';
import { boxesWithoutAcceptedVgm } from './vgmChecks';
import { can, canAccessModule, canViewFinancialMetrics, isCustomerLogin } from '../utils/rbac';
import { formatDateStandard, getSystemDateISO, parseStandardDate } from '../utils/systemClock';

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();
const DASH = '—';
export const MAX_ROWS = 50;
export const inr = (n: number) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const usd = (n: number) => `USD ${(Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const dmy = (v: unknown): string => { const t = s(v); if (!t) return DASH; const d = parseStandardDate(t); return isNaN(d.getTime()) ? DASH : formatDateStandard(d); };
const isoDay = (v: unknown): string => { const t = s(v); if (!t) return ''; const d = parseStandardDate(t); return isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const has = (hay: unknown, needle: string) => s(hay).toLowerCase().includes(needle.toLowerCase());

export interface AskLink { label: string; view: string; param?: string }
export interface AskRow { cells: string[]; link?: AskLink }
export interface AskResult { ok: boolean; title: string; columns: string[]; rows: AskRow[]; total: number; note: string; error?: string }
export interface AskState extends DsrState {
  user: { role?: UserRole | string | null; name?: string } | null;
  parties: Party[]; vendorBills: any[]; salesQuotations: any[]; agentTransactions: any[]; openingBalances: OpeningEntry[];
  exchangeRates: ExchangeRate[]; customPorts?: any[]; cutoff: CutoffState; docMatch: DocMatchState;
  /** the rate library (rateRowsService); the browser's own service, so the database rules apply */
  searchRates: (q: LaneQuery) => Promise<{ ok: true; data: RateRow[] } | { ok: false; error: string }>;
  expiringRates: (days: number) => Promise<{ ok: true; data: ExpiringRates[] } | { ok: false; error: string }>;
}
type Args = Record<string, any>;
const say = (title: string, columns: string[], rows: AskRow[], note = '', total = rows.length): AskResult => ({ ok: true, title, columns, rows: rows.slice(0, MAX_ROWS), total, note: total > MAX_ROWS ? `${note ? `${note} ` : ''}Showing the first ${MAX_ROWS} of ${total}.` : note });
const no = (title: string, error: string): AskResult => ({ ok: false, title, columns: [], rows: [], total: 0, note: '', error });
const jobLink = (j: Rec): AskLink => ({ label: s(j.jobNumber) || s(j.id), view: 'shipments', param: s(j.id) });
const live = (r: Rec) => Boolean(r) && !r.deleted_at && !r.deletedAt;
const vesselOf = (j: Rec) => [s(j.vesselName), s(j.voyageNumber)].filter(Boolean).join(' ') || DASH;
const trackingReader = (st: AskState, now: Date): ((j: Rec) => JobTrackingView) => { const ctx = trackingContext(st, now); return j => buildJobTracking(j, ctx); };
const fleetOf = (st: AskState, now: Date) => buildActiveFleetContainers((st.shipments || []).filter(x => s(x.status).toLowerCase() !== 'cancelled'), (st.managedContainers || []) as any, st.ddTariffs as any, st.mbls || [], st.hbls || [], st.sailings || [], { today: istDayOf(now) });
const jobById = (st: AskState) => new Map((st.shipments || []).map(j => [s(j.id), j as Rec]));

const TOOLS: Record<string, (a: Args, st: AskState, now: Date) => AskResult | Promise<AskResult>> = {
  find_jobs(a, st, now) {
    const t = trackingReader(st, now); const partyNames = new Map(st.parties.map(p => [s(p.id), p.name]));
    const portHit = a.port ? portFromWords(a.port, getAllPorts(st.customPorts as any)) : null;
    const rows = (st.shipments || []).filter(live).flatMap(j => {
      if (a.customer && ![j.shipperName, j.consigneeName, j.notifyPartyName, j.billToPartyName, ...[j.shipperId, j.consigneeId, j.notifyPartyId, j.billToPartyId].map(x => partyNames.get(s(x)))].some(n => has(n, a.customer))) return [];
      if (a.vessel && !has(vesselOf(j), a.vessel)) return [];
      if (a.port && ![j.polCode, j.podCode, j.fpodCode].some(c => portHit && s(c).toUpperCase() === portHit.code) && ![j.polName, j.podName, j.fpodName].some(n => has(n, a.port))) return [];
      const day = isoDay(isImportJob(j) ? j.eta : j.etd);
      if ((a.from || a.to) && (!day || (a.from && day < a.from) || (a.to && day > a.to))) return [];
      const track = t(j); if (a.status && !has(track.statusLabel, a.status) && !has(track.status, a.status.replace(/\s+/g, '_'))) return [];
      return [{ day, row: { cells: [jobLink(j).label, jobCustomer(j), track.statusLabel, s(j.polName) || DASH, s(j.podName) || DASH, vesselOf(j), dmy(j.etd), dmy(j.eta), String((j.containers || []).length)], link: jobLink(j) } }];
    }).sort((x, y) => (y.day || '').localeCompare(x.day || ''));
    return say('Jobs', ['Job', 'Customer', 'Status', 'POL', 'POD', 'Vessel', 'ETD', 'ETA', 'Boxes'], rows.map(r => r.row), plural(rows.length, 'job'));
  },
  job_summary(a, st, now) {
    const q = s(a.job).replace(/\s+/g, '').toUpperCase(); const eq = (v: unknown) => s(v).replace(/\s+/g, '').toUpperCase() === q;
    const byHbl = new Set((st.hbls || []).filter(h => live(h) && (eq(h.hblNumber) || eq(h.mblNumber))).map(h => s(h.shipmentId)));
    const found = (st.shipments || []).filter(j => live(j) && (eq(j.id) || eq(j.jobNumber) || eq(j.referenceNo) || eq(j.bookingNo) || eq(j.hblNo) || eq(j.mblNo) || byHbl.has(s(j.id)) || (j.containers || []).some((c: Rec) => eq(c.containerNumber))));
    if (!found.length) return say(`Job ${a.job}`, [], [], 'No job has that number.');
    const t = trackingReader(st, now); const facts = dsrFactsReader(st, now);
    const rows = found.slice(0, 5).flatMap(j => {
      const track = t(j); const f = facts(j, track); const link = jobLink(j); const boxes = (j.containers || []).map((c: Rec) => s(c.containerNumber)).filter(Boolean);
      return ([['Status', track.statusLabel], ['Customer', jobCustomer(j)], ['Route', `${s(j.polName) || DASH} to ${s(j.podName) || DASH}`], ['Vessel', vesselOf(j)], ['ETD / ETA', `${dmy(j.etd)} / ${dmy(j.eta)}`],
        ['HBL / MBL', `${jobHbls(j, st.hbls).map(h => s(h.hblNumber)).join(', ') || s(j.hblNo) || DASH} / ${s(j.mblNo) || DASH}`], ['Boxes', `${(j.containers || []).length}${boxes.length ? `: ${boxes.join(', ')}` : ''}`],
        ['Pending', f.pending.map(p => p.text).join('; ') || 'Nothing'], ['Free time', f.freeText || DASH], ['D&D so far', f.accruedINR > 0 ? inr(f.accruedINR) : 'None']] as string[][]).map(([k, v]) => ({ cells: [link.label, k, v], link }));
    });
    return say(`Job ${jobLink(found[0]).label}`, ['Job', 'What', 'Value'], rows, found.length > 5 ? `${found.length} jobs match; the first 5 are shown.` : '');
  },
  boxes_free_time(a, st, now) {
    const days = a.days ?? 7; const jobs = jobById(st);
    const hits = fleetOf(st, now).flatMap(row => {
      const dd = fleetRowDnD(row, st.shipments, st.ddTariffs as any, { sailings: st.sailings, today: istDayOf(now) }); const g = ddGroupOf(dd);
      if (g === 'Closed' || g === 'Not started' || g === 'No rate') return [];
      const left = dd.chargeableDays > 0 ? -dd.chargeableDays : dd.daysLeft; if (left > days) return [];
      const j = jobs.get(s(row.shipmentId)) || { id: row.shipmentId };
      return [{ left, row: { cells: [s(row.containerNumber) || DASH, jobLink(j).label, s((row as Rec).direction).toUpperCase() === 'IMPORT' ? s(row.consigneeName) || DASH : s(row.shipperName) || DASH, ddClockLabel(dd, (row as Rec).direction), left < 0 ? `over by ${plural(-left, 'day')}` : left === 0 ? 'free time over' : `${plural(left, 'day')} left`, ddAccruedText(dd) || DASH], link: jobLink(j) } }];
    }).sort((x, y) => x.left - y.left);
    const over = hits.filter(h => h.left <= 0).length;
    return say(`Boxes whose free time ends in ${plural(days, 'day')}`, ['Box', 'Job', 'Customer', 'Clock', 'Free time', 'D&D so far'], hits.map(h => h.row), `${plural(hits.length - over, 'box', 'boxes')} with free time ending in the next ${plural(days, 'day')}, ${over} already over. Boxes with no D&D rate set are not in this list.`);
  },
  boxes_idle(a, st, now) {
    const days = a.days ?? 14; const rows = buildEmptyStock(fleetOf(st, now) as any[], istDayOf(now)).filter(r => (r.daysIdle ?? 0) > days).sort((x, y) => (y.daysIdle ?? 0) - (x.daysIdle ?? 0));
    return say(`Empty boxes idle over ${plural(days, 'day')}`, ['Box', 'Size', 'Depot', 'Idle since', 'Days', 'Last job'], rows.map(r => ({ cells: [r.containerNumber, r.sizeType, r.depot, dmy(r.sinceIso), String(r.daysIdle ?? DASH), r.lastJob || DASH], link: { label: r.containerNumber, view: 'container_control' } })), plural(rows.length, 'box', 'boxes'));
  },
  cutoffs_due(a, st, now) {
    const hours = a.hours ?? 24; const due = jobsDueWithin(buildCutoffBoard(st.cutoff, now), now, hours).sort((x, y) => (x.items[0].cutoffAt || 0) - (y.items[0].cutoffAt || 0));
    const jobs = jobById(st);
    return say(`Cut-offs in the next ${plural(hours, 'hour')}`, ['Job', 'Shipper', 'Vessel', 'Still missing', 'Cut-off'], due.flatMap(({ vessel, job, items }) => items.map(i => ({ cells: [jobLink(jobs.get(job.jobId) || { id: job.jobId }).label, job.shipperName || DASH, `${vessel.vesselName} ${vessel.voyageNo}`.trim(), i.detail || i.label, `${i.cutoffText} (${i.leftText})`], link: jobLink(jobs.get(job.jobId) || { id: job.jobId }) }))), `${plural(due.length, 'job')} with something missing.`);
  },
  document_differences(a, st, now) {
    const days = a.days ?? 7; const match = documentMatcher(st.docMatch, now); const jobs = jobById(st); const list = jobsWithDifferencesSailing(st.docMatch, match, now, days).sort((x, y) => isoDay(x.etd).localeCompare(isoDay(y.etd)));
    return say(`Jobs with document differences sailing in ${plural(days, 'day')}`, ['Job', 'Customer', 'ETD', 'Differences', 'First one'], list.map(x => { const j = jobs.get(x.jobId) || { id: x.jobId }; return { cells: [jobLink(j).label, jobCustomer(j as any), dmy(x.etd), String(x.differs), match(x.jobId)?.firstProblem || DASH], link: jobLink(j) }; }), plural(list.length, 'job'));
  },
  money_owed(a, st, now) {
    const today = istDayOf(now); const range = fyIsoRange(today); const all = owedByParty(st, today, range); const owed = all.slice(0, a.top ?? 10);
    return say('Who owes the most', ['Customer', 'Outstanding', '0-30 days', '31-60', '61-90', 'Over 90'], owed.map(o => ({ cells: [o.name, inr(o.ageing.total), inr(o.ageing.b0_30), inr(o.ageing.b31_60), inr(o.ageing.b61_90), inr(o.ageing.b90)], link: o.partyId && canAccessModule(st.user?.role || '', 'crm') ? { label: o.name, view: 'crm', param: o.partyId } : { label: o.name, view: 'invoicing', param: 'filter:pending' } })),
      `Total outstanding from ${plural(all.length, 'customer')}: ${inr(all.reduce((n, o) => n + o.ageing.total, 0))}. Ageing is counted from the due date.`);
  },
  party_statement(a, st, now) {
    const today = istDayOf(now); const range = fyIsoRange(today);
    const names = [...new Map([...st.parties.filter(p => !p.deleted_at).map(p => ({ id: p.id, name: p.name })), ...looseBillTos(st)].map(p => [`${p.id}|${normPartyName(p.name)}`, p])).values()];
    const key = looseNameKey(a.party); const hits = names.filter(p => has(p.name, a.party) || (key && looseNameKey(p.name).includes(key))); const exact = hits.filter(p => normPartyName(p.name) === normPartyName(a.party) || looseNameKey(p.name) === key);
    const pick = exact.length === 1 ? exact : hits;
    if (pick.length !== 1) return say(`Statement of ${a.party}`, pick.length ? ['Customer'] : [], pick.map(p => ({ cells: [p.name] })), pick.length ? 'More than one customer matches: ask with the full name.' : 'No customer has that name.');
    const p = pick[0]; const stmt = buildStatement(st.invoices as any[] || [], p, range, today, st.openingBalances); const link = p.id && canAccessModule(st.user?.role || '', 'crm') ? { label: p.name, view: 'crm', param: p.id } : undefined;
    const inv = (ref: string) => (st.invoices || []).find((i: Rec) => i.invoiceNumber === ref) as Rec | undefined;
    const rows: AskRow[] = stmt.rows.slice(-MAX_ROWS).map(r => { const i = inv(r.ref); return { cells: [r.date, r.kind, r.ref, r.debit ? inr(r.debit) : '', r.credit ? inr(r.credit) : '', inr(r.balance)], link: i ? { label: r.ref, view: 'invoicing', param: s(i.id) || r.ref } : link }; });
    return { ...say(`Statement of ${p.name}`, ['Date', 'What', 'Number', 'Debit', 'Credit', 'Balance'], rows, `This financial year. Opening ${inr(stmt.opening)}, closing ${inr(stmt.closing)}. Outstanding today ${inr(stmt.ageing.total)}: ${stmt.openInvoices.length ? stmt.openInvoices.slice(0, 5).map(o => `${o.invoiceNumber} ${inr(o.balance)}${o.daysPastDue > 0 ? ` (${o.daysPastDue} days late)` : ''}`).join(', ') : 'nothing open'}.`), total: stmt.rows.length };
  },
  invoices_to_raise(_a, st, now) {
    const list = jobsToInvoice(st.shipments || [], (st.invoices || []) as any[]); const t = trackingReader(st, now);
    return say('Invoices to raise', ['Job', 'Customer', 'Status', 'Vessel', 'ETD'], list.map(j => ({ cells: [jobLink(j).label, jobCustomer(j), t(j).statusLabel, vesselOf(j), dmy((j as Rec).atd || j.etd)], link: jobLink(j) })), `${plural(list.length, 'job')} sailed with no invoice.`);
  },
  profit(a, st) {
    const rateFor = makeRateFor(st.invoices as any[] || [], st.exchangeRates); const top = a.top ?? 10; const opts = { agentTx: st.agentTransactions };
    const span = a.from || a.to ? ` (jobs created ${a.from ? `from ${dmy(a.from)}` : ''}${a.to ? ` to ${dmy(a.to)}` : ''})`.replace('( ', '(') : '';
    if (a.by === 'customer' || a.by === 'month') {
      const all = computeKpiRows(st.shipments || [], (st.invoices || []) as any[], [], st.vendorBills || [], { groupBy: a.by, from: a.from, to: a.to, rateFor, agentTx: st.agentTransactions });
      const rows = a.by === 'month' ? all.slice(-top) : [...all].sort((x, y) => y.grossMarginINR - x.grossMarginINR).slice(0, top);
      return say(`Profit by ${a.by}${span}`, [a.by === 'month' ? 'Month' : 'Customer', 'Jobs', 'TEU', 'Revenue', 'Gross margin'], rows.map(r => ({ cells: [r.label, String(r.jobs), String(r.teu), inr(r.revenueINR), inr(r.grossMarginINR)], link: { label: 'Reports', view: 'reports' } })), 'The same figures as Reports > KPIs. The margin includes estimated costs where the vendor bill is not in yet.');
    }
    const jobs = (st.shipments || []).filter(j => { if (!live(j) || j.status === 'cancelled') return false; const d = isoDay(j.createdDate || j.bookingDate); return (!a.from || (d && d >= a.from)) && (!a.to || (d && d <= a.to)); });
    const lines = jobs.map(j => ({ j, p: computeJobPnl(j, (st.invoices || []) as any[], st.vendorBills || [], rateFor, opts) }));
    const pct = (m: number, r: number) => (r > 0 ? `${Math.round((m / r) * 1000) / 10}%` : DASH); const basis = (x: string) => (x === 'Actual' ? 'Actual' : x === 'Mixed' ? 'Partly estimate' : 'Estimate');
    if (a.by === 'vessel') {
      const by = new Map<string, { name: string; jobs: Rec[]; rev: number; cost: number; margin: number; actual: number; estimate: number; missing: boolean }>();
      for (const { j, p } of lines) { const k = jobSailingKey(j) || 'none'; const e = by.get(k) || { name: vesselOf(j), jobs: [], rev: 0, cost: 0, margin: 0, actual: 0, estimate: 0, missing: false }; e.jobs.push(j); e.rev += p.totalRevenueINR; e.cost += p.effectiveCostINR; e.margin += p.marginINR; if (p.costSourceSummary === 'Actual') e.actual++; else if (p.costSourceSummary === 'Estimate') e.estimate++; e.missing ||= p.rateMissing; by.set(k, e); }
      const rows = [...by.values()].sort((x, y) => y.margin - x.margin);
      return say(`Profit by vessel${span}`, ['Vessel', 'Jobs', 'Revenue', 'Cost', 'Margin', 'Margin %', 'Costs are'], rows.slice(0, top).map(r => ({ cells: r.missing ? [r.name, String(r.jobs.length), RATE_NOT_SET, RATE_NOT_SET, RATE_NOT_SET, DASH, DASH] : [r.name, String(r.jobs.length), inr(r.rev), inr(r.cost), inr(r.margin), pct(r.margin, r.rev), basis(r.actual === r.jobs.length ? 'Actual' : r.estimate === r.jobs.length ? 'Estimate' : 'Mixed')], link: { label: r.name, view: 'shipments', param: `filter:ids:${r.jobs.map(j => s(j.id)).join(',')}` } })), `${plural(rows.length, 'vessel')} in all.`);
    }
    lines.sort((x, y) => y.p.marginINR - x.p.marginINR);
    return say(`Profit by job${span}`, ['Job', 'Customer', 'Revenue', 'Cost', 'Margin', 'Margin %', 'Costs are'], lines.slice(0, top).map(({ j, p }) => ({ cells: p.rateMissing ? [jobLink(j).label, jobCustomer(j), RATE_NOT_SET, RATE_NOT_SET, RATE_NOT_SET, DASH, DASH] : [jobLink(j).label, jobCustomer(j), inr(p.totalRevenueINR), inr(p.effectiveCostINR), inr(p.marginINR), `${Math.round(p.marginPercent * 10) / 10}%`, basis(p.costSourceSummary)], link: jobLink(j) })), `${plural(lines.length, 'job')} in all.`);
  },
  quotes_pipeline(a, st) {
    const money = canViewFinancialMetrics(st.user?.role || ''); const ports = getAllPorts(st.customPorts as any);
    const at = (code: unknown, name: unknown, want: string) => { const p = portFromWords(want, ports); return (p && s(code).toUpperCase() === p.code) || has(name, want); };
    const list = (st.salesQuotations || []).filter(q => live(q) && (!a.stage || q.stage === a.stage) && (!a.sales_person || has(q.salesPerson, a.sales_person)) && (!a.pol || at(q.polCode, q.pol, a.pol)) && (!a.pod || at(q.podCode, q.pod, a.pod))).sort((x, y) => isoDay(y.issueDate).localeCompare(isoDay(x.issueDate)));
    const by = new Map<string, number>(); for (const q of list) by.set(q.stage, (by.get(q.stage) || 0) + 1);
    return say('Quotations', ['Quote', 'Customer', 'Lane', 'Boxes', 'Offered per box', 'Stage', 'Sales person', 'Valid till', ...(money ? ['Margin'] : [])], list.map(q => ({ cells: [q.quoteNumber, q.customerName || DASH, `${q.pol || DASH} to ${q.pod || DASH}`, `${q.containerCount || 0} x ${q.containerType || DASH}`, Number(q.offeredRateUSD) > 0 ? usd(q.offeredRateUSD) : DASH, q.stage, q.salesPerson || DASH, dmy(q.validTill), ...(money ? [inr(q.marginINR)] : [])], link: { label: q.quoteNumber, view: 'quotation_pipeline', param: s(q.id) } })), [...by].map(([k, n]) => `${n} ${k}`).join(', ') || 'No quotation matches.');
  },
  async rates_for_lane(a, st, now) {
    const ports = getAllPorts(st.customPorts as any); const pol = portFromWords(a.pol, ports); const pod = portFromWords(a.pod, ports); const equipment = a.equipment || "40'HC";
    if (!pol || !pod) return no('Rates', `"${!pol ? a.pol : a.pod}" is not in the port list.`);
    const q: LaneQuery = { polCode: pol.code, podCode: pod.code, equipment, onDate: getSystemDateISO(now) }; const res = await st.searchRates(q);
    if (!res.ok) return no('Rates', res.error);
    const money = canViewFinancialMetrics(st.user?.role || ''); const rows = laneResults(res.data, q, c => companyRateFor(c, st.invoices as any[], st.exchangeRates, q.onDate).rate); const link: AskLink = { label: 'Quotations > Rates', view: 'quotation_pipeline', param: 'tab:rates' };
    return say(`Rates ${pol.name} to ${pod.name}, ${equipment}`, ['Shipping line', ...(money ? ['All-in', 'In rupees'] : []), 'Transit', 'Free days at POD', 'Valid till'], rows.map(r => ({ cells: [r.carrierName, ...(money ? [r.allInUsd === null ? RATE_NOT_SET : usd(r.allInUsd), r.allInInr === null ? RATE_NOT_SET : inr(r.allInInr)] : []), r.transitDays ? plural(r.transitDays, 'day') : DASH, r.freeDaysPod === null || r.freeDaysPod === undefined ? DASH : String(r.freeDaysPod), dmy(r.validTo)], link })), rows.length ? `${plural(rows.length, 'rate')} valid today, cheapest first.${money ? '' : ' Your role does not see the line prices.'}` : 'No rate for this lane is valid today.');
  },
  async rates_expiring(a, st) {
    const days = a.days ?? 7; const res = await st.expiringRates(days); if (!res.ok) return no('Rates ending soon', res.error);
    return say(`Rates ending in ${plural(days, 'day')}`, ['Shipping line', 'Rates', 'First ends'], res.data.map(r => ({ cells: [r.carrierName, String(r.count), dmy(r.firstValidTo)], link: { label: 'Quotations > Rates', view: 'quotation_pipeline', param: 'tab:rates' } })), plural(res.data.reduce((n, r) => n + r.count, 0), 'rate'));
  },
  csn_due(_a, st, now) {
    const list = csnDueHbls(st.shipments || [], (st.hbls || []) as any[], now).sort((x, y) => x.badge.hoursLeft - y.badge.hoursLeft);
    return say('CSN filings due', ['HBL', 'Job', 'Consignee', 'ETA', 'CSN'], list.map(({ hbl, job, badge }) => ({ cells: [hbl.hblNumber, job ? jobLink(job).label : DASH, job?.consigneeName || DASH, dmy(job?.eta), badge.text], link: { label: hbl.hblNumber, view: 'hbl', param: s(hbl.id) || hbl.hblNumber } })), plural(list.length, 'HBL'));
  },
  vgm_missing(_a, st) {
    const list = (st.shipments || []).filter(j => isCutoffJob(j)).map(j => ({ j, boxes: boxesWithoutAcceptedVgm(j, st.vgmDeclarations || []) })).filter(x => x.boxes.length).sort((x, y) => (isoDay(x.j.etd) || '9').localeCompare(isoDay(y.j.etd) || '9'));
    return say('Boxes without an accepted VGM', ['Job', 'Shipper', 'Vessel', 'ETD', 'Boxes'], list.map(({ j, boxes }) => ({ cells: [jobLink(j).label, j.shipperName || DASH, vesselOf(j), dmy(j.etd), boxes.join(', ')], link: jobLink(j) })), `${plural(list.reduce((n, x) => n + x.boxes.length, 0), 'box', 'boxes')} on ${plural(list.length, 'job')}.`);
  },
  dos_to_release(_a, st) {
    const list = dosToRelease((st.deliveryOrders || []) as any[]).filter(live);
    return say('Delivery orders to release', ['Delivery order', 'Consignee', 'B/L', 'Status', 'Charges'], list.map(d => ({ cells: [d.doNumber, d.consigneeName || DASH, d.blNumber || DASH, d.status, (d as Rec).paymentCleared ? 'Cleared' : 'Not cleared'], link: { label: d.doNumber, view: 'delivery_orders', param: s(d.id) || d.doNumber } })), plural(list.length, 'delivery order'));
  },
  empty_stock(a, st, now) {
    const want = s(a.size).replace(/[^0-9A-Za-z]/g, '').toUpperCase();
    const rows = buildEmptyStock(fleetOf(st, now) as any[], istDayOf(now)).filter(r => (!a.depot || has(r.depot, a.depot)) && (!want || r.sizeType.replace(/[^0-9A-Za-z]/g, '').toUpperCase().includes(want))); const t = emptyStockTotals(rows);
    return say('Empty boxes in stock', ['Box', 'Size', 'Depot', 'Condition', 'Days idle'], rows.map(r => ({ cells: [r.containerNumber, r.sizeType, r.depot, r.condition, r.daysIdle === null ? DASH : String(r.daysIdle)], link: { label: r.containerNumber, view: 'container_control' } })), `${plural(rows.length, 'empty box', 'empty boxes')}${rows.length ? `. By size: ${t.bySize.map(x => `${x.count} x ${x.key}`).join(', ')}. By depot: ${t.byDepot.map(x => `${x.key} ${x.count}`).join(', ')}` : ''}.`);
  },
};

/** Bill-to names on invoices and opening balances that are not in Party Master. */
function looseBillTos(st: AskState): Array<{ id: string; name: string }> {
  const ids = new Set(st.parties.map(p => s(p.id))); const names = new Set(st.parties.filter(p => !p.deleted_at).map(p => normPartyName(p.name))); const out = new Map<string, { id: string; name: string }>();
  for (const i of (st.invoices || []) as Rec[]) { const id = s(i.billToPartyId); const n = normPartyName(i.billToPartyName); if (!n || (id ? ids.has(id) : names.has(n))) continue; out.set(id || n, { id, name: s(i.billToPartyName) }); }
  for (const o of st.openingBalances || []) { const n = normPartyName(o.partyName); if (n && !names.has(n) && !out.has(n)) out.set(n, { id: '', name: s(o.partyName) }); }
  return [...out.values()];
}
/** Every customer with money open today: the ageing of its own statement (Party statement), most first. */
export function owedByParty(st: Pick<AskState, 'parties' | 'invoices' | 'openingBalances'>, today: Date, range = fyIsoRange(today)) {
  const all = (st.invoices || []) as Rec[]; const byId = new Map<string, Rec[]>(); const byName = new Map<string, Rec[]>();
  for (const i of all) { const id = s(i.billToPartyId); const m = id ? byId : byName; const k = id || normPartyName(i.billToPartyName); m.set(k, [...(m.get(k) || []), i]); }
  const opening = new Map<string, OpeningEntry[]>(); for (const o of st.openingBalances || []) { const k = normPartyName(o.partyName); opening.set(k, [...(opening.get(k) || []), o]); }
  const people = [...st.parties.filter(p => !p.deleted_at && !(p as Rec).isSelf).map(p => ({ id: s(p.id), name: p.name })), ...looseBillTos(st as AskState)];
  return people.flatMap(p => {
    const n = normPartyName(p.name); const mine = [...(p.id ? byId.get(p.id) || [] : []), ...(byName.get(n) || [])]; const open = opening.get(n);
    if (!mine.length && !open) return [];
    const ageing = buildStatement(mine, p, range, today, open).ageing;
    return ageing.total > 0 ? [{ partyId: st.parties.some(x => s(x.id) === p.id) ? p.id : '', name: p.name, ageing }] : [];
  }).sort((x, y) => y.ageing.total - x.ageing.total);
}

export interface AskChip { label: string; tool: string; args: Record<string, string | number> }
/** The buttons that answer without AI. */
export const ASK_CHIPS: AskChip[] = [
  { label: 'Boxes whose free time ends this week', tool: 'boxes_free_time', args: { days: 7 } },
  { label: 'Cut-offs in the next 24 hours', tool: 'cutoffs_due', args: { hours: 24 } },
  { label: 'Who owes us the most', tool: 'money_owed', args: { top: 10 } },
  { label: 'Jobs with document differences', tool: 'document_differences', args: { days: 7 } },
  { label: 'Rates expiring this week', tool: 'rates_expiring', args: { days: 7 } },
  { label: 'Invoices to raise', tool: 'invoices_to_raise', args: {} },
];
/** May this person use this question: its screen, and the money right where it shows money. A Customer login: none. */
export const mayAsk = (user: AskState['user'], tool: AskTool): boolean => Boolean(user) && !isCustomerLogin(user as any) && canAccessModule(user!.role || '', tool.module) && (!tool.finance || can(user as any, 'finance.view'));
export const chipsFor = (user: AskState['user']): AskChip[] => ASK_CHIPS.filter(c => { const t = ASK_TOOLS.find(x => x.name === c.tool); return Boolean(t) && mayAsk(user, t!); });

/** Run one question. Wrong arguments, an unknown name or a screen this person can't open give a plain error, never data. */
export async function runAskTool(name: string, args: unknown, st: AskState, now: Date): Promise<AskResult> {
  const tool = ASK_TOOLS.find(t => t.name === name); const run = TOOLS[name];
  if (!tool || !run) return no(name, 'unknown question');
  if (!mayAsk(st.user, tool)) return no(tool.name, 'Your role cannot open this part of the app.');
  const checked = checkAskArgs(tool, args); if (!checked.ok) return no(tool.name, checked.error);
  try {
    const r = await run(checked.args, st, now);
    return { ...r, rows: r.rows.map(x => (x.link && !canAccessModule(st.user?.role || '', x.link.view) ? { cells: x.cells } : x)) };
  } catch (e) { console.warn('Ask: a question failed', name, (e as Error)?.message); return no(tool.name, 'This could not be worked out.'); }
}
/** What goes back to the model: the small table, nothing else. */
export const resultForModel = (r: AskResult): Record<string, unknown> => (r.ok ? { title: r.title, columns: r.columns, rows: r.rows.map(x => x.cells.map(c => c.slice(0, 200))), total_rows: r.total, note: r.note } : { error: r.error });
