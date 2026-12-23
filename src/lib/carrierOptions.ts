/**
 * Fix 9 C18: the Container Control "Shipping Line" filter lists the company's own carriers: Party Master parties of
 * type Carrier (not archived) plus every carrier named on its jobs' boxes. No fixed names.
 */
type Rec = Record<string, any>;

export const normCarrier = (s: unknown) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

export function carrierFilterOptions(parties: Rec[], fleetRows: Rec[]): string[] {
  const byKey = new Map<string, string>();
  const add = (name: unknown) => {
    const n = String(name ?? '').trim().replace(/\s+/g, ' ');
    const k = normCarrier(n);
    if (k && !byKey.has(k)) byKey.set(k, n);
  };
  (parties || []).filter(p => p?.type === 'Carrier' && !p?.deleted_at).forEach(p => add(p.name));
  (fleetRows || []).forEach(r => add(r?.carrierName));
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}

/** A box matches the picked carrier when its carrier name is that name (spaces and case ignored). */
export const matchesCarrier = (picked: string, carrierName: unknown) =>
  picked === 'ALL' || normCarrier(carrierName) === normCarrier(picked);
