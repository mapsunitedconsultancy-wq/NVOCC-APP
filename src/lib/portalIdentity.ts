/**
 * Round 10: the name shown on the Customer Portal header ("<name> Export Desk").
 * It must be a customer / company name, never a role label such as "Super Admin".
 * The demo company keeps its sample customer.
 */
const ROLE_LABELS = /^(super[\s_-]*admin|admin|administrator|operations?|finance|sales|customer|user|owner|director|manager)$/i;

export function portalCustomerName(params: {
  isNewCompany: boolean;
  demoName: string;
  userName?: string;
  userRole?: string;
  companyName?: string;
}): string {
  if (!params.isNewCompany) return params.demoName;
  const user = (params.userName || '').trim();
  const role = (params.userRole || '').trim();
  const looksLikeRole = !user || ROLE_LABELS.test(user) || (role && user.toLowerCase() === role.replace(/_/g, ' ').toLowerCase());
  if (!looksLikeRole) return user;
  return (params.companyName || '').trim();
}

/** F2: the parties a Super Admin can preview the portal as: those with at least one job as the shipper. Names, sorted. */
export function portalViewAsParties(parties: Array<{ name?: string; deleted_at?: unknown }>, shipments: Array<{ shipperName?: string; deleted_at?: unknown }>): string[] {
  const shippers = new Set((shipments || []).filter(j => !j.deleted_at).map(j => String(j.shipperName || '').trim().toLowerCase()).filter(Boolean));
  const names = (parties || []).filter(p => !p.deleted_at && String(p.name || '').trim() && shippers.has(String(p.name).trim().toLowerCase())).map(p => String(p.name).trim());
  return Array.from(new Set(names)).sort((a, b) => a.localeCompare(b));
}
