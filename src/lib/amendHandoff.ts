/**
 * Fix 13 B2: "change it through an HBL amendment" opens the existing amendment form with the corrected value filled in.
 * The reason is still typed by the person and the change is still saved as a revision. In memory only, used once.
 */
export interface AmendDraft { hblId: string; values: Record<string, string>; /** fields that change together with the words (e.g. the container rows) */ patch: Record<string, unknown> }
let waiting: AmendDraft | null = null;
export const offerAmendment = (d: AmendDraft): void => { waiting = d; };
export function takeAmendment(hblId: string): AmendDraft | null {
  if (!waiting || waiting.hblId !== hblId) return null;
  const d = waiting; waiting = null;
  return d;
}
/** The amendment to save: the typed changes, plus the prefilled record fields when the prefilled words were kept as they were. */
export function withAmendPatch(updates: Record<string, unknown>, draft: AmendDraft | null, formValues: Record<string, string>): Record<string, unknown> {
  if (!draft) return updates;
  const kept = Object.entries(draft.values).every(([k, v]) => formValues[k] === v);
  return kept ? { ...draft.patch, ...updates } : updates;
}
