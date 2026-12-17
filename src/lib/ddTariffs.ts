/**
 * Canonical Demurrage & Detention (D&D) Tariff Table (`dd_tariffs`).
 * Single source of truth used by Container Control, Shipment D&D Panel, and Tariff Calculators.
 */
import { parseStandardDate, formatDateStandard } from '../utils/systemClock';
import { daysBetween, getNow, getToday } from './time';
import { parseManifestDate } from './manifestDocs';
import type { Shipment } from '../types';
import type { ManagedContainer } from '../data/container-control/types';

export interface DdTariffSlab {
  fromDay: number;
  toDay: number | null; // null = infinity (N+)
  rateINRPerDay: number;
  label: string;
}

export interface DdTariffRow {
  id: string;
  line: string; // Carrier SCAC or 'DEFAULT'
  port: string; // UN/LOCODE or 'DEFAULT'
  containerType: '20' | '40' | 'ALL';
  freeDays: number;
  slabs: DdTariffSlab[];
}

export const DD_TARIFFS: DdTariffRow[] = [
  {
    id: 'dd-maeu-deham-40',
    line: 'MAEU',
    port: 'DEHAM',
    containerType: '40',
    freeDays: 14,
    slabs: [
      { fromDay: 1, toDay: 14, rateINRPerDay: 0, label: 'Days 1–14' },
      { fromDay: 15, toDay: 21, rateINRPerDay: 3500, label: 'Days 15–21' },
      { fromDay: 22, toDay: null, rateINRPerDay: 7000, label: 'Days 22+' },
    ],
  },
  {
    id: 'dd-maeu-deham-20',
    line: 'MAEU',
    port: 'DEHAM',
    containerType: '20',
    freeDays: 5,
    slabs: [
      { fromDay: 1, toDay: 5, rateINRPerDay: 0, label: 'Days 1–5' },
      { fromDay: 6, toDay: 10, rateINRPerDay: 3500, label: 'Days 6–10' },
      { fromDay: 11, toDay: null, rateINRPerDay: 7000, label: 'Days 11+' },
    ],
  },
  {
    id: 'dd-cmdu-aejea-40',
    line: 'CMDU',
    port: 'AEJEA',
    containerType: '40',
    freeDays: 10,
    slabs: [
      { fromDay: 1, toDay: 10, rateINRPerDay: 0, label: 'Days 1–10' },
      { fromDay: 11, toDay: 15, rateINRPerDay: 4200, label: 'Days 11–15' },
      { fromDay: 16, toDay: null, rateINRPerDay: 8400, label: 'Days 16+' },
    ],
  },
  {
    id: 'dd-cmdu-aejea-20',
    line: 'CMDU',
    port: 'AEJEA',
    containerType: '20',
    freeDays: 10,
    slabs: [
      { fromDay: 1, toDay: 10, rateINRPerDay: 0, label: 'Days 1–10' },
      { fromDay: 11, toDay: 15, rateINRPerDay: 4200, label: 'Days 11–15' },
      { fromDay: 16, toDay: null, rateINRPerDay: 8400, label: 'Days 16+' },
    ],
  },
  {
    id: 'dd-medu-deham-40',
    line: 'MEDU',
    port: 'DEHAM',
    containerType: '40',
    freeDays: 14,
    slabs: [
      { fromDay: 1, toDay: 14, rateINRPerDay: 0, label: 'Days 1–14' },
      { fromDay: 15, toDay: 21, rateINRPerDay: 3500, label: 'Days 15–21' },
      { fromDay: 22, toDay: null, rateINRPerDay: 7000, label: 'Days 22+' },
    ],
  },
  {
    id: 'dd-default-40',
    line: 'DEFAULT',
    port: 'DEFAULT',
    containerType: '40',
    freeDays: 7,
    slabs: [
      { fromDay: 1, toDay: 7, rateINRPerDay: 0, label: 'Days 1–7' },
      { fromDay: 8, toDay: 14, rateINRPerDay: 3500, label: 'Days 8–14' },
      { fromDay: 15, toDay: null, rateINRPerDay: 7000, label: 'Days 15+' },
    ],
  },
  {
    id: 'dd-default-20',
    line: 'DEFAULT',
    port: 'DEFAULT',
    containerType: '20',
    freeDays: 7,
    slabs: [
      { fromDay: 1, toDay: 7, rateINRPerDay: 0, label: 'Days 1–7' },
      { fromDay: 8, toDay: 14, rateINRPerDay: 2200, label: 'Days 8–14' },
      { fromDay: 15, toDay: null, rateINRPerDay: 4400, label: 'Days 15+' },
    ],
  },
];

function normalizeSizeBucket(equipmentType?: string): '20' | '40' {
  return equipmentType && equipmentType.includes('4') ? '40' : '20';
}

function normalizeScac(lineOrScac?: string): string {
  const s = (lineOrScac || '').toUpperCase();
  if (s.includes('MAEU') || s.includes('MSKU') || s.includes('MAERSK')) return 'MAEU';
  if (s.includes('MEDU') || s.includes('MSC')) return 'MEDU';
  if (s.includes('CMDU') || s.includes('CMAU') || s.includes('CMA')) return 'CMDU';
  if (s.includes('HLCU') || s.includes('HAPAG')) return 'HLCU';
  if (s.includes('ONEY') || s.includes('ONE')) return 'ONEY';
  return s.slice(0, 4) || 'DEFAULT';
}

export function lookupDdTariff(
  lineOrScac?: string,
  portCode?: string,
  equipmentType?: string
): DdTariffRow {
  const scac = normalizeScac(lineOrScac);
  const port = (portCode || '').toUpperCase();
  const size = normalizeSizeBucket(equipmentType);

  return (
    DD_TARIFFS.find(t => t.line === scac && t.port === port && (t.containerType === size || t.containerType === 'ALL')) ||
    DD_TARIFFS.find(t => t.line === scac && t.port === 'DEFAULT' && (t.containerType === size || t.containerType === 'ALL')) ||
    DD_TARIFFS.find(t => t.line === 'DEFAULT' && t.port === 'DEFAULT' && t.containerType === size) ||
    DD_TARIFFS[3]
  );
}

export interface DdStatusSummary {
  tariff: DdTariffRow;
  freeDays: number;
  startDateFormatted: string;
  expiryDateFormatted: string;
  expiryDateISO: string;
  daysRemaining: number; // negative if expired
  status: 'SAFE' | 'WATCH' | 'CRITICAL';
  statusText: string;
  currentDailyRateINR: number;
  accruedChargesINR: number;
  slabs: DdTariffSlab[];
}

/**
 * Computes consistent D&D state from one tariff + start date (`gate_out_date` or `empty_pickup_date` / discharge date) + `free_days`.
 */
export function computeDdStatus(params: {
  lineOrScac?: string;
  portCode?: string;
  equipmentType?: string;
  startDate?: string | null;
  expiryDateOverride?: string | null;
  freeDaysOverride?: number;
}): DdStatusSummary {
  const tariff = lookupDdTariff(params.lineOrScac, params.portCode, params.equipmentType);
  const freeDays = params.freeDaysOverride && params.freeDaysOverride > 0 ? params.freeDaysOverride : tariff.freeDays;

  // Rebuild slabs aligned to effective freeDays so UI ladder always matches freeDays
  const firstPaid = tariff.slabs.find(s => s.rateINRPerDay > 0) || { rateINRPerDay: 3500 };
  const secondPaid = tariff.slabs.filter(s => s.rateINRPerDay > 0)[1] || { rateINRPerDay: firstPaid.rateINRPerDay * 2 };
  const slabs: DdTariffSlab[] = [
    { fromDay: 1, toDay: freeDays, rateINRPerDay: 0, label: `Days 1–${freeDays}` },
    { fromDay: freeDays + 1, toDay: freeDays + 7, rateINRPerDay: firstPaid.rateINRPerDay, label: `Days ${freeDays + 1}–${freeDays + 7}` },
    { fromDay: freeDays + 8, toDay: null, rateINRPerDay: secondPaid.rateINRPerDay, label: `Days ${freeDays + 8}+` },
  ];

  const today = getToday();
  let start = params.startDate ? parseStandardDate(params.startDate) : null;
  let expiry: Date;
  if (start && !isNaN(start.getTime())) {
    expiry = new Date(start.getFullYear(), start.getMonth(), start.getDate() + freeDays);
  } else if (params.expiryDateOverride) {
    const ov = parseStandardDate(params.expiryDateOverride);
    expiry = !isNaN(ov.getTime()) ? new Date(ov.getFullYear(), ov.getMonth(), ov.getDate()) : new Date(today.getFullYear(), today.getMonth(), today.getDate() + freeDays);
    start = new Date(expiry.getFullYear(), expiry.getMonth(), expiry.getDate() - freeDays);
  } else {
    start = today;
    expiry = new Date(today.getFullYear(), today.getMonth(), today.getDate() + freeDays);
  }

  const daysRemaining = daysBetween(today, expiry);
  const elapsedDays = Math.max(0, daysBetween(start, today) + 1);
  const expiredDays = daysRemaining < 0 ? Math.abs(daysRemaining) : 0;

  let accrued = 0;
  let currentDailyRateINR = firstPaid.rateINRPerDay;
  if (expiredDays > 0) {
    const tier1Days = Math.min(expiredDays, 7);
    const tier2Days = Math.max(0, expiredDays - 7);
    accrued = tier1Days * slabs[1].rateINRPerDay + tier2Days * slabs[2].rateINRPerDay;
    currentDailyRateINR = expiredDays > 7 ? slabs[2].rateINRPerDay : slabs[1].rateINRPerDay;
  } else if (daysRemaining === 0 && elapsedDays >= freeDays) {
    currentDailyRateINR = slabs[1].rateINRPerDay;
  } else {
    currentDailyRateINR = slabs[1].rateINRPerDay;
  }

  let status: 'SAFE' | 'WATCH' | 'CRITICAL' = 'SAFE';
  if (daysRemaining < 0) status = 'CRITICAL';
  else if (daysRemaining <= 3) status = 'WATCH';

  const statusText =
    daysRemaining < 0
      ? `Expired ${expiredDays} day${expiredDays === 1 ? '' : 's'} ago`
      : daysRemaining === 0
      ? 'Expires today'
      : `${daysRemaining}d left`;

  const y = expiry.getFullYear();
  const m = String(expiry.getMonth() + 1).padStart(2, '0');
  const d = String(expiry.getDate()).padStart(2, '0');

  return {
    tariff,
    freeDays,
    startDateFormatted: formatDateStandard(start),
    expiryDateFormatted: formatDateStandard(expiry).replace(/-/g, ' '),
    expiryDateISO: `${y}-${m}-${d}`,
    daysRemaining,
    status,
    statusText,
    currentDailyRateINR,
    accruedChargesINR: accrued,
    slabs,
  };
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Round 11c fix 5 (B1-B5): company tariffs, the real clock start, days used / remaining, one exchange rate.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

/** One charge band. Days are counted AFTER the free days: day 1 is the first chargeable day. */
export interface CompanyDdSlab {
  fromDay: number;
  toDay: number | null; // null = and above
  ratePerDay: number;
}

/** B4: a tariff the company entered itself (shipping line + port + size + import/export). */
export interface CompanyDdTariff {
  id: string;
  line: string; // SCAC, e.g. MAEU
  port: string; // UN/LOCODE, e.g. INMUN
  size: '20' | '40';
  direction: 'Import' | 'Export';
  freeDays: number;
  currency: 'INR' | 'USD';
  slabs: CompanyDdSlab[];
}

/** What the calculator actually uses, whichever table it came from. */
export interface ResolvedDdTariff {
  source: 'company' | 'default';
  id: string;
  line: string;
  port: string;
  size: '20' | '40';
  freeDays: number;
  currency: 'INR' | 'USD';
  slabs: CompanyDdSlab[];
}

let companyTariffRegistry: CompanyDdTariff[] = [];
let ddFxRegistry = { rate: 84.25, date: '' };

/** The company's own tariffs (set by the app from the saved company workspace). */
export function setCompanyDdTariffs(list: CompanyDdTariff[] | undefined | null): void {
  companyTariffRegistry = Array.isArray(list) ? list.filter(t => t && t.id && Array.isArray(t.slabs)) : [];
}
export function getCompanyDdTariffs(): CompanyDdTariff[] { return companyTariffRegistry; }

/** B5: the one USD->INR rate D&D converts with (the app sets it from the company's invoices). */
export function setDdExchangeRate(rate: number, date = ''): void {
  if (Number(rate) > 0) ddFxRegistry = { rate: Number(rate), date };
}
export function getDdExchangeRate(): { rate: number; date: string } { return ddFxRegistry; }

/** The built-in rows as read-only defaults, in the same shape as a company tariff (slabs counted after free days). */
export function builtInTariffAsResolved(row: DdTariffRow): ResolvedDdTariff {
  const paid = row.slabs.filter(s => s.rateINRPerDay > 0);
  const first = paid[0]?.rateINRPerDay ?? 3500;
  const second = paid[1]?.rateINRPerDay ?? first * 2;
  return {
    source: 'default', id: row.id, line: row.line, port: row.port,
    size: row.containerType === '20' ? '20' : '40', freeDays: row.freeDays, currency: 'INR',
    slabs: [{ fromDay: 1, toDay: 7, ratePerDay: first }, { fromDay: 8, toDay: null, ratePerDay: second }],
  };
}

/** The tariff for a line + port + size + direction: the company's own first, else the built-in default. */
export function resolveDdTariff(params: {
  lineOrScac?: string;
  portCode?: string;
  equipmentType?: string;
  direction?: 'Import' | 'Export';
  companyTariffs?: CompanyDdTariff[];
}): ResolvedDdTariff {
  const scac = normalizeScac(params.lineOrScac);
  const port = (params.portCode || '').toUpperCase();
  const size = normalizeSizeBucket(params.equipmentType);
  const own = (params.companyTariffs ?? companyTariffRegistry).find(t =>
    normalizeScac(t.line) === scac && t.port.toUpperCase() === port && t.size === size &&
    (!params.direction || t.direction === params.direction));
  if (own) {
    return { source: 'company', id: own.id, line: own.line, port: own.port, size: own.size, freeDays: own.freeDays, currency: own.currency, slabs: own.slabs };
  }
  return builtInTariffAsResolved(lookupDdTariff(params.lineOrScac, params.portCode, params.equipmentType));
}

/** Charge for `chargeableDays` days past free time, summed band by band, in the tariff's own currency. */
export function chargeForDays(slabs: CompanyDdSlab[], chargeableDays: number): number {
  let total = 0;
  const sorted = [...slabs].sort((a, b) => a.fromDay - b.fromDay);
  for (const s of sorted) {
    if (chargeableDays < s.fromDay) break;
    const upTo = s.toDay === null ? chargeableDays : Math.min(chargeableDays, s.toDay);
    total += Math.max(0, upTo - s.fromDay + 1) * s.ratePerDay;
  }
  return total;
}

/** The per-day rate that applies on chargeable day `n` (day 1 when there is no overdue day yet). */
export function rateOnDay(slabs: CompanyDdSlab[], n: number): number {
  const day = Math.max(1, n);
  const sorted = [...slabs].sort((a, b) => a.fromDay - b.fromDay);
  const hit = sorted.find(s => day >= s.fromDay && (s.toDay === null || day <= s.toDay));
  return hit ? hit.ratePerDay : (sorted[sorted.length - 1]?.ratePerDay ?? 0);
}

/** A tariff row is usable only with free days, a port, a line and at least one band, each band in order. */
export function validateCompanyTariff(t: Partial<CompanyDdTariff>): string | null {
  if (!String(t.line || '').trim()) return 'Choose the shipping line.';
  if (!String(t.port || '').trim()) return 'Enter the port code (for example INMUN).';
  if (!(Number(t.freeDays) >= 0)) return 'Free days must be 0 or more.';
  const slabs = t.slabs || [];
  if (slabs.length === 0) return 'Add at least one charge band.';
  let expectFrom = 1;
  for (let i = 0; i < slabs.length; i++) {
    const s = slabs[i];
    if (!(Number(s.ratePerDay) >= 0)) return `Band ${i + 1}: enter the charge per day.`;
    if (Number(s.fromDay) !== expectFrom) return `Band ${i + 1} must start at day ${expectFrom}.`;
    if (s.toDay === null) {
      if (i !== slabs.length - 1) return 'Only the last band can be open-ended.';
    } else {
      if (!(Number(s.toDay) >= Number(s.fromDay))) return `Band ${i + 1}: the end day cannot be before the start day.`;
      expectFrom = Number(s.toDay) + 1;
    }
  }
  return null;
}

// ─── B1: the clock starts at the real event ──────────────────────────────────────────────────────

type AnyRec = Record<string, any>;

export interface DdClockStart {
  /** the real start, or null while the event has no date */
  start: Date | null;
  kind: 'Demurrage' | 'Detention';
  /** wording for the event that starts the clock */
  event: string;
}

function dayOf(d: Date): Date { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }

function parseDay(raw: unknown): Date | null {
  const t = String(raw ?? '').trim();
  if (!t) return null;
  const d = parseManifestDate(t);
  return d ? dayOf(d) : null;
}

/** The latest date a box reached any of these stages (from its saved stage history). */
export function stageEventDate(cntr: AnyRec | undefined, stages: string[]): Date | null {
  let best: Date | null = null;
  for (const h of (cntr?.stageHistory || [])) {
    if (!stages.includes(String(h?.stage || '').toUpperCase())) continue;
    const d = parseDay(h.timestamp);
    if (d && (!best || d.getTime() > best.getTime())) best = d;
  }
  return best;
}

/** The latest date a box had an EIR recorded in this direction (`IN` or `OUT`). */
export function eirEventDate(cntr: AnyRec | undefined, direction: 'IN' | 'OUT'): Date | null {
  let best: Date | null = null;
  for (const e of (cntr?.eirLog || [])) {
    if (String(e?.direction || '').toUpperCase() !== direction) continue;
    const d = parseDay(e?.date);
    if (d && (!best || d.getTime() > best.getTime())) best = d;
  }
  const dirTag = direction === 'OUT' ? '(out)' : '(in)';
  for (const h of (cntr?.stageHistory || [])) {
    const notes = String(h?.notes || '').toLowerCase();
    if (!notes.includes('eir ') || !notes.includes(dirTag)) continue;
    const d = parseDay(h?.timestamp);
    if (d && (!best || d.getTime() > best.getTime())) best = d;
  }
  return best;
}

const IMPORT_ARRIVED_STATUS = ['at_port', 'discharged', 'at_cfs', 'customs_cleared', 'destination_cfs', 'delivered'];
const IMPORT_ARRIVED_STAGES = ['ARRIVED', 'DISCHARGED', 'AT CFS', 'DO RECEIVED', 'GATED OUT', 'DELIVERED', 'EMPTY IN TRANSIT', 'EMPTY RETURNED'];

/**
 * Import: demurrage starts at discharge / arrival (from saved ARRIVED / DISCHARGED stage dates, post-arrival stage/EIR dates,
 * actual arrival / discharge date, or ETA only once arrived and ETA <= today); once the full box gates out (GATED OUT stage
 * or EIR Out), detention starts at that gate-out. Export: detention starts at the empty pick-up (EMPTY PICKED UP stage or EIR Out).
 * Until that event has a date there is no start, and so no days and no charge.
 */
export function resolveDdClockStart(job: AnyRec | undefined, cntr: AnyRec | undefined, isImport: boolean, today: Date): DdClockStart {
  const t = dayOf(today).getTime();
  const notFuture = (d: Date | null) => (d && d.getTime() <= t ? d : null);
  if (isImport) {
    const gateOut = notFuture(stageEventDate(cntr, ['GATED OUT']) || eirEventDate(cntr, 'OUT') || parseDay(job?.gateOutDate));
    if (gateOut) return { start: gateOut, kind: 'Detention', event: 'gate-out of the full box' };
    let arrival = notFuture(
      stageEventDate(cntr, ['ARRIVED', 'DISCHARGED']) ||
      parseDay(job?.dischargeDate) ||
      parseDay(job?.actualArrival)
    );
    let event = 'discharge / arrival';
    if (!arrival) {
      const arrived = IMPORT_ARRIVED_STATUS.includes(String(job?.status || '')) || IMPORT_ARRIVED_STAGES.includes(String(cntr?.currentStage || '').toUpperCase());
      if (arrived) {
        arrival = notFuture(parseDay(job?.eta));
        if (arrival) event = 'arrival (ETA, vessel has arrived)';
      }
      if (!arrival) {
        arrival = notFuture(
          eirEventDate(cntr, 'IN') ||
          stageEventDate(cntr, ['AT CFS', 'DO RECEIVED', 'DELIVERED', 'EMPTY IN TRANSIT', 'EMPTY RETURNED']) ||
          parseDay(job?.cfsGateInDate) ||
          parseDay(cntr?.cfsEntryDate)
        );
        if (arrival) event = 'arrival / CFS stage';
      }
    }
    return { start: notFuture(arrival), kind: 'Demurrage', event };
  }
  const empty = notFuture(
    stageEventDate(cntr, ['EMPTY PICKED UP']) ||
    eirEventDate(cntr, 'OUT') ||
    parseDay(job?.emptyPickupDate) ||
    parseDay(job?.gateOutDate)
  );
  return { start: empty, kind: 'Detention', event: 'empty pick-up (gate-out of the empty box)' };
}

/** B3: days the box has been in a yard. 0 when it has no yard gate-in date; "1 day" / "2 days" for the wording. */
export function yardStayDays(c: AnyRec | undefined, today: Date = getToday()): number {
  const entry = parseDay(c?.cfsEntryDate);
  if (!entry || entry.getTime() > dayOf(today).getTime()) return 0;
  const out = stageEventDate(c, ['GATED OUT', 'DELIVERED', 'EMPTY RETURNED']);
  const end = out && out.getTime() >= entry.getTime() ? out : dayOf(today);
  return Math.max(0, daysBetween(entry, end)) + 1;
}
export function yardStayText(days: number): string {
  return days <= 0 ? 'Not in a yard' : `${days} day${days === 1 ? '' : 's'} yard stay`;
}

export interface UnifiedDnDResult extends DdStatusSummary {
  jobId: string;
  containerNumber: string;
  /** true once the real start event has a date (alias: clockStarted) */
  hasStartDate: boolean;
  clockStarted: boolean;
  clockKind: 'Demurrage' | 'Detention';
  clockEvent: string;
  /** today minus clock start; 0 when not started */
  daysUsed: number;
  /** days past free time (chargeable) */
  chargeableDays: number;
  elapsedDays: number;
  expiredDays: number;
  daysLeft: number;
  hoursRemaining: number;
  isClosed: boolean;
  riskLevel: 'Safe' | 'Watch' | 'Critical' | 'Overdue';
  badgeText: string;
  displayText: string;
  tariffSource: 'company' | 'default';
  tariffCurrency: 'INR' | 'USD';
  /** the charge in the tariff's own currency */
  accruedInTariffCurrency: number;
  /** USD -> INR rate used when the tariff is in USD (null for an INR tariff) */
  fxRateUsed: number | null;
  fxRateDate: string;
}

/**
 * Single Source of Truth for Demurrage & Detention across Job Detail & Container Control.
 * - Free days & rates come from the COMPANY's own tariff first, then the read-only built-in defaults (or a job free-days override).
 * - Matches managed container strictly by shipmentId or containerNumber (never borrows another job's container).
 * - The clock starts at the real event (see resolveDdClockStart); without a date: "Clock not started", no days, no charge.
 * - days used = today - start; days remaining = free days - days used; charges only for days past free time.
 */
export function computeDnD(
  jobId: string,
  context?: {
    shipments?: Shipment[];
    managedContainers?: ManagedContainer[];
    lineOrScac?: string;
    portCode?: string;
    equipmentType?: string;
    startDate?: string | null;
    freeDaysOverride?: number;
    totalDaysOverride?: number;
    isClosed?: boolean;
    direction?: 'Import' | 'Export';
    companyTariffs?: CompanyDdTariff[];
    fxUsdToInr?: number;
    today?: Date;
  }
): UnifiedDnDResult {
  const cleanId = (jobId || '').trim().toUpperCase();
  const job = (context?.shipments || []).find(s => s.id.toUpperCase() === cleanId);
  const primaryJobCntr = job?.containers?.[0];
  const jobBoxSet = new Set((job?.containers || []).map(c => (c.containerNumber || '').trim().toUpperCase()).filter(Boolean));
  const cntr = (context?.managedContainers || []).find(
    c =>
      (c.shipmentId || '').trim().toUpperCase() === cleanId ||
      jobBoxSet.has((c.containerNumber || '').trim().toUpperCase())
  );

  const isImport = Boolean(
    context?.direction === 'Import' ||
    (!context?.direction && (job?.jobType === 'Import' || cntr?.direction === 'Import'))
  );
  const direction: 'Import' | 'Export' = isImport ? 'Import' : 'Export';

  const lineOrScac = context?.lineOrScac || job?.carrierScac || job?.carrierName || cntr?.carrierScac || cntr?.carrierName || 'DEFAULT';
  // Import detention / demurrage happens at the Indian discharge port; an export's empty pick-up is at the loading port.
  const portCode = context?.portCode || (isImport ? (job?.podCode || job?.polCode) : (job?.polCode || job?.podCode)) || 'DEFAULT';
  const equipmentType = context?.equipmentType || primaryJobCntr?.equipmentType || cntr?.equipmentType || "40'HC";

  const tariff = resolveDdTariff({ lineOrScac, portCode, equipmentType, direction, companyTariffs: context?.companyTariffs });
  const legacyTariff = lookupDdTariff(lineOrScac, portCode, equipmentType);
  const explicitFreeDays =
    context?.freeDaysOverride && context.freeDaysOverride > 0
      ? context.freeDaysOverride
      : job?.freeDaysQty && job.freeDaysQty > 0
      ? job.freeDaysQty
      : primaryJobCntr?.freeTimeDays && primaryJobCntr.freeTimeDays > 0
      ? primaryJobCntr.freeTimeDays
      : cntr?.freeTimeDaysManual && cntr.freeTimeDays > 0
      ? cntr.freeTimeDays
      : undefined;
  const freeDays = explicitFreeDays ?? tariff.freeDays;

  const fx = Number(context?.fxUsdToInr) > 0 ? Number(context!.fxUsdToInr) : ddFxRegistry.rate;
  const toInr = (v: number) => (tariff.currency === 'USD' ? v * fx : v);
  const rateInrFor = (n: number) => Math.round(toInr(rateOnDay(tariff.slabs, n)));

  // the ladder shown on screen: free band, then every charge band (days counted from day 1 of the stay)
  const slabs: DdTariffSlab[] = [
    { fromDay: 1, toDay: freeDays, rateINRPerDay: 0, label: freeDays > 0 ? `Days 1–${freeDays}` : 'No free days' },
    ...tariff.slabs.map(b => ({
      fromDay: freeDays + b.fromDay,
      toDay: b.toDay === null ? null : freeDays + b.toDay,
      rateINRPerDay: Math.round(toInr(b.ratePerDay)),
      label: b.toDay === null ? `Days ${freeDays + b.fromDay}+` : `Days ${freeDays + b.fromDay}–${freeDays + b.toDay}`,
    })),
  ];

  const isClosed = Boolean(
    context?.isClosed ||
    job?.status === 'delivered' ||
    cntr?.currentStage === 'DELIVERED' ||
    cntr?.currentStage === 'EMPTY RETURNED'
  );

  const today = context?.today ? dayOf(context.today) : getToday();
  let clock = resolveDdClockStart(job as AnyRec, cntr as AnyRec, isImport, today);
  if (context?.startDate) {
    const forced = parseDay(context.startDate);
    if (forced && forced.getTime() <= today.getTime()) clock = { ...clock, start: forced };
  }
  const hasTotalOverride = context?.totalDaysOverride !== undefined;
  const clockStarted = Boolean(clock.start) || hasTotalOverride;
  const idOut = job?.id || cntr?.shipmentId || jobId;
  const boxNo = primaryJobCntr?.containerNumber || cntr?.containerNumber || '';
  const base = {
    jobId: idOut, containerNumber: boxNo, tariff: legacyTariff, freeDays, slabs, tariffSource: tariff.source,
    tariffCurrency: tariff.currency, fxRateUsed: tariff.currency === 'USD' ? fx : null, fxRateDate: tariff.currency === 'USD' ? ddFxRegistry.date : '',
    clockKind: clock.kind, clockEvent: clock.event,
  };

  if (!clockStarted) {
    return {
      ...base,
      hasStartDate: false, clockStarted: false, daysUsed: 0, chargeableDays: 0,
      startDateFormatted: 'Not started',
      expiryDateFormatted: 'Pending Start',
      expiryDateISO: '',
      daysRemaining: freeDays, daysLeft: freeDays, elapsedDays: 0, expiredDays: 0, hoursRemaining: freeDays * 24,
      isClosed, status: 'SAFE', riskLevel: 'Safe',
      badgeText: isClosed ? '🟢 CLOSED' : '⚪ NOT STARTED',
      statusText: isClosed ? 'Closed / Returned' : 'Clock not started',
      displayText: isClosed ? 'Completed / Returned' : 'Clock not started',
      currentDailyRateINR: rateInrFor(1), accruedChargesINR: 0, accruedInTariffCurrency: 0,
    };
  }

  const start = clock.start || today;
  const expiry = new Date(start.getFullYear(), start.getMonth(), start.getDate() + freeDays);

  const daysUsed = hasTotalOverride ? Math.max(0, Math.round(context!.totalDaysOverride!)) : Math.max(0, daysBetween(start, today));
  const daysRemaining = freeDays - daysUsed;
  const chargeableDays = isClosed ? 0 : Math.max(0, daysUsed - freeDays);

  const accruedTariffCcy = chargeableDays > 0 ? chargeForDays(tariff.slabs, chargeableDays) : 0;
  const accrued = Math.round(toInr(accruedTariffCcy));
  const currentDailyRateINR = rateInrFor(chargeableDays > 0 ? chargeableDays : 1);

  let status: 'SAFE' | 'WATCH' | 'CRITICAL' = 'SAFE';
  if (!isClosed && daysRemaining < 0) status = 'CRITICAL';
  else if (!isClosed && daysRemaining <= 3) status = 'WATCH';

  let riskLevel: 'Safe' | 'Watch' | 'Critical' | 'Overdue' = 'Safe';
  let badgeText = '🟢 SAFE';
  if (isClosed) {
    badgeText = '🟢 CLOSED';
  } else if (daysRemaining < 0) {
    riskLevel = 'Overdue';
    badgeText = '⚫ OVERDUE';
  } else if (daysRemaining <= 1) {
    riskLevel = 'Critical';
    badgeText = '🔴 CRITICAL';
  } else if (daysRemaining <= 3) {
    riskLevel = 'Watch';
    badgeText = '🟡 WATCH';
  }

  const overdueDays = chargeableDays;
  const statusText = isClosed
    ? 'Closed / Returned'
    : daysRemaining < 0
      ? `Expired ${overdueDays} day${overdueDays === 1 ? '' : 's'} ago`
      : daysRemaining === 0
        ? 'Expires today'
        : `${daysRemaining}d left`;

  const displayText = isClosed
    ? 'Completed / Returned'
    : daysRemaining < 0
      ? `OVERDUE (${overdueDays}d ago)`
      : daysRemaining === 0
        ? 'EXPIRES TODAY'
        : `${daysRemaining}d remaining`;

  const y = expiry.getFullYear();
  const m = String(expiry.getMonth() + 1).padStart(2, '0');
  const d = String(expiry.getDate()).padStart(2, '0');

  return {
    ...base,
    hasStartDate: true,
    clockStarted: true,
    daysUsed,
    chargeableDays,
    startDateFormatted: formatDateStandard(start),
    expiryDateFormatted: formatDateStandard(expiry),
    expiryDateISO: `${y}-${m}-${d}`,
    daysRemaining,
    daysLeft: daysRemaining,
    elapsedDays: daysUsed,
    expiredDays: chargeableDays,
    hoursRemaining: isClosed ? 0 : daysRemaining * 24,
    isClosed,
    status,
    riskLevel,
    badgeText,
    statusText,
    displayText,
    currentDailyRateINR,
    accruedChargesINR: accrued,
    accruedInTariffCurrency: accruedTariffCcy,
  };
}

export function getTimeMsNow(): number {
  return getNow().getTime();
}
