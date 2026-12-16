/**
 * Round 11c (C11): rules for the Record MBL form. Pure functions so they can be tested.
 *
 *  - A second MBL with the same number is refused and the warning NAMES that number (it used to merge silently).
 *  - Ticking an HBL must never overwrite figures a person already typed (TEU, weight): they are only suggested while the
 *    field is still untouched, and TEU is worked out from the real container sizes, never reset to 1.
 *  - Only a Director (Super Admin) may override a reconciliation issue, and the reason (5+ characters) is logged.
 */

export const normMblNumber = (n: unknown) => String(n ?? '').replace(/\s+/g, '').toUpperCase();

export function findDuplicateMbl<T extends { id?: string; mblNumber?: string }>(mbls: T[], number: string, exceptId?: string): T | undefined {
  const n = normMblNumber(number);
  if (!n) return undefined;
  return (mbls || []).find(m => normMblNumber(m.mblNumber) === n && (!exceptId || m.id !== exceptId));
}

export function duplicateMblMessage(number: string, existing?: { carrierName?: string; status?: string } | null): string {
  const n = String(number || '').trim().toUpperCase();
  const where = existing?.carrierName ? ` (${existing.carrierName}${existing.status ? `, ${existing.status}` : ''})` : '';
  return `MBL ${n} is already recorded${where}. Use a different MBL number, or open the existing one.`;
}

/** TEU of one container size: 20' = 1, 40' / 45' = 2. 0 when the size cannot be read. */
export function teuOfEquipment(equipmentType?: string): number {
  const t = String(equipmentType || '').toUpperCase();
  if (/^(40|45)/.test(t) || /^4\d/.test(t) || /^L\d/.test(t)) return 2;
  if (/^20/.test(t) || /^2\d/.test(t)) return 1;
  return 0;
}

export interface MblSuggestInput {
  linkedHbls: Array<{ grossWeightKg?: number; containers?: Array<{ containerNumber?: string; equipmentType?: string; containerType?: string }> }>;
  teuTouched: boolean;
  weightTouched: boolean;
  currentTeu: number;
  currentWeightKg: number;
}

/**
 * What ticking / un-ticking an HBL may fill in. A figure the person typed is never replaced. TEU is the sum of the real
 * container sizes of the ticked HBLs (each container counted once); when a size is unknown it is left as it is.
 */
export function suggestMblTotals(i: MblSuggestInput): { teu: number; weightKg: number } {
  let teu = i.currentTeu;
  let weightKg = i.currentWeightKg;
  if (!i.teuTouched) {
    const seen = new Set<string>();
    let sum = 0;
    let unknown = false;
    for (const h of i.linkedHbls) {
      for (const c of h.containers || []) {
        const key = String(c.containerNumber || '').trim().toUpperCase();
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        const t = teuOfEquipment(c.equipmentType || c.containerType);
        if (!t) unknown = true;
        sum += t;
      }
    }
    if (sum > 0 && !unknown) teu = sum;
  }
  if (!i.weightTouched) {
    const w = i.linkedHbls.reduce((s, h) => s + (Number(h.grossWeightKg) || 0), 0);
    if (w > 0) weightKg = w;
  }
  return { teu, weightKg };
}

/** Role + reason check for overriding an MBL issue. */
export function evaluateMblOverride(role: string | null | undefined, reason: string | null | undefined): { ok: boolean; error?: string } {
  if (role !== 'super_admin') return { ok: false, error: 'Only a Director (Super Admin) can save an MBL with open issues.' };
  if (String(reason || '').trim().length < 5) return { ok: false, error: 'Enter the reason (at least 5 characters). It is saved in the Audit Log.' };
  return { ok: true };
}
