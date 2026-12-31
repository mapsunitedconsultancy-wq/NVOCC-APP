/**
 * Fix 15b F4: one short morning message for the team, from what Today already shows (todayView.buildToday cards, which
 * are already the cards this login may see), the jobs arriving today or tomorrow, S1's late jobs and F2's money not
 * billed. A draft only: the screen opens the existing WhatsApp draft window; nothing sends by itself. Pure.
 */
import type { TodayCard } from './todayView';
import { ARRIVED_OR_LATER } from './myTasks';
import { daysBetween, istDayOf } from './time';
import { formatDateStandard, parseStandardDate } from '../utils/systemClock';

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();
const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const plural = (n: number, w: string, many = `${w}s`) => `${n} ${n === 1 ? w : many}`;
export const MORNING_MAX = 1000;
const FIRST = 3;

export interface Arrival { jobId: string; vessel: string; eta: string }

/** Import jobs whose ETA is today or tomorrow and which have not arrived (shown status, when given). */
export function arrivingSoon(shipments: Rec[], now: Date, statusOf?: (job: Rec) => string): Arrival[] {
  const today = istDayOf(now);
  return (shipments || []).filter(j => j && !j.deleted_at && !j.deletedAt && j.jobType === 'Import' && s(j.status) !== 'cancelled'
    && !ARRIVED_OR_LATER.includes((statusOf ? statusOf(j) : s(j.status)) as any) && s(j.eta)
    && (() => { const d = parseStandardDate(s(j.eta)); if (isNaN(d.getTime())) return false; const n = daysBetween(today, d); return n >= 0 && n <= 1; })())
    .sort((a, b) => parseStandardDate(s(a.eta)).getTime() - parseStandardDate(s(b.eta)).getTime() || s(a.id).localeCompare(s(b.id)))
    .map(j => ({ jobId: s(j.id), vessel: [s(j.vesselName), s(j.voyageNumber)].filter(Boolean).join(' '), eta: s(j.eta) }));
}

export interface MorningInput {
  company: string; now: Date; cards: TodayCard[]; arrivals: Arrival[]; lateJobs: string[];
  unbilled: { count: number; toBillINR: number } | null; withMoney: boolean;
}

const firstOf = (items: string[], total: number) => (items.length ? ` (${items.slice(0, FIRST).join(', ')}${total > FIRST ? ', …' : ''})` : '');

export function morningSummary(x: MorningInput): string {
  const day = istDayOf(x.now);
  const head = `Good morning${s(x.company) ? ` — ${s(x.company)}` : ''} · ${day.toLocaleDateString('en-IN', { weekday: 'short' })}, ${formatDateStandard(day)}`;
  const card = (k: TodayCard['key']) => x.cards.find(c => c.key === k && c.count > 0);
  const lines: string[] = [];
  const cut = card('cutoffs');
  if (cut) lines.push(`Cut-offs today/tomorrow: ${plural(cut.count, 'job')}${firstOf(cut.lines.map(l => `${l.main} ${l.tag}`.trim()), cut.count)}`);
  const sail = card('sailing');
  if (sail) lines.push(`Sailing this week: ${plural(sail.count, 'vessel')}${sail.note ? `, ${sail.note}` : ''}${firstOf(sail.lines.map(l => `${l.main} ${l.tag}`.trim()), sail.count)}`);
  if (x.arrivals.length) lines.push(`Arriving today/tomorrow: ${plural(x.arrivals.length, 'job')}${firstOf(x.arrivals.map(a => `${a.jobId}${a.vessel ? ` ${a.vessel}` : ''}`), x.arrivals.length)}`);
  const over = x.withMoney ? card('overdue') : undefined;
  if (over) lines.push(`Overdue invoices: ${over.count}${over.note ? ` · ${over.note}` : ''}`);
  const free = card('free_time');
  if (free) lines.push(`Free time ending: ${plural(free.count, 'box', 'boxes')}${firstOf(free.lines.map(l => l.main), free.count)}`);
  if (x.withMoney && x.unbilled && x.unbilled.count > 0) lines.push(`Money not billed: ${plural(x.unbilled.count, 'item')} · ${rupees(x.unbilled.toBillINR)} to bill`);
  if (x.lateJobs.length) lines.push(`Late jobs: ${x.lateJobs.length}${firstOf(x.lateJobs, x.lateJobs.length)}`);
  if (!lines.length) lines.push('Nothing due today: no cut-offs, sailings, arrivals or late jobs.');
  let text = [head, ...lines].join('\n');
  if (text.length > MORNING_MAX) text = `${text.slice(0, MORNING_MAX - 1).replace(/\s+\S*$/, '')}…`;
  return text;
}
