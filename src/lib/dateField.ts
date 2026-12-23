/**
 * Fix 9 C2 (W4): ETD, ETA and cut-offs are picked with real date / date-time pickers.
 * The value kept on the job stays in the job's date format ("28-Dec-2026", cut-offs "25-Dec-2026 18:00"),
 * so every other screen keeps showing it the same way; old typed text still loads.
 */
import { parseCutoffDateTime } from './time';
import { formatDateStandard, parseStandardDate } from '../utils/systemClock';

const pad = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Saved value -> "YYYY-MM-DD" for <input type="date">, or '' when it cannot be read. */
export function toDateInputValue(saved: string | null | undefined): string {
  const s = String(saved || '').trim();
  if (!s) return '';
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = /^(\d{1,2})[-\s]([A-Za-z]{3})[-\s](\d{4})/.exec(s);
  if (dmy) {
    const m = MONTHS.findIndex(x => x.toLowerCase() === dmy[2].toLowerCase());
    if (m >= 0) return `${dmy[3]}-${pad(m + 1)}-${pad(Number(dmy[1]))}`;
  }
  const d = parseStandardDate(s);
  if (isNaN(d.getTime())) return '';
  const f = formatDateStandard(d);
  return toDateInputValue(f) || '';
}

/** "YYYY-MM-DD" from the picker -> "DD-MMM-YYYY" kept on the job; '' stays ''. */
export function fromDateInputValue(v: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDateStandard(v) : '';
}

/** Saved cut-off -> "YYYY-MM-DDTHH:mm" for <input type="datetime-local">, or ''. */
export function toDateTimeInputValue(saved: string | null | undefined): string {
  const s = String(saved || '').trim();
  if (!s) return '';
  const datePart = toDateInputValue(s);
  if (!datePart) {
    const dt = parseCutoffDateTime(s);
    if (!dt) return '';
    const f = formatDateStandard(dt);
    const t = /(\d{1,2}):(\d{2})/.exec(s);
    const day = toDateInputValue(f);
    return day ? `${day}T${t ? `${pad(Number(t[1]))}:${t[2]}` : '00:00'}` : '';
  }
  const t = /(?:T|\s)(\d{1,2}):(\d{2})/.exec(s);
  return `${datePart}T${t ? `${pad(Number(t[1]))}:${t[2]}` : '00:00'}`;
}

/** "YYYY-MM-DDTHH:mm" from the picker -> "DD-MMM-YYYY HH:mm"; '' stays ''. */
export function fromDateTimeInputValue(v: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(v);
  return m ? `${formatDateStandard(m[1])} ${m[2]}:${m[3]}` : '';
}
