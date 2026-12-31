/**
 * Fix 15b A5-A6: the rules for a charge head in Settings > Charge Master. Pure: no React, no network.
 *  - the code is unique in the company (any case), among heads that are not archived;
 *  - the SAC is 6 digits starting with 99 (services), or empty: then the head shows "SAC needed before invoicing".
 */
export interface ChargeHeadInput { code: string; name: string; sacCode?: string }
type Head = { id?: string; code?: string; deletedAt?: string; deleted_at?: string };

const up = (v: unknown) => String(v ?? '').trim().toUpperCase();
const isLive = (h: Head) => !h.deletedAt && !h.deleted_at;

/** What is wrong, by field ('code', 'name', 'sacCode'); {} when the head can be saved. `selfId` = the head being edited. */
export function chargeHeadProblems(item: ChargeHeadInput, heads: Head[], selfId?: string): Partial<Record<'code' | 'name' | 'sacCode', string>> {
  const out: Partial<Record<'code' | 'name' | 'sacCode', string>> = {};
  const code = up(item.code);
  if (!code) out.code = 'Type a code, e.g. THC.';
  else {
    const dup = (heads || []).find(h => isLive(h) && h.id !== selfId && up(h.code) === code);
    if (dup) out.code = `${code} is already in your Charge Master. Edit that one, or use another code.`;
  }
  if (!String(item.name ?? '').trim()) out.name = 'Type the charge name.';
  const sac = String(item.sacCode ?? '').trim();
  if (sac && !/^\d{6}$/.test(sac)) out.sacCode = 'A SAC has 6 digits, e.g. 996719.';
  else if (sac && !sac.startsWith('99')) out.sacCode = 'A service SAC starts with 99, e.g. 996719.';
  return out;
}

/** The amber note for a head without a SAC ('' when it has one). */
export function chargeHeadSacNote(sacCode: string | null | undefined): string {
  return String(sacCode ?? '').trim() ? '' : 'SAC needed before invoicing';
}

/** A6: an archived head comes back only if no live head has taken its code meanwhile ('' = it can be restored). */
export function restoreChargeProblem(head: Head, heads: Head[]): string {
  const code = up(head.code);
  const clash = (heads || []).find(h => isLive(h) && h.id !== head.id && up(h.code) === code);
  return clash ? `${code} is in use by another charge head. Archive or rename that one first.` : '';
}
