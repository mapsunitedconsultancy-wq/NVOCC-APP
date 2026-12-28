/**
 * Fix 14 N6: "Today", the first thing staff see. It only asks the functions behind the other screens and works nothing
 * out itself, so a number here is always the number on the page it opens. All days are India days.
 */
import type { CutoffVessel } from './cutoffBoard';
import { jobsDueTodayTomorrow } from './cutoffBoard';
import type { FreeTimeRow } from './freeTime';
import { nearFreeTimeEnd } from './freeTime';
import { docCompleteness } from './dashboardView';
import { getInvoiceDaysOverdue, summarizeReceivables } from './invoiceOverdue';
import { getActiveShipments } from './jobPnl';
import { daysBetween, istDayOf } from './time';
import { isQuoteExpired } from '../utils/quotationHelpers';
import { can, canAccessModule, isCustomerLogin } from '../utils/rbac';
import { formatDateStandard, getSystemDateISO, parseStandardDate } from '../utils/systemClock';

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();
const live = (r: Rec) => Boolean(r) && !r.deleted_at && !r.deletedAt;
const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** How many lines a card shows before "See all". */
export const TODAY_LINES = 5;
/** "This week" = today and the next six days. */
export const WEEK_DAYS = 7;

export type TodayKey = 'cutoffs' | 'sailing' | 'documents' | 'overdue' | 'free_time' | 'quotes';
/** view '' = nothing to open (a vessel without jobs, for a login without the Sailing Hub) */
export interface TodayLine { key: string; main: string; detail: string; tag: string; tone: 'red' | 'amber' | 'plain'; view: string; param: string }
export interface TodayCard { key: TodayKey; title: string; count: number; note: string; lines: TodayLine[]; empty: string; all: { view: string; param?: string } }
export interface TodayState { shipments: Rec[]; hbls: Rec[]; invoices: Rec[]; openingBalances?: Rec[]; salesQuotations?: Rec[]; board: CutoffVessel[]; freeTime: FreeTimeRow[] }

/** The cards this login gets, from the pages it may open: documents need the BL page, so Sales sees sailings and quotes; Finance sees overdue bills and free time. */
export function todayCardsFor(user: { role?: string; email?: string }): TodayKey[] {
  if (!user?.role || isCustomerLogin(user as any)) return [];
  const has = (m: string) => canAccessModule(user.role, m); const money = can(user as any, 'finance.view');
  const out: TodayKey[] = [];
  if (has('sailing_hub') && has('shipments')) out.push('cutoffs');
  if (has('sailing_hub') || has('shipments')) out.push('sailing');
  if (has('shipments') && has('hbl')) out.push('documents');
  if (has('invoicing') && money) out.push('overdue');
  if (has('container_control')) out.push('free_time');
  if (has('quotation_pipeline')) out.push('quotes');
  return out;
}

/** Active jobs with a paper still missing, the nearest sailing or arrival first. The invoice has its own task line, so it is not counted here. */
export function jobsMissingDocuments(st: Pick<TodayState, 'shipments' | 'hbls' | 'invoices'>): Array<{ job: Rec; missing: string[]; date: string }> {
  const hblsOf = new Map<string, Rec[]>(); for (const h of st.hbls || []) { const k = s(h?.shipmentId); hblsOf.set(k, [...(hblsOf.get(k) || []), h]); }
  const at = (d: string) => { const t = d ? parseStandardDate(d).getTime() : NaN; return isNaN(t) ? Infinity : t; };
  return getActiveShipments((st.shipments || []) as any[]).map((j: Rec) => ({ job: j, date: s(j.jobType === 'Import' ? j.eta : j.etd), missing: docCompleteness(j, { hbls: hblsOf.get(s(j.id)) || [], invoices: [] }).missing.filter(m => m !== 'invoice') }))
    .filter(x => x.missing.length > 0).sort((a, b) => at(a.date) - at(b.date) || s(a.job.id).localeCompare(s(b.job.id)));
}

/** Vessels of the cut-off board whose ETD is today or in the next six days. */
export function sailingThisWeek(board: CutoffVessel[], now: Date): CutoffVessel[] {
  const today = istDayOf(now);
  return board.filter(v => { if (!v.etd || isNaN(parseStandardDate(v.etd).getTime())) return false; const d = daysBetween(today, parseStandardDate(v.etd)); return d >= 0 && d < WEEK_DAYS; })
    .sort((a, b) => parseStandardDate(a.etd).getTime() - parseStandardDate(b.etd).getTime() || a.vesselName.localeCompare(b.vesselName));
}

/** Open quotes whose validity ends today or in the next six days, the user's own first. */
export function quotesEndingSoon(quotes: Rec[] | undefined, now: Date, me = ''): Rec[] {
  const today = istDayOf(now); const iso = getSystemDateISO(now); const mine = (q: Rec) => Number(Boolean(me) && s(q.salesPerson).toLowerCase() === me.toLowerCase());
  return (quotes || []).filter(q => live(q) && !['Won', 'Lost', 'Expired'].includes(s(q.stage)) && !s(q.bookingCreatedId) && s(q.validTill) && !isQuoteExpired(s(q.validTill), iso) && daysBetween(today, parseStandardDate(s(q.validTill))) < WEEK_DAYS)
    .sort((a, b) => mine(b) - mine(a) || parseStandardDate(a.validTill).getTime() - parseStandardDate(b.validTill).getTime());
}

const dayWord = (d: number, date: string) => (d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : formatDateStandard(date));
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

export function buildToday(st: TodayState, user: { role?: string; email?: string; name?: string }, now: Date): TodayCard[] {
  const today = istDayOf(now);
  const make: Record<TodayKey, () => TodayCard> = {
    cutoffs: () => {
      const list = jobsDueTodayTomorrow(st.board, now);
      return { key: 'cutoffs', title: 'Cut-offs today and tomorrow', count: list.length, note: list.length ? `${plural(list.length, 'job')} still missing something` : '', empty: 'Nothing due today', all: { view: 'sailing_hub', param: 'tab:cutoffs:today' },
        lines: list.slice(0, TODAY_LINES).map(x => {
          const first = [...x.items].sort((a, b) => a.cutoffAt! - b.cutoffAt!)[0]!; const late = first.cutoffAt! <= now.getTime();
          return { key: x.job.jobId, main: x.job.jobNo, detail: `Missing: ${x.items.map(i => i.label).join(', ')} · ${x.vessel.vesselName || '—'} ${x.vessel.voyageNo}`.trim(), tag: late ? 'Cut-off passed' : `${first.leftText} left`, tone: late || x.job.colour === 'red' ? 'red' : 'amber', view: 'shipments', param: x.job.jobId };
        }) };
    },
    sailing: () => {
      const hub = canAccessModule(user.role, 'sailing_hub'); // Sales has no Sailing Hub: a vessel opens its jobs in the register
      const ids = (vs: CutoffVessel[]) => `filter:ids:${vs.flatMap(v => v.jobs.map(j => j.jobId)).join(',')}`;
      const list = sailingThisWeek(st.board, now); const jobs = list.reduce((n, v) => n + v.total, 0);
      return { key: 'sailing', title: 'Vessels sailing this week', count: list.length, note: list.length ? `${plural(jobs, 'job')} to load` : '', empty: 'No vessel sails in the next 7 days', all: hub ? { view: 'sailing_hub', param: 'tab:cutoffs' } : { view: jobs ? 'shipments' : '', param: ids(list) },
        lines: list.slice(0, TODAY_LINES).map(v => ({ key: v.key, main: `${v.vesselName || '—'} ${v.voyageNo}`.trim(), detail: `${v.polCode || '—'} → ${v.podCode || '—'} · ${plural(v.total, 'job')}${v.atRisk ? `, ${v.atRisk} not ready` : ''}`, tag: dayWord(daysBetween(today, parseStandardDate(v.etd)), v.etd), tone: v.red ? 'red' : v.amber ? 'amber' : 'plain', view: hub ? 'sailing_hub' : v.total ? 'shipments' : '', param: hub ? `tab:cutoffs:${v.key}` : ids([v]) })) };
    },
    documents: () => {
      const list = jobsMissingDocuments(st);
      return { key: 'documents', title: 'Documents missing', count: list.length, note: list.length ? `${plural(list.length, 'active job')}, nearest date first` : '', empty: 'Every active job has its documents', all: { view: 'shipments', param: `filter:ids:${list.map(x => x.job.id).join(',')}` },
        lines: list.slice(0, TODAY_LINES).map(x => ({ key: s(x.job.id), main: s(x.job.referenceNo) || s(x.job.id), detail: cap(x.missing.join(', ')), tag: x.date ? `${x.job.jobType === 'Import' ? 'ETA' : 'ETD'} ${formatDateStandard(x.date)}` : 'No date yet', tone: 'plain', view: 'shipments', param: s(x.job.id) })) };
    },
    overdue: () => {
      const r = summarizeReceivables(st.invoices as any[], today, st.openingBalances as any); const list = [...r.overdueInvoices].sort((a, b) => getInvoiceDaysOverdue(b, today) - getInvoiceDaysOverdue(a, today) || b.balanceDue - a.balanceDue) as Rec[];
      return { key: 'overdue', title: 'Invoices overdue', count: list.length, note: list.length ? `${rupees(r.overdueTotal)} overdue` : '', empty: 'No invoice is overdue', all: { view: 'invoicing', param: 'tab:outstanding' },
        lines: list.slice(0, TODAY_LINES).map(i => { const d = getInvoiceDaysOverdue(i as any, today); return { key: s(i.id), main: s(i.billToPartyName) || '—', detail: `${s(i.invoiceNumber) || '—'} · ${rupees(Number(i.balanceDue) || 0)}`, tag: `${plural(d, 'day')} late`, tone: d > 30 ? 'red' : 'amber', view: 'invoicing', param: s(i.id).startsWith('opening:') ? `tab:outstanding|${s(i.billToPartyName)}` : s(i.id) }; }) };
    },
    free_time: () => {
      const list = nearFreeTimeEnd(st.freeTime); const charge = list.reduce((n, r) => n + r.chargeINR, 0);
      return { key: 'free_time', title: 'Free time ending', count: list.length, note: list.length ? (charge ? `${rupees(charge)} charged so far` : `${plural(list.length, 'box').replace('boxs', 'boxes')} on the last free day`) : '', empty: 'No box is near the end of its free time', all: { view: 'container_control', param: 'tab:free_time' },
        lines: list.slice(0, TODAY_LINES).map(r => ({ key: r.id, main: r.box, detail: `${r.customer} · ${r.jobNo}`, tag: r.leftText, tone: r.group === 'Overdue' ? 'red' : 'amber', view: 'container_control', param: `open:${r.jobId}|${r.box}` })) };
    },
    quotes: () => {
      const list = quotesEndingSoon(st.salesQuotations, now, s(user.name));
      return { key: 'quotes', title: 'Quotes ending this week', count: list.length, note: list.length ? 'Follow up before they expire' : '', empty: 'No open quote ends in the next 7 days', all: { view: 'quotation_pipeline' },
        lines: list.slice(0, TODAY_LINES).map(q => ({ key: s(q.id), main: s(q.customerName) || '—', detail: `${s(q.quoteNumber) || '—'} · ${s(q.polCode) || s(q.pol) || '—'} → ${s(q.podCode) || s(q.pod) || '—'}`, tag: dayWord(daysBetween(today, parseStandardDate(s(q.validTill))), s(q.validTill)), tone: 'amber', view: 'quotation_pipeline', param: s(q.id) })) };
    },
  };
  return todayCardsFor(user).map(k => make[k]());
}
