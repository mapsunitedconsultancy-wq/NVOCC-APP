/**
 * Fix 10 D12: the slice of the company workspace a Customer login may see — its OWN party's data only.
 *
 * This pure function is the single source of truth for that scope. The server (the `customer-portal` edge function)
 * runs the SAME rules with the service-role key, so a Customer login never receives — and the RLS in the fix-10
 * migration never lets it read — the whole company snapshot. Scope is by PARTY ID ONLY (A12), never by name, so a
 * lookalike name can never widen what a customer sees. Nothing is invented (R-c): a record with no matching id is out.
 */

export interface PortalScopeInput {
  partyId: string;
  shipments?: any[];
  hbls?: any[];
  mbls?: any[];
  invoices?: any[];
  documents?: any[];
  arrivalNotices?: any[];
  vgmDeclarations?: any[];
  dgShipments?: any[];
  deliveryOrders?: any[];
}

export interface PortalScopeResult {
  partyId: string;
  shipments: any[];
  shipmentIds: string[];
  hbls: any[];
  mbls: any[];
  invoices: any[];
  documents: any[];
  arrivalNotices: any[];
  deliveryOrders: any[];
}

const id = (v: unknown) => String(v ?? '').trim();

/** A job is the customer's when it is their party as shipper or consignee (by id only). */
export function jobBelongsToParty(job: any, partyId: string): boolean {
  const pid = id(partyId);
  if (!pid) return false;
  return id(job?.shipperId) === pid || id(job?.consigneeId) === pid || id(job?.billToPartyId) === pid;
}

/** An invoice is the customer's when it is billed to their party (by id only). */
export function invoiceBelongsToParty(inv: any, partyId: string): boolean {
  const pid = id(partyId);
  return Boolean(pid) && id(inv?.billToPartyId) === pid;
}

/** Build the customer's slice. Child records (B/Ls, DOs, docs, arrival notices) follow their job. */
export function scopeCustomerPortal(input: PortalScopeInput): PortalScopeResult {
  const pid = id(input.partyId);
  const shipments = (input.shipments || []).filter(j => !j?.deleted_at && jobBelongsToParty(j, pid));
  const shipmentIds = new Set(shipments.map(j => id(j.id)));
  const byJob = (r: any) => shipmentIds.has(id(r?.shipmentId)) || shipmentIds.has(id(r?.jobId));

  const invoices = (input.invoices || []).filter(inv => invoiceBelongsToParty(inv, pid) || byJob(inv));
  return {
    partyId: pid,
    shipments,
    shipmentIds: [...shipmentIds],
    hbls: (input.hbls || []).filter(byJob),
    mbls: (input.mbls || []).filter(byJob),
    invoices,
    documents: (input.documents || []).filter(byJob),
    arrivalNotices: (input.arrivalNotices || []).filter(byJob),
    deliveryOrders: (input.deliveryOrders || []).filter(byJob),
  };
}

/** The partyId for a signed-in Customer login, from the company's customerPartyLinks map (A12), keyed by lowercased email. */
export function partyIdForCustomer(customerPartyLinks: Record<string, string> | undefined | null, email: string | undefined | null): string {
  const map = customerPartyLinks || {};
  const key = String(email || '').trim().toLowerCase();
  return id(map[key]);
}

/** Public tracking (B23): only the milestones of ONE job, nothing financial, found by a per-job random token. */
export interface PublicTrackingView {
  found: boolean;
  jobRef?: string;
  status?: string;
  statusLabel?: string;
  pol?: string;
  pod?: string;
  etd?: string;
  eta?: string;
  milestones: Array<{ title: string; date?: string; location?: string }>;
}

export function publicTrackingFor(shipments: any[] | undefined, tokenMap: Record<string, string> | undefined, token: string): PublicTrackingView {
  const sid = id((tokenMap || {})[id(token)]);
  const job = (shipments || []).find(j => id(j.id) === sid && !j?.deleted_at);
  if (!job) return { found: false, milestones: [] };
  return {
    found: true,
    jobRef: job.referenceNo || job.id,
    status: job.status,
    statusLabel: job.statusLabel,
    pol: job.polName,
    pod: job.fpodName || job.podName,
    etd: job.etd,
    eta: job.eta,
    milestones: (job.events || []).map((e: any) => ({ title: e.title, date: e.timestamp, location: e.location })),
  };
}
