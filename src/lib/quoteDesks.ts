/**
 * Round 10: the list of "desks" a quote can be assigned to.
 * The demo company keeps its sample desks. Any other company gets neutral desks plus its OWN branches
 * (from Settings > Branch Management). It never sees Mundra / Kandla unless it has such a branch itself.
 */
export const NEUTRAL_QUOTE_DESKS = ['Commercial Desk', 'Company Owner'];

export const DEMO_QUOTE_DESKS = ['Commercial Desk', 'Mundra Export Desk', 'Kandla Trade Desk', 'Company Owner'];

export function quoteDeskOptions(
  isNewCompany: boolean,
  branches: Array<{ name?: string; ops?: string }> | undefined | null,
  alsoInclude: string[] = []
): string[] {
  if (!isNewCompany) return DEMO_QUOTE_DESKS;
  const own = (branches || [])
    .map(b => (b?.ops || b?.name || '').trim())
    .filter(Boolean);
  // keep any desk already used on an existing quote so old quotes still show up in the filter
  const used = alsoInclude.map(s => (s || '').trim()).filter(Boolean);
  return Array.from(new Set([NEUTRAL_QUOTE_DESKS[0], ...own, ...used, NEUTRAL_QUOTE_DESKS[1]]));
}
