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
  const dt = typeof target === 'string' ? parseStandardDate(target) : target;
  if (isNaN(dt.getTime())) return 0;
  return Math.round((dt.getTime() - getNow().getTime()) / 3600000);
}

/**
 * Parses cutoff strings like "DD Mon YYYY HH:MM", "YYYY-MM-DD HH:MM", "DD-MM-YYYY HH:MM", or date-only.
 */
export function parseCutoffDateTime(raw?: string): Date | null {
  const s = (raw || '').trim();
  if (!s) return null;
  const timeMatch = s.match(/\b(\d{1,2}):(\d{2})\b/);
  const hh = timeMatch ? Math.min(23, Number(timeMatch[1])) : 17;
  const mm = timeMatch ? Math.min(59, Number(timeMatch[2])) : 0;
  const datePart = s.replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/, '').trim();
  const parsed = parseStandardDate(datePart || s);
  if (isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), hh, mm, 0, 0);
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
    return { passed: false, arrived, text: arrived ? (actualArrival || 'Arrived') : 'Pending ETA' };
  }
  const etaDate = parseStandardDate(eta);
  const etaPassed = !isNaN(etaDate.getTime()) && daysBetween(getToday(), etaDate) < 0;
  if (etaPassed && !arrived) {
    return { passed: true, arrived: false, text: 'ETA passed, awaiting arrival update' };
  }
  if (arrived) {
    return { passed: false, arrived: true, text: actualArrival || eta };
  }
  return { passed: false, arrived: false, text: `Expected: ${eta}` };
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
