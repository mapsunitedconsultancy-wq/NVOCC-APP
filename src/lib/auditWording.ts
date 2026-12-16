/**
 * Round 11c fix 5 (G8): the audit trail keeps every row, but a data-safety row reads in plain words.
 */
export const SAVE_BLOCKED_TEXT = 'Save blocked: someone else changed this record first';

export function isSaveRefusedRow(action?: string | null): boolean {
  return /save\s+refused/i.test(String(action || ''));
}

/** The action label shown for a row (the row itself is kept). */
export function plainAuditAction(action?: string | null): string {
  return isSaveRefusedRow(action) ? 'Save blocked' : String(action ?? '');
}

/** The detail text shown for a row. */
export function plainAuditDetails(action: string | null | undefined, details: string): string {
  return isSaveRefusedRow(action) ? `${SAVE_BLOCKED_TEXT}. The latest data was loaded again; please repeat your change.` : details;
}
