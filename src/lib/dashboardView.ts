/**
 * Round 11c (Part C8 / E): the Command Center shows only what the company's own records say.
 *
 *  - Imports never show export cut-off countdowns (CY / VGM / SI / Doc cut-offs belong to export jobs).
 *  - "Vessel ETA tracker" lists import vessels arriving at the company's port; only when the company has no import
 *    job does it list upcoming export sailings, and the title says which list it is.
 *  - "Today's Priority" is built from real data (cut-offs within 48 hours, EGM due, invoices overdue) or says
 *    "Nothing urgent today".
 *  - "Last 24h" counts rows with a stored time inside the last 24 hours.
 *  - No fixed shipper scores, no fixed document counts, no fixed progress bars.
 */
import { jobTeu } from '../utils/equipmentMaster';
import { statusRank, STATUS_RANK } from './jobStatusRank';
import { visibleSailings } from './importWizard';
import { formatDocDate, parseManifestDate, toIsoDay, wholeDaysBetween } from './manifestDocs';
import { parseCutoffDateTime } from './time';
import { isInvoiceOverdue } from './invoiceOverdue';

type AnyJob = Record<string, any>;

export const isImportJob = (s: AnyJob) => s?.jobType === 'Import';
const isClosed = (s: AnyJob) => s?.status === 'cancelled' || s?.status === 'delivered' || Boolean(s?.deleted_at);

/** DD-MMM-YYYY for any date text the app stores; blank stays blank; unreadable text is shown as it is. */
export function formatDashDate(raw?: string | null): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const d = parseManifestDate(s);
  return d ? formatDocDate(d) : s;
}

// ─── Active sailings ─────────────────────────────────────────────────────────────────────────
/** Distinct vessel / voyage pairs among the active jobs: what is really sailing for this company. */
export function activeSailingCount(activeJobs: AnyJob[]): number {
  const keys = new Set<string>();
  for (const s of activeJobs || []) {
    if (isClosed(s)) continue;
    const vessel = String(s.vesselName || '').trim().toUpperCase();
    if (!vessel) continue;
    keys.add(`${vessel}|${String(s.voyageNumber || '').trim().toUpperCase()}`);
  }
  return keys.size;
}

// ─── Cut-offs ────────────────────────────────────────────────────────────────────────────────
/** Jobs that carry export cut-offs: never an import job. */
export function jobsWithCutoffs<T extends AnyJob>(shipments: T[]): T[] {
  return (shipments || []).filter(
    s => !isImportJob(s) && !isClosed(s) && s.status !== 'sailed' && s.status !== 'discharged'
  );
}

// ─── Vessel ETA tracker ──────────────────────────────────────────────────────────────────────
export interface TrackerRow {
  jobId: string;
  vessel: string;
  voyage: string;
  line: string;
  /** The port the date is for: the import job's discharge port, or the export job's loading port. */
  port: string;
  date: string;
  dateIso: string;
  status: string;
  teu: number;
}
export interface VesselTracker {
  mode: 'import' | 'export' | 'none';
  title: string;
  dateLabel: 'ETA' | 'ETD';
  rows: TrackerRow[];
}

// Fix 11 C5: the one TEU count
const teuOfJob = (s: AnyJob) => jobTeu(s as any);

/** A2/A5: optional readers so the tracker shows the MBL's line and the same status as every other screen. */
export interface TrackerReaders { carrierOf?: (job: AnyJob) => string; statusOf?: (job: AnyJob) => string }

export function buildVesselTracker(shipments: AnyJob[], today: Date, limit = 6, readers: TrackerReaders = {}): VesselTracker {
  const live = (shipments || []).filter(s => !isClosed(s));
  const rowOf = (s: AnyJob, dateRaw: string, port: string): TrackerRow | null => {
    const d = parseManifestDate(dateRaw);
    if (!d) return null;
    return {
      jobId: s.id,
      vessel: s.vesselName || '',
      voyage: s.voyageNumber || '',
      line: (readers.carrierOf ? readers.carrierOf(s) : s.carrierName) || '',
      port: port || '',
      date: formatDocDate(d),
      dateIso: toIsoDay(d),
      status: (readers.statusOf ? readers.statusOf(s) : '') || s.statusLabel || String(s.status || '').replace(/_/g, ' '),
      teu: teuOfJob(s),
    };
  };
  const sortByDate = (a: TrackerRow, b: TrackerRow) => a.dateIso.localeCompare(b.dateIso);

  const imports = live
    .filter(isImportJob)
    .map(s => rowOf(s, s.eta, s.podName || s.fpodName || ''))
    .filter((r): r is TrackerRow => Boolean(r))
    // Vessels that arrived long ago are history, not a tracker row
    .filter(r => wholeDaysBetween(parseManifestDate(r.dateIso)!, today) <= 7)
    .sort(sortByDate);
  if (imports.length > 0) {
    return { mode: 'import', title: 'Vessel ETA Tracker: import arrivals', dateLabel: 'ETA', rows: imports.slice(0, limit) };
  }

  const exports = live
    .filter(s => !isImportJob(s) && s.status !== 'sailed' && s.status !== 'discharged')
    .map(s => rowOf(s, s.etd, s.polName || ''))
    .filter((r): r is TrackerRow => Boolean(r))
    .filter(r => wholeDaysBetween(today, parseManifestDate(r.dateIso)!) >= 0)
    .sort(sortByDate);
  if (exports.length > 0) {
    return { mode: 'export', title: 'Vessel ETD Tracker: upcoming export sailings', dateLabel: 'ETD', rows: exports.slice(0, limit) };
  }
  return { mode: 'none', title: 'Vessel ETA Tracker', dateLabel: 'ETA', rows: [] };
}

// ─── Today's priority ────────────────────────────────────────────────────────────────────────
export interface PriorityItem {
  kind: 'cutoff' | 'egm' | 'invoice';
  text: string;
  jobId?: string;
  view: 'shipments' | 'invoicing' | 'egm_filing';
}

const CUTOFFS: Array<[string, string]> = [['CY Gate-In', 'cyCutoff'], ['VGM Cutoff', 'vgmCutoff'], ['SI Cutoff', 'siCutoff'], ['Doc Cutoff', 'docCutoff']];

export function buildTodaysPriority(input: { shipments: AnyJob[]; invoices: AnyJob[]; now: Date; today: Date; cutoffHours?: number; /** Fix 11 C1: the shown status of a job */ statusOf?: (job: AnyJob) => string }): PriorityItem[] {
  const hours = input.cutoffHours ?? 48;
  const out: PriorityItem[] = [];

  // 1. export cut-offs within 48 hours (nearest first; never for import jobs)
  const cutoffs: Array<{ ms: number; item: PriorityItem }> = [];
  for (const s of jobsWithCutoffs(input.shipments)) {
    for (const [label, key] of CUTOFFS) {
      const dt = parseCutoffDateTime(s[key]);
      if (!dt) continue;
      const diff = dt.getTime() - input.now.getTime();
      if (diff <= 0 || diff > hours * 3600_000) continue;
      const h = Math.floor(diff / 3600_000);
      const m = Math.floor((diff % 3600_000) / 60_000);
      cutoffs.push({ ms: diff, item: { kind: 'cutoff', jobId: s.id, view: 'shipments', text: `${s.id}: ${label} in ${h}h ${m}m` } });
    }
  }
  cutoffs.sort((a, b) => a.ms - b.ms).slice(0, 2).forEach(c => out.push(c.item));

  // 2. EGM due: an export job that has sailed and has no EGM number
  const egmDue = (input.shipments || []).filter(
    // Fix 11 C1 / D12: on the shown status (sailed or later); an EGM number (or the older egmNo) clears it
    s => !isImportJob(s) && !isClosed(s) && (statusRank(input.statusOf ? input.statusOf(s) : s.status) >= STATUS_RANK.sailed || Boolean(s.atd || s.actualDeparture)) && !s.egmNumber && !s.egmNo
  );
  if (egmDue.length > 0) {
    out.push({ kind: 'egm', jobId: egmDue[0].id, view: 'shipments', text: `${egmDue.length} sailed job${egmDue.length === 1 ? '' : 's'} without an EGM number (${egmDue[0].id}${egmDue.length > 1 ? ' and more' : ''})` });
  }

  // 3. invoices overdue
  const overdue = (input.invoices || []).filter(i => isInvoiceOverdue(i as any, input.today));
  if (overdue.length > 0) {
    out.push({ kind: 'invoice', view: 'invoicing', text: `${overdue.length} invoice${overdue.length === 1 ? '' : 's'} overdue` });
  }
  return out;
}

// ─── Last 24 hours ───────────────────────────────────────────────────────────────────────────
/**
 * The audit log keeps the time as text such as "15 Dec 2026 10:30 AM IST" or "15-Dec-2026 10:30". A row whose time
 * cannot be read is NOT counted (it is never assumed to be recent).
 */
export function parseAuditTimestamp(raw?: string | null): Date | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const iso = Date.parse(s);
  if (/^\d{4}-\d{2}-\d{2}T/.test(s) && !Number.isNaN(iso)) return new Date(iso);
  const m = /(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s,]*(\d{4})(?:[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?/i.exec(s);
  if (!m) return null;
  const d = parseManifestDate(`${m[1]}-${m[2]}-${m[3]}`);
  if (!d) return null;
  let h = m[4] ? Number(m[4]) : 0;
  const min = m[5] ? Number(m[5]) : 0;
  if (m[7]) {
    const pm = m[7].toLowerCase() === 'pm';
    if (pm && h < 12) h += 12;
    if (!pm && h === 12) h = 0;
  }
  // The app writes these times in IST (UTC+05:30)
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), h, min, m[6] ? Number(m[6]) : 0) - (5 * 60 + 30) * 60_000);
}

export interface Last24h {
  actions: number;
  /** null until at least one job has passed a cut-off with a recorded gate-in */
  cutoffsMetPercent: number | null;
  invoicedINR: number;
  invoicesRaised: number;
  newBookings: number;
}

export function buildLast24h(input: { auditLogs: AnyJob[]; invoices: AnyJob[]; shipments: AnyJob[]; now: Date; cutoffsMetPercent: number | null }): Last24h {
  const since = input.now.getTime() - 24 * 3600_000;
  const inWindow = (d: Date | null) => !!d && !isNaN(d.getTime()) && d.getTime() >= since && d.getTime() <= input.now.getTime() + 60_000;
  const actions = (input.auditLogs || []).filter(l => inWindow(parseAuditTimestamp(l.timestamp))).length;
  // Round 11c fix 2 (Part 1.12): a record counts when ANY of its stored times is within the last 24 hours, and when none
  // of them parses, when its date (DD-MM-YYYY or similar) is today (IST). The earlier version only read the first stamp
  // and missed bookings whose `createdAt` was not a plain ISO timestamp, so "None yet" showed while 10 bookings were made.
  const today = new Date(input.now.getFullYear(), input.now.getMonth(), input.now.getDate());
  const recent = (stamp: unknown, dateOnly: unknown): boolean => {
    const s = String(stamp ?? '').trim();
    if (s) {
      const direct = new Date(s);
      if (!isNaN(direct.getTime()) && inWindow(direct)) return true;
      const audit = parseAuditTimestamp(s);
      if (audit && inWindow(audit)) return true;
      const parsed = parseManifestDate(s);
      if (parsed && inWindow(parsed)) return true;
    }
    const d = parseManifestDate(String(dateOnly ?? ''));
    return !!d && wholeDaysBetween(d, today) === 0;
  };
  const raised = (input.invoices || []).filter(
    i => i.status !== 'Cancelled' && i.status !== 'Draft' && i.invoiceType !== 'Proforma' && recent(i.createdAt || i.created_at, i.invoiceDate)
  );
  const invoicedINR = raised.reduce((sum, i) => sum + (Number(i.grandTotal) || 0), 0);
  const newBookings = (input.shipments || []).filter(s => !s.deleted_at && recent(s.createdAt || s.created_at, s.createdDate)).length;
  return { actions, cutoffsMetPercent: input.cutoffsMetPercent, invoicedINR, invoicesRaised: raised.length, newBookings };
}

// ─── Documents on a job card (real) ──────────────────────────────────────────────────────────
/** Five real checks: HBL, MBL, container details, cargo details, invoice. Nothing is derived from the job's id. */
export function docCompleteness(
  job: AnyJob,
  ctx: { hbls: AnyJob[]; invoices: AnyJob[] }
): { count: number; total: number; pct: number; missing: string[] } {
  const hasHbl = Boolean(job.hblNo) || (ctx.hbls || []).some(h => h.shipmentId === job.id && !h.deleted_at && !h.deletedAt);
  const hasMbl = Boolean(job.mblNo);
  const hasBoxes = (job.containers || []).length > 0 && (job.containers || []).every((c: AnyJob) => Boolean(String(c.containerNumber || '').trim()));
  const hasCargo = Boolean(String(job.cargoDescription || '').trim()) && Boolean(String(job.hsCode || '').trim());
  const hasInvoice = (ctx.invoices || []).some(i => i.shipmentId === job.id && !i.deleted_at && !i.deletedAt && i.status !== 'Cancelled' && i.status !== 'Draft');
  // Fix 14 N6: the names of what is missing, for the Today page
  const missing = ([['HBL', hasHbl], ['MBL', hasMbl], ['container numbers', hasBoxes], ['cargo details', hasCargo], ['invoice', hasInvoice]] as const).filter(x => !x[1]).map(x => x[0] as string);
  const count = 5 - missing.length;
  return { count, total: 5, pct: Math.round((count / 5) * 100), missing };
}

// ─── Lanes ───────────────────────────────────────────────────────────────────────────────────
/** A lane that loads and discharges at the same port is a data slip, never a trade lane. */
export function isRealLane(l: { polCode?: string; podCode?: string; polName?: string; podName?: string }): boolean {
  const a = String(l.polCode || '').trim().toUpperCase();
  const b = String(l.podCode || '').trim().toUpperCase();
  if (a && b) return a !== b;
  const an = String(l.polName || '').replace(/\s*\(.*?\)\s*/g, '').trim().toLowerCase();
  const bn = String(l.podName || '').replace(/\s*\(.*?\)\s*/g, '').trim().toLowerCase();
  if (!an || !bn) return false;
  return an !== bn;
}

/** "20-Jan-2027 14:00" for a cut-off text; the time is taken from the text exactly as the job stores it. */
export function formatDashDateTime(raw?: string | null): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const date = formatDashDate(s);
  const t = /(\d{1,2}):(\d{2})/.exec(s);
  return t ? `${date} ${t[1].padStart(2, '0')}:${t[2]}` : date;
}

/**
 * Fix 9 E8: the Dashboard's "active sailings" counted like the Sailing Hub: saved sailings that the hub shows
 * (no same-port legs, not deleted) and that have not sailed or closed.
 */
export function hubActiveSailingCount(sailings: Array<{ status?: string; deleted_at?: string | null; polCode?: string; podCode?: string; polName?: string; podName?: string }>): number {
  return visibleSailings((sailings || []).filter(s => s && !s.deleted_at) as any[]).filter((s: any) => s.status !== 'SAILED' && s.status !== 'CLOSED').length;
}
