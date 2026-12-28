/**
 * Canonical Demurrage & Detention (D&D) Tariff Table (`dd_tariffs`).
 * Single source of truth used by Container Control, Shipment D&D Panel, and Tariff Calculators.
 */
import { parseStandardDate, formatDateStandard } from '../utils/systemClock';
import { daysBetween, getNow, getToday } from './time';
import { parseManifestDate } from './manifestDocs';
import { realArrivalDate, findJobSailing } from './trackingMilestones';
import { shortCarrierName } from './carrierLabel';
import { primaryPortName } from './portNames';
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
    { id: 'dd-none', line: scac || 'NONE', port: port || 'NONE', containerType: size, freeDays: 0, slabs: [] }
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
  const firstPaid = tariff.slabs.find(s => s.rateINRPerDay > 0) || { rateINRPerDay: 0 };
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
    // Fix 11 E6: day 1 = the start day; free until start + free days - 1
    expiry = new Date(start.getFullYear(), start.getMonth(), start.getDate() + freeDays - 1);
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

export type CompanyDdDirection = 'Import Demurrage' | 'Import Detention' | 'Export Detention' | 'Import' | 'Export';

/** B4: a tariff the company entered itself (shipping line + port + size + direction). */
export interface CompanyDdTariff {
  id: string;
  line: string; // SCAC, e.g. MAEU
  port: string; // UN/LOCODE, e.g. INMUN
  size: '20' | '40';
  direction: CompanyDdDirection;
  freeDays: number;
  currency: 'INR' | 'USD';
  slabs: CompanyDdSlab[];
}

/** What the calculator actually uses, whichever table it came from. */
export interface ResolvedDdTariff {
  hasRate: boolean;
  source: 'company' | 'default' | 'none';
  id: string;
  line: string;
  port: string;
  size: '20' | '40';
  freeDays: number;
  currency: 'INR' | 'USD';
  slabs: CompanyDdSlab[];
}

let companyTariffRegistry: CompanyDdTariff[] = [];
// A5/D1: 0 until the app sets the company USD rate — no silent 84.25 default.
let ddFxRegistry = { rate: 0, date: '' };

/** The company's own tariffs (set by the app from the saved company workspace). */
export function setCompanyDdTariffs(list: CompanyDdTariff[] | undefined | null): void {
  companyTariffRegistry = Array.isArray(list) ? list.filter(t => t && t.id && Array.isArray(t.slabs)) : [];
}
export function getCompanyDdTariffs(): CompanyDdTariff[] { return companyTariffRegistry; }

/** B5/A5: the one USD->INR rate D&D converts with (the app sets it from the company Exchange Rates table). 0 = not set. */
export function setDdExchangeRate(rate: number, date = ''): void {
  ddFxRegistry = { rate: Math.max(0, Number(rate) || 0), date };
}
export function getDdExchangeRate(): { rate: number; date: string } { return ddFxRegistry; }

/**
 * Fix 11 E6: how import free time runs. 'combined' (default): ONE clock from the arrival to the empty return, with the
 * free days given once (how most lines bill import free time in India). 'split': port demurrage (arrival -> gate-out)
 * and line detention (gate-out -> empty return) as two clocks, each with its own free days.
 * DRAFT: check with your shipping lines; some lines split port demurrage and line detention.
 */
export type ImportFreeTimeMode = 'combined' | 'split';
export const IMPORT_FREE_TIME_NOTE = 'Check with your shipping lines; some lines split port demurrage and line detention.';
let importFreeTimeModeRegistry: ImportFreeTimeMode = 'combined';
/** The app sets the company's mode from its firm profile (Settings > D&D). */
export function setImportFreeTimeMode(mode: unknown): void {
  importFreeTimeModeRegistry = mode === 'split' ? 'split' : 'combined';
}
export function getImportFreeTimeMode(): ImportFreeTimeMode { return importFreeTimeModeRegistry; }

/** Fix 11 E6: shown (and the D&D invoice blocked) when a USD D&D rate has no company USD rate to convert with */
export const NO_DD_USD_RATE_MESSAGE = "Add today's USD rate in Settings > Exchange Rates (this D&D rate is in USD)";

export const NO_DD_RATE_MESSAGE = 'No D&D rate set - add one in D&D rates';

/** The built-in rows as read-only defaults, in the same shape as a company tariff (slabs counted after free days). */
export function builtInTariffAsResolved(row: DdTariffRow): ResolvedDdTariff {
  if (row.id === 'dd-none' || row.slabs.length === 0) {
    return {
      hasRate: false, source: 'none', id: row.id, line: row.line, port: row.port,
      size: row.containerType === '20' ? '20' : '40', freeDays: 0, currency: 'INR', slabs: [],
    };
  }
  const paid = row.slabs.filter(s => s.rateINRPerDay > 0);
  const first = paid[0]?.rateINRPerDay ?? 0;
  const second = paid[1]?.rateINRPerDay ?? first * 2;
  return {
    hasRate: true, source: 'default', id: row.id, line: row.line, port: row.port,
    size: row.containerType === '20' ? '20' : '40', freeDays: row.freeDays, currency: 'INR',
    slabs: [{ fromDay: 1, toDay: 7, ratePerDay: first }, { fromDay: 8, toDay: null, ratePerDay: second }],
  };
}

function directionMatchesTariff(stored: CompanyDdDirection, requested?: CompanyDdDirection): boolean {
  if (!requested) return true;
  if (stored === requested) return true;
  if (requested === 'Import' && (stored === 'Import Demurrage' || stored === 'Import Detention')) return true;
  if ((requested === 'Import Demurrage' || requested === 'Import Detention') && stored === 'Import') return true;
  if (requested === 'Export Detention' && stored === 'Export') return true;
  if (requested === 'Export' && stored === 'Export Detention') return true;
  return false;
}

/** The tariff for a line + port + size + direction: the company's own first, then line/port default, else none (no ₹3,500 fallback). */
export function resolveDdTariff(params: {
  lineOrScac?: string;
  portCode?: string;
  equipmentType?: string;
  direction?: CompanyDdDirection;
  companyTariffs?: CompanyDdTariff[];
}): ResolvedDdTariff {
  const scac = normalizeScac(params.lineOrScac);
  const port = (params.portCode || '').toUpperCase();
  const size = normalizeSizeBucket(params.equipmentType);
  const pool = params.companyTariffs ?? companyTariffRegistry;
  // Fix 14 S8 (found while testing): a saved rate row with no port, line or size used to throw here, and the throw
  // took the whole Container Control page down with it. A half-filled row is simply not a match now.
  const baseMatch = (t: CompanyDdTariff) =>
    Boolean(t) && normalizeScac(t.line) === scac && String(t.port || '').toUpperCase() === port && String(t.size || '') === size;
  const own =
    pool.find(t => baseMatch(t) && (!params.direction || t.direction === params.direction)) ||
    pool.find(t => baseMatch(t) && directionMatchesTariff(t.direction, params.direction));
  if (own) {
    return { hasRate: true, source: 'company', id: own.id, line: own.line, port: own.port, size: own.size, freeDays: own.freeDays, currency: own.currency, slabs: own.slabs };
  }
  // Fix 9 E10: the built-in rows (MAEU / MEDU Hamburg, CMDU Jebel Ali) are examples only and never make a charge:
  // without a company rate for the line + port + size the box shows "No D&D rate set".
  return { hasRate: false, source: 'none', id: 'dd-none', line: scac || 'NONE', port: port || 'NONE', size, freeDays: 0, currency: 'INR', slabs: [] };
}

/**
 * Fix 7 (B6): the built-in defaults that fit a line + port this company really ships on. A default for a line or port the company
 * does not use is never offered (no sample rates for any company).
 */
export function defaultTariffsForPairs(pairs: { line?: string; port?: string }[]): DdTariffRow[] {
  const wanted = new Set(pairs.map(p => `${normalizeScac(p.line)}|${String(p.port || '').trim().toUpperCase()}`));
  return DD_TARIFFS.filter(t => wanted.has(`${t.line}|${t.port}`));
}

/** Fix 7 (B6): the calculator and rate screen name the direction the same way everywhere. */
export function ddDirectionLabel(direction?: string): 'Import demurrage' | 'Import detention' | 'Export detention' {
  const d = String(direction || '');
  if (d === 'Import Detention') return 'Import detention';
  if (d === 'Export Detention' || d === 'Export') return 'Export detention';
  return 'Import demurrage';
}

/** Fix 7 (B6): what applies to that line and port once a company tariff is removed. */
export function tariffAfterRemoveText(removed: CompanyDdTariff, remaining: CompanyDdTariff[]): string {
  const now = resolveDdTariff({
    lineOrScac: removed.line, portCode: removed.port, equipmentType: removed.size === '20' ? "20'GP" : "40'HC",
    direction: removed.direction, companyTariffs: remaining,
  });
  if (now.source === 'company') return 'Another tariff of yours for that line and port still applies.';
  if (now.source === 'default') return `The built-in default for that line and port is used (${now.freeDays} free days).`;
  return NO_DD_RATE_MESSAGE;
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
  kind: 'Demurrage' | 'Detention' | 'Free time';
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

/** The latest date a box had an EIR recorded in this direction (`IN` or `OUT`), optionally restricted to dates on/after `afterDate`. */
export function eirEventDate(cntr: AnyRec | undefined, direction: 'IN' | 'OUT', afterDate?: Date | null): Date | null {
  let best: Date | null = null;
  const minMs = afterDate ? dayOf(afterDate).getTime() : null;
  const accept = (d: Date | null) => d && (minMs === null || d.getTime() >= minMs);
  for (const e of (cntr?.eirLog || [])) {
    if (String(e?.direction || '').toUpperCase() !== direction) continue;
    const d = parseDay(e?.date);
    if (accept(d) && (!best || d!.getTime() > best.getTime())) best = d;
  }
  const dirTag = direction === 'OUT' ? '(out)' : '(in)';
  for (const h of (cntr?.stageHistory || [])) {
    const notes = String(h?.notes || '').toLowerCase();
    if (!notes.includes('eir ') || !notes.includes(dirTag)) continue;
    const d = parseDay(h?.timestamp);
    if (accept(d) && (!best || d!.getTime() > best.getTime())) best = d;
  }
  return best;
}

export interface DdClockPeriod {
  start: Date | null;
  end: Date | null;
  /** Fix 9 D17: why the clock stopped where it did, when it was not the usual end event */
  endNote?: string;
}

/** Fix 9 D17: the words shown when an export detention clock stops at sailing because no port gate-in date was entered */
export const STOPPED_AT_SAILING_NOTE = 'Stopped at sailing (port gate-in date not entered)';

/**
 * Resolves saved stage/EIR dates (no ETA forecast) for both demurrage and detention periods:
 * - Import Demurrage: starts at the real arrival date (realArrivalDate: actualArrival, dischargeDate, ARRIVED / DISCHARGED stage,
 *   arrival event, sailing ATA - nothing else); stops at GATED OUT / EIR Out.
 * - Import Detention: starts at GATED OUT / EIR Out / gateOutDate; stops at EMPTY RETURNED / empty-return EIR In.
 * - Export Detention: starts at EMPTY PICKED UP / EIR Out / emptyPickupDate; stops at GATE-IN / EMPTY RETURNED / return EIR In.
 */
export function resolveDdPeriods(
  job: AnyRec | undefined,
  cntr: AnyRec | undefined,
  isImport: boolean,
  today: Date,
  sailing?: AnyRec
): { demurrage: DdClockPeriod; detention: DdClockPeriod } {
  const t = dayOf(today).getTime();
  const notFuture = (d: Date | null) => (d && d.getTime() <= t ? d : null);
  // Fix 7 (C3): the job's own dates are job-wide, so on a single-box job the job date comes first (editing it on the job moves the
  // clock at once); on a job with several boxes each box's own stage / EIR date comes first and the job date is the fallback.
  // Fix 9 (A1): on a job with several boxes ONLY the box's own stage / EIR dates count. A job-level date (emptyPickupDate,
  // gateOutDate, emptyReturnDate ...) is written by whichever box's EIR came first, so another box must never borrow it.
  const singleBox = (job?.containers || []).length <= 1;
  const pick = (jobDate: Date | null, boxDate: Date | null) => (singleBox ? (jobDate || boxDate) : boxDate);
  const jobOnly = (d: Date | null) => (singleBox ? d : null);
  if (isImport) {
    const gateOut = notFuture(
      pick(parseDay(job?.gateOutDate), stageEventDate(cntr, ['GATED OUT']) || eirEventDate(cntr, 'OUT'))
    );
    // Fix 7 (B1): the arrival that starts demurrage is the SAME real arrival date the tracker shows. No later stage, no EIR.
    const arrival = notFuture(realArrivalDate(job, cntr ? [cntr] : [], { sailing, boxFirst: !singleBox }));
    const emptyReturn = gateOut
      ? notFuture(
          pick(parseDay(job?.emptyReturnDate), stageEventDate(cntr, ['EMPTY RETURNED']) || eirEventDate(cntr, 'IN', gateOut))
        )
      : null;
    return {
      demurrage: { start: arrival, end: gateOut },
      detention: { start: gateOut, end: emptyReturn },
    };
  }
  const emptyStart = notFuture(
    pick(parseDay(job?.emptyPickupDate), stageEventDate(cntr, ['EMPTY PICKED UP']) || eirEventDate(cntr, 'OUT')) ||
    jobOnly(parseDay(job?.gateOutDate))
  );
  const expReturn = emptyStart
    ? notFuture(
        pick(parseDay(job?.emptyReturnDate), stageEventDate(cntr, ['EMPTY RETURNED', 'GATE-IN'])) ||
        jobOnly(parseDay(job?.cfsGateInDate)) ||
        eirEventDate(cntr, 'IN', emptyStart)
      )
    : null;
  // Fix 9 D17: no port gate-in / EIR In / empty return, but the box is loaded or has sailed: the clock stops at that real date
  // (box LEO / loaded stage, else the job's or sailing's actual departure, else the first after-sailing stage on the box).
  if (emptyStart && !expReturn) {
    const onOrAfter = (d: Date | null) => (d && d.getTime() >= emptyStart.getTime() ? notFuture(d) : null);
    const sailedAt =
      onOrAfter(stageEventDate(cntr, ['LEO/LOADED', 'LOADED', 'SAILED'])) ||
      onOrAfter(parseDay(job?.atd) || parseDay(job?.actualDeparture) || parseDay(sailing?.atd)) ||
      onOrAfter(stageEventDate(cntr, ['ARRIVED', 'DISCHARGED', 'BILLED']));
    if (sailedAt) {
      return {
        demurrage: { start: null, end: null },
        detention: { start: emptyStart, end: sailedAt, endNote: STOPPED_AT_SAILING_NOTE },
      };
    }
  }
  return {
    demurrage: { start: null, end: null },
    detention: { start: emptyStart, end: expReturn },
  };
}

/**
 * Item 1 & 4: real saved dates only (never ETA).
 * Import: demurrage from arrival/discharge/EIR In/post-arrival stage; switches to detention at GATED OUT / EIR Out (and stops at empty return).
 * Export: detention from EMPTY PICKED UP / EIR Out (stops at gate-in / empty return).
 */
export function resolveDdClockStart(job: AnyRec | undefined, cntr: AnyRec | undefined, isImport: boolean, today: Date, sailing?: AnyRec): DdClockStart & { end?: Date | null; endNote?: string } {
  const { demurrage, detention } = resolveDdPeriods(job, cntr, isImport, today, sailing);
  if (isImport) {
    if (detention.start) return { start: detention.start, end: detention.end, kind: 'Detention', event: 'gate-out of the full box' };
    return { start: demurrage.start, end: demurrage.end, kind: 'Demurrage', event: 'arrival date' };
  }
  return { start: detention.start, end: detention.end, endNote: detention.endNote, kind: 'Detention', event: 'empty pick-up / EIR Out' };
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
  clockKind: 'Demurrage' | 'Detention' | 'Free time';
  /** Fix 11 E6: the tariff is in USD and the company has no USD rate: nothing can be charged until one is added */
  usdRateMissing?: boolean;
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
  hasRate: boolean;
  rateMissingMessage: string;
  endDateFormatted: string;
  demurrageSummary?: { daysUsed: number; chargeableDays: number; accruedChargesINR: number; stoppedAtGateOut: boolean };
  tariffSource: 'company' | 'default' | 'none';
  /** Fix 7 (B2): where the free days come from, and the same in words ("from booking", "company rate MSC / Mundra") */
  freeDaysSource: FreeDaysSource;
  freeDaysSourceLabel: string;
  /** "Free days: 10 (from booking)" */
  freeDaysText: string;
  tariffCurrency: 'INR' | 'USD';
  /** the charge in the tariff's own currency */
  accruedInTariffCurrency: number;
  /** USD -> INR rate used when the tariff is in USD (null for an INR tariff) */
  fxRateUsed: number | null;
  fxRateDate: string;
  /** Fix 9 D17: why the clock stopped where it did ("Stopped at sailing (port gate-in date not entered)"), else '' */
  clockEndNote?: string;
}

// ─── Fix 7 (B2): free days come from ONE clear source ────────────────────────────────────────────

export type FreeDaysSource = 'typed' | 'container' | 'booking' | 'company' | 'default' | 'none';

export interface ResolvedFreeDays {
  days: number;
  source: FreeDaysSource;
  /** the words in brackets: "from booking", "company rate MSC / Mundra" ... */
  label: string;
}

const normBox = (v: unknown): string => String(v ?? '').replace(/\s+/g, '').toUpperCase();

/**
 * The order is: free days TYPED on that container or on the booking first, then the company's own rate (maps_dd_tariffs_v1),
 * then the built-in line/port default. A free-days value on a job box that is only the built-in default copied in when the booking
 * was created is NOT typed, so it never beats the company's rate.
 */
export function resolveFreeDays(params: {
  override?: number;
  job?: AnyRec;
  jobBox?: AnyRec;
  managed?: AnyRec;
  tariff: ResolvedDdTariff;
}): ResolvedFreeDays {
  const { job, jobBox, managed, tariff } = params;
  if (Number(params.override) > 0) return { days: Number(params.override), source: 'typed', label: 'typed here' };
  if (managed?.freeTimeDaysManual && Number(managed.freeTimeDays) > 0) {
    return { days: Number(managed.freeTimeDays), source: 'container', label: 'from container' };
  }
  if (job && Number(job.freeDaysQty) > 0) return { days: Number(job.freeDaysQty), source: 'booking', label: 'from booking' };
  const boxDays = Number(jobBox?.freeTimeDays);
  if (boxDays > 0) {
    const built = lookupDdTariff(job?.carrierScac || job?.carrierName, job?.podCode, jobBox?.equipmentType);
    const onlyTheDefault = built.id !== 'dd-none' && built.freeDays === boxDays;
    if (!onlyTheDefault) return { days: boxDays, source: 'booking', label: 'from booking' };
  }
  const where = tariff.hasRate ? `${shortCarrierName(undefined, tariff.line)} / ${primaryPortName(tariff.port) || tariff.port}` : '';
  if (tariff.source === 'company') return { days: tariff.freeDays, source: 'company', label: `company rate ${where}` };
  if (tariff.source === 'default') return { days: tariff.freeDays, source: 'default', label: `line/port default ${where}` };
  return { days: 0, source: 'none', label: 'no D&D rate set' };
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
    direction?: CompanyDdDirection;
    companyTariffs?: CompanyDdTariff[];
    fxUsdToInr?: number;
    today?: Date;
    /** Fix 7 (A1): the box this clock is for. A job has many boxes: with this, the box's OWN record, size and free days are used. */
    containerNumber?: string;
    /** Fix 7 (B1): the company's sailings, so the sailing ATA can count as a real arrival */
    sailings?: AnyRec[];
    /** Fix 11 E6: the company's import free-time mode (default: the one the app set, 'combined') */
    importFreeTimeMode?: ImportFreeTimeMode;
  }
): UnifiedDnDResult {
  const cleanId = (jobId || '').trim().toUpperCase();
  const job = (context?.shipments || []).find(s => s.id.toUpperCase() === cleanId);
  const wantedBox = normBox(context?.containerNumber);
  // a named box uses its own job box and its own saved record (never another box of the same job); a job-level call keeps the old rule
  const primaryJobCntr = wantedBox
    ? (job?.containers || []).find(c => normBox(c.containerNumber) === wantedBox)
    : job?.containers?.[0];
  const jobBoxSet = new Set((job?.containers || []).map(c => (c.containerNumber || '').trim().toUpperCase()).filter(Boolean));
  // Fix 11 C10: a box record of THIS job (its shipmentId), else a record not linked to any job; never another job's
  // record of the same box number (a box returned on import A and picked up on export B keeps A's clock on A)
  const ownJob = (c: ManagedContainer) => (c.shipmentId || '').trim().toUpperCase() === cleanId;
  const unlinked = (c: ManagedContainer) => !String(c.shipmentId || '').trim();
  const boxes = (context?.managedContainers || []).filter(c => !(c as any).deletedAt);
  const cntr = wantedBox
    ? boxes.find(c => ownJob(c) && normBox(c.containerNumber) === wantedBox) || boxes.find(c => unlinked(c) && normBox(c.containerNumber) === wantedBox)
    : boxes.find(c => ownJob(c)) || boxes.find(c => unlinked(c) && jobBoxSet.has((c.containerNumber || '').trim().toUpperCase()));
  const sailing = job ? findJobSailing(job as AnyRec, context?.sailings || []) : undefined;

  // Fix 14 S8: read the direction whatever the capitals are. The app always writes "Import", but a row that came in
  // from a CSV or an older save can say "import", and that used to be treated as an EXPORT in silence: the wrong
  // clock, the wrong port and no rate found.
  const dirOf = (v: unknown) => String(v ?? '').trim().toLowerCase();
  const ctxDir = dirOf(context?.direction);
  const isImport = Boolean(
    ctxDir === 'import' || ctxDir === 'import demurrage' || ctxDir === 'import detention' ||
    (!ctxDir && (dirOf(job?.jobType) === 'import' || dirOf(cntr?.direction) === 'import'))
  );

  // a booking code such as "MAER-MUM" is not a shipping-line code: only a real four-letter SCAC is read from carrierScac
  const realScac = (v: unknown) => (/^[A-Za-z]{4}$/.test(String(v ?? '').trim()) ? String(v).trim() : '');
  const lineOrScac = context?.lineOrScac || realScac(job?.carrierScac) || job?.carrierName || realScac(cntr?.carrierScac) || cntr?.carrierName || 'DEFAULT';
  // Import detention / demurrage happens at the Indian discharge port; an export's empty pick-up is at the loading port.
  const portCode = context?.portCode || (isImport ? (job?.podCode || job?.polCode) : (job?.polCode || job?.podCode)) || 'DEFAULT';
  const equipmentType = context?.equipmentType || primaryJobCntr?.equipmentType || cntr?.equipmentType || "40'HC";

  const today = context?.today ? dayOf(context.today) : getToday();
  const periods = resolveDdPeriods(job as AnyRec, cntr as AnyRec, isImport, today, sailing);
  let clock = resolveDdClockStart(job as AnyRec, cntr as AnyRec, isImport, today, sailing);
  // Fix 11 E6: combined import free time = ONE clock from the arrival (else the gate-out, when no arrival is known) to the
  // empty return; the free days are given once. A request for the demurrage or detention clock gets this clock.
  const combined = isImport && (context?.importFreeTimeMode || importFreeTimeModeRegistry) === 'combined';
  if (combined) {
    const start = periods.demurrage.start || periods.detention.start;
    clock = { start, end: periods.detention.start ? periods.detention.end : null, kind: 'Free time', event: periods.demurrage.start ? 'arrival date' : 'gate-out of the full box' };
  } else if (context?.direction === 'Import Demurrage') {
    clock = { start: periods.demurrage.start, end: periods.demurrage.end, kind: 'Demurrage', event: 'arrival date' };
  } else if (context?.direction === 'Import Detention' && isImport) {
    clock = { start: periods.detention.start, end: periods.detention.end, kind: 'Detention', event: 'gate-out of the full box' };
  }
  if (context?.startDate) {
    const forced = parseDay(context.startDate);
    if (forced && forced.getTime() <= today.getTime()) clock = { ...clock, start: forced };
  }

  const effectiveDirection: CompanyDdDirection = combined
    ? 'Import Demurrage'
    : context?.direction === 'Import Demurrage' || context?.direction === 'Import Detention' || context?.direction === 'Export Detention'
      ? context.direction
      : isImport
      ? (clock.kind === 'Detention' ? 'Import Detention' : 'Import Demurrage')
      : 'Export Detention';

  // Fix 11 E6: the combined clock uses the company's import demurrage rate, else its import detention rate
  const firstTariff = resolveDdTariff({ lineOrScac, portCode, equipmentType, direction: effectiveDirection, companyTariffs: context?.companyTariffs });
  const tariff = combined && !firstTariff.hasRate
    ? resolveDdTariff({ lineOrScac, portCode, equipmentType, direction: 'Import Detention', companyTariffs: context?.companyTariffs })
    : firstTariff;
  const legacyTariff = lookupDdTariff(lineOrScac, portCode, equipmentType);
  // Fix 13 D1: an export box's clock runs at the loading port, so the days the line's booking gives there win
  const freeJob = (!isImport && job && Number(job.freeDaysPol) > 0 ? { ...job, freeDaysQty: job.freeDaysPol } : job) as AnyRec;
  const freeResolved = resolveFreeDays({ override: context?.freeDaysOverride, job: freeJob, jobBox: primaryJobCntr as AnyRec, managed: cntr as AnyRec, tariff });
  const freeDays = freeResolved.days;
  const explicitFreeDays = freeResolved.source === 'typed' || freeResolved.source === 'container' || freeResolved.source === 'booking' ? freeResolved.days : undefined;

  const fx = Number(context?.fxUsdToInr) > 0 ? Number(context!.fxUsdToInr) : ddFxRegistry.rate;
  // Fix 11 E6: a USD rate with no company USD rate is never charged as 0: the screens show the message and the D&D
  // invoice is blocked until the rate is added
  const usdRateMissing = tariff.hasRate && tariff.currency === 'USD' && !(fx > 0);
  const toInr = (v: number) => (tariff.currency === 'USD' ? v * fx : v);
  const rateInrFor = (n: number) => (tariff.hasRate ? Math.round(toInr(rateOnDay(tariff.slabs, n))) : 0);

  // the ladder shown on screen: free band, then every charge band (days counted from day 1 of the stay)
  const slabs: DdTariffSlab[] = tariff.hasRate
    ? [
        { fromDay: 1, toDay: freeDays, rateINRPerDay: 0, label: freeDays > 0 ? `Days 1–${freeDays}` : 'No free days' },
        ...tariff.slabs.map(b => ({
          fromDay: freeDays + b.fromDay,
          toDay: b.toDay === null ? null : freeDays + b.toDay,
          rateINRPerDay: Math.round(toInr(b.ratePerDay)),
          label: b.toDay === null ? `Days ${freeDays + b.fromDay}+` : `Days ${freeDays + b.fromDay}–${freeDays + b.toDay}`,
        })),
      ]
    : [];

  const hasEndEvent = Boolean(clock.end);
  // Fix 11 E6: an import box's clock ends only with its end event (the empty return); a delivered DO / job or a box
  // delivered to the factory does not stop it (the box is still out). An export keeps its rule.
  const isClosed = Boolean(
    context?.isClosed ||
    hasEndEvent ||
    (!isImport && (job?.status === 'delivered' || cntr?.currentStage === 'DELIVERED')) ||
    cntr?.currentStage === 'EMPTY RETURNED'
  );

  const hasTotalOverride = context?.totalDaysOverride !== undefined;
  const clockStarted = Boolean(clock.start) || hasTotalOverride;
  const idOut = job?.id || cntr?.shipmentId || jobId;
  const boxNo = primaryJobCntr?.containerNumber || cntr?.containerNumber || '';
  const rateMissingMessage = !tariff.hasRate ? NO_DD_RATE_MESSAGE : usdRateMissing ? NO_DD_USD_RATE_MESSAGE : '';

  const demurrageSummary = (() => {
    if (!isImport || combined || !periods.demurrage.start) return undefined;
    const demTariff = resolveDdTariff({ lineOrScac, portCode, equipmentType, direction: 'Import Demurrage', companyTariffs: context?.companyTariffs });
    const demFree = explicitFreeDays ?? demTariff.freeDays;
    const demEnd = periods.demurrage.end && periods.demurrage.end.getTime() < today.getTime() ? periods.demurrage.end : today;
    const demDays = Math.max(0, daysBetween(periods.demurrage.start, demEnd));
    const demChargeable = demTariff.hasRate ? Math.max(0, demDays - demFree) : 0;
    const demToInr = (v: number) => (demTariff.currency === 'USD' ? v * fx : v);
    const demCharge = demChargeable > 0 ? Math.round(demToInr(chargeForDays(demTariff.slabs, demChargeable))) : 0;
    return { daysUsed: demDays, chargeableDays: demChargeable, accruedChargesINR: demCharge, stoppedAtGateOut: Boolean(periods.demurrage.end) };
  })();

  const base = {
    jobId: idOut, containerNumber: boxNo, tariff: legacyTariff, freeDays, slabs,
    hasRate: tariff.hasRate, rateMissingMessage, endDateFormatted: clock.end ? formatDateStandard(clock.end) : '',
    demurrageSummary, tariffSource: tariff.source,
    freeDaysSource: freeResolved.source, freeDaysSourceLabel: freeResolved.label,
    freeDaysText: tariff.hasRate || freeResolved.source !== 'none' ? `Free days: ${freeDays} (${freeResolved.label})` : 'Free days: — (no D&D rate set)',
    tariffCurrency: tariff.currency, fxRateUsed: tariff.currency === 'USD' ? fx : null, fxRateDate: tariff.currency === 'USD' ? ddFxRegistry.date : '',
    clockKind: clock.kind, clockEvent: clock.event, usdRateMissing,
    clockEndNote: clock.end ? ((clock as any).endNote || '') : '',
  };

  if (!clockStarted) {
    const waitingText = isImport ? 'Clock not started - waiting for arrival date' : 'Clock not started';
    return {
      ...base,
      hasStartDate: false, clockStarted: false, daysUsed: 0, chargeableDays: 0,
      startDateFormatted: 'Not started',
      expiryDateFormatted: 'Pending Start',
      expiryDateISO: '',
      daysRemaining: freeDays, daysLeft: freeDays, elapsedDays: 0, expiredDays: 0, hoursRemaining: freeDays * 24,
      isClosed, status: 'SAFE', riskLevel: 'Safe',
      badgeText: isClosed ? '🟢 CLOSED' : '⚪ NOT STARTED',
      statusText: isClosed ? 'Closed / Returned' : waitingText,
      displayText: isClosed ? 'Completed / Returned' : waitingText,
      currentDailyRateINR: rateInrFor(1), accruedChargesINR: 0, accruedInTariffCurrency: 0,
    };
  }

  const start = clock.start || today;
  // Fix 11 E6: the day the clock starts is day 1, so free time ends on start + free days - 1 (arrival 01-Dec, 7 free
  // days: free until 07-Dec, first chargeable day 08-Dec). Days are counted when complete: the end day (empty return,
  // or today while the box is out) is not counted yet. The D&D invoice bills from the day after this date.
  const expiry = new Date(start.getFullYear(), start.getMonth(), start.getDate() + freeDays - 1);
  const effectiveEnd = clock.end && clock.end.getTime() < today.getTime() ? clock.end : today;

  const daysUsed = hasTotalOverride ? Math.max(0, Math.round(context!.totalDaysOverride!)) : Math.max(0, daysBetween(start, effectiveEnd));
  const daysRemaining = tariff.hasRate ? freeDays - daysUsed : 0;
  // When an end event (gate-out for demurrage / empty return for detention) stopped the clock, keep the real days & charge accrued up to that date.
  const chargeableDays = !tariff.hasRate || (isClosed && !hasEndEvent && !hasTotalOverride)
    ? 0
    : Math.max(0, daysUsed - freeDays);

  const accruedTariffCcy = chargeableDays > 0 && tariff.hasRate ? chargeForDays(tariff.slabs, chargeableDays) : 0;
  const accrued = usdRateMissing ? 0 : Math.round(toInr(accruedTariffCcy));
  const currentDailyRateINR = rateInrFor(chargeableDays > 0 ? chargeableDays : 1);
  const hoursRemaining = isClosed || !tariff.hasRate ? 0 : daysRemaining * 24;

  let status: 'SAFE' | 'WATCH' | 'CRITICAL' = 'SAFE';
  if (tariff.hasRate && !isClosed) {
    // Fix 11 E6: the last free day is critical; the first chargeable day is overdue
    if (hoursRemaining <= 24) status = 'CRITICAL';
    else if (hoursRemaining <= 72) status = 'WATCH';
  }

  let riskLevel: 'Safe' | 'Watch' | 'Critical' | 'Overdue' = 'Safe';
  let badgeText = '🟢 SAFE';
  if (!tariff.hasRate) {
    badgeText = '⚪ NO RATE';
  } else if (isClosed) {
    badgeText = '🟢 CLOSED';
  } else if (hoursRemaining <= 0) {
    riskLevel = 'Overdue';
    badgeText = '⚫ OVERDUE';
  } else if (hoursRemaining <= 24) {
    riskLevel = 'Critical';
    badgeText = '🔴 CRITICAL';
  } else if (hoursRemaining <= 72) {
    riskLevel = 'Watch';
    badgeText = '🟡 WATCH';
  }

  const overdueDays = chargeableDays;
  // Fix 7 (B3): a stopped clock says when it stopped; its days and charge are final and do not grow the next day
  const stoppedText = hasEndEvent && clock.end
    ? `Clock stopped on ${formatDateStandard(clock.end)}${(clock as any).endNote ? ` · ${(clock as any).endNote}` : ''}`
    : '';
  const statusText = !tariff.hasRate
    ? NO_DD_RATE_MESSAGE
    : isClosed
      ? (stoppedText || 'Closed / Returned')
      : daysRemaining < 0
        ? `Expired ${overdueDays} day${overdueDays === 1 ? '' : 's'} ago`
        : daysRemaining === 0
          ? 'Free time over'
          : daysRemaining === 1
            ? 'Expires today'
            : `${daysRemaining}d left`;

  const displayText = !tariff.hasRate
    ? NO_DD_RATE_MESSAGE
    : isClosed
      ? (stoppedText || 'Completed / Returned')
      : daysRemaining < 0
        ? `OVERDUE (${overdueDays}d ago)`
        : daysRemaining === 0
          ? 'FREE TIME OVER'
          : daysRemaining === 1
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
    // Fix 11 E3: the free-time end is a date, not a charge: shown whenever the free days are known (typed on the box or
    // booking, or a company rate), even when no per-day rate is set yet
    expiryDateFormatted: tariff.hasRate || freeResolved.source !== 'none' ? formatDateStandard(expiry) : '—',
    expiryDateISO: tariff.hasRate || freeResolved.source !== 'none' ? `${y}-${m}-${d}` : '',
    daysRemaining,
    daysLeft: daysRemaining,
    elapsedDays: daysUsed,
    expiredDays: chargeableDays,
    hoursRemaining,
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
