/**
 * Fix 14 S5: PROVE EVERY SAVE.
 *
 * A Supabase call that returns no error has not necessarily saved anything. A row-level rule can let the call through
 * and match no row; a column the server ignores comes back looking fine; an upload can return success and store zero
 * bytes. So after every write the app reads back what the server actually holds and compares it with what it sent.
 * If the two do not match, the person is told in plain words and the data stays on screen.
 *
 * One file, used by every service, so no write can skip the check.
 */
import type { DbProblem } from '../lib/dbResult';

/** A write that was accepted but saved nothing, or saved something different. */
export function writeNotProved(message: string, code = 'not_saved'): DbProblem {
  return { message, kind: 'refused', retryable: true, code };
}

/**
 * The snapshot save: the server must come back with EXACTLY the version we asked it to write. Anything else means
 * another screen saved in between (or the server ignored the version), and this copy must be reloaded before saving.
 */
export function proveVersion(expected: number | string, returned: unknown): DbProblem | null {
  const want = String(expected);
  const got = String(returned ?? '');
  if (!got) return writeNotProved("Couldn't confirm the save. Your work is still on screen — press Retry.", 'no_version');
  if (got !== want) {
    // Someone else saved at the same moment. The caller reloads and merges; this is not the person's mistake.
    return writeNotProved('Updated from another screen. Reloading, then save again.', 'version_moved');
  }
  return null;
}

/**
 * Rows written in a batch: the server must report back the same number of rows we sent. Fewer means a row-level rule
 * silently dropped some.
 */
export function proveRowCount(sent: number, returned: number | null | undefined, what: string): DbProblem | null {
  if (sent <= 0) return null;
  const got = Number(returned ?? 0);
  if (got === sent) return null;
  if (got === 0) {
    return writeNotProved(`${what} was not saved: the server accepted the request but kept nothing. Press Retry.`, 'saved_none');
  }
  return writeNotProved(`Only ${got} of ${sent} ${what.toLowerCase()} were saved. Press Retry to send the rest.`, 'saved_some');
}

/**
 * Rows written and read back by their own ids: every id we sent must be there. This catches the case a count cannot:
 * the right number of rows, but not the rows we sent.
 */
export function proveIdsPresent(sentIds: string[], foundIds: string[], what: string): DbProblem | null {
  if (sentIds.length === 0) return null;
  const found = new Set(foundIds.map(String));
  const missing = sentIds.filter(id => !found.has(String(id)));
  if (missing.length === 0) return null;
  return writeNotProved(
    missing.length === sentIds.length
      ? `${what} was not saved. Your work is still on screen — press Retry.`
      : `${missing.length} of ${sentIds.length} ${what.toLowerCase()} did not save. Press Retry.`,
    'rows_missing',
  );
}

/** A file upload: the stored file must exist and hold the same number of bytes we sent. */
export function proveUpload(sentBytes: number, storedBytes: number | null | undefined, fileName: string): DbProblem | null {
  const got = Number(storedBytes ?? -1);
  if (got < 0) return writeNotProved(`${fileName} did not save. Try uploading it again.`, 'file_missing');
  if (sentBytes > 0 && got !== sentBytes) {
    return writeNotProved(`${fileName} saved only part way. Try uploading it again.`, 'file_short');
  }
  return null;
}

/**
 * Columns written and read back: every field we sent must come back the same. Dates and numbers are compared as text,
 * because the server returns them in its own format.
 */
export function proveFields(
  sent: Record<string, unknown>,
  stored: Record<string, unknown> | null | undefined,
  what: string,
  skip: string[] = [],
): DbProblem | null {
  if (!stored) return writeNotProved(`${what} was not saved. Your work is still on screen — press Retry.`, 'row_missing');
  const ignore = new Set(['updated_at', 'created_at', ...skip]);
  const same = (a: unknown, b: unknown): boolean => {
    if (a === b) return true;
    if (a === null || a === undefined) return b === null || b === undefined || b === '';
    if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b);
    if (typeof a === 'object' || typeof b === 'object') {
      try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; }
    }
    return String(a) === String(b);
  };
  const wrong = Object.keys(sent).filter(k => !ignore.has(k) && !same(sent[k], (stored as any)[k]));
  if (wrong.length === 0) return null;
  // The field names are not shown to the person: they are column names, not words staff use.
  return writeNotProved(`${what} did not save correctly. Your work is still on screen — press Retry.`, 'fields_differ');
}
