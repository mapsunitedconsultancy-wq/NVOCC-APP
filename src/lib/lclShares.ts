/**
 * LCL freight allocation shared by the Consolidation screen and its tests.
 * Pure functions: no screen state.
 */
export type LclAllocationMethod = 'weight' | 'volume' | 'equal';

export interface LclShareItem {
  id: string;
  hbl: string;
  shipper: string;
  cbm: number;
  weight: number;
}

/** Whole-dollar share of the box freight for one consignment (same rule the table shows). */
export function lclShareUsd(
  item: LclShareItem,
  items: ReadonlyArray<LclShareItem>,
  method: LclAllocationMethod,
  totalFreightUsd: number,
): number {
  const totalCbm = items.reduce((s, i) => s + i.cbm, 0);
  const totalWeight = items.reduce((s, i) => s + i.weight, 0);
  if (method === 'volume' && totalCbm > 0) return Math.round((item.cbm / totalCbm) * totalFreightUsd);
  if (method === 'weight' && totalWeight > 0) return Math.round((item.weight / totalWeight) * totalFreightUsd);
  return items.length > 0 ? Math.round(totalFreightUsd / items.length) : 0;
}

export interface LclShareChange {
  hbl: string;
  shipper: string;
  beforeUsd: number;
  afterUsd: number;
}

/**
 * Which shippers already in the box would pay a different freight share if `added`
 * were stuffed too. Empty when nothing changes (no shared freight yet, or an empty box).
 */
export function lclShareChanges(
  existing: ReadonlyArray<LclShareItem>,
  added: LclShareItem,
  method: LclAllocationMethod,
  totalFreightUsd: number,
): LclShareChange[] {
  if (existing.length === 0 || !(totalFreightUsd > 0)) return [];
  const after = [...existing, added];
  return existing
    .map(it => ({
      hbl: it.hbl,
      shipper: it.shipper,
      beforeUsd: lclShareUsd(it, existing, method, totalFreightUsd),
      afterUsd: lclShareUsd(it, after, method, totalFreightUsd),
    }))
    .filter(c => c.beforeUsd !== c.afterUsd);
}
