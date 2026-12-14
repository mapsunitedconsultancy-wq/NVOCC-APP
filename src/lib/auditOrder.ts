import { parseCutoffDateTime, parseStandardDate } from './time';

/** Real moment (milliseconds) of an audit timestamp such as "14 Dec 2026 16:05 IST" or an ISO time. 0 when unreadable. */
export function auditTimeValue(ts?: string | null): number {
  const raw = (ts || '').trim();
  if (!raw) return 0;
  const direct = parseCutoffDateTime(raw) || parseStandardDate(raw);
  const t = direct ? direct.getTime() : NaN;
  return isNaN(t) ? 0 : t;
}

/**
 * ONE ordering rule for every audit view: newest first by the real timestamp.
 * Entries with the same minute keep the order they were saved in (the later saved one is newer, so it stays on top).
 */
export function sortAuditNewestFirst<T extends { timestamp?: string }>(items: T[]): T[] {
  return items
    .map((item, index) => ({ item, index, t: auditTimeValue(item.timestamp) }))
    .sort((a, b) => b.t - a.t || a.index - b.index)
    .map(x => x.item);
}
