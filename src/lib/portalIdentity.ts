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

/** Fix 9 (A4): a party name for matching: trimmed, lower case, every run of spaces collapsed to one. */
export function normalizePartyName(v: unknown): string {
  return String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Fix 9 (A4): two names are the same party only when they are equal after normalizePartyName (never "part of a name"). */
export function samePartyName(a: unknown, b: unknown): boolean {
  const x = normalizePartyName(a);
  return Boolean(x) && x === normalizePartyName(b);
}

/**
 * Fix 9 (A4): does this record (job or invoice) belong to the portal's customer?
 * The party id is checked first where the record has one; otherwise the exact normalised name.
 */
export function recordMatchesParty(
  ids: Array<string | undefined | null>,
  names: Array<string | undefined | null>,
  party: { id?: string; name?: string },
): boolean {
  const pid = String(party?.id || '').trim();
  if (pid && ids.some(id => String(id || '').trim() === pid)) return true;
  return names.some(n => samePartyName(n, party?.name));
}

/** Fix 9 (A2): the cargo line on the portal: the job's own description (first line), else only the weight. Never a made-up word. */
export function portalCargoText(job: { cargoDescription?: string; commodity?: string; grossWeight?: number }): string {
  const desc = String(job?.cargoDescription || job?.commodity || '').split(/\r?\n/)[0].trim();
  const kg = Number(job?.grossWeight) > 0 ? `${Number(job.grossWeight).toLocaleString('en-IN')} KG` : '';
  return [kg, desc].filter(Boolean).join(' ') || '—';
}
