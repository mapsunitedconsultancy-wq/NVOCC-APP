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
export function getSystemDate(): Date {
  return new Date();
}

/**
 * Formats any Date or date string as local YYYY-MM-DD (no UTC timezone drift)
 */
export function getSystemDateISO(dateInput?: string | Date | null): string {
  const d = dateInput ? parseStandardDate(dateInput) : getSystemDate();
  if (isNaN(d.getTime())) {
    const now = getSystemDate();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Formats local time as HH:MM or HH:MM:SS
 */
export function formatSystemTime(dateInput?: Date | string | null, includeSeconds: boolean = false): string {
  const d = dateInput ? parseStandardDate(dateInput) : getSystemDate();
  const safe = isNaN(d.getTime()) ? getSystemDate() : d;
  const hh = String(safe.getHours()).padStart(2, '0');
  const mm = String(safe.getMinutes()).padStart(2, '0');
  if (!includeSeconds) return `${hh}:${mm}`;
  const ss = String(safe.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

/**
 * Formats local date and time as "DD MMM YYYY HH:MM" (e.g. "01 Dec 2026 22:35")
 */
export function formatSystemTimestamp(dateInput?: Date | string | null, includeSeconds: boolean = false): string {
  const d = dateInput ? parseStandardDate(dateInput) : getSystemDate();
  const safe = isNaN(d.getTime()) ? getSystemDate() : d;
  const datePart = formatDateStandard(safe).replace(/-/g, ' ');
  return `${datePart} ${formatSystemTime(safe, includeSeconds)}`;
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
  const d = typeof dateInput === 'string' ? parseStandardDate(dateInput) : dateInput;
  if (isNaN(d.getTime())) {
    return String(dateInput);
  }
  const day = String(d.getDate()).padStart(2, '0');
  const month = MONTH_NAMES[d.getMonth()];
  const year = d.getFullYear();
  return `${day}-${month}-${year}`;
}

/**
 * Formats full human date: e.g. "Tuesday, 1 December 2026"
 */
export function formatFullDate(dateInput?: string | Date | null): string {
  const d = dateInput ? (typeof dateInput === 'string' ? parseStandardDate(dateInput) : dateInput) : getSystemDate();
  if (isNaN(d.getTime())) return '';
  const dayName = DAY_NAMES[d.getDay()];
  const day = d.getDate();
  const monthName = FULL_MONTH_NAMES[d.getMonth()];
  const year = d.getFullYear();
  return `${dayName}, ${day} ${monthName} ${year}`;
}

/**
 * Parses date strings in standard formats: "DD-MM-YYYY", "DD-MMM-YYYY", "DD MMM YYYY", "YYYY-MM-DD", or ISO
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

  // Handle DD-MM-YYYY
  if (/^\d{2}-\d{2}-\d{4}$/.test(trimmed)) {
    const [d, m, y] = trimmed.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  // Handle DD-MMM-YYYY (e.g. 25-Oct-2026)
  if (/^\d{1,2}-[a-zA-Z]{3}-\d{4}$/.test(trimmed)) {
    const parts = trimmed.split('-');
    const d = parseInt(parts[0], 10);
    const m = MONTH_NAMES.findIndex(mName => mName.toLowerCase() === parts[1].toLowerCase());
    const y = parseInt(parts[2], 10);
    if (m >= 0) return new Date(y, m, d);
  }

  // Handle "DD MMM YYYY" or "D MMM YYYY" with optional "HH:MM(:SS)"
  const spaceMatch = trimmed.match(/^(\d{1,2})\s+([a-zA-Z]{3})\s+(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (spaceMatch) {
    const d = parseInt(spaceMatch[1], 10);
    const m = MONTH_NAMES.findIndex(mName => mName.toLowerCase() === spaceMatch[2].toLowerCase());
    const y = parseInt(spaceMatch[3], 10);
    const hh = spaceMatch[4] ? parseInt(spaceMatch[4], 10) : 0;
    const mm = spaceMatch[5] ? parseInt(spaceMatch[5], 10) : 0;
    const ss = spaceMatch[6] ? parseInt(spaceMatch[6], 10) : 0;
    if (m >= 0) return new Date(y, m, d, hh, mm, ss);
  }

  return new Date(trimmed);
}

/**
 * Returns dynamic day greeting based on local hour
 */
export function getTimeOfDayGreeting(): string {
  const hour = getSystemDate().getHours();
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
    return {
      riskLevel: 'Overdue',
      remainingHours,
      displayText: `EXPIRED (${expiredHours}h ago)`,
      badgeText: '⚫ OVERDUE',
      badgeClass: 'bg-rose-950 text-rose-300 border border-rose-800',
      colorClass: 'text-rose-400'
    };
  }

  const days = Math.floor(remainingHours / 24);
  const hours = remainingHours % 24;
  const displayText = `${days}d ${hours}h remaining`;

  if (remainingHours <= 24) {
    return {
      riskLevel: 'Critical',
      remainingHours,
      displayText,
      badgeText: '🔴 CRITICAL',
      badgeClass: 'bg-rose-950 text-rose-300 border border-rose-800',
      colorClass: 'text-rose-400'
    };
  }

  if (remainingHours <= 72) {
    return {
      riskLevel: 'Watch',
      remainingHours,
      displayText,
      badgeText: '🟡 WATCH',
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
  agingBucket: 'Current' | '1-15' | '16-30' | '31-60' | '60+';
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

  let agingBucket: '1-15' | '16-30' | '31-60' | '60+';
  if (daysOverdue <= 15) agingBucket = '1-15';
  else if (daysOverdue <= 30) agingBucket = '16-30';
  else if (daysOverdue <= 60) agingBucket = '31-60';
  else agingBucket = '60+';

  return {
    isOverdue: true,
    daysOverdue,
    agingBucket,
    computedStatus: 'Overdue'
  };
}
