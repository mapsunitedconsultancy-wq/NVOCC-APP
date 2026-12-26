/**
 * Round 11c fix 5 (C1 / C2): what a container stage change does.
 *
 *  - STAGES_IMPORT / STAGES_EXPORT list every stage a box can be in, in lifecycle order (the Kanban has one column per stage).
 *  - stageTimestamp() turns the date the person picked into the stored stage time.
 *  - jobPatchForStage() works out what the JOB records for that stage: the real event date (arrival, gate-out, empty pick-up,
 *    CFS gate-in) and, only when it moves the job forward, the status. The date feeds the D&D clock and the tracking milestones.
 */
import type { LifecycleStage } from '../data/container-control/types';
import { effectiveJobStatus, STATUS_RANK } from './trackingMilestones';
import { parseManifestDate, formatDocDate } from './manifestDocs';
import { eirEventDate } from './ddTariffs';
import { readImportStoredStatus } from './importJobStatus';

type Rec = Record<string, any>;

export const STAGES_IMPORT: LifecycleStage[] = ['CONFIRMED', 'ARRIVED', 'DISCHARGED', 'AT CFS', 'DO RECEIVED', 'GATED OUT', 'DELIVERED', 'EMPTY IN TRANSIT', 'EMPTY RETURNED', 'BILLED'];
export const STAGES_EXPORT: LifecycleStage[] = ['BOOKING', 'EMPTY PICKED UP', 'STUFFING', 'GATE-IN', 'LEO/LOADED', 'IN TRANSIT', 'BILLED'];

/** Every stage a box can be in, once, in lifecycle order (import CONFIRMED sits before IN TRANSIT). */
export const ALL_STAGES_IN_ORDER: LifecycleStage[] = [
  'BOOKING',
  'EMPTY PICKED UP',
  'STUFFING',
  'GATE-IN',
  'LEO/LOADED',
  'CONFIRMED',
  'IN TRANSIT',
  'ARRIVED',
  'DISCHARGED',
  'AT CFS',
  'DO RECEIVED',
  'GATED OUT',
  'DELIVERED',
  'EMPTY IN TRANSIT',
  'EMPTY RETURNED',
  'BILLED',
];

/**
 * Fix 11 D6: the box stage a completed trucking trip means, by trip type and direction (null = the trip moves no stage).
 * The stage then goes through updateContainerStage (with its gates) and only ever forward.
 */
export function tripCompletionStage(tripType: string, direction: 'Import' | 'Export'): LifecycleStage | null {
  const t = String(tripType || '').trim().toLowerCase();
  if (direction === 'Export') {
    if (t === 'empty pickup') return 'EMPTY PICKED UP';
    if (t === 'factory to cfs') return 'STUFFING';
    if (t === 'cfs to port') return 'GATE-IN';
    return null;
  }
  if (t === 'port to factory') return 'GATED OUT';
  if (t === 'empty return') return 'EMPTY RETURNED';
  return null;
}

export function stageIndex(direction: 'Import' | 'Export', stage: string): number {
  const list = direction === 'Import' ? STAGES_IMPORT : STAGES_EXPORT;
  return list.findIndex(s => s === String(stage).toUpperCase());
}

/** Item 9: "Advance to" only offers stages strictly after the container's current stage. */
export function advanceStageOptions(direction: 'Import' | 'Export', currentStage: string): LifecycleStage[] {
  const list = direction === 'Import' ? STAGES_IMPORT : STAGES_EXPORT;
  const idx = stageIndex(direction, currentStage);
  return idx >= 0 ? list.slice(idx + 1) : [...list];
}

/**
 * Item 2: what stage an EIR advances a box to, or null when already at/past it (never moves backwards or duplicates):
 *  - Import EIR Out -> GATED OUT
 *  - Export EIR Out -> EMPTY PICKED UP
 *  - Import EIR In after gate-out -> EMPTY RETURNED
 *  - Export EIR In (port gate-in) -> GATE-IN (Fix 11 D2)
 */
export function eirNextStage(
  direction: 'Import' | 'Export',
  currentStage: string,
  eirDirection: 'IN' | 'OUT'
): LifecycleStage | null {
  const curIdx = stageIndex(direction, currentStage);
  if (direction === 'Import') {
    if (eirDirection === 'OUT') {
      const targetIdx = stageIndex('Import', 'GATED OUT');
      return curIdx < targetIdx ? 'GATED OUT' : null;
    }
    const gatedOutIdx = stageIndex('Import', 'GATED OUT');
    const returnedIdx = stageIndex('Import', 'EMPTY RETURNED');
    return curIdx >= gatedOutIdx && curIdx < returnedIdx ? 'EMPTY RETURNED' : null;
  }
  if (eirDirection === 'OUT') {
    const targetIdx = stageIndex('Export', 'EMPTY PICKED UP');
    return curIdx < targetIdx ? 'EMPTY PICKED UP' : null;
  }
  // Fix 11 D2: an export EIR In is the port gate-in (the box reaches GATE-IN, through the VGM gate)
  const gateInIdx = stageIndex('Export', 'GATE-IN');
  return curIdx < gateInIdx ? 'GATE-IN' : null;
}

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const parseDayOf = (raw: unknown): Date | null => {
  const t = String(raw ?? '').trim();
  if (!t) return null;
  const d = parseManifestDate(t);
  return d ? dayStart(d) : null;
};

export interface DerivedBoxStage {
  stage: LifecycleStage;
  /** true when the stage shown is further along than the stage saved on the box */
  changed: boolean;
  /** the real event date behind the derived stage */
  date: Date | null;
  /** short wording for where the stage comes from ("Shown from EIR E1 (out)") */
  note: string;
}

/**
 * Fix 7 (A2 / C3): the stage a box should SHOW. It is the saved stage, moved FORWARD (never backwards) when real records say the
 * box has gone further:
 *   - an EIR Out dated on/after the last stage date: import = GATED OUT, export = EMPTY PICKED UP;
 *   - an EIR In dated on/after the gate-out of an import box = EMPTY RETURNED;
 *   - a job date (single-box jobs only, because the job's dates are job-wide): actualArrival = ARRIVED, dischargeDate =
 *     DISCHARGED, gateOutDate = GATED OUT, emptyReturnDate = EMPTY RETURNED (import), emptyPickupDate = EMPTY PICKED UP (export).
 * Display only: the saved record is never rewritten (R-g).
 */
export function deriveBoxStage(box: Rec, job: Rec | undefined, today: Date): DerivedBoxStage {
  const direction: 'Import' | 'Export' = String(box?.direction || job?.jobType || '').toUpperCase() === 'IMPORT' ? 'Import' : 'Export';
  const current = String(box?.currentStage || '').toUpperCase() as LifecycleStage;
  const keep: DerivedBoxStage = { stage: (box?.currentStage || current) as LifecycleStage, changed: false, date: null, note: '' };
  const curIdx = stageIndex(direction, current);
  if (curIdx < 0) return keep; // a stage this direction does not list: leave it alone

  const notFuture = (d: Date | null) => (d && d.getTime() <= dayStart(today).getTime() ? d : null);
  let lastStage: Date | null = null;
  for (const h of box?.stageHistory || []) {
    const d = parseDayOf(h?.timestamp);
    if (d && (!lastStage || d.getTime() > lastStage.getTime())) lastStage = d;
  }
  const jobFirst = Boolean(job) && (job!.containers || []).length <= 1;
  const eirNo = (dir: 'IN' | 'OUT') => {
    const e = [...(box?.eirLog || [])].reverse().find((x: Rec) => String(x?.direction || '').toUpperCase() === dir);
    return e?.eirNumber ? ` ${e.eirNumber}` : '';
  };

  type Cand = { stage: LifecycleStage; date: Date; note: string };
  const cands: Cand[] = [];
  const push = (stage: LifecycleStage, date: Date | null, note: string) => { if (date) cands.push({ stage, date, note }); };

  if (direction === 'Import') {
    const jobGateOut = jobFirst ? notFuture(parseDayOf(job!.gateOutDate)) : null;
    const eirOut = notFuture(eirEventDate(box, 'OUT', lastStage));
    if (jobFirst) {
      push('ARRIVED', notFuture(parseDayOf(job!.actualArrival)), "Shown from the job's arrival date");
      push('DISCHARGED', notFuture(parseDayOf(job!.dischargeDate)), "Shown from the job's discharge date");
    }
    push('GATED OUT', jobGateOut, "Shown from the job's gate-out date");
    push('GATED OUT', eirOut, `Shown from EIR Out${eirNo('OUT')}`);
    const gateOutDay = jobGateOut || eirOut || (stageIndex('Import', 'GATED OUT') <= curIdx ? parseDayOf((box?.stageHistory || []).find((h: Rec) => String(h?.stage).toUpperCase() === 'GATED OUT')?.timestamp) || lastStage : null);
    if (gateOutDay) {
      push('EMPTY RETURNED', jobFirst ? notFuture(parseDayOf(job!.emptyReturnDate)) : null, "Shown from the job's empty-return date");
      push('EMPTY RETURNED', notFuture(eirEventDate(box, 'IN', gateOutDay)), `Shown from EIR In${eirNo('IN')}`);
    }
  } else {
    if (jobFirst) push('EMPTY PICKED UP', notFuture(parseDayOf(job!.emptyPickupDate)), "Shown from the job's empty pick-up date");
    push('EMPTY PICKED UP', notFuture(eirEventDate(box, 'OUT', lastStage)), `Shown from EIR Out${eirNo('OUT')}`);
  }

  let best: Cand | null = null;
  let bestIdx = curIdx;
  for (const c of cands) {
    const idx = stageIndex(direction, c.stage);
    if (idx > bestIdx || (best && idx === bestIdx && c.date.getTime() > best.date.getTime())) { best = c; bestIdx = idx; }
  }
  return best ? { stage: best.stage, changed: true, date: best.date, note: best.note } : keep;
}

/** Item 9: format stored stage/EIR timestamps as "DD-MMM-YYYY HH:mm" (e.g. "16-Dec-2026 00:00"). */
export function formatStageTimestampDisplay(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '—';
  const d = parseManifestDate(s);
  if (!d) return s;
  const tm = /(\d{1,2}):(\d{2})/.exec(s);
  const hhmm = tm ? `${String(tm[1]).padStart(2, '0')}:${tm[2]}` : '00:00';
  return `${formatDocDate(d)} ${hhmm}`;
}

const IMPORT_STAGE_TO_JOB_RANK: Partial<Record<string, number>> = {
  CONFIRMED: 1, ARRIVED: 5, DISCHARGED: 10, 'AT CFS': 11, 'DO RECEIVED': 11,
  'GATED OUT': 11, DELIVERED: 12, 'EMPTY IN TRANSIT': 12, 'EMPTY RETURNED': 12, BILLED: 12,
};
const EXPORT_STAGE_TO_JOB_RANK: Partial<Record<string, number>> = {
  BOOKING: 1, 'EMPTY PICKED UP': 2, STUFFING: 3, 'GATE-IN': 5, 'LEO/LOADED': 6, 'IN TRANSIT': 8, BILLED: 12,
};

/** Item 6: when a job's own status is further ahead than this container's stage, return its label ("Customs LEO", "At CFS", ...). */
export function jobStatusAheadLabel(
  job: Rec | undefined,
  currentStage: string,
  ctx?: { vgms?: Rec[]; containers?: Rec[]; hbls?: Rec[]; sailings?: Rec[]; deliveryOrders?: Rec[] }
): string | null {
  if (!job || job.status === 'cancelled') return null;
  const eff = effectiveJobStatus(job, ctx);
  const jobRank = STATUS_RANK[eff.status] ?? 1;
  const isImport = String(job.jobType || '').toUpperCase() === 'IMPORT';
  const st = String(currentStage || '').toUpperCase();
  const stageRank = (isImport ? IMPORT_STAGE_TO_JOB_RANK[st] : EXPORT_STAGE_TO_JOB_RANK[st]) ?? 1;
  return jobRank > stageRank ? eff.statusLabel : null;
}

/** "2026-12-16 14:05" for today (time of the save), "2026-12-10 00:00" for an earlier date the person picked. */
export function stageTimestamp(pickedDate: string | undefined, now: Date): { ok: true; value: string; iso: string } | { ok: false; error: string } {
  const pad = (n: number) => String(n).padStart(2, '0');
  const todayIso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  if (!pickedDate || !pickedDate.trim()) return { ok: true, iso: todayIso, value: `${todayIso} ${pad(now.getHours())}:${pad(now.getMinutes())}` };
  const d = parseManifestDate(pickedDate);
  if (!d) return { ok: false, error: 'Enter a valid stage date.' };
  const iso = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (iso > todayIso) return { ok: false, error: 'The stage date cannot be in the future.' };
  return { ok: true, iso, value: `${iso} ${iso === todayIso ? `${pad(now.getHours())}:${pad(now.getMinutes())}` : '00:00'}` };
}

// Fix 11 C2: ARRIVED / DISCHARGED -> discharged (Arrived). AT CFS, DO RECEIVED and GATED OUT never change the job status
// (DO issued comes from the DO record). The job is delivered only when EVERY box is EMPTY RETURNED (E4); DELIVERED (to
// the factory) comes before the empty return, so it does not close the job.
const IMPORT_STATUS: Partial<Record<string, string>> = { ARRIVED: 'discharged', DISCHARGED: 'discharged', 'EMPTY RETURNED': 'delivered' };
// Fix 11 D2: the port gate-in (GATE-IN) moves an export to At Port; LEO/LOADED and IN TRANSIT never move it from here
const EXPORT_STATUS: Partial<Record<string, string>> = { 'EMPTY PICKED UP': 'pickup_scheduled', STUFFING: 'at_cfs', 'GATE-IN': 'at_port' };
const LABEL: Record<string, string> = { at_port: 'At Port', discharged: 'Arrived', at_cfs: 'At CFS', delivered: 'Delivered', pickup_scheduled: 'Empty picked up' };

/**
 * `allBoxesReached`: every box on the job is at this stage or later. A multi-box job only moves when all its boxes have.
 * The job's own LEO gate stays in force: LEO/LOADED and IN TRANSIT never change the job status from here.
 */
export function jobPatchForStage(job: Rec, direction: 'Import' | 'Export', stage: string, isoDate: string, allBoxesReached: boolean): Rec {
  const patch: Rec = {};
  const st = String(stage).toUpperCase();
    // Fix 7 (C2): each job date is written ONCE (the first box to reach the event). A date already on the job is never overwritten.
  if (direction === 'Import') {
    // Fix 11 C6: dates are stored ISO; the discharge date is its own fact (only from a DISCHARGED stage)
    if (st === 'ARRIVED' || st === 'DISCHARGED') { if (!job.actualArrival) patch.actualArrival = isoDate; }
    if (st === 'DISCHARGED' && !job.dischargeDate) patch.dischargeDate = isoDate;
    if (st === 'AT CFS' && !job.cfsGateInDate) patch.cfsGateInDate = isoDate;
    if (st === 'GATED OUT' && !job.gateOutDate) patch.gateOutDate = isoDate;
    if (st === 'EMPTY RETURNED' && !job.emptyReturnDate) patch.emptyReturnDate = isoDate;
  } else {
    if (st === 'EMPTY PICKED UP' && !job.emptyPickupDate) patch.emptyPickupDate = isoDate;
    if (st === 'STUFFING' && !job.cfsGateInDate) patch.cfsGateInDate = isoDate;
    if (st === 'GATE-IN' && !job.portGateInDate) patch.portGateInDate = isoDate; // Fix 11 D2: the port gate-in date
  }
  const next = (direction === 'Import' ? IMPORT_STATUS : EXPORT_STATUS)[st];
  // Fix 11 C2 / C3: forward only, against the status read in the new meaning (an old import at_port is "Arrived")
  const storedNow = direction === 'Import' ? readImportStoredStatus(job) : String(job.status);
  if (next && allBoxesReached && (STATUS_RANK[next] ?? 0) > (STATUS_RANK[storedNow] ?? 0) && job.status !== 'cancelled') {
    patch.status = next;
    patch.statusLabel = LABEL[next] || next;
  }
  return patch;
}
