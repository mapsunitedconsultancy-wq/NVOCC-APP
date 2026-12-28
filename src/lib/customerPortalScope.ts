/**
 * Fix 10 D12 / Fix 11 A7: the slice of the company workspace a Customer login may see — its OWN party's data only.
 *
 * ONE pure function, `buildCustomerPortalSlice(snapshot, partyId)`, decides it. The `customer-portal` Edge Function runs
 * exactly this code on the server: `scripts/build-portal-scope.mjs` bundles this file (and the tracking rules it uses)
 * into supabase/functions/_shared/portalScope.bundle.js, and src/lib/fix11-a.test.ts checks that the committed bundle is
 * byte-for-byte what the bundler makes from this source. So a Customer login never receives — and the fix-10/fix-11 RLS
 * never lets it read — the whole company snapshot.
 *
 * What goes out (and nothing else):
 *   - jobs where the party is shipper, consignee, notify or bill-to (by id only, never by name), with no cost lines and
 *     no cost / margin / buy / internal fields (pickPublicShipmentFields) and only the customer-facing timeline events;
 *   - the HBLs of those jobs; for MBLs only the MBL number, vessel / voyage and the job link (no carrier buy rate);
 *   - invoices billed to this party only (never Draft or Proforma, never another party's invoice on the same job);
 *   - arrival notices matched by the HBL numbers of those jobs;
 *   - the jobs' container records and the sailings they use (so tracking is the same as on the staff screens);
 *   - delivery orders of those jobs; shipping instructions this party sent or that belong to its jobs;
 *   - documents marked "show on customer portal", or uploaded by this customer;
 *   - its own party record and partyId; tracking (milestones only) built with buildJobTracking on the server.
 * Nothing is invented (R6): a record with no matching id is simply out.
 */
import { jobNumberOf } from './jobNumber';
import { buildJobTracking, findJobSailing, isInternalTimelineEvent } from './trackingMilestones';

type Rec = Record<string, any>;

const id = (v: unknown) => String(v ?? '').trim();
const up = (v: unknown) => String(v ?? '').trim().toUpperCase();
const arr = (v: unknown): Rec[] => (Array.isArray(v) ? (v as Rec[]) : []);
const isLive = (r: Rec | null | undefined) => Boolean(r) && !r!.deleted_at && !r!.deletedAt && !(r!.deleted && typeof r!.deleted === 'object');

/** Source tag of a document a customer uploaded from the portal (same value as vaultDocs PORTAL_SOURCE). */
export const PORTAL_UPLOAD_SOURCE = 'customer_portal';

/** A job is the customer's when its party is shipper, consignee, notify party or bill-to (by id only). */
export function jobBelongsToParty(job: any, partyId: string): boolean {
  const pid = id(partyId);
  if (!pid || !job) return false;
  return [job.shipperId, job.consigneeId, job.notifyPartyId, job.billToPartyId].some(v => id(v) === pid);
}

/** An invoice is the customer's when it is billed to their party (by id only). */
export function invoiceBelongsToParty(inv: any, partyId: string): boolean {
  const pid = id(partyId);
  return Boolean(pid) && id(inv?.billToPartyId) === pid;
}

/** Fields of a job that never leave the company: buy side, margin, internal notes and relationships. */
const PRIVATE_JOB_FIELDS = [
  'totalCostINR', 'marginINR', 'marginPercent', 'totalRevenueINR', 'pnl', 'slotPurchases', 'notes', 'internalNotes',
  'assignedTo', 'isPinned', 'isSeed', 'creditCheckStatus', 'creditApprovedBy', 'creditOverrideAt', 'roe', 'roeDate',
  'exchangeRate', 'agentId', 'agentName', 'overseasAgentId', 'overseasAgentName', 'slotOperatorId', 'slotOperatorName',
  'coloadFromPartyId', 'coloadFromPartyName', 'coloadToPartyId', 'coloadToPartyName', 'depositAmountINR', 'depositRef',
  'plannedCostINR', 'plannedRevenueINR', 'buyRateUSD', 'buyRate', 'costLines',
];

/**
 * Fix 14 S13: a field no customer ever gets, on ANY record of the slice. The list above covered the job only, so the slot
 * operator it hides still went out on the sailing and the house BL, with staff names in the cut-off history, and a buy
 * price kept on a charge line went out with the job. Checked by name, at every depth.
 */
const PRIVATE_ANYWHERE = /^(buy|cost|margin|profit)s?(?=[A-Z_]|$)|^(pnl|vendorCost|slotOperator|slotPurchase|coload|internal|creditCheck|creditApproved|creditOverride|creditLimit|cutoffHistory|assignedTo|cancelledBy|totalCost|plannedCost)|(Cost|Buy|Margin|Profit)(INR|USD|Amount|Rate|Percent)?$/;

export function stripPrivateFields<T>(value: T, depth = 0): T {
  if (depth > 8 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(v => stripPrivateFields(v, depth + 1)) as unknown as T;
  const out: Rec = {};
  for (const [k, v] of Object.entries(value as Rec)) if (!PRIVATE_ANYWHERE.test(k)) out[k] = stripPrivateFields(v, depth + 1);
  return out as T;
}

/** The customer-facing copy of a job: no cost lines, no cost / margin / buy fields, no internal timeline events. */
export function pickPublicShipmentFields(job: Rec): Rec {
  const out: Rec = { ...job };
  for (const k of PRIVATE_JOB_FIELDS) delete out[k];
  out.charges = arr(job.charges)
    .filter(c => !c?.isCost)
    .map(c => {
      const { isCost, rate, ...rest } = c || {};
      return rest;
    });
  out.events = arr(job.events).filter(e => !isInternalTimelineEvent(e));
  return out;
}

/** Customer-facing tracking of one job: milestones and the shown status only. */
export interface PortalTracking {
  status: string;
  statusLabel: string;
  headline: string;
  milestones: Array<{ key: string; title: string; date: string; location: string; state: string; note?: string }>;
  /** DD-MMM-YYYY of the real arrival (never the ETA), '' when not arrived */
  arrivedDate: string;
}

export interface CustomerPortalSlice {
  ok: true;
  partyId: string;
  parties: Rec[];
  shipments: Rec[];
  shipmentIds: string[];
  hbls: Rec[];
  mbls: Rec[];
  invoices: Rec[];
  documents: Rec[];
  arrivalNotices: Rec[];
  deliveryOrders: Rec[];
  managedContainers: Rec[];
  sailings: Rec[];
  shippingInstructions: Rec[];
  tracking: Record<string, PortalTracking>;
}

function trackingFor(job: Rec, ctx: { hbls: Rec[]; vgms: Rec[]; sailings: Rec[]; containers: Rec[]; deliveryOrders: Rec[]; today?: Date }): PortalTracking {
  const v = buildJobTracking(job, ctx);
  const arrived = v.milestones.find(m => m.key === 'arrived');
  return {
    status: v.status,
    statusLabel: v.statusLabel,
    headline: v.headline,
    milestones: v.milestones.map(m => ({ key: m.key, title: m.title, date: m.date, location: m.location, state: m.state, ...(m.note ? { note: m.note } : {}) })),
    arrivedDate: arrived?.date || '',
  };
}

/** A document the customer may see: marked "show on customer portal", or one this customer uploaded. */
export function documentVisibleToParty(doc: Rec, partyId: string, jobIds: Set<string>): boolean {
  if (!isLive(doc)) return false;
  const pid = id(partyId);
  const ownUpload = doc.source === PORTAL_UPLOAD_SOURCE && (id(doc.submittedByPartyId) === pid || (!doc.submittedByPartyId && jobIds.has(id(doc.shipmentId))));
  if (ownUpload) return true;
  return doc.customerVisible === true && (jobIds.has(id(doc.shipmentId)) || id(doc.partyId) === pid);
}

/** Build the customer's slice from the company snapshot. */
export function buildCustomerPortalSlice(snapshot: Rec | null | undefined, partyId: string, opts: { today?: Date } = {}): CustomerPortalSlice {
  const snap = snapshot || {};
  const pid = id(partyId);
  const ownParty = arr(snap.parties).find(p => id(p.id) === pid && !p.deleted_at);
  const rawJobs = pid ? arr(snap.shipments).filter(j => isLive(j) && jobBelongsToParty(j, pid)) : [];
  const jobIds = new Set(rawJobs.map(j => id(j.id)));
  const byJob = (r: Rec) => jobIds.has(id(r?.shipmentId)) || jobIds.has(id(r?.jobId));

  const hbls = arr(snap.hbls).filter(h => isLive(h) && byJob(h));
  const hblNos = new Set<string>();
  for (const h of hbls) if (id(h.hblNumber)) hblNos.add(up(h.hblNumber));
  for (const j of rawJobs) if (id(j.hblNo)) hblNos.add(up(j.hblNo));

  const jobBoxNos = new Map<string, Set<string>>();
  for (const j of rawJobs) jobBoxNos.set(id(j.id), new Set(arr(j.containers).map(c => up(c.containerNumber)).filter(Boolean)));
  // C10: a container record belongs to the job by its shipmentId (records with no shipmentId: by number on that job)
  const managedContainers = arr(snap.managedContainers).filter(c => {
    if (!isLive(c)) return false;
    if (id(c.shipmentId)) return jobIds.has(id(c.shipmentId));
    return [...jobBoxNos.values()].some(s => s.has(up(c.containerNumber)));
  });

  const allSailings = arr(snap.sailings).filter(isLive);
  const usedSailings = new Map<string, Rec>();
  for (const j of rawJobs) {
    const s = findJobSailing(j, allSailings);
    if (s) usedSailings.set(id(s.id) || `${up(s.vesselName)}|${up(s.voyageNo)}`, s);
  }
  const sailings = [...usedSailings.values()];

  const deliveryOrders = arr(snap.deliveryOrders).filter(d => isLive(d) && (byJob(d) || hblNos.has(up(d.blNumber))));
  const vgms = arr(snap.vgmDeclarations).filter(v => isLive(v) && byJob(v));

  const tracking: Record<string, PortalTracking> = {};
  for (const j of rawJobs) {
    tracking[id(j.id)] = trackingFor(j, { hbls, vgms, sailings, containers: managedContainers, deliveryOrders, today: opts.today });
  }

  const invoices = arr(snap.invoices).filter(inv =>
    isLive(inv) && invoiceBelongsToParty(inv, pid) && inv.status !== 'Draft' && inv.invoiceType !== 'Proforma');

  const arrivalNotices = arr(snap.arrivalNotices).filter(an => isLive(an) && hblNos.has(up(an.hblNumber)));

  const documents = arr(snap.documents).filter(d => documentVisibleToParty(d, pid, jobIds));

  const shippingInstructions = arr(snap.shippingInstructions).filter(si =>
    isLive(si) && (id(si.submittedByPartyId) === pid || byJob(si) || jobIds.has(id(si.matchedShipmentId))));

  return stripPrivateFields({
    ok: true as const,
    partyId: pid,
    parties: ownParty ? [ownParty] : [],
    shipments: rawJobs.map(pickPublicShipmentFields),
    shipmentIds: [...jobIds],
    hbls,
    mbls: arr(snap.mbls)
      .filter(m => isLive(m) && (byJob(m) || arr(m.linkedHbls).some(n => hblNos.has(up(n)))))
      .map(m => ({ id: m.id, mblNumber: m.mblNumber, vesselVoyage: m.vesselVoyage, shipmentId: m.shipmentId })),
    invoices,
    documents,
    arrivalNotices,
    deliveryOrders,
    managedContainers,
    sailings,
    shippingInstructions,
    tracking,
  });
}

/**
 * Older name (fix 10), kept for its callers and tests: the same slice, from the separate collections.
 * @deprecated use buildCustomerPortalSlice
 */
export function scopeCustomerPortal(input: { partyId: string } & Rec): CustomerPortalSlice {
  const { partyId, ...snap } = input;
  return buildCustomerPortalSlice(snap, partyId);
}

/** The partyId for a signed-in Customer login, from the company's customerPartyLinks map (A12), keyed by lowercased email. */
export function partyIdForCustomer(customerPartyLinks: Record<string, string> | undefined | null, email: string | undefined | null): string {
  const map = customerPartyLinks || {};
  const key = String(email || '').trim().toLowerCase();
  return id(map[key]);
}

/** Public tracking (B23): only the milestones of ONE job, the shown status and the real arrival date. Nothing financial. */
export interface PublicTrackingView {
  found: boolean;
  jobRef?: string;
  status?: string;
  statusLabel?: string;
  pol?: string;
  pod?: string;
  etd?: string;
  eta?: string;
  arrivedDate?: string;
  milestones: Array<{ title: string; date?: string; location?: string }>;
}

/** The public view of one job, from the company snapshot (server side). */
export function publicTrackingForSnapshot(snapshot: Rec | null | undefined, shipmentId: string, opts: { today?: Date } = {}): PublicTrackingView {
  const snap = snapshot || {};
  const job = arr(snap.shipments).find(j => id(j.id) === id(shipmentId) && isLive(j));
  if (!job) return { found: false, milestones: [] };
  const boxNos = new Set(arr(job.containers).map(c => up(c.containerNumber)).filter(Boolean));
  const containers = arr(snap.managedContainers).filter(c => isLive(c) && (id(c.shipmentId) ? id(c.shipmentId) === id(job.id) : boxNos.has(up(c.containerNumber))));
  const sailing = findJobSailing(job, arr(snap.sailings).filter(isLive));
  const t = trackingFor(job, {
    hbls: arr(snap.hbls).filter(h => isLive(h) && id(h.shipmentId) === id(job.id)),
    vgms: [],
    sailings: sailing ? [sailing] : [],
    containers,
    deliveryOrders: arr(snap.deliveryOrders).filter(d => isLive(d) && id(d.shipmentId) === id(job.id)),
    today: opts.today,
  });
  return {
    found: true,
    jobRef: jobNumberOf(job),
    status: t.status,
    statusLabel: t.statusLabel,
    pol: job.polName,
    pod: job.fpodName || job.podName,
    etd: job.etd,
    eta: job.eta,
    arrivedDate: t.arrivedDate,
    milestones: t.milestones.map(m => ({ title: m.title, date: m.date, location: m.location })),
  };
}

/** Fix 10 name for the public view (token -> job id map), kept for its callers. */
export function publicTrackingFor(shipments: any[] | undefined, tokenMap: Record<string, string> | undefined, token: string): PublicTrackingView {
  const sid = id((tokenMap || {})[id(token)]);
  return publicTrackingForSnapshot({ shipments: shipments || [] }, sid);
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Fix 11 A8: what a Customer may ADD (a document it uploaded, a shipping instruction). The Edge Function appends it to
// the company snapshot server-side (compare-and-swap, version bump) after this check.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

export type CustomerSubmissionKind = 'document' | 'shipping_instruction';

export type AppendResult =
  | { ok: true; snapshot: Rec; record: Rec }
  | { ok: false; error: string };

/** What a customer may send in a shipping instruction (the ShippingInstruction fields; everything else is set here). */
const SI_ALLOWED_FIELDS = ['senderName', 'senderContact', 'rawContent', 'parsingConfidence', 'parsedData'];
const DOC_ALLOWED_FIELDS = ['title', 'category', 'fileName', 'fileSize', 'mimeType', 'file'];

/**
 * Append ONE customer submission to the snapshot. Refused when the record names a job that is not this party's.
 * Only whitelisted fields are taken from the browser; id, party, source, status and dates are set here.
 */
export function appendCustomerSubmission(
  snapshot: Rec | null | undefined,
  partyId: string,
  kind: CustomerSubmissionKind,
  input: Rec,
  ctx: { newId: string; nowIso: string; uploadedBy: string; workspaceKey?: string; siNumber?: string },
): AppendResult {
  const snap: Rec = { ...(snapshot || {}) };
  const pid = id(partyId);
  if (!pid) return { ok: false, error: 'Your login is not linked to a customer yet.' };
  const shipmentId = id(input?.shipmentId);
  const job = arr(snap.shipments).find(j => id(j.id) === shipmentId && isLive(j));
  if (kind === 'document') {
    if (!shipmentId) return { ok: false, error: 'Choose the shipment this document belongs to.' };
    if (!job || !jobBelongsToParty(job, pid)) return { ok: false, error: 'That shipment is not one of yours.' };
    const file = input?.file || {};
    const path = id(file.storagePath);
    // the file must sit in this company's own portal folder for this party (made by the upload_url action)
    if (!path || (ctx.workspaceKey && !path.startsWith(`${ctx.workspaceKey}/portal/${pid}/`))) {
      return { ok: false, error: 'The file was not uploaded to your portal folder. Please upload it again.' };
    }
    const rec: Rec = {};
    for (const k of DOC_ALLOWED_FIELDS) if (input[k] !== undefined) rec[k] = input[k];
    rec.file = {
      storagePath: path,
      fileName: String(file.fileName || input.fileName || 'file'),
      mimeType: String(file.mimeType || input.mimeType || 'application/octet-stream'),
      sizeBytes: Number(file.sizeBytes) || 0,
      uploadedAt: ctx.nowIso,
      uploadedBy: ctx.uploadedBy,
    };
    const record = {
      ...rec,
      id: ctx.newId,
      shipmentId,
      title: String(rec.title || `Customer ${rec.category || 'document'}`),
      category: rec.category || 'Other',
      fileName: rec.file.fileName,
      fileSize: String(rec.fileSize || ''),
      source: PORTAL_UPLOAD_SOURCE,
      submittedByPartyId: pid,
      uploadedAt: ctx.nowIso,
      uploadedBy: ctx.uploadedBy,
      status: 'Pending',
    };
    snap.documents = [...arr(snap.documents), record];
    return { ok: true, snapshot: snap, record };
  }
  if (kind === 'shipping_instruction') {
    if (shipmentId && (!job || !jobBelongsToParty(job, pid))) return { ok: false, error: 'That shipment is not one of yours.' };
    if (!String(input?.rawContent || '').trim()) return { ok: false, error: 'Type or paste the shipping instruction first.' };
    if (!id(ctx.siNumber)) return { ok: false, error: 'The company has not set its document prefix yet. Please contact the company.' };
    const rec: Rec = {};
    for (const k of SI_ALLOWED_FIELDS) if (input[k] !== undefined) rec[k] = input[k];
    const parsed = rec.parsedData && typeof rec.parsedData === 'object' && !Array.isArray(rec.parsedData) ? rec.parsedData : {};
    const confidence = Math.max(0, Math.min(100, Number(rec.parsingConfidence) || 0));
    const record = {
      id: ctx.newId,
      siNumber: id(ctx.siNumber),
      channel: 'Portal',
      senderName: String(rec.senderName || ctx.uploadedBy || 'Customer').slice(0, 200),
      senderContact: String(rec.senderContact || '').slice(0, 200),
      receivedAt: ctx.nowIso,
      status: confidence >= 50 ? 'Parsed' : 'New',
      rawContent: String(rec.rawContent),
      parsingConfidence: confidence,
      parsedData: parsed,
      ...(shipmentId ? { matchedShipmentId: shipmentId, shipmentId } : {}),
      source: PORTAL_UPLOAD_SOURCE,
      submittedByPartyId: pid,
    };
    snap.shippingInstructions = [...arr(snap.shippingInstructions), record];
    return { ok: true, snapshot: snap, record };
  }
  return { ok: false, error: 'Unknown submission.' };
}

/**
 * Fix 11 A7: what a Customer login's browser holds — EVERY list collection starts empty (never sample or staff data)
 * and only the slice's own lists are filled in. Object collections (settings) are left out on purpose.
 */
export function customerWorkspaceFromSlice(slice: Rec | null | undefined, collectionKeys: readonly string[], objectKeys: readonly string[] = ['firmProfile', 'numberingConfig', 'waRules', 'customerPartyLinks']): Rec {
  const s = slice || {};
  const out: Rec = {};
  for (const k of collectionKeys) {
    if (objectKeys.includes(k)) continue;
    out[k] = Array.isArray(s[k]) ? s[k] : [];
  }
  return out;
}
