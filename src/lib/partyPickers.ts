/**
 * Fix 9 C2 (W3): which parties may be picked as a Notify party.
 * Only cargo parties (Shipper, Consignee, Notify, Customer); never carriers, CFS, transporters, slot operators,
 * co-loaders, agents or the company itself.
 */
const NOTIFY_TYPES = new Set(['shipper', 'consignee', 'notify', 'notify party', 'customer']);

export function isNotifyCandidate(p: { type?: string | null; isSelf?: boolean; deleted_at?: string | null } | null | undefined): boolean {
  if (!p || p.isSelf || p.deleted_at) return false;
  return NOTIFY_TYPES.has(String(p.type || '').trim().toLowerCase());
}
