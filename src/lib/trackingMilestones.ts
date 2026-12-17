/**
 * Round 11c fix 5 (A1 / A2 / A3): ONE place that works out a job's tracking milestones and the status shown for it.
 *
 * The public tracker, the Shipments register, the Tracking list, the job page and the dashboard all call this, so they
 * agree. Nothing is invented (R-c): a milestone is listed only when the job holds data for it, and a step is "done" only
 * when there is a date or a recorded status that proves it.
 *
 *   booked -> gate-in / stuffed -> LEO (export) -> sailed from POL -> transhipment -> ETA at POD -> arrived
 *          -> DO issued (import) -> delivered
 *
 * Statuses keep their existing names. The derived status only ever moves a job FORWARD of what is stored.
 */
import { parseManifestDate, formatDocDate } from './manifestDocs';
import { resolveJobRoute } from './importRoute';

type Rec = Record<string, any>;

export type MilestoneState = 'done' | 'current' | 'upcoming';

export interface Milestone {
  key: 'booked' | 'gate_in' | 'leo' | 'sailed' | 'transhipment' | 'eta' | 'arrived' | 'do_issued' | 'delivered';
  title: string;
  /** DD-MMM-YYYY, or '' when the job has no date for this step */
  date: string;
  location: string;
  state: MilestoneState;
  /** "ETD" / "ATD" / "Expected" ... small note shown beside the date */
  note?: string;
}

export interface MilestoneContext {
  today?: Date;
  hbls?: Rec[];
  vgms?: Rec[];
  sailings?: Rec[];
  containers?: Rec[];
  deliveryOrders?: Rec[];
}

export interface JobTrackingView {
  milestones: Milestone[];
  /** existing ShipmentStatus key */
  status: string;
  /** existing status wording ("Booked", "At CFS", "Sailed" ...) */
  statusLabel: string;
  /** vessel has left the load port and has not arrived */
  inTransit: boolean;
  /** headline shown on the tracker: "In transit", "Arrived", "Booked" ... */
  headline: string;
  sailed: boolean;
  arrived: boolean;
}

const up = (v: unknown) => String(v ?? '').trim().toUpperCase();
const has = (v: unknown) => Boolean(String(v ?? '').trim());

export const STATUS_RANK: Record<string, number> = {
  draft: 0, booked: 1, pickup_scheduled: 2, at_cfs: 3, customs_cleared: 4, at_port: 5, loaded: 6,
  on_vessel: 7, sailed: 8, transhipment: 9, discharged: 10, destination_cfs: 11, delivered: 12,
};

const STATUS_LABEL: Record<string, string> = {
  booked: 'Booked', at_cfs: 'At CFS', customs_cleared: 'Customs LEO', sailed: 'Sailed',
  discharged: 'Discharged', destination_cfs: 'DO Issued', delivered: 'Delivered',
};

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function fmt(raw: unknown): string {
  const d = parseManifestDate(String(raw ?? ''));
  return d ? formatDocDate(d) : '';
}

/** "Antwerp, Belgium" -> "Antwerp"; "Mundra (INMUN)" -> "Mundra" */
function cityOf(name?: string): string {
  return String(name || '').replace(/\s*\([^)]*\)/g, '').split(',')[0].trim();
}

function stageDate(containers: Rec[], stages: string[]): string {
  let best: Date | null = null;
  for (const c of containers) {
    for (const h of c.stageHistory || []) {
      if (!stages.includes(up(h.stage))) continue;
      const d = parseManifestDate(h.timestamp);
      if (d && (!best || d.getTime() < best.getTime())) best = d;
    }
  }
  return best ? formatDocDate(best) : '';
}

function containerAtOrPast(containers: Rec[], stages: string[]): boolean {
  return containers.some(c => stages.includes(up(c.currentStage)) || (c.stageHistory || []).some((h: Rec) => stages.includes(up(h.stage))));
}

function eventDate(job: Rec, re: RegExp): string {
  const ev = (job.events || []).find((e: Rec) => re.test(String(e.title || '')) && !/quote|margin|buy cost|internal|profit/i.test(`${e.title} ${e.description || ''}`));
  return ev ? fmt(ev.timestamp) : '';
}

export function buildJobTracking(job: Rec, ctx: MilestoneContext = {}): JobTrackingView {
  const today = ctx.today || new Date();
  const todayMs = startOfDay(today);
  const isImport = up(job.jobType) === 'IMPORT' || up(job.direction) === 'IMPORT';
  const stored = String(job.status || 'booked');
  const storedRank = STATUS_RANK[stored] ?? 1;

  const jobBoxNos = new Set((job.containers || []).map((c: Rec) => up(c.containerNumber)).filter(Boolean));
  const myContainers = (ctx.containers || []).filter(
    c => c.shipmentId === job.id || (c.containerNumber && jobBoxNos.has(up(c.containerNumber)))
  );
  const myHbls = (ctx.hbls || []).filter(h => h.shipmentId === job.id || (job.hblNo && up(h.hblNumber) === up(job.hblNo)));
  const myVgms = (ctx.vgms || []).filter(v => v.shipmentId === job.id);
  const sailing = (ctx.sailings || []).find(s =>
    has(s.vesselName) && up(s.vesselName) === up(job.vesselName) &&
    (!has(s.voyageNo) || !has(job.voyageNumber) || up(s.voyageNo) === up(job.voyageNumber)));
  const myDos = (ctx.deliveryOrders || []).filter(d => d.status !== 'Cancelled' &&
    ((d.shipmentId && d.shipmentId === job.id) || (job.hblNo && up(d.blNumber) === up(job.hblNo))));

  const route = resolveJobRoute(job as any);
  const polCity = cityOf(route.polName) || cityOf(job.polName);
  const podCity = cityOf(route.podName) || cityOf(job.podName);

  // ---- facts -------------------------------------------------------------------------------------------------
  const etdDate = parseManifestDate(job.etd);
  const atdRaw = job.atd || job.actualDeparture || sailing?.atd || '';
  const atdDate = parseManifestDate(atdRaw);

  const gateInDate = fmt(job.cfsGateInDate) || stageDate(myContainers, ['GATE-IN', 'STUFFING', 'AT CFS']);
  const vgmDone = myVgms.some(v => ['Verified', 'Submitted to Line', 'Acknowledged'].includes(v.status));
  const gateIn = has(job.cfsGateInDate) || ['at_cfs', 'customs_cleared', 'at_port', 'loaded'].includes(stored) ||
    containerAtOrPast(myContainers, ['STUFFING', 'GATE-IN', 'LEO/LOADED']) || vgmDone;

  const leoDate = fmt(job.leoDate);
  const leo = !isImport && (has(job.leoDate) || stored === 'customs_cleared');

  const sailedByRecord = Boolean(atdDate) || has(atdRaw) || up(sailing?.status) === 'SAILED' || storedRank >= STATUS_RANK.on_vessel;
  // An import's overseas leg is not recorded by the user, so the scheduled ETD having passed is the only data there is.
  const sailedBySchedule = isImport && Boolean(etdDate) && startOfDay(etdDate!) <= todayMs;
  const sailed = sailedByRecord || sailedBySchedule;
  const sailedDate = atdDate ? formatDocDate(atdDate) : sailedByRecord ? (fmt(job.etd) || '') : (etdDate ? formatDocDate(etdDate) : '');
  const sailedNote = atdDate ? 'ATD' : sailedDate ? 'ETD' : undefined;

  const tranship = has(job.viaPort) || stored === 'transhipment' || (job.events || []).some((e: Rec) => /tranship/i.test(String(e.title || '')));

  const arrivedByRecord = has(job.actualArrival) || has(job.dischargeDate) || storedRank >= STATUS_RANK.discharged ||
    containerAtOrPast(myContainers, ['ARRIVED', 'DISCHARGED', 'AT CFS', 'DO RECEIVED', 'DESTINATION_CFS', 'GATED OUT', 'DELIVERED', 'EMPTY RETURNED']) && isImport;
  const arrived = arrivedByRecord;
  const eirArrivalDate = (() => {
    for (const c of myContainers) {
      for (const ev of c.eirLog || []) {
        if (up(ev.direction) === 'IN') {
          const d = fmt(ev.date || ev.timestamp);
          if (d) return d;
        }
      }
    }
    return '';
  })();
  const arrivedDate =
    fmt(job.actualArrival) ||
    fmt(job.dischargeDate) ||
    (isImport ? stageDate(myContainers, ['ARRIVED', 'DISCHARGED']) : '') ||
    eventDate(job, /arriv|discharg/i) ||
    fmt(sailing?.ata || sailing?.actualArrival) ||
    (isImport
      ? (stageDate(myContainers, ['AT CFS', 'DO RECEIVED', 'DESTINATION_CFS', 'GATED OUT', 'DELIVERED', 'EMPTY RETURNED']) ||
         fmt(job.cfsGateInDate) ||
         eirArrivalDate)
      : '');

  const doIssued = isImport && (has(job.doNumber) || job.doStatus === 'Issued' || myDos.some(d => d.status === 'Issued' || d.status === 'Expired' || d.status === 'Delivered') || storedRank >= STATUS_RANK.destination_cfs);
  const doDate =
    fmt(job.doIssuedAt) ||
    fmt(myDos.find(d => d.issueDate || d.issuedAt)?.issueDate || myDos.find(d => d.issuedAt)?.issuedAt) ||
    (isImport ? stageDate(myContainers, ['DO RECEIVED', 'DESTINATION_CFS']) : '');

  const delivered = stored === 'delivered' || myDos.some(d => d.status === 'Delivered') ||
    containerAtOrPast(myContainers, ['DELIVERED', 'EMPTY RETURNED']);
  const deliveredDate = stageDate(myContainers, ['DELIVERED', 'EMPTY RETURNED']) || eventDate(job, /deliver/i);

  // Booking date: prefer explicit job.bookingDate, then booking event, then createdDate, but NEVER show a system-entry
  // timestamp that is strictly after the vessel sailed (happens when an older sailed import is entered into the app later).
  const sailedCmpDate = parseManifestDate(sailedDate);
  const rawBookingCandidates = [
    fmt(job.bookingDate),
    eventDate(job, /booking confirmed/i),
    stageDate(myContainers, ['BOOKING', 'CONFIRMED']),
    fmt(job.createdDate),
  ].filter(Boolean);
  let bookingDateStr = rawBookingCandidates[0] || '';
  if (sailed && sailedCmpDate) {
    const validPreSail = rawBookingCandidates.find(cand => {
      const d = parseManifestDate(cand);
      return d && startOfDay(d) <= startOfDay(sailedCmpDate);
    });
    bookingDateStr = validPreSail || '';
  }

  // ---- milestone list (only what the job holds data for) ------------------------------------------------------
  type Draft = Omit<Milestone, 'state'> & { done: boolean };
  const list: Draft[] = [];
  list.push({ key: 'booked', title: 'Booking Confirmed', date: bookingDateStr, location: polCity, done: true });
  if (gateIn && (gateInDate || !isImport)) {
    list.push({ key: 'gate_in', title: 'Gate-in / Stuffed', date: gateInDate, location: polCity, done: true });
  }
  if (leo) list.push({ key: 'leo', title: 'Customs LEO (export clearance)', date: leoDate, location: polCity, done: true });
  if (sailed) {
    list.push({ key: 'sailed', title: `Sailed from ${polCity || 'port of loading'}`, date: sailedDate, location: polCity, done: true, note: sailedNote });
  } else if (has(job.etd)) {
    list.push({ key: 'sailed', title: `Sails from ${polCity || 'port of loading'}`, date: fmt(job.etd), location: polCity, done: false, note: 'ETD' });
  }
  if (tranship) list.push({ key: 'transhipment', title: 'Transhipment', date: '', location: cityOf(job.viaPort), done: sailed });
  if (has(job.eta) && !arrived) {
    list.push({ key: 'eta', title: `ETA ${podCity || 'port of discharge'}`, date: fmt(job.eta), location: podCity, done: false, note: 'Expected' });
  }
  if (arrived) {
    list.push({ key: 'arrived', title: `Arrived ${podCity || 'port of discharge'}`, date: arrivedDate, location: podCity, done: true });
  }
  if (isImport && doIssued) list.push({ key: 'do_issued', title: 'Delivery Order Issued', date: doDate, location: podCity, done: true });
  if (delivered) {
    list.push({ key: 'delivered', title: isImport ? 'Delivered / Empty Returned' : 'Delivered', date: deliveredDate, location: '', done: true });
  }

  // the first step that is not done is "current"; the rest are "upcoming"
  let currentTaken = false;
  const milestones: Milestone[] = list.map(m => {
    if (m.done) return { key: m.key, title: m.title, date: m.date, location: m.location, note: m.note, state: 'done' as const };
    if (!currentTaken) { currentTaken = true; return { key: m.key, title: m.title, date: m.date, location: m.location, note: m.note, state: 'current' as const }; }
    return { key: m.key, title: m.title, date: m.date, location: m.location, note: m.note, state: 'upcoming' as const };
  });

  // ---- status shown ------------------------------------------------------------------------------------------
  let derived = 'booked';
  if (delivered) derived = 'delivered';
  else if (doIssued) derived = 'destination_cfs';
  else if (arrived) derived = 'discharged';
  else if (sailed) derived = 'sailed';
  else if (leo) derived = 'customs_cleared';
  else if (gateIn) derived = 'at_cfs';

  const keepStored = ['cancelled', 'delayed', 'draft'].includes(stored) || (STATUS_RANK[derived] ?? 0) <= storedRank;
  const status = keepStored ? stored : derived;
  const creditHold = up(job.statusLabel) === 'CREDIT HOLD' && (status === 'booked');
  const statusLabel = keepStored
    ? (job.statusLabel || STATUS_LABEL[stored] || stored.replace(/_/g, ' '))
    : creditHold ? 'Credit Hold' : STATUS_LABEL[derived];

  const inTransit = sailed && !arrived && !delivered && stored !== 'cancelled';
  const headline = delivered ? 'Delivered' : doIssued ? 'DO issued' : arrived ? 'Arrived' : inTransit ? 'In transit' : leo ? 'Customs cleared' : gateIn ? 'At origin CFS' : 'Booked';

  return { milestones, status, statusLabel, inTransit, headline, sailed, arrived };
}

/** The status key + wording to show for a job on any screen. */
export function effectiveJobStatus(job: Rec, ctx: MilestoneContext = {}): { status: string; statusLabel: string } {
  const v = buildJobTracking(job, ctx);
  return { status: v.status, statusLabel: v.statusLabel };
}

/** A3: jobs whose vessel has sailed and not yet arrived. Closed / cancelled jobs never count. */
export function isJobInTransit(job: Rec, ctx: MilestoneContext = {}): boolean {
  if (job.deleted_at || job.status === 'cancelled' || job.status === 'delivered') return false;
  return buildJobTracking(job, ctx).inTransit;
}

const SCAC_TO_CARRIER: Record<string, string> = {
  MAEU: 'Maersk',
  HLCU: 'Hapag-Lloyd',
  MSCU: 'MSC',
  CMDU: 'CMA CGM',
  ONEY: 'ONE',
  COSU: 'COSCO Shipping',
  OOLU: 'OOCL',
  ZIMU: 'ZIM',
  YMLU: 'Yang Ming',
  EGLV: 'Evergreen',
};

function findJobMbls(job: Rec, mbls: Rec[] = [], hbls: Rec[] = []): Rec[] {
  const jobHbls = [
    ...(has(job.hblNo) ? [up(job.hblNo)] : []),
    ...(hbls || []).filter(h => h.shipmentId === job.id).map(h => up(h.hblNumber)).filter(Boolean),
  ];
  const hblMblNos = new Set(
    (hbls || [])
      .filter(h => h.shipmentId === job.id || (job.hblNo && up(h.hblNumber) === up(job.hblNo)))
      .map(h => up(h.mblNumber))
      .filter(Boolean)
  );
  const jobContainers = new Set(
    (job.containers || []).map((c: Rec) => up(c.containerNumber)).filter(Boolean)
  );

  return (mbls || []).filter(m =>
    (m.shipmentId && m.shipmentId === job.id) ||
    (job.mblNo && up(m.mblNumber) === up(job.mblNo)) ||
    (hblMblNos.size > 0 && hblMblNos.has(up(m.mblNumber))) ||
    (jobHbls.length > 0 && (m.linkedHbls || []).some((lh: string) => jobHbls.includes(up(lh)))) ||
    (jobContainers.size > 0 && (m.containerNumbers || []).some((cn: string) => jobContainers.has(up(cn))))
  );
}

/**
 * A5: the shipping line of a job is the line on its Master B/L (or the job's explicit shippingLine). The job's own
 * booking-time carrier field is only the fallback when no MBL or shippingLine is linked.
 */
export function jobCarrierName(job: Rec, mbls: Rec[] = [], hbls: Rec[] = [], sailings: Rec[] = []): string {
  if (!job) return '';
  const mine = findJobMbls(job, mbls, hbls);
  const withCarrier = mine.find(m => has(m.carrierName) || has(m.shippingLine) || has(m.carrierScac));
  if (withCarrier) {
    const explicit = String(withCarrier.carrierName || withCarrier.shippingLine || '').trim();
    if (explicit) return explicit;
    const mapped = SCAC_TO_CARRIER[up(withCarrier.carrierScac)];
    if (mapped) return mapped;
  }
  if (has(job.shippingLine)) return String(job.shippingLine).trim();
  const sailing = (sailings || []).find(s =>
    has(s.vesselName) && up(s.vesselName) === up(job.vesselName) &&
    (!has(s.voyageNo) || !has(job.voyageNumber) || up(s.voyageNo) === up(job.voyageNumber)));
  if (sailing && (has(sailing.carrierName) || has(sailing.shippingLine))) {
    return String(sailing.carrierName || sailing.shippingLine).trim();
  }
  return String(job.carrierName || SCAC_TO_CARRIER[up(job.carrierScac)] || '').trim();
}

export function jobCarrierScac(job: Rec, mbls: Rec[] = [], hbls: Rec[] = []): string {
  if (!job) return '';
  const mine = findJobMbls(job, mbls, hbls);
  const withScac = mine.find(m => has(m.carrierScac));
  if (withScac) return up(withScac.carrierScac);
  return up(job.carrierScac);
}
