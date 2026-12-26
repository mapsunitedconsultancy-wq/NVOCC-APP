/**
 * Canonical date/time helper for MAPS NVOCC Pro.
 * Rule 3: "Today" comes from ONE helper: getToday() returning 00:00 Asia/Kolkata for the current moment.
 */
import {
  getSystemDate,
  getSystemDateISO,
  parseStandardDate,
  addDays,
  addDaysFormatted,
  formatDateStandard,
  formatDateDMY,
  formatSystemTimestamp,
  formatLocalDateTimeISO,
  getCurrentFinancialYear,
  getCurrentFinancialYearFull,
  evaluateContainerRisk,
  calculateJourneyProgress,
  calculateInvoiceAging,
} from '../utils/systemClock';

/**
 * Returns the current live Date instant.
 */
export function getNow(): Date {
  return new Date();
}

/**
 * Returns a Date representing 00:00:00 in Asia/Kolkata (IST) for the current moment,
 * constructed at call time via Intl (never a fixed constant).
 */
export function getToday(): Date {
  const now = getNow();
  const iso = getSystemDateISO(now); // YYYY-MM-DD in Asia/Kolkata
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

/**
 * Returns whole calendar days from date `a` to date `b` (`b - a`).
 * Positive means `b` is in the future relative to `a`; negative means `b` is in the past.
 */
export function daysBetween(a: string | Date, b: string | Date): number {
  const da = typeof a === 'string' ? parseStandardDate(a) : new Date(a.getTime());
  const db = typeof b === 'string' ? parseStandardDate(b) : new Date(b.getTime());
  if (isNaN(da.getTime()) || isNaN(db.getTime())) return 0;
  const ua = Date.UTC(da.getFullYear(), da.getMonth(), da.getDate());
  const ub = Date.UTC(db.getFullYear(), db.getMonth(), db.getDate());
  return Math.round((ub - ua) / 86400000);
}

/**
 * Returns remaining hours from `getNow()` until `target` (`target - now`).
 * Negative if `target` is already in the past.
 */
export function hoursUntil(target: string | Date): number {
  const dt = typeof target === 'string' ? (parseCutoffDateTime(target) || parseStandardDate(target)) : target;
  if (isNaN(dt.getTime())) return 0;
  return Math.round((dt.getTime() - getNow().getTime()) / 3600000);
}

const CUTOFF_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * Parses cutoff strings like "DD Mon YYYY HH:MM", "YYYY-MM-DD HH:MM", "DD-MMM HH:MM",
 * or ISO timestamps. Naive stored dates/times are strictly anchored to Asia/Kolkata (+05:30),
 * never browser-local or UTC.
 */
export function parseCutoffDateTime(raw?: string): Date | null {
  const s = (raw || '').trim();
  if (!s) return null;

  // 1. Explicit ISO timestamp with timezone offset ("Z" or ±HH:MM / ±HHMM)
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const dt = new Date(s);
    return isNaN(dt.getTime()) ? null : dt;
  }

  const timeMatch = s.match(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/);
  const hh = timeMatch ? Math.min(23, Number(timeMatch[1])) : 17;
  const mm = timeMatch ? Math.min(59, Number(timeMatch[2])) : 0;
  const ss = timeMatch?.[3] ? Math.min(59, Number(timeMatch[3])) : 0;
  const datePart = s
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/, '')
    .replace(/\b(?:IST|UTC|GMT)\b/gi, '')
    .replace(/[T,]+/g, ' ')
    .trim();

  let year: number | null = null;
  let monthIndex: number | null = null;
  let day: number | null = null;

  // Support "DD-MMM" or "DD MMM" without year (e.g., "13-Dec 12:00")
  const shortMonthMatch = datePart.match(/^(\d{1,2})[-\s]([a-zA-Z]{3})$/);
  if (shortMonthMatch) {
    const mIdx = CUTOFF_MONTHS.indexOf(shortMonthMatch[2].toLowerCase());
    if (mIdx >= 0) {
      year = getToday().getFullYear();
      monthIndex = mIdx;
      day = parseInt(shortMonthMatch[1], 10);
    }
  }

  if (year === null) {
    const parsed = parseStandardDate(datePart || s);
    if (!isNaN(parsed.getTime())) {
      year = parsed.getFullYear();
      monthIndex = parsed.getMonth();
      day = parsed.getDate();
    }
  }

  if (year === null || monthIndex === null || day === null) return null;
  const iso = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}+05:30`;
  const result = new Date(iso);
  return isNaN(result.getTime()) ? null : result;
}

export function formatCutoffCountdown(
  raw?: string,
  now: Date = getNow()
): {
  dt: Date | null;
  diffMs: number;
  isPast: boolean;
  isOverdue: boolean;
  isUrgent48h: boolean;
  days: number;
  hours: number;
  minutes: number;
  critical: boolean;
} | null {
  const dt = parseCutoffDateTime(raw);
  if (!dt) return null;
  const diffMs = dt.getTime() - now.getTime();
  const absMs = Math.abs(diffMs);
  const totalMins = Math.floor(absMs / 60000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const minutes = totalMins % 60;
  const isPast = diffMs <= 0;
  return {
    dt,
    diffMs,
    isPast,
    isOverdue: isPast,
    isUrgent48h: !isPast && diffMs <= 48 * 3600000,
    days,
    hours,
    minutes,
    critical: isPast || diffMs <= 24 * 3600000,
  };
}

/** A6: every date shown to a person is DD-MMM-YYYY; text that is not a date is shown as typed. */
function fmtDisplayDate(raw?: string): string {
  const t = (raw || '').trim();
  if (!t) return '';
  const d = parseStandardDate(t);
  return isNaN(d.getTime()) ? t : formatDateStandard(d);
}

/**
 * Shared ETA status formatter (Round 3 Item 6):
 * If ETA < today and no arrival is recorded, show "ETA passed, awaiting arrival update".
 */
export function formatEtaDisplay(
  eta?: string,
  status?: string,
  actualArrival?: string
): { passed: boolean; arrived: boolean; text: string } {
  const st = String(status || '').toLowerCase();
  const arrived = Boolean(actualArrival && actualArrival.trim()) || st === 'discharged' || st === 'destination_cfs' || st === 'delivered';
  if (!eta || !eta.trim()) {
    return { passed: false, arrived, text: arrived ? (fmtDisplayDate(actualArrival) || 'Arrived') : 'Pending ETA' };
  }
  const etaDate = parseStandardDate(eta);
  const etaPassed = !isNaN(etaDate.getTime()) && daysBetween(getToday(), etaDate) < 0;
  if (etaPassed && !arrived) {
    return { passed: true, arrived: false, text: 'ETA passed, awaiting arrival update' };
  }
  if (arrived) {
    return { passed: false, arrived: true, text: fmtDisplayDate(actualArrival) || fmtDisplayDate(eta) };
  }
  return { passed: false, arrived: false, text: `Expected: ${fmtDisplayDate(eta)}` };
}

/**
 * Single source of truth for customer & operator tracking milestone status (T2).
 * Never leaves a job showing "Booked" once an actual ATD departure, discharge,
 * or delivery milestone has been recorded.
 */
export function deriveTrackingStatus(shipment: {
  status: string;
  atd?: string;
  actualArrival?: string;
  events?: Array<{ title: string; description?: string }>;
}): string {
  const customerEvents = (shipment.events || []).filter(
    ev => !/quote|margin|buy cost|internal|profit/i.test(`${ev.title} ${ev.description || ''}`)
  );
  const hasDeliveredEvent = customerEvents.some(e => /deliver/i.test(e.title));
  const hasDischargedEvent = Boolean(shipment.actualArrival && shipment.actualArrival.trim()) || customerEvents.some(e => /discharg|arrived/i.test(e.title));
  const hasSailedEvent = Boolean(shipment.atd && shipment.atd.trim()) || customerEvents.some(e => /sailed|vessel departed|onboard|loaded on/i.test(e.title));

  if (shipment.status === 'delivered' || hasDeliveredEvent) return 'delivered';
  if (shipment.status === 'discharged' || hasDischargedEvent) return 'discharged';
  if (hasSailedEvent && ['booked', 'at_cfs', 'customs_cleared', 'at_port', 'loaded'].includes(shipment.status)) return 'sailed';
  return shipment.status;
}

/**
 * Validates that every operational cutoff (CY, SI, VGM, Doc) occurs on or before voyage ETD (G1).
 */
export function validateCutoffsBeforeEtd(
  etd: string | undefined,
  cutoffs: { cyCutoff?: string; siCutoff?: string; vgmCutoff?: string; docCutoff?: string }
): string[] {
  if (!etd || !etd.trim()) return [];
  const etdDate = parseStandardDate(etd);
  if (isNaN(etdDate.getTime())) return [];
  const etdIso = formatDateStandard(etdDate);

  const violations: string[] = [];
  const entries: Array<[string, string | undefined]> = [
    ['CY Gate-In Cutoff', cutoffs.cyCutoff],
    ['SI Cutoff', cutoffs.siCutoff],
    ['VGM Cutoff', cutoffs.vgmCutoff],
    ['Doc Cutoff', cutoffs.docCutoff],
  ];
  for (const [label, val] of entries) {
    if (!val || !val.trim()) continue;
    const cutoffDt = parseCutoffDateTime(val) || parseStandardDate(val);
    if (!isNaN(cutoffDt.getTime()) && daysBetween(cutoffDt, etdDate) < 0) {
      violations.push(`${label} (${val}) falls after voyage ETD (${etdIso})`);
    }
  }
  return violations;
}

/**
 * Detects jobs whose status has fallen behind the linked sailing/vessel departure (G1).
 */
export function isJobStatusBehindVoyage(
  shipment: {
    status: string;
    atd?: string;
    etd?: string;
    vesselName?: string;
    voyageNumber?: string;
    events?: Array<{ title: string; description?: string }>;
  },
  sailings: Array<{ vesselName?: string; voyageNo?: string; atd?: string; etd?: string; status?: string }> = []
): boolean {
  const preSailStatuses = ['booked', 'at_cfs', 'customs_cleared', 'at_port', 'loaded'];
  if (!preSailStatuses.includes((shipment.status || '').toLowerCase())) return false;

  const matchingSailing = sailings.find(
    s =>
      s.vesselName &&
      shipment.vesselName &&
      s.vesselName.trim().toUpperCase() === shipment.vesselName.trim().toUpperCase() &&
      (!s.voyageNo || !shipment.voyageNumber || s.voyageNo.trim().toUpperCase() === shipment.voyageNumber.trim().toUpperCase())
  );

  const effectiveAtd = shipment.atd || matchingSailing?.atd;
  if (effectiveAtd && effectiveAtd.trim()) return true;

  if (matchingSailing && String(matchingSailing.status || '').toUpperCase() === 'SAILED') return true;

  const hasSailedMilestone = (shipment.events || []).some(e =>
    /sailed|vessel departed|onboard|loaded on/i.test(`${e.title} ${e.description || ''}`)
  );
  if (hasSailedMilestone) {
    const rawEtd = matchingSailing?.etd || shipment.etd;
    if (rawEtd && rawEtd.trim()) {
      const etdDate = parseStandardDate(rawEtd);
      if (!isNaN(etdDate.getTime()) && daysBetween(getToday(), etdDate) < 0) {
        return true;
      }
    }
  }

  return false;
}

/**
 * G1: voyage date flags for a job. ONE function used by every screen.
 *  - behindVoyage: job still pre-sail although the voyage already departed OR its ETD has passed.
 *  - arrivalNotUpdated: voyage ETA has passed but no arrival has been recorded.
 * The voyage (linked sailing) dates win over the job's own copies when both exist.
 * "Passed" means before today in Asia/Kolkata (never the same day).
 */
export function getVoyageDateFlags(
  shipment: {
    status: string;
    atd?: string;
    etd?: string;
    eta?: string;
    actualArrival?: string;
    vesselName?: string;
    voyageNumber?: string;
    events?: Array<{ title: string; description?: string }>;
  },
  sailings: Array<{ vesselName?: string; voyageNo?: string; atd?: string; etd?: string; eta?: string; status?: string }> = []
): { behindVoyage: boolean; etdPassed: boolean; arrivalNotUpdated: boolean; etaPassed: boolean } {
  const status = String(shipment.status || '').toLowerCase();
  const preSail = ['booked', 'at_cfs', 'customs_cleared', 'at_port', 'loaded'].includes(status);
  const matching = sailings.find(
    s =>
      s.vesselName &&
      shipment.vesselName &&
      s.vesselName.trim().toUpperCase() === shipment.vesselName.trim().toUpperCase() &&
      (!s.voyageNo || !shipment.voyageNumber || s.voyageNo.trim().toUpperCase() === shipment.voyageNumber.trim().toUpperCase())
  );
  const passed = (raw?: string): boolean => {
    if (!raw || !raw.trim()) return false;
    const d = parseStandardDate(raw);
    return !isNaN(d.getTime()) && daysBetween(getToday(), d) < 0;
  };
  const etdPassed = passed(matching?.etd || shipment.etd);
  const behindVoyage = preSail && (isJobStatusBehindVoyage(shipment, sailings) || etdPassed);

  const arrived =
    Boolean(shipment.actualArrival && shipment.actualArrival.trim()) ||
    ['discharged', 'destination_cfs', 'delivered', 'cancelled'].includes(status);
  const etaPassed = passed(matching?.eta || shipment.eta);
  return { behindVoyage, etdPassed, etaPassed, arrivalNotUpdated: etaPassed && !arrived };
}

/**
 * B14: ONE predicate for "pre-sail on a departed voyage", so the Dashboard and the Intelligence desk show the same
 * count (was 9 vs 11). "Pre-sail on a departed voyage" is an export concept — imports are never flagged here —
 * and otherwise follows getVoyageDateFlags().behindVoyage. Pass already-active jobs (isActiveShipment).
 */
export function isBehindVoyageJob(
  shipment: { status: string; jobType?: string; atd?: string; etd?: string; vesselName?: string; voyageNumber?: string; events?: Array<{ title: string; description?: string }> },
  sailings: Array<{ vesselName?: string; voyageNo?: string; atd?: string; etd?: string; status?: string }> = []
): boolean {
  if (String(shipment.jobType || '').toLowerCase() === 'import') return false;
  return getVoyageDateFlags(shipment as any, sailings).behindVoyage;
}

export {
  getSystemDate,
  getSystemDateISO,
  parseStandardDate,
  addDays,
  addDaysFormatted,
  formatDateStandard,
  formatDateDMY,
  formatSystemTimestamp,
  formatLocalDateTimeISO,
  getCurrentFinancialYear,
  getCurrentFinancialYearFull,
  evaluateContainerRisk,
  calculateJourneyProgress,
  calculateInvoiceAging,
};

/**
 * "Next cutoffs" rule for the Dashboard: ONLY cutoffs that are still in the future (compared in IST, as exact
 * moments), soonest first. A cutoff that has already passed is never listed.
 */
export function pickUpcomingCutoffs<T extends { diffMs: number; isPast: boolean }>(candidates: T[], limit = 3): T[] {
  return candidates
    .filter(c => !c.isPast && c.diffMs > 0)
    .sort((a, b) => a.diffMs - b.diffMs)
    .slice(0, limit);
}
