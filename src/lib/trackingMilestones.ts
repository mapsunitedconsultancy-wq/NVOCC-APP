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
import { findJobSailing as findJobSailingShared } from './sailingKey';
import { STATUS_RANK } from './jobStatusRank';
import { candidates } from './listIndex';
import { readImportStoredStatus } from './importJobStatus';
import { parseManifestDate, formatDocDate } from './manifestDocs';
import { resolveJobRoute } from './importRoute';
import { deriveBoxStage } from './containerStageSync';

/**
 * Fix 9 D3: a box's stage as Container Control shows it (fix 7 A2: the stage an EIR or a job date means, moved forward, never
 * back). Display only: a shown stage line is added to the copy used here, the saved record is not changed.
 */
function withShownStage(c: Rec, job: Rec, today: Date): Rec {
  const d = deriveBoxStage(c, job, today);
  if (!d.changed || !d.date) return c;
  const iso = `${d.date.getFullYear()}-${String(d.date.getMonth() + 1).padStart(2, '0')}-${String(d.date.getDate()).padStart(2, '0')}`;
  return { ...c, currentStage: d.stage, stageHistory: [...(c.stageHistory || []), { stage: d.stage, timestamp: iso, derived: true, notes: d.note }] };
}

type Rec = Record<string, any>;

export type MilestoneState = 'done' | 'current' | 'upcoming';

export interface Milestone {
  key: 'booked' | 'gate_in' | 'leo' | 'sailed' | 'transhipment' | 'eta' | 'arrived' | 'do_issued' | 'gated_out' | 'delivered';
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
  /** Fix 11 C6: the real arrival date shown (DD-MMM-YYYY), '' when none is known (never the ETA). */
  arrivalDate: string;
}

const up = (v: unknown) => String(v ?? '').trim().toUpperCase();
const has = (v: unknown) => Boolean(String(v ?? '').trim());

// Fix 11 C1: the status order lives in one module (jobStatusRank.ts); re-exported here for older imports
export { STATUS_RANK };

const IMPORT_LABEL: Record<string, string> = { booked: 'Booked', sailed: 'Sailed', transhipment: 'Transhipment', discharged: 'Arrived', destination_cfs: 'DO issued', delivered: 'Delivered' };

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

/**
 * Fix 11 A7: a timeline event that stays inside the company (quote, margin, buy cost, profit, internal notes). The
 * tracking milestones and the customer portal both use this one rule, so an internal event never reaches a customer.
 */
export function isInternalTimelineEvent(e: Rec | null | undefined): boolean {
  if (!e) return true;
  return /quote|margin|buy cost|internal|profit/i.test(`${e.title || ''} ${e.description || ''}`);
}

function eventDate(job: Rec, re: RegExp): string {
  const ev = (job.events || []).find((e: Rec) => re.test(String(e.title || '')) && !isInternalTimelineEvent(e));
  return ev ? fmt(ev.timestamp) : '';
}

/** Fix 11 C4: the sailing a job is on comes from the one shared rule (saved sailingId first, then vessel + voyage). */
export function findJobSailing(job: Rec, sailings: Rec[] = []): Rec | undefined {
  return findJobSailingShared(job, sailings);
}

function dayOnly(d: Date | null): Date | null {
  return d ? new Date(d.getFullYear(), d.getMonth(), d.getDate()) : null;
}

/**
 * Fix 7 (B1): the ONE real arrival date of an import box. The public tracker, the client view, the Container Control row,
 * the lifecycle window and the import demurrage clock all call this, so they always agree.
 *
 * Only these facts count: the job's actualArrival, its dischargeDate, the date of an ARRIVED / DISCHARGED stage, an arrival
 * event on the job, or the sailing's ATA. Nothing else: not the ETA, not a later stage (AT CFS, DO RECEIVED, GATED OUT,
 * DELIVERED), not an EIR date. Returns null when the job holds no real arrival date (never invented, R-c).
 *
 * `boxFirst` (a job with several boxes): a box's own ARRIVED / DISCHARGED date comes before the job-level date. On a
 * single-box job the job's own date comes first, so editing it on the job moves the clock at once.
 */
export function realArrivalDate(job: Rec | undefined, boxes: Rec[] = [], opts: { sailing?: Rec; boxFirst?: boolean } = {}): Date | null {
  if (!job) return null;
  const jobDate = dayOnly(parseManifestDate(String(job.actualArrival ?? '')) || parseManifestDate(String(job.dischargeDate ?? '')));
  let boxDate: Date | null = null;
  for (const c of boxes || []) {
    for (const h of c?.stageHistory || []) {
      if (!['ARRIVED', 'DISCHARGED'].includes(up(h?.stage))) continue;
      const d = dayOnly(parseManifestDate(String(h?.timestamp ?? '')));
      if (d && (!boxDate || d.getTime() < boxDate.getTime())) boxDate = d;
    }
  }
  const ev = (job.events || []).find((e: Rec) => {
    const t = String(e?.title || '');
    return /\b(arrived|discharged)\b/i.test(t) && !/notice|\beta\b|expected/i.test(t);
  });
  const eventDay = ev ? dayOnly(parseManifestDate(String(ev.timestamp ?? ''))) : null;
  const sailingDay = dayOnly(parseManifestDate(String(opts.sailing?.ata || opts.sailing?.actualArrival || '')));
  // Fix 11 C6: typed arrival > sailing ATA > box ARRIVED / DISCHARGED stage > a recorded arrival event. Never the ETA.
  const ordered = opts.boxFirst ? [boxDate, jobDate, sailingDay, eventDay] : [jobDate, sailingDay, boxDate, eventDay];
  return ordered.find(Boolean) || null;
}

/**
 * Fix 11 C6: the real arrival of a job, worked out from the job's own boxes (this job's records only, C10) and its
 * sailing. Every screen that needs "has it arrived, and when" calls this.
 */
export function jobArrivalDate(job: Rec | undefined, ctx: { managedContainers?: Rec[]; sailings?: Rec[] } = {}): Date | null {
  if (!job) return null;
  const boxes = candidates(ctx.managedContainers, 'job', c => [`s${c.shipmentId || ''}`], [`s${job.id || ''}`]).filter(c => c && !c.deletedAt && String(c.shipmentId || '') === String(job.id || ''));
  return realArrivalDate(job, boxes, { sailing: findJobSailing(job as any, ctx.sailings || []) || undefined, boxFirst: (job.containers || []).length > 1 });
}

export function buildJobTracking(job: Rec, ctx: MilestoneContext = {}): JobTrackingView {
  const today = ctx.today || new Date();
  const todayMs = startOfDay(today);
  const isImport = up(job.jobType) === 'IMPORT' || up(job.direction) === 'IMPORT';
  // Fix 11 C2: an import saved in the older meanings (at_port = IGM filed, at_cfs = BoE, loaded = DO issued) is read in
  // the new one; the stored value is never rewritten
  const stored = isImport ? readImportStoredStatus(job, ctx.deliveryOrders || []) : String(job.status || 'booked');
  const storedRank = STATUS_RANK[stored] ?? 1;

  const jobBoxNos = new Set((job.containers || []).map((c: Rec) => up(c.containerNumber)).filter(Boolean));
  const jobKey = `s${job.id}`; const hblKey = job.hblNo ? `b${up(job.hblNo)}` : ''; // Fix 14 T6: look up, don't reread every list for every job
  const myContainers = candidates(ctx.containers, 'jobOrBox', c => [`s${c.shipmentId}`, c.containerNumber ? `b${up(c.containerNumber)}` : ''], [jobKey, ...[...jobBoxNos].map(n => `b${n}`)]).filter(
    c => c.shipmentId === job.id || (c.containerNumber && jobBoxNos.has(up(c.containerNumber)))
  ).map(c => withShownStage(c, job, today));
  const myHbls = candidates(ctx.hbls, 'jobOrHbl', h => [`s${h.shipmentId}`, `b${up(h.hblNumber)}`], [jobKey, hblKey]).filter(h => h.shipmentId === job.id || (job.hblNo && up(h.hblNumber) === up(job.hblNo)));
  const myVgms = candidates(ctx.vgms, 'job', v => [`s${v.shipmentId}`], [jobKey]).filter(v => v.shipmentId === job.id);
  const sailing = findJobSailing(job, ctx.sailings || []);
  const myDos = candidates(ctx.deliveryOrders, 'jobOrBl', d => [`s${d.shipmentId}`, `b${up(d.blNumber)}`], [jobKey, hblKey]).filter(d => d.status !== 'Cancelled' &&
    ((d.shipmentId && d.shipmentId === job.id) || (job.hblNo && up(d.blNumber) === up(job.hblNo))));

  const route = resolveJobRoute(job as any);
  const polCity = cityOf(route.polName) || cityOf(job.polName);
  const podCity = cityOf(route.podName) || cityOf(job.podName);

  // ---- facts -------------------------------------------------------------------------------------------------
  const etdDate = parseManifestDate(job.etd);
  const atdRaw = job.atd || job.actualDeparture || sailing?.atd || '';
  const atdDate = parseManifestDate(atdRaw);

  // Fix 11 D2: the port gate-in date (written on the GATE-IN stage) first. Fix 11 C7: a VGM is not a gate-in (a
  // "Verified" VGM said nothing about the box being at the gate), so it no longer ticks this milestone.
  const gateInDate = fmt(job.portGateInDate) || fmt(job.cfsGateInDate) || stageDate(myContainers, ['GATE-IN', 'STUFFING', 'AT CFS']);
  const gateIn = has(job.portGateInDate) || has(job.cfsGateInDate) || ['at_cfs', 'customs_cleared', 'at_port', 'loaded'].includes(stored) ||
    containerAtOrPast(myContainers, ['STUFFING', 'GATE-IN', 'LEO/LOADED']);
  void myVgms;

  const leoDate = fmt(job.leoDate);
  const leo = !isImport && (has(job.leoDate) || stored === 'customs_cleared');

  const sailedByRecord = Boolean(atdDate) || has(atdRaw) || up(sailing?.status) === 'SAILED' || storedRank >= STATUS_RANK.sailed ||
    // Fix 14 T2: a box on board has not sailed before the ETD (it read "Sailed 25-Jan-2027" weeks ahead, to customers too)
    (stored === 'on_vessel' && !(etdDate && startOfDay(etdDate) > todayMs));
  // An import's overseas leg is not recorded by the user, so the scheduled ETD having passed is the only data there is.
  const sailedBySchedule = isImport && Boolean(etdDate) && startOfDay(etdDate!) <= todayMs;
  const sailed = sailedByRecord || sailedBySchedule;
  const sailedDate = atdDate ? formatDocDate(atdDate) : sailedByRecord ? (fmt(job.etd) || '') : (etdDate ? formatDocDate(etdDate) : '');
  const sailedNote = atdDate ? 'ATD' : sailedDate ? 'ETD' : undefined;

  const tranship = has(job.viaPort) || stored === 'transhipment' || (job.events || []).some((e: Rec) => /tranship/i.test(String(e.title || '')));

  const arrivedByRecord = has(job.actualArrival) || has(job.dischargeDate) || storedRank >= STATUS_RANK.discharged ||
    containerAtOrPast(myContainers, ['ARRIVED', 'DISCHARGED', 'AT CFS', 'DO RECEIVED', 'DESTINATION_CFS', 'GATED OUT', 'DELIVERED', 'EMPTY RETURNED']) && isImport;
  const arrived = arrivedByRecord;
  // Fix 7 (B1): ONE shared function gives the real arrival date. A box that is past arrival but has no real arrival date shows
  // "Arrived" with no date; a later stage's date (AT CFS, DO RECEIVED, GATED OUT ...) or an EIR date is never used for it.
  const arrivalDay = realArrivalDate(job, isImport ? myContainers : [], { sailing, boxFirst: (job.containers || []).length > 1 });
  const arrivedDate = arrivalDay ? formatDocDate(arrivalDay) : '';

  const doIssued = isImport && (has(job.doNumber) || job.doStatus === 'Issued' || myDos.some(d => d.status === 'Issued' || d.status === 'Expired' || d.status === 'Delivered') || storedRank >= STATUS_RANK.destination_cfs);
  // Fix 9 E3: the DO document's own issue date first; the job's doIssuedAt (set when the record was saved) only after it
  const doDate =
    fmt(myDos.find(d => d.issueDate || d.issuedAt)?.issueDate || myDos.find(d => d.issuedAt)?.issuedAt) ||
    fmt(job.doIssuedAt) ||
    (isImport ? stageDate(myContainers, ['DO RECEIVED', 'DESTINATION_CFS']) : '');

  const delivered = stored === 'delivered' || myDos.some(d => d.status === 'Delivered') ||
    containerAtOrPast(myContainers, ['DELIVERED', 'EMPTY RETURNED']);
  // Fix 9 D3: an import box that left the port / CFS full (EIR Out, GATED OUT stage, or the job's gate-out date)
  const gatedOut = isImport && (has(job.gateOutDate) || containerAtOrPast(myContainers, ['GATED OUT', 'DELIVERED', 'EMPTY RETURNED']));
  const gatedOutDate = isImport ? (stageDate(myContainers, ['GATED OUT']) || fmt(job.gateOutDate)) : '';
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
  if (gatedOut) list.push({ key: 'gated_out', title: 'Gated out', date: gatedOutDate, location: podCity, done: true });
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
  else if (gatedOut) derived = 'destination_cfs';
  else if (doIssued) derived = 'destination_cfs';
  else if (arrived) derived = 'discharged';
  else if (sailed) derived = 'sailed';
  else if (leo) derived = 'customs_cleared';
  else if (gateIn) derived = 'at_cfs';


  const keepStored = ['cancelled', 'delayed', 'draft'].includes(stored) || (STATUS_RANK[derived] ?? 0) <= storedRank;
  const status = keepStored ? stored : derived;
  const creditHold = up(job.statusLabel) === 'CREDIT HOLD' && (status === 'booked');
  // Fix 9 D3: a gated-out import says "Gated out" until it is delivered (never moves a job backwards)
  const showGatedOut = gatedOut && !delivered && !['cancelled', 'delayed', 'draft'].includes(stored) && storedRank <= STATUS_RANK.destination_cfs;
  // Fix 11 C2: an import shows the import flow wording (Arrived, DO issued); a stored label of an older meaning
  // ("IGM filed", "BoE") is not shown as the status. Fix 11 E4: a delivered DO with a box not yet returned says so.
  const importLabel = isImport ? IMPORT_LABEL[status] : undefined;
  const deliveredEmptyPending = isImport && status === 'destination_cfs' && myDos.some(d => d.status === 'Delivered');
  const statusLabel = showGatedOut
    ? 'Gated out'
    : deliveredEmptyPending
    ? 'Delivered – empty pending'
    : keepStored
    ? (importLabel || job.statusLabel || STATUS_LABEL[stored] || stored.replace(/_/g, ' '))
    : creditHold ? 'Credit Hold' : (importLabel || STATUS_LABEL[derived]);

  const inTransit = sailed && !arrived && !delivered && stored !== 'cancelled';
  const headline = delivered ? 'Delivered' : showGatedOut ? 'Gated out' : doIssued ? 'DO issued' : arrived ? 'Arrived' : inTransit ? 'In transit' : stored === 'on_vessel' ? 'On vessel' : leo ? 'Customs cleared' : gateIn ? 'At origin CFS' : 'Booked';

  return { milestones, status, statusLabel, inTransit, headline, sailed, arrived, arrivalDate: arrived ? arrivedDate : '' };
}

/** Fix 9 D3: the extra wording a status pill shows beside its colour ("Gated out"), else undefined (the pill's own label). */
export function statusPillLabel(view: { statusLabel?: string }): string | undefined {
  // Fix 14 T3: an import says "Arrived" / "DO issued" on the pill as on its steps (the pill's own word was "Discharged")
  const l = view?.statusLabel;
  return l && ['Gated out', IMPORT_LABEL.discharged, IMPORT_LABEL.destination_cfs, 'Delivered – empty pending'].includes(l) ? l : undefined;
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

/** Fix 7 (A3): a shipping line's name -> its SCAC. An unknown name gives '' (the name is then shown with no code). */
const CARRIER_NAME_TO_SCAC: Array<{ re: RegExp; scac: string }> = [
  { re: /hapag/i, scac: 'HLCU' },
  { re: /maersk/i, scac: 'MAEU' },
  { re: /mediterranean|\bMSC\b/i, scac: 'MSCU' },
  { re: /\bCMA\b/i, scac: 'CMDU' },
  { re: /ocean\s+network\s+express|^\s*ONE\s*$|\bONE\b/i, scac: 'ONEY' },
  { re: /evergreen/i, scac: 'EGLV' },
  { re: /cosco/i, scac: 'COSU' },
  { re: /yang\s*ming/i, scac: 'YMLU' },
  { re: /\bHMM\b|hyundai\s+merchant/i, scac: 'HDMU' },
  { re: /\bZIM\b/i, scac: 'ZIMU' },
];

export function scacForCarrierName(name: unknown): string {
  const n = String(name ?? '').trim();
  if (!n) return '';
  return CARRIER_NAME_TO_SCAC.find(c => c.re.test(n))?.scac || '';
}

/** A real SCAC is four letters. A booking code such as "MAER-MUM" is not one and is never shown as the carrier code. */
const isScac = (v: unknown): boolean => /^[A-Z]{4}$/.test(up(v));

/**
 * Fix 7 (A4): the MBLs of a job. An MBL belongs to a job through the MBL's shipmentId, the job's mblNo, an HBL of the job, or
 * an HBL the MBL lists. A shared CONTAINER NUMBER is the last resort only: lines reuse containers, so it is used only when
 * nothing else links the job to an MBL, and never for an MBL that is already linked to another job.
 */
function findJobMbls(job: Rec, allMbls: Rec[] = [], allHbls: Rec[] = []): Rec[] {
  const hbls = candidates(allHbls, 'jobOrHbl', h => [`s${h.shipmentId}`, `b${up(h.hblNumber)}`], [`s${job.id}`, job.hblNo ? `b${up(job.hblNo)}` : '']);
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
  // Fix 14 T6: only the MBLs that name this job, its MBL number, one of its HBLs or one of its boxes can be its own
  const mbls = candidates(allMbls, 'mblLinks', m => [`s${m.shipmentId}`, `m${up(m.mblNumber)}`, ...(m.linkedHbls || []).map((x: string) => `h${up(x)}`), ...(m.containerNumbers || []).map((x: string) => `b${up(x)}`)],
    [`s${job.id}`, job.mblNo ? `m${up(job.mblNo)}` : '', ...[...hblMblNos].map(x => `m${x}`), ...jobHbls.map(x => `h${x}`), ...(job.containers || []).map((c: Rec) => `b${up(c.containerNumber)}`)]);
  const linked = mbls.filter(m =>
    (m.shipmentId && m.shipmentId === job.id) ||
    (job.mblNo && up(m.mblNumber) === up(job.mblNo)) ||
    (hblMblNos.size > 0 && hblMblNos.has(up(m.mblNumber))) ||
    (jobHbls.length > 0 && (m.linkedHbls || []).some((lh: string) => jobHbls.includes(up(lh))))
  );
  if (linked.length > 0) return linked;

  const jobContainers = new Set(
    (job.containers || []).map((c: Rec) => up(c.containerNumber)).filter(Boolean)
  );
  if (jobContainers.size === 0) return [];
  return (mbls || []).filter(m => {
    if (m.shipmentId && m.shipmentId !== job.id) return false; // belongs to another job
    if ((m.linkedHbls || []).length > 0) return false; // already tied to HBLs (so to other jobs)
    return (m.containerNumbers || []).some((cn: string) => jobContainers.has(up(cn)));
  });
}

/**
 * A5 / Fix 7 (A3): the shipping line of a job, with its SCAC, in ONE order:
 *   1. the line on the job's Master B/L, 2. the job's own shippingLine, 3. the sailing's carrier, 4. the booking-time carrier.
 * The SCAC comes from the same source as the name (or is mapped from the name), so the name and the code never disagree.
 */
export function resolveJobCarrier(job: Rec, mbls: Rec[] = [], hbls: Rec[] = [], sailings: Rec[] = []): { name: string; scac: string } {
  if (!job) return { name: '', scac: '' };
  const make = (name: string, ownScac?: unknown) => ({ name, scac: isScac(ownScac) ? up(ownScac) : scacForCarrierName(name) });

  const mine = findJobMbls(job, mbls, hbls);
  const withCarrier = mine.find(m => has(m.carrierName) || has(m.shippingLine) || has(m.carrierScac));
  if (withCarrier) {
    const explicit = String(withCarrier.carrierName || withCarrier.shippingLine || '').trim();
    if (explicit) return make(explicit, withCarrier.carrierScac);
    const mapped = SCAC_TO_CARRIER[up(withCarrier.carrierScac)];
    if (mapped) return { name: mapped, scac: up(withCarrier.carrierScac) };
  }
  if (has(job.shippingLine)) return make(String(job.shippingLine).trim());
  const sailing = findJobSailing(job, sailings);
  if (sailing && (has(sailing.carrierName) || has(sailing.shippingLine))) {
    return make(String(sailing.carrierName || sailing.shippingLine).trim(), sailing.carrierScac);
  }
  const bookingName = String(job.carrierName || SCAC_TO_CARRIER[up(job.carrierScac)] || '').trim();
  if (!bookingName) return { name: '', scac: '' };
  // the booking code is used only when it is a real SCAC that belongs to the same line as the name
  const own = isScac(job.carrierScac) && (!job.carrierName || SCAC_TO_CARRIER[up(job.carrierScac)] === bookingName || scacForCarrierName(bookingName) === up(job.carrierScac)) ? job.carrierScac : '';
  return make(bookingName, own);
}

export function jobCarrierName(job: Rec, mbls: Rec[] = [], hbls: Rec[] = [], sailings: Rec[] = []): string {
  return resolveJobCarrier(job, mbls, hbls, sailings).name;
}

export function jobCarrierScac(job: Rec, mbls: Rec[] = [], hbls: Rec[] = [], sailings: Rec[] = []): string {
  return resolveJobCarrier(job, mbls, hbls, sailings).scac;
}

/**
 * B12: the carrier named in a booking timeline event is read from the job / MBL now, not from the text frozen at
 * booking time — so a voyage later confirmed on Hapag-Lloyd no longer reads "Booking confirmed with Maersk".
 * Only the carrier phrase is corrected; the vessel / voyage and the rest of the line are kept. Display only (R-g).
 */
export function timelineEventText(ev: { title?: string; description?: string; category?: string }, resolvedCarrier?: string): string {
  const desc = String(ev?.description || '');
  const carrier = String(resolvedCarrier || '').trim();
  if (!carrier || (ev?.category || '').toLowerCase() !== 'booking') return desc;
  if (/confirmed with\s+.+?\s+on\s+/i.test(desc)) {
    return desc.replace(/confirmed with\s+.+?\s+on\s+/i, `confirmed with ${carrier} on `);
  }
  if (/confirmed with\s+.+$/i.test(desc)) {
    return desc.replace(/confirmed with\s+.+$/i, `confirmed with ${carrier}`);
  }
  return desc;
}
