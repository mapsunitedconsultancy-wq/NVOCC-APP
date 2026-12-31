/**
 * Fix 15b F1: "ETD passed. Mark sailed?" / "ETA passed. Mark arrived?" for jobs and whole vessels. Pure.
 *
 * Nothing changes by itself: these only list what to ASK. A person taps, and the existing status rule
 * (updateShipment -> applyJobStatus, with its LEO / VGM gates and audit) does the move. Never backwards.
 *  - "may be marked" is myTasks.canMarkSailed / canMarkArrived, on the status the screens show
 *  - the jobs of a vessel: the one sailing rule (sailingKey.findJobSailing), plus the jobs its HBLs name
 *  - jobs that would stop at the gates (no LEO, no accepted VGM, no box number): jobStatusMove.exportGateProblems
 * "Not yet" hides a prompt until the next day (a choice of this person on this device).
 */
import type { Sailing, Shipment } from '../types';
import { getSystemDateISO } from '../utils/systemClock';
import { canMarkArrived, canMarkSailed } from './myTasks';
import { exportGateProblems, isImportJob } from './jobStatusMove';
import { findJobSailing } from './sailingKey';

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();
const live = (r: Rec | null | undefined) => Boolean(r) && !r!.deletedAt && !r!.deleted_at && !r!.deleted;

export type PromptKind = 'sailed' | 'arrived';
export interface JobPrompt { jobId: string; kind: PromptKind; date: string }
export interface VesselPrompt {
  sailingId: string;
  vesselName: string;
  voyageNo: string;
  kind: PromptKind;
  /** the ETD / ATD (sailed) or ETA (arrived) that has passed */
  date: string;
  jobIds: string[];
  /** export jobs that would stop at the gates (no LEO / VGM / box number): shown in the prompt, never moved silently */
  notReadyJobIds: string[];
  /** "MSC ANNA 451W sailed? 6 jobs" */
  text: string;
}
export interface StatusPromptState {
  shipments: Rec[];
  sailings: Rec[];
  vgms?: Rec[];
  /** the status the screens show (trackingOf(job).status); the stored one when left out */
  statusOf?: (job: Rec) => string;
  /** "Not yet" answers: id -> the day (ISO) they were given */
  notYet?: Record<string, string>;
}

/** The device key the "Not yet" answers are kept under (a UI preference, listed in DEVICE_ONLY_KEYS). */
export const NOT_YET_KEY = 'maps_fix15b_not_yet';
export const notYetId = (kind: 'job' | 'vessel', id: string): string => `${kind}:${id}`;
export const isNotYet = (map: Record<string, string> | null | undefined, id: string, todayIso: string): boolean => Boolean(map) && map![id] === todayIso;
/** Adds today's "Not yet" and drops the answers of earlier days. */
export function withNotYet(map: Record<string, string> | null | undefined, id: string, todayIso: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(map || {})) if (v === todayIso) out[k] = v;
  out[id] = todayIso;
  return out;
}

const shownOf = (st: StatusPromptState, j: Rec) => s(st.statusOf ? st.statusOf(j) : j.status) || s(j.status);

/** What to ask now: one prompt per job, and one per vessel (its jobs grouped by the sailing rule). */
export function statusPrompts(st: StatusPromptState, now: Date): { jobs: JobPrompt[]; vessels: VesselPrompt[] } {
  const today = getSystemDateISO(now);
  const jobs: JobPrompt[] = [];
  const byVessel = new Map<string, { sailing: Rec; kind: PromptKind; jobs: Rec[] }>();
  for (const j of st.shipments || []) {
    if (!live(j) || s(j.status) === 'cancelled') continue;
    const shown = { ...j, status: shownOf(st, j) } as Shipment;
    const kind: PromptKind | null = canMarkSailed(shown, now) ? 'sailed' : canMarkArrived(shown, now) ? 'arrived' : null;
    if (!kind) continue;
    if (!isNotYet(st.notYet, notYetId('job', s(j.id)), today)) jobs.push({ jobId: s(j.id), kind, date: kind === 'sailed' ? s(j.atd || j.etd) : s(j.eta) });
    const sl = findJobSailing(j, st.sailings || []);
    if (!sl) continue;
    const key = `${s(sl.id)}|${kind}`;
    const g = byVessel.get(key); if (g) g.jobs.push(j); else byVessel.set(key, { sailing: sl, kind, jobs: [j] });
  }
  const vessels: VesselPrompt[] = [];
  for (const { sailing, kind, jobs: list } of byVessel.values()) {
    if (isNotYet(st.notYet, notYetId('vessel', s(sailing.id)), today)) continue;
    const notReady = kind === 'sailed' ? list.filter(j => !isImportJob(j) && exportGateProblems(j, st.vgms || [], 'sailed').length > 0).map(j => s(j.id)) : [];
    const n = list.length;
    vessels.push({
      sailingId: s(sailing.id), vesselName: s(sailing.vesselName), voyageNo: s(sailing.voyageNo), kind,
      date: kind === 'sailed' ? s(sailing.atd || sailing.etd || list[0].etd) : s(sailing.eta || list[0].eta),
      jobIds: list.map(j => s(j.id)), notReadyJobIds: notReady,
      text: `${[s(sailing.vesselName), s(sailing.voyageNo)].filter(Boolean).join(' ')} ${kind}? ${n} job${n === 1 ? '' : 's'}`,
    });
  }
  return { jobs, vessels };
}

/** The live jobs of a vessel: the one sailing rule, plus the jobs its HBLs name (extraJobIds). Cancelled ones left out. */
export function vesselJobs(sailing: Sailing | Rec, st: { shipments: Rec[]; sailings: Rec[] }, extraJobIds: string[] = []): Rec[] {
  const extra = new Set(extraJobIds.map(s));
  return (st.shipments || []).filter(j => live(j) && s(j.status) !== 'cancelled' && (extra.has(s(j.id)) || s(findJobSailing(j, st.sailings || [])?.id) === s(sailing.id)));
}

/** The fields a status change touches, kept so Undo can put back exactly what was there. */
export interface StatusSnapshot { status: string; statusLabel: string; atd?: string; statusFlag?: string; actualArrival?: string; events: Rec[] }
export function statusSnapshot(job: Rec): StatusSnapshot {
  return { status: job.status, statusLabel: job.statusLabel, atd: job.atd, statusFlag: job.statusFlag, actualArrival: job.actualArrival, events: Array.isArray(job.events) ? [...job.events] : [] };
}

/**
 * Undo of a status change made seconds ago: the exact old values for the jobs still at the status that was set.
 * A job somebody (or something) changed since is left alone and named.
 */
export function undoPatches(before: Array<{ id: string; before: StatusSnapshot }>, current: Rec[], setStatus: string): { restore: Array<{ id: string; patch: StatusSnapshot }>; skipped: string[] } {
  const byId = new Map((current || []).map(j => [s(j.id), j]));
  const restore: Array<{ id: string; patch: StatusSnapshot }> = [];
  const skipped: string[] = [];
  for (const b of before || []) {
    const cur = byId.get(s(b.id));
    if (cur && s(cur.status) === setStatus) restore.push({ id: s(b.id), patch: b.before }); else skipped.push(s(b.id));
  }
  return { restore, skipped };
}
