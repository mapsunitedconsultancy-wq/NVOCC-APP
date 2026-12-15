/**
 * Round 11b: shared document-number builder for VGM / EGM / IGM prints.
 *
 * Numbers look like "<PREFIX>/<KIND>/<FY>/<0001>". The prefix comes from the
 * company's own numbering config (never MAPS or LANDO by default), the
 * financial year is the current Indian FY (01-Apr -> 31-Mar), and the serial
 * is zero-padded to 4 digits.
 */

import { getCurrentFinancialYear } from '../utils/systemClock';

export type ManifestKind = 'VGM' | 'EGM' | 'IGM';

export function cleanPrefix(prefix?: string | null): string {
  const raw = (prefix || '').trim().toUpperCase();
  // Never fall back to MAPS / LANDO even if the config is empty; empty
  // means the company has not picked a prefix yet, so show a neutral tag.
  if (!raw) return 'DOC';
  return raw.replace(/[^A-Z0-9]/g, '') || 'DOC';
}

export function buildManifestNumber(
  kind: ManifestKind,
  prefix: string | null | undefined,
  serial: number,
  opts?: { width?: number; fy?: string }
): string {
  const width = opts?.width ?? 4;
  const fy = opts?.fy ?? getCurrentFinancialYear();
  const seq = Math.max(1, Math.floor(serial || 1));
  return `${cleanPrefix(prefix)}/${kind}/${fy}/${String(seq).padStart(width, '0')}`;
}
