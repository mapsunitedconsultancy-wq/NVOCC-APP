/**
 * Fix 11 D9: which House B/L status may follow which. Used by updateHBL (the data layer), so no screen can jump a
 * Draft to Surrendered or send an Issued HBL back to Draft. Cancelling has its own checks (cancelHBL, fix 9).
 */
export const HBL_NEXT_STATUS: Record<string, readonly string[]> = {
  Draft: ['Issued', 'Cancelled'],
  Issued: ['Original Released', 'Telex Released', 'Surrendered', 'Switched', 'Cancelled'],
  'Original Released': ['Surrendered', 'Telex Released'],
};

/** '' when the move is allowed, else the reason in plain English. Staying on the same status is always allowed. */
export function hblStatusMoveProblem(from: string | undefined | null, to: string | undefined | null): string {
  const a = String(from || 'Draft');
  const b = String(to || '');
  if (!b || a === b) return '';
  const next = HBL_NEXT_STATUS[a] || [];
  if (next.includes(b)) return '';
  return next.length === 0
    ? `An HBL that is ${a} cannot change status any more.`
    : `An HBL that is ${a} can only move to ${next.join(', ')} (not ${b}).`;
}

/** Statuses that hand the cargo over (release): credit hold applies to these and to Issue. */
export const HBL_RELEASE_STATUSES = ['Issued', 'Original Released', 'Telex Released', 'Surrendered', 'Switched'] as const;
