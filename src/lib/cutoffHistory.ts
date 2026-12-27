/** Fix 13 C5: what a change of cut-off leaves on the sailing. Small, because the save path itself uses it (the board loads on demand). */
import type { Sailing } from '../types';
import { parseCutoffDateTime } from './time';

export type CutoffField = 'docCutoff' | 'vgmCutoff' | 'cyCutoff' | 'customsCutoff';
export const CUTOFF_LABELS: Record<CutoffField, string> = { docCutoff: 'SI', vgmCutoff: 'VGM', cyCutoff: 'Gate-in', customsCutoff: 'Customs' };

const s = (v: unknown) => String(v ?? '').trim();

/** The history rows for the cut-offs this update changes ([] = none). A first value is not a change. */
export function cutoffChanges(before: Partial<Sailing>, updates: Partial<Sailing>, by: string, at: Date, source?: string): NonNullable<Sailing['cutoffHistory']> {
  const out: NonNullable<Sailing['cutoffHistory']> = [];
  for (const field of Object.keys(CUTOFF_LABELS) as CutoffField[]) {
    if (!(field in updates)) continue;
    const from = s(before[field]); const to = s(updates[field]);
    if (!from || from === to) continue;
    if (to && parseCutoffDateTime(from)?.getTime() === parseCutoffDateTime(to)?.getTime() && parseCutoffDateTime(to)) continue;
    out.push({ field, from, to, at: at.toISOString(), by, ...(source ? { source } : {}) });
  }
  return out;
}
