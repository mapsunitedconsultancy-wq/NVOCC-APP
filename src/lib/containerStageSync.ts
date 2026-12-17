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
  return null;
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

const IMPORT_STATUS: Partial<Record<string, string>> = { ARRIVED: 'at_port', DISCHARGED: 'discharged', 'AT CFS': 'at_cfs', DELIVERED: 'delivered', 'EMPTY RETURNED': 'delivered' };
const EXPORT_STATUS: Partial<Record<string, string>> = { 'EMPTY PICKED UP': 'pickup_scheduled', STUFFING: 'at_cfs', 'GATE-IN': 'at_port' };
const LABEL: Record<string, string> = { at_port: 'At Port', discharged: 'Discharged', at_cfs: 'At CFS', delivered: 'Delivered', pickup_scheduled: 'Pickup Scheduled' };

/**
 * `allBoxesReached`: every box on the job is at this stage or later. A multi-box job only moves when all its boxes have.
 * The job's own LEO gate stays in force: LEO/LOADED and IN TRANSIT never change the job status from here.
 */
export function jobPatchForStage(job: Rec, direction: 'Import' | 'Export', stage: string, isoDate: string, allBoxesReached: boolean): Rec {
  const patch: Rec = {};
  const st = String(stage).toUpperCase();
  const shown = formatDocDate(parseManifestDate(isoDate) || new Date());
  if (direction === 'Import') {
    if (st === 'ARRIVED' || st === 'DISCHARGED') { if (!job.actualArrival) patch.actualArrival = shown; }
    if (st === 'AT CFS' && !job.cfsGateInDate) patch.cfsGateInDate = isoDate;
    if (st === 'GATED OUT') patch.gateOutDate = isoDate;
  } else {
    if (st === 'EMPTY PICKED UP') patch.emptyPickupDate = isoDate;
    if (st === 'STUFFING' && !job.cfsGateInDate) patch.cfsGateInDate = isoDate;
  }
  const next = (direction === 'Import' ? IMPORT_STATUS : EXPORT_STATUS)[st];
  if (next && allBoxesReached && (STATUS_RANK[next] ?? 0) > (STATUS_RANK[String(job.status)] ?? 0) && job.status !== 'cancelled') {
    patch.status = next;
    patch.statusLabel = LABEL[next] || next;
  }
  return patch;
}
