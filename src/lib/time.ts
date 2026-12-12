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
