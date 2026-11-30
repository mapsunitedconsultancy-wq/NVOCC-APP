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

export function getSystemDateISO(): string {
  return getSystemDate().toISOString().slice(0, 10);
}

/**
 * Formats any Date or ISO date string to standard format: DD-MMM-YYYY (e.g. 30-Nov-2026)
 */
export function formatDateStandard(dateInput?: string | Date | null): string {
  if (!dateInput) return '';
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (isNaN(d.getTime())) {
    // If string was formatted like "12 Oct 2026" or "12-10-2026"
    return String(dateInput);
  }
  const day = String(d.getDate()).padStart(2, '0');
  const month = MONTH_NAMES[d.getMonth()];
  const year = d.getFullYear();
  return `${day}-${month}-${year}`;
}

/**
 * Formats full human date: e.g. "Monday, 30 November 2026"
 */
export function formatFullDate(dateInput?: string | Date | null): string {
  const d = dateInput ? (typeof dateInput === 'string' ? new Date(dateInput) : dateInput) : getSystemDate();
  if (isNaN(d.getTime())) return '';
  const dayName = DAY_NAMES[d.getDay()];
  const day = d.getDate();
  const monthName = FULL_MONTH_NAMES[d.getMonth()];
  const year = d.getFullYear();
  return `${dayName}, ${day} ${monthName} ${year}`;
}

/**
 * Parses date strings in standard formats: "DD-MM-YYYY", "DD-MMM-YYYY", "YYYY-MM-DD", or ISO
 */
export function parseStandardDate(input: string | Date): Date {
  if (input instanceof Date) return input;
  if (!input) return new Date();

  // Handle DD-MM-YYYY
  if (/^\d{2}-\d{2}-\d{4}$/.test(input)) {
    const [d, m, y] = input.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  // Handle DD-MMM-YYYY (e.g. 25-Oct-2026)
  if (/^\d{2}-[a-zA-Z]{3}-\d{4}$/.test(input)) {
    const parts = input.split('-');
    const d = parseInt(parts[0], 10);
    const m = MONTH_NAMES.findIndex(mName => mName.toLowerCase() === parts[1].toLowerCase());
    const y = parseInt(parts[2], 10);
    if (m >= 0) return new Date(y, m, d);
  }

  return new Date(input);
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
  const d = typeof baseDate === 'string' ? new Date(baseDate) : new Date(baseDate.getTime());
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
  const d = dateInput ? (typeof dateInput === 'string' ? new Date(dateInput) : dateInput) : getSystemDate();
  const year = d.getFullYear();
  const month = d.getMonth(); // 0 = Jan, 3 = Apr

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
  const d = dateInput ? (typeof dateInput === 'string' ? new Date(dateInput) : dateInput) : getSystemDate();
  const year = d.getFullYear();
  const month = d.getMonth();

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
  const target = typeof targetDate === 'string' ? new Date(targetDate) : targetDate;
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

  const etd = typeof etdInput === 'string' ? new Date(etdInput) : etdInput;
  const eta = typeof etaInput === 'string' ? new Date(etaInput) : etaInput;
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

  const due = typeof dueDateInput === 'string' ? new Date(dueDateInput) : dueDateInput;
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
