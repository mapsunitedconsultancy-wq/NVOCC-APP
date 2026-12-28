/**
 * @license
 * MAPS NVOCC Pro — Dynamic System Clock & Maritime Time Utility Engine
 * Provides live server/client date synchronization, relative time offset seeding,
 * dynamic container risk & free-time calculation, journey progress, and financial year derivation.
 */

const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
];

const FULL_MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const DAY_NAMES = [
  'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'
];

/**
 * Returns current system time (injected clock)
 */
/**
 * Fix 11 J2: tests can fix the clock (setTestNow); the app never calls it, so production always reads the real time.
 */
// kept on globalThis so every copy of this module (a test runner can load it twice) reads the same test clock
const TEST_NOW_KEY = '__mapsTestNowMs';
export function setTestNow(date: Date | string | null): void {
  (globalThis as Record<string, unknown>)[TEST_NOW_KEY] = date === null ? undefined : new Date(date).getTime();
}

export function getSystemDate(): Date {
  const ms = (globalThis as Record<string, unknown>)[TEST_NOW_KEY];
  return typeof ms === 'number' ? new Date(ms) : new Date();
}

const IST_FIXED_SINCE = Date.UTC(1946, 0, 1);

function getIstDateParts(date: Date): {
  year: number;
  monthIndex: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
} {
  // Fix 14 T6: India has kept +05:30 with no summer time since 1946, so a sum gives the same answer as the slow
  // calendar below (this runs thousands of times a screen)
  if (date.getTime() >= IST_FIXED_SINCE) {
    const t = new Date(date.getTime() + 19_800_000);
    return { year: t.getUTCFullYear(), monthIndex: t.getUTCMonth(), day: t.getUTCDate(), hour: t.getUTCHours(), minute: t.getUTCMinutes(), second: t.getUTCSeconds(), weekday: t.getUTCDay() };
  }
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      weekday: 'short',
    }).formatToParts(date);
    const map: Record<string, string> = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    const dayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const hr = parseInt(map.hour || '0', 10);
    return {
      year: parseInt(map.year || String(date.getFullYear()), 10),
      monthIndex: parseInt(map.month || String(date.getMonth() + 1), 10) - 1,
      day: parseInt(map.day || String(date.getDate()), 10),
      hour: hr === 24 ? 0 : hr,
      minute: parseInt(map.minute || '0', 10),
      second: parseInt(map.second || '0', 10),
      weekday: dayMap[map.weekday || 'Sun'] ?? date.getDay(),
    };
  } catch {
    return {
      year: date.getFullYear(),
      monthIndex: date.getMonth(),
      day: date.getDate(),
      hour: date.getHours(),
      minute: date.getMinutes(),
      second: date.getSeconds(),
      weekday: date.getDay(),
    };
  }
}

/**
 * Formats any Date or date string as IST YYYY-MM-DD
 */
export function getSystemDateISO(dateInput?: string | Date | null): string {
  const d = dateInput ? parseStandardDate(dateInput) : getSystemDate();
  const safe = isNaN(d.getTime()) ? getSystemDate() : d;
  const ist = getIstDateParts(safe);
  return `${ist.year}-${String(ist.monthIndex + 1).padStart(2, '0')}-${String(ist.day).padStart(2, '0')}`;
}

/**
 * Formats IST time as HH:MM or HH:MM:SS
 */
export function formatSystemTime(dateInput?: Date | string | null, includeSeconds: boolean = false): string {
  const d = dateInput ? parseStandardDate(dateInput) : getSystemDate();
  const safe = isNaN(d.getTime()) ? getSystemDate() : d;
  const ist = getIstDateParts(safe);
  const hh = String(ist.hour).padStart(2, '0');
  const mm = String(ist.minute).padStart(2, '0');
  if (!includeSeconds) return `${hh}:${mm}`;
  const ss = String(ist.second).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

/**
 * Formats IST date and time as "DD MMM YYYY HH:MM" (e.g. "12 Dec 2026 00:45 IST")
 */
export function formatSystemTimestamp(dateInput?: Date | string | null, includeSeconds: boolean = false): string {
  const d = dateInput ? parseStandardDate(dateInput) : getSystemDate();
  const safe = isNaN(d.getTime()) ? getSystemDate() : d;
  const datePart = formatDateStandard(safe).replace(/-/g, ' ');
  return `${datePart} ${formatSystemTime(safe, includeSeconds)} IST`;
}

/**
 * Formats any Date or date string to local DD-MM-YYYY (e.g. "01-12-2026")
 */
export function formatDateDMY(dateInput?: string | Date | null): string {
  const d = dateInput ? parseStandardDate(dateInput) : getSystemDate();
  const safe = isNaN(d.getTime()) ? getSystemDate() : d;
  return `${String(safe.getDate()).padStart(2, '0')}-${String(safe.getMonth() + 1).padStart(2, '0')}-${safe.getFullYear()}`;
}

/**
 * Formats local ISO-like timestamp "YYYY-MM-DDTHH:MM" or "YYYY-MM-DDTHH:MM:SS"
 */
export function formatLocalDateTimeISO(dateInput?: Date | string | null, includeSeconds: boolean = false): string {
  const d = dateInput ? parseStandardDate(dateInput) : getSystemDate();
  const safe = isNaN(d.getTime()) ? getSystemDate() : d;
  return `${getSystemDateISO(safe)}T${formatSystemTime(safe, includeSeconds)}`;
}

/**
 * Returns full month name in local time (e.g. "December")
 */
export function getCurrentMonthName(dateInput?: Date | string | null): string {
  const d = dateInput ? parseStandardDate(dateInput) : getSystemDate();
  const safe = isNaN(d.getTime()) ? getSystemDate() : d;
  return FULL_MONTH_NAMES[safe.getMonth()];
}

/**
 * Formats any Date or ISO date string to standard format: DD-MMM-YYYY (e.g. 01-Dec-2026)
 */
export function formatDateStandard(dateInput?: string | Date | null): string {
  if (!dateInput) return '';
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
    const [y, m, d] = dateInput.trim().split('-').map(Number);
    return `${String(d).padStart(2, '0')}-${MONTH_NAMES[m - 1]}-${y}`;
  }
  const d = typeof dateInput === 'string' ? parseStandardDate(dateInput) : dateInput;
  if (isNaN(d.getTime())) {
    return String(dateInput);
  }
  const ist = getIstDateParts(d);
  const day = String(ist.day).padStart(2, '0');
  const month = MONTH_NAMES[ist.monthIndex];
  const year = ist.year;
  return `${day}-${month}-${year}`;
}

/**
 * Formats full human date: e.g. "Tuesday, 1 December 2026"
 */
export function formatFullDate(dateInput?: string | Date | null): string {
  const d = dateInput ? (typeof dateInput === 'string' ? parseStandardDate(dateInput) : dateInput) : getSystemDate();
  if (isNaN(d.getTime())) return '';
  const ist = getIstDateParts(d);
  const dayName = DAY_NAMES[ist.weekday];
  const day = ist.day;
  const monthName = FULL_MONTH_NAMES[ist.monthIndex];
  const year = ist.year;
  return `${dayName}, ${day} ${monthName} ${year}`;
}

const IST_OFFSET = '+05:30';

function makeIstDateTime(y: number, monthZeroIdx: number, d: number, hh = 0, mm = 0, ss = 0): Date {
  const iso = `${y}-${String(monthZeroIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}${IST_OFFSET}`;
  return new Date(iso);
}

/**
 * Parses date strings in standard formats: "DD-MM-YYYY", "DD-MMM-YYYY", "DD MMM YYYY", "YYYY-MM-DD", or ISO.
 * Any naive time component ("HH:MM(:SS)" without explicit TZ) is anchored strictly to Asia/Kolkata (+05:30).
 */
export function parseStandardDate(input: string | Date): Date {
  if (input instanceof Date) return new Date(input.getTime());
  if (!input) return new Date();

  const trimmed = input.trim();

  // Handle YYYY-MM-DD as local midnight (avoid UTC shift)
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  // Handle naive ISO datetime without TZ suffix ("YYYY-MM-DD HH:MM(:SS)" or "YYYY-MM-DDTHH:MM(:SS)") as IST
  const isoNaive = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (isoNaive) {
    return makeIstDateTime(
      parseInt(isoNaive[1], 10),
      parseInt(isoNaive[2], 10) - 1,
      parseInt(isoNaive[3], 10),
      parseInt(isoNaive[4], 10),
      parseInt(isoNaive[5], 10),
      isoNaive[6] ? parseInt(isoNaive[6], 10) : 0
    );
  }

  // Handle DD-MM-YYYY with optional time (IST when time present)
  const dmyMatch = trimmed.match(/^(\d{2})-(\d{2})-(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (dmyMatch) {
    const d = parseInt(dmyMatch[1], 10);
    const m = parseInt(dmyMatch[2], 10) - 1;
    const y = parseInt(dmyMatch[3], 10);
    if (dmyMatch[4]) {
      return makeIstDateTime(y, m, d, parseInt(dmyMatch[4], 10), parseInt(dmyMatch[5], 10), dmyMatch[6] ? parseInt(dmyMatch[6], 10) : 0);
    }
    return new Date(y, m, d);
  }

  // Handle DD-MMM-YYYY with optional time (e.g. 25-Oct-2026 or 13-Dec-2026 12:00)
  const dmmmyMatch = trimmed.match(/^(\d{1,2})-([a-zA-Z]{3})-(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (dmmmyMatch) {
    const d = parseInt(dmmmyMatch[1], 10);
    const m = MONTH_NAMES.findIndex(mName => mName.toLowerCase() === dmmmyMatch[2].toLowerCase());
    const y = parseInt(dmmmyMatch[3], 10);
    if (m >= 0) {
      if (dmmmyMatch[4]) {
        return makeIstDateTime(y, m, d, parseInt(dmmmyMatch[4], 10), parseInt(dmmmyMatch[5], 10), dmmmyMatch[6] ? parseInt(dmmmyMatch[6], 10) : 0);
      }
      return new Date(y, m, d);
    }
  }

  // Handle "DD MMM YYYY" or "D MMM YYYY" with optional "HH:MM(:SS)" (anchored to IST when time present)
  const spaceMatch = trimmed.match(/^(\d{1,2})\s+([a-zA-Z]{3})\s+(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (spaceMatch) {
    const d = parseInt(spaceMatch[1], 10);
    const m = MONTH_NAMES.findIndex(mName => mName.toLowerCase() === spaceMatch[2].toLowerCase());
    const y = parseInt(spaceMatch[3], 10);
    if (m >= 0) {
      if (spaceMatch[4]) {
        return makeIstDateTime(y, m, d, parseInt(spaceMatch[4], 10), parseInt(spaceMatch[5], 10), spaceMatch[6] ? parseInt(spaceMatch[6], 10) : 0);
      }
      return new Date(y, m, d);
    }
  }

  return new Date(trimmed);
}

/**
 * Returns dynamic day greeting based on IST hour (Asia/Kolkata)
 */
export function getTimeOfDayGreeting(): string {
  const hour = getIstDateParts(getSystemDate()).hour;
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * Real calendar date arithmetic: adds `days` to `baseDate`, rolling months/years properly
 */
export function addDays(baseDate: string | Date, days: number): Date {
  const parsed = typeof baseDate === 'string' ? parseStandardDate(baseDate) : new Date(baseDate.getTime());
  const d = isNaN(parsed.getTime()) ? getSystemDate() : parsed;
  d.setDate(d.getDate() + days);
  return d;
}

export function addDaysFormatted(baseDate: string | Date, days: number): string {
  return formatDateStandard(addDays(baseDate, days));
}

/**
 * Returns Indian Financial Year string (Apr–Mar), e.g. '26-27'
 */
export function getCurrentFinancialYear(dateInput?: string | Date): string {
  const d = dateInput ? (typeof dateInput === 'string' ? parseStandardDate(dateInput) : dateInput) : getSystemDate();
  const safe = isNaN(d.getTime()) ? getSystemDate() : d;
  const year = safe.getFullYear();
  const month = safe.getMonth(); // 0 = Jan, 3 = Apr

  let startYear = year;
  let endYear = year + 1;

  if (month < 3) {
    // Jan-Mar belongs to previous financial year
    startYear = year - 1;
    endYear = year;
  }

  const shortStart = String(startYear).slice(-2);
  const shortEnd = String(endYear).slice(-2);

  return `${shortStart}-${shortEnd}`;
}

export function getCurrentFinancialYearFull(dateInput?: string | Date): string {
  const d = dateInput ? (typeof dateInput === 'string' ? parseStandardDate(dateInput) : dateInput) : getSystemDate();
  const safe = isNaN(d.getTime()) ? getSystemDate() : d;
  const year = safe.getFullYear();
  const month = safe.getMonth();

  let startYear = year;
  let endYear = year + 1;

  if (month < 3) {
    startYear = year - 1;
    endYear = year;
  }

  return `FY ${startYear}-${endYear}`;
}

/**
 * Calculates remaining hours from now to a target date
 */
export function calculateRemainingHours(targetDate: string | Date, fromDate?: Date): number {
  const target = typeof targetDate === 'string' ? parseStandardDate(targetDate) : targetDate;
  const now = fromDate || getSystemDate();
  if (isNaN(target.getTime())) return 0;
  const diffMs = target.getTime() - now.getTime();
  return Math.round(diffMs / (1000 * 60 * 60));
}

export type RiskLevel = 'Safe' | 'Watch' | 'Critical' | 'Overdue';

export interface ContainerRiskResult {
  riskLevel: RiskLevel;
  remainingHours: number;
  displayText: string;
  badgeText: string;
  badgeClass: string;
  colorClass: string;
}

/**
 * Single source of truth for container dwell / detention risk level
 */
export function evaluateContainerRisk(freeTimeEnd: string | Date, fromDate?: Date): ContainerRiskResult {
  const remainingHours = calculateRemainingHours(freeTimeEnd, fromDate);

  if (remainingHours <= 0) {
    const expiredHours = Math.abs(remainingHours);
    const expiredDays = Math.max(1, Math.floor(expiredHours / 24));
    const displayText =
      expiredHours >= 24
        ? `Expired ${expiredDays} day${expiredDays === 1 ? '' : 's'} ago`
        : `EXPIRED (${expiredHours}h ago)`;
    return {
      riskLevel: 'Overdue',
      remainingHours,
      displayText,
      badgeText: '🔴 CRITICAL (EXPIRED)',
      badgeClass: 'bg-rose-950 text-rose-300 border border-rose-800',
      colorClass: 'text-rose-400'
    };
  }

  const days = Math.floor(remainingHours / 24);
  const hours = remainingHours % 24;
  const displayText = `${days}d ${hours}h remaining`;

  if (remainingHours <= 72) {
    return {
      riskLevel: remainingHours <= 24 ? 'Critical' : 'Watch',
      remainingHours,
      displayText,
      badgeText: remainingHours <= 24 ? '🟠 WATCH (<24H)' : '🟡 WATCH (1-3D)',
      badgeClass: 'bg-amber-950 text-amber-300 border border-amber-800',
      colorClass: 'text-amber-400'
    };
  }

  return {
    riskLevel: 'Safe',
    remainingHours,
    displayText,
    badgeText: '🟢 SAFE',
    badgeClass: 'bg-emerald-950 text-emerald-300 border border-emerald-800',
    colorClass: 'text-emerald-400'
  };
}

/**
 * Calculates journey progress percentage strictly from dates and status
 */
export function calculateJourneyProgress(
  etdInput: string | Date,
  etaInput: string | Date,
  status: string
): { percentage: number; dayProgress: string } {
  if (status.toUpperCase() === 'DELIVERED') {
    return { percentage: 100, dayProgress: 'Delivered · 100%' };
  }

  const etd = typeof etdInput === 'string' ? parseStandardDate(etdInput) : etdInput;
  const eta = typeof etaInput === 'string' ? parseStandardDate(etaInput) : etaInput;
  const now = getSystemDate();

  if (isNaN(etd.getTime()) || isNaN(eta.getTime()) || eta <= etd) {
    return { percentage: 0, dayProgress: 'Scheduled' };
  }

  const totalDuration = eta.getTime() - etd.getTime();
  const elapsed = now.getTime() - etd.getTime();

  const totalDays = Math.max(1, Math.round(totalDuration / (1000 * 86400)));
  const currentDay = Math.max(1, Math.min(totalDays, Math.round(elapsed / (1000 * 86400))));

  if (elapsed <= 0) {
    return { percentage: 0, dayProgress: `At Origin Port (0/${totalDays}d)` };
  }

  const fraction = Math.min(1, Math.max(0, elapsed / totalDuration));
  const percentage = Math.round(fraction * 100);

  return {
    percentage,
    dayProgress: `Day ${currentDay}/${totalDays} · ${percentage}%`
  };
}

/**
 * Dynamic invoice aging calculation
 */
export function calculateInvoiceAging(dueDateInput: string | Date, isPaid: boolean = false): {
  isOverdue: boolean;
  daysOverdue: number;
  agingBucket: 'Current' | '0-30' | '31-60' | '61-90' | '90+';
  computedStatus: 'Paid' | 'Overdue' | 'Issued';
} {
  if (isPaid) {
    return {
      isOverdue: false,
      daysOverdue: 0,
      agingBucket: 'Current',
      computedStatus: 'Paid'
    };
  }

  const due = typeof dueDateInput === 'string' ? parseStandardDate(dueDateInput) : dueDateInput;
  const now = getSystemDate();

  if (isNaN(due.getTime())) {
    return {
      isOverdue: false,
      daysOverdue: 0,
      agingBucket: 'Current',
      computedStatus: 'Issued'
    };
  }

  const diffMs = now.getTime() - due.getTime();
  const daysOverdue = Math.floor(diffMs / (1000 * 86400));

  if (daysOverdue <= 0) {
    return {
      isOverdue: false,
      daysOverdue: 0,
      agingBucket: 'Current',
      computedStatus: 'Issued'
    };
  }

  let agingBucket: '0-30' | '31-60' | '61-90' | '90+';
  if (daysOverdue <= 30) agingBucket = '0-30';
  else if (daysOverdue <= 60) agingBucket = '31-60';
  else if (daysOverdue <= 90) agingBucket = '61-90';
  else agingBucket = '90+';

  return {
    isOverdue: true,
    daysOverdue,
    agingBucket,
    computedStatus: 'Overdue'
  };
}

/**
 * Fix 9 E13: an audit / event time shown in one way ("23 Dec 2026 14:05 IST"). A value that cannot be read is shown as it
 * was saved, and a missing one as '—' (never replaced by the current time).
 */
export function auditTimeText(value?: string | Date | null): string {
  if (value === null || value === undefined || String(value).trim() === '') return '—';
  // Fix 14: shown as 28-Dec-2026 10:05 IST like every other date (the saved label is "28 Dec 2026 10:05 IST")
  const dashed = (t: string) => t.replace(/^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})/, '$1-$2-$3');
  if (typeof value === 'string' && /\bIST$/.test(value.trim())) return dashed(value.trim());
  const d = parseStandardDate(value as any);
  if (isNaN(d.getTime())) return String(value);
  return dashed(formatSystemTimestamp(d));
}
