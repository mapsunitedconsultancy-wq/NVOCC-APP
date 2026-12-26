/**
 * Fix 11 C3 / D4: the ONE rule for changing a job's status. Every writer (the job page stepper, "Mark sailed / arrived",
 * the Sailing Hub, the sailings effect, container stage sync, CHA LEO, trucking, the DO screen) asks this first.
 *
 *  - A status only moves forward (by rank, jobStatusRank.ts). Going back needs an explicit, audited "go back" with a
 *    reason, from the job page, by a role with `job.status.revert`.
 *  - Export, at the port gate-in (At port) or later: every box has a number and an accepted VGM (vgmAcceptedFor); from
 *    "Loaded" on, LEO is recorded too (with its date). From a person: the reasons are shown; a role with `job.status.override` may go on with a
 *    typed reason (audited). From the app itself (a sailing marked SAILED): the job is not moved and is flagged
 *    "Sailed without LEO/VGM".
 *  - Import: "DO issued" and "Delivered" are reached only from a Delivery Order record, never from the stepper.
 *  - cancelled / delayed are not steps: they can always be set.
 */
import { containerNeededMessage } from './containerRequired';
import { statusRank, STATUS_RANK } from './jobStatusRank';
import { vgmAcceptedFor } from './vgmChecks';

type Rec = Record<string, any>;

export const AUTO_SAILED_FLAG = 'Sailed without LEO/VGM';

const LABEL: Record<string, string> = {
  draft: 'Draft', booked: 'Booked', pickup_scheduled: 'Empty picked up', at_cfs: 'At CFS', customs_cleared: 'Customs LEO',
  at_port: 'At port', loaded: 'Loaded', on_vessel: 'On vessel', sailed: 'Sailed', transhipment: 'Transhipment',
  discharged: 'Arrived', destination_cfs: 'DO issued', delivered: 'Delivered', cancelled: 'Cancelled', delayed: 'Delayed',
};
export const jobStatusLabel = (s: unknown): string => LABEL[String(s || '')] || String(s || '').replace(/_/g, ' ');

export const isImportJob = (job: Rec | null | undefined): boolean =>
  String(job?.jobType || '').toLowerCase() === 'import' || String(job?.direction || '').toUpperCase() === 'IMPORT';

/** Export steps an import never uses. */
const EXPORT_ONLY = new Set(['pickup_scheduled', 'at_cfs', 'customs_cleared', 'at_port', 'loaded', 'on_vessel']);

/**
 * Why an export job may not reach this status yet ([] = it may). At the port gate-in (At port) every box needs its number
 * and an accepted VGM; from "Loaded" on, the LEO (with its date) too.
 */
export function exportGateProblems(job: Rec, vgms: Rec[] = [], target = 'loaded'): string[] {
  const needLeo = statusRank(target) >= STATUS_RANK.loaded;
  const boxes: Rec[] = Array.isArray(job?.containers) ? job.containers : [];
  const out: string[] = [];
  const blank = boxes.filter(c => !String(c?.containerNumber || '').trim()).length;
  if (boxes.length === 0) out.push('No container is on the job yet.');
  else if (blank > 0) out.push(containerNeededMessage('gate-in', blank));
  if (needLeo && !String(job?.leoDate || '').trim()) out.push('LEO (Let Export Order) is not recorded with its date.');
  const noVgm = boxes.filter(c => String(c?.containerNumber || '').trim() && !vgmAcceptedFor(job, c.containerNumber, vgms));
  if (noVgm.length > 0) out.push(`No accepted VGM for ${noVgm.map(c => c.containerNumber).join(', ')}.`);
  return out;
}

/** Why an export job may not reach "Loaded" or later yet ([] = it may). */
export const exportLoadGateProblems = (job: Rec, vgms: Rec[] = []): string[] => exportGateProblems(job, vgms, 'loaded');

export interface StatusMoveContext {
  vgms?: Rec[];
  /** the status the screens show now (effectiveJobStatus); the stored one when left out */
  currentStatus?: string;
  /** a person clicked (reasons can be shown, an override asked) or the app moved it by itself */
  source?: 'user' | 'auto';
  /** an explicit, audited "go back": permitted = the role has job.status.revert */
  revert?: { permitted: boolean; reason?: string };
  /** an audited override of the export gates: permitted = the role has job.status.override */
  override?: { permitted: boolean; reason?: string };
  /** import: the move comes from a Delivery Order record (issue / mark delivered) */
  fromDeliveryOrder?: boolean;
  /** import: every box of the job is EMPTY RETURNED (only then is an import delivered, E4) */
  allBoxesReturned?: boolean;
}

export interface StatusMoveResult {
  ok: boolean;
  /** the status to store (the current one when not ok) */
  status: string;
  changed: boolean;
  backward?: boolean;
  overridden?: boolean;
  /** why it was refused, or what an override went past */
  problems: string[];
  /** set when the app could not move the job by itself (shown in My tasks and the job header) */
  flag?: string;
  /** plain English, for a toast */
  message: string;
}

export function applyJobStatus(job: Rec, next: string, _reason: string, ctx: StatusMoveContext = {}): StatusMoveResult {
  const cur = String(ctx.currentStatus || job?.status || 'booked');
  const nxt = String(next || '').trim();
  const keep = (problems: string[], message: string, flag?: string): StatusMoveResult =>
    ({ ok: false, status: cur, changed: false, problems, message, ...(flag ? { flag } : {}) });
  if (!nxt || nxt === cur) return { ok: true, status: cur, changed: false, problems: [], message: '' };
  if (nxt === 'cancelled' || nxt === 'delayed') return { ok: true, status: nxt, changed: true, problems: [], message: '' };
  const rn = statusRank(nxt);
  if (rn < 0) return keep([`"${nxt}" is not a job status.`], `"${nxt}" is not a job status.`);
  const rc = statusRank(cur);
  if (rc >= 0 && rn < rc) {
    if (ctx.revert?.permitted && String(ctx.revert.reason || '').trim()) {
      return { ok: true, status: nxt, changed: true, backward: true, problems: [], message: '' };
    }
    const msg = ctx.revert && !ctx.revert.permitted
      ? 'Your role cannot move a job back. Ask a Super Admin or Operations.'
      : `The job is already "${jobStatusLabel(cur)}". A status only moves forward; to go back, use "Go back" with a reason.`;
    return keep([msg], msg);
  }
  if (isImportJob(job)) {
    if (nxt === 'destination_cfs' && !ctx.fromDeliveryOrder) {
      const msg = 'DO issued is set from the Delivery Order (issue it on the DO screen).';
      return keep([msg], msg);
    }
    if (nxt === 'delivered' && !ctx.allBoxesReturned) {
      const msg = 'An import is Delivered once every box is returned empty (until then it shows "Delivered – empty pending").';
      return keep([msg], msg);
    }
    if (EXPORT_ONLY.has(nxt)) {
      const msg = `"${jobStatusLabel(nxt)}" is an export step; an import goes Booked > Sailed > Arrived > DO issued > Delivered.`;
      return keep([msg], msg);
    }
    return { ok: true, status: nxt, changed: true, problems: [], message: '' };
  }
  if (rn >= STATUS_RANK.at_port) {
    const problems = exportGateProblems(job, ctx.vgms || [], nxt);
    if (problems.length > 0) {
      if (ctx.source === 'auto') {
        return keep(problems, `${job?.id || 'The job'} was not moved to ${jobStatusLabel(nxt)}: ${problems.join(' ')}`, rn >= STATUS_RANK.sailed ? AUTO_SAILED_FLAG : undefined);
      }
      if (ctx.override?.permitted && String(ctx.override.reason || '').trim()) {
        return { ok: true, status: nxt, changed: true, overridden: true, problems, message: '' };
      }
      return keep(problems, `Not moved to ${jobStatusLabel(nxt)}: ${problems.join(' ')}`);
    }
  }
  return { ok: true, status: nxt, changed: true, problems: [], message: '' };
}

/**
 * A status change the app makes by itself (a container stage, a sailing, a DO): the patch keeps its dates, and its
 * status only when applyJobStatus allows it. Returns the patch to save and the result (for a flag or an audit line).
 */
export function guardStatusPatch(job: Rec, patch: Rec, ctx: StatusMoveContext): { patch: Rec; result: StatusMoveResult | null } {
  if (!patch || patch.status === undefined) return { patch, result: null };
  const result = applyJobStatus(job, patch.status, 'automatic', { source: 'auto', ...ctx });
  if (result.ok) return { patch: { ...patch, status: result.status, ...(job?.statusFlag ? { statusFlag: undefined } : {}) }, result };
  const { status: _s, statusLabel: _l, ...rest } = patch;
  return { patch: result.flag ? { ...rest, statusFlag: result.flag } : rest, result };
}
