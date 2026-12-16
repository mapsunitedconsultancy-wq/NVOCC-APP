/**
 * Round 11c fix 4 (H3): one VGM number everywhere. A new VGM gets the company's own series
 * (PREFIX/VGM/26-27/0001) when it is filed; the list, the dialogs and the certificate all show that number.
 * Older records keep what they have (their own id), so no existing number changes.
 */
import { buildManifestNumber } from './manifestNumbering';

type NumberedVgm = { id?: string; vgmNumber?: string | null };

const SERIES = /^[A-Z0-9]+\/VGM\/(\d{2}-\d{2})\/(\d+)$/i;

/** The running number of a VGM number in this financial year, or null when it is not in that year's series. */
export function parseVgmSeq(num: string | null | undefined, fy: string): number | null {
  const m = String(num || '').trim().match(SERIES);
  if (!m || m[1] !== fy) return null;
  const n = parseInt(m[2], 10);
  return Number.isFinite(n) ? n : null;
}

/** Next running number: one above the highest number already used in this financial year, whatever the prefix. */
export function nextVgmSeq(records: NumberedVgm[] | undefined | null, fy: string): number {
  let max = 0;
  for (const r of records || []) {
    const n = parseVgmSeq(r?.vgmNumber, fy);
    if (n !== null && n > max) max = n;
  }
  return max + 1;
}

/** The number a new VGM gets, or '' while the company has no prefix yet. */
export function allocateVgmNumber(records: NumberedVgm[] | undefined | null, prefix: string | null | undefined, fy: string): string {
  const p = String(prefix || '').trim();
  if (!p) return '';
  return buildManifestNumber('VGM', p, nextVgmSeq(records, fy), { fy });
}

/** The one number shown for a VGM on every screen and print: its series number, else the record's own id. */
export function vgmNumberOf(v: NumberedVgm | undefined | null): string {
  return String(v?.vgmNumber || '').trim() || String(v?.id || '').trim();
}
