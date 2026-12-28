/**
 * Fix 14 N4: the free-time countdown. Every box whose free-time clock is running, the one that runs out first on top.
 * Nothing is worked out here: the days, the charge and the group are those of the box's own clock (computeDnD through
 * containerFleet.ts), the same result the fleet table, the job page and the D&D invoice use.
 */
import { jobNumberOf } from './jobNumber';
import type { ManagedContainer } from '../data/container-control/types';
import type { Shipment } from '../types';
import { containerPartyName, ddClockLabel, ddGroupOf, fleetRowDnD, type DdGroup, type FleetOptions } from './containerFleet';
import type { CompanyDdTariff, UnifiedDnDResult } from './ddTariffs';
import type { ChaseMessage } from './cutoffBoard';
import { mailtoLink, waMeLink } from './messagingAdapter';
import { fillTemplate, type WaTemplate } from './waTemplates';
import { looseNameKey } from './customerStatement';
import { formatDateStandard, parseStandardDate } from '../utils/systemClock';

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();
const DASH = '—';
export const money = (n: number, currency: string) => (currency === 'INR' ? `₹${Math.round(n).toLocaleString('en-IN')}` : `${currency} ${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export interface FreeTimeRow {
  id: string; box: string; size: string; jobId: string; jobNo: string; direction: 'Import' | 'Export';
  customer: string; customerId: string; line: string; stage: string; clock: string;
  freeDays: number; daysUsed: number;
  /** below 0 = days past free time; null when the line has no rate, so nothing can be counted down */
  daysLeft: number | null; leftText: string;
  /** DD-MMM-YYYY */
  startedOn: string; lastFreeDay: string;
  chargeINR: number; chargeText: string; nextRate: string;
  group: DdGroup;
  /** why there is no amount ('' when there is one) */
  problem: string;
}

/** "₹2,000 a day from 08-Dec-2026": the next charge band; in the last band the rate of today. */
export function nextRateText(dd: UnifiedDnDResult): string {
  if (!dd.hasRate || dd.usdRateMissing) return DASH;
  const paid = dd.slabs.filter(b => b.rateINRPerDay > 0); if (!paid.length) return DASH;
  const now = paid.find(b => dd.daysUsed >= b.fromDay && (b.toDay === null || dd.daysUsed <= b.toDay));
  const next = paid.find(b => b.fromDay > dd.daysUsed && b.rateINRPerDay !== now?.rateINRPerDay);
  if (!next) return `${money((now || paid[paid.length - 1]!).rateINRPerDay, 'INR')} a day now`;
  const start = parseStandardDate(dd.startDateFormatted); if (!start) return `${money(next.rateINRPerDay, 'INR')} a day`;
  return `${money(next.rateINRPerDay, 'INR')} a day from ${formatDateStandard(new Date(start.getFullYear(), start.getMonth(), start.getDate() + next.fromDay - 1))}`;
}

const leftText = (dd: UnifiedDnDResult) => (!dd.hasRate ? DASH : dd.daysRemaining > 1 ? `${plural(dd.daysRemaining, 'day')} left` : dd.daysRemaining === 1 ? 'Last free day today' : dd.daysRemaining === 0 ? 'Free time over' : `${plural(dd.chargeableDays, 'day')} over`);

/** The list, closest to running out first (the most overdue box on top); boxes without a rate last. */
export function buildFreeTime(fleet: ManagedContainer[], shipments: Shipment[], tariffs?: CompanyDdTariff[], opts: FleetOptions & { byRowId?: Map<string, UnifiedDnDResult> } = {}): FreeTimeRow[] {
  const jobs = new Map((shipments || []).map(j => [s(j.id), j as Rec]));
  const rows: FreeTimeRow[] = [];
  for (const c of fleet || []) {
    const job = jobs.get(s(c.shipmentId)); if ((c as Rec).deletedAt || job?.deletedAt || job?.deleted_at) continue;
    const dd = opts.byRowId?.get(c.id) || fleetRowDnD(c, shipments, tariffs, opts); const group = ddGroupOf(dd);
    if (group === 'Closed' || group === 'Not started') continue;
    const direction = String(c.direction).toUpperCase() === 'IMPORT' ? 'Import' as const : 'Export' as const; const imp = direction === 'Import';
    const usd = dd.tariffCurrency === 'USD' && dd.accruedInTariffCurrency > 0;
    rows.push({
      id: c.id, box: s(c.containerNumber) || 'Box number not typed yet', size: s(c.equipmentType) || DASH, jobId: s(c.shipmentId), jobNo: jobNumberOf(job) || s(c.shipmentId) || DASH, direction,
      customer: containerPartyName(c), customerId: s(imp ? job?.consigneeId : job?.shipperId), line: s(c.carrierName) || s(c.carrierScac) || DASH, stage: s(c.currentStage) || DASH, clock: ddClockLabel(dd, direction),
      freeDays: dd.freeDays, daysUsed: dd.daysUsed, daysLeft: dd.hasRate ? dd.daysRemaining : null, leftText: leftText(dd),
      startedOn: dd.startDateFormatted, lastFreeDay: dd.hasRate ? dd.expiryDateFormatted : DASH,
      chargeINR: dd.accruedChargesINR, chargeText: !dd.hasRate || (dd.usdRateMissing && dd.chargeableDays > 0) ? DASH : usd ? `${money(dd.accruedInTariffCurrency, 'USD')} (${money(dd.accruedChargesINR, 'INR')})` : money(dd.accruedChargesINR, 'INR'),
      nextRate: nextRateText(dd), group, problem: !dd.hasRate ? 'No D&D rate for this line' : dd.usdRateMissing && dd.chargeableDays > 0 ? dd.rateMissingMessage : '',
    });
  }
  return rows.sort((a, b) => Number(a.daysLeft === null) - Number(b.daysLeft === null) || (a.daysLeft ?? 0) - (b.daysLeft ?? 0) || b.chargeINR - a.chargeINR || a.box.localeCompare(b.box));
}

export interface FreeTimeFilter { group?: string; line?: string; customer?: string; direction?: string; search?: string }
export const filterFreeTime = (rows: FreeTimeRow[], f: FreeTimeFilter): FreeTimeRow[] => {
  const q = s(f.search).toLowerCase(); const qBox = q.replace(/[^a-z0-9]/g, '');
  return rows.filter(r => (!f.group || r.group === f.group) && (!f.line || r.line === f.line) && (!f.customer || r.customer === f.customer) && (!f.direction || r.direction === f.direction)
    && (!q || [r.jobNo, r.jobId, r.customer, r.line].some(v => v.toLowerCase().includes(q)) || (Boolean(qBox) && r.box.toLowerCase().replace(/[^a-z0-9]/g, '').includes(qBox))));
};
/** Free time ended, or it ends today: the boxes Today and the tab badge count. */
export const nearFreeTimeEnd = (rows: FreeTimeRow[]): FreeTimeRow[] => rows.filter(r => r.group === 'Overdue' || r.group === 'Critical');

// ─── the warning (one draft per customer; nothing is sent) ───────────────────────────────────────
export const FREE_TIME_TEMPLATE = 'free_time_warning';
export const customerKey = (r: Pick<FreeTimeRow, 'customer' | 'customerId'>) => r.customerId || `name:${looseNameKey(r.customer)}`;
/** One message per customer with ALL their running boxes, days left and charge so far. Boxes with no rate are left out: there is nothing sure to say. */
export function buildFreeTimeWarnings(rows: FreeTimeRow[], parties: Rec[], templates: WaTemplate[], company: string, only?: Set<string>): ChaseMessage[] {
  const by = new Map<string, FreeTimeRow[]>();
  for (const r of rows) { if (r.daysLeft === null || r.customer === DASH) continue; const k = customerKey(r); if (only && !only.has(k)) continue; by.set(k, [...(by.get(k) || []), r]); }
  const live = (parties || []).filter(p => p && !p.deleted_at && !p.deletedAt); const tpl = templates.find(t => t.id === FREE_TIME_TEMPLATE)?.text || '';
  return [...by].map(([key, list]) => {
    const p = live.find(x => s(x.id) && s(x.id) === list[0]!.customerId) || live.find(x => looseNameKey(x.name) === looseNameKey(list[0]!.customer));
    const items = list.map(r => `- ${r.box} (job ${r.jobNo}, ${r.line}): ${r.daysLeft! > 0 ? `${r.leftText.toLowerCase()}, free until ${r.lastFreeDay}` : `free time ended on ${r.lastFreeDay}${r.chargeINR > 0 ? `, charge so far ${r.chargeText}` : ''}`}`).join('\n');
    const phone = s(p?.whatsapp) || s(p?.whatsappNumber) || s(p?.phone); const email = s(p?.email); const contact = s(p?.primaryContactName); const name = s(p?.name) || list[0]!.customer;
    const text = fillTemplate(tpl, { contact: contact || name, party: name, items, company }).text; const subject = `Free time on ${plural(list.length, 'container')}: ${list.slice(0, 3).map(r => r.box).join(', ')}${list.length > 3 ? ' and more' : ''}`;
    return { key, partyName: name, partyId: s(p?.id), contact, phone, email, jobIds: [...new Set(list.map(r => r.jobId))], jobNos: [...new Set(list.map(r => r.jobNo))], text, subject, templateKey: FREE_TIME_TEMPLATE, waLink: waMeLink(phone, text), mailLink: email ? mailtoLink({ to: email, subject, body: text }) : '' };
  });
}
