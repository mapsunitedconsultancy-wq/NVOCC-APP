/**
 * Fix 9 C18: the Container Control "Shipping Line" filter lists the company's own carriers: Party Master parties of
 * type Carrier (not archived) plus every carrier named on its jobs' boxes. No fixed names.
 */
import { canonicalCarrierName, canonicalCarrierKey } from './carrierLabel';

type Rec = Record<string, any>;

export const normCarrier = (s: unknown) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

export function carrierFilterOptions(parties: Rec[], fleetRows: Rec[]): string[] {
  // B19: group aliases ("Maersk" / "Maersk Line") into one option by canonical key; show the canonical name once.
  const byKey = new Map<string, string>();
  const add = (name: unknown) => {
    const display = canonicalCarrierName(String(name ?? '').trim().replace(/\s+/g, ' '));
    const k = canonicalCarrierKey(String(name ?? ''));
    if (display && k && k !== 'all' && !byKey.has(k)) byKey.set(k, display);
  };
  (parties || []).filter(p => p?.type === 'Carrier' && !p?.deleted_at).forEach(p => add(p.name));
  (fleetRows || []).forEach(r => add(r?.carrierName));
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}

/** A box matches the picked carrier when its carrier resolves to the same canonical name (B19: aliases included). */
export const matchesCarrier = (picked: string, carrierName: unknown) =>
  picked === 'ALL' || canonicalCarrierKey(String(carrierName ?? '')) === canonicalCarrierKey(picked);

/**
 * Fix 9 E8: the carrier as named in Party Master (type Carrier): matched by its name, its code (SCAC) or a name that
 * contains the other; the job's own carrier text when no Party Master carrier matches.
 */
export function carrierMasterName(name: string | undefined, scac: string | undefined, parties: Array<{ name?: string; code?: string; type?: string; deleted_at?: string | null }>): string {
  const n = String(name || '').trim();
  const sc = String(scac || '').trim().toUpperCase();
  const norm = (v?: string) => String(v || '').trim().toUpperCase().replace(/\s+/g, ' ');
  const carriers = (parties || []).filter(p => p && p.type === 'Carrier' && !p.deleted_at && norm(p.name));
  const hit =
    carriers.find(p => norm(p.name) === norm(n)) ||
    (sc ? carriers.find(p => norm(p.code) === sc || norm(p.name).includes(`(${sc})`)) : undefined) ||
    (n ? carriers.find(p => norm(p.name).includes(norm(n)) || (norm(p.code) && norm(n).includes(norm(p.code)))) : undefined);
  return hit?.name?.trim() || n;
}
