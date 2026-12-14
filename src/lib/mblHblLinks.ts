/**
 * MBL2: an HBL's parent MBL and the MBL's HBL list must always agree.
 * Two small pure helpers used by every place that saves an HBL or an MBL.
 */
import type { HBL, MBL } from '../types';

/** The HBL says which MBL it belongs to: fix every MBL's list to match. */
export function applyHblParent(mbls: MBL[], hblNumber: string, parentMblNumber: string): MBL[] {
  return mbls.map(m => {
    const has = (m.linkedHbls || []).includes(hblNumber);
    const shouldHave = Boolean(parentMblNumber) && m.mblNumber === parentMblNumber;
    if (has && !shouldHave) return { ...m, linkedHbls: m.linkedHbls.filter(n => n !== hblNumber) };
    if (!has && shouldHave) return { ...m, linkedHbls: [...(m.linkedHbls || []), hblNumber] };
    return m;
  });
}

/** The MBL says which HBLs it carries: fix every HBL's parent and every other MBL's list to match. */
export function applyMblChildren(
  mbls: MBL[],
  hbls: HBL[],
  mblNumber: string,
  linkedHbls: string[]
): { mbls: MBL[]; hbls: HBL[] } {
  const wanted = new Set(linkedHbls || []);
  return {
    hbls: hbls.map(h => {
      if (wanted.has(h.hblNumber) && h.mblNumber !== mblNumber) return { ...h, mblNumber };
      if (!wanted.has(h.hblNumber) && h.mblNumber === mblNumber) return { ...h, mblNumber: '' };
      return h;
    }),
    mbls: mbls.map(m => {
      if (m.mblNumber === mblNumber) return m;
      const kept = (m.linkedHbls || []).filter(n => !wanted.has(n));
      return kept.length === (m.linkedHbls || []).length ? m : { ...m, linkedHbls: kept };
    }),
  };
}
