/**
 * Fix 11 D2 / D14 / E5: the ONE rule for what a container may do next. Container Control's "advance stage", the EIR
 * form and trucking completion all ask this before a box moves, so no path skips a check.
 *  - Export, GATE-IN or LEO/LOADED: an accepted VGM for this job and this box (C7).
 *  - Export, GATE-IN, hazardous job: the job's DG declaration is Carrier Approved (or Loaded).
 *  - Import, GATED OUT or later: a live Issued / Delivered DO of this job that lists the box.
 *  - Any direction: skipping stages needs a reason.
 * Each problem can be overridden with a typed reason (audited); the DO check only by a role with do.waiveGate.
 */
import { vgmAcceptedFor } from './vgmChecks';
import { deliveryOrdersForJob } from './importJobStatus';
import { stageIndex } from './containerStageSync';
import type { LifecycleStage } from '../data/container-control/types';

type Rec = Record<string, any>;

export type BoxGateKind = 'vgm' | 'dg' | 'do' | 'skip';

export interface BoxGateProblem {
  kind: BoxGateKind;
  message: string;
}

export interface BoxGateResult {
  problems: BoxGateProblem[];
  /** the permission an override needs (null = a typed reason is enough) */
  overrideAction: 'do.waiveGate' | null;
}

export interface BoxGateContext {
  job?: Rec | null;
  vgms?: Rec[];
  deliveryOrders?: Rec[];
  dgShipments?: Rec[];
  /** the stage the screen shows now (when it differs from the saved one) */
  shownStage?: string;
}

const up = (v: unknown) => String(v ?? '').replace(/\s+/g, '').toUpperCase();

/** A live DO of this job that is issued (or already delivered) and lists this box. */
export function issuedDoForBox(job: Rec | null | undefined, containerNumber: string, deliveryOrders: Rec[] = []): Rec | undefined {
  if (!job) return undefined;
  const box = up(containerNumber);
  return deliveryOrdersForJob(job, deliveryOrders).find(d =>
    !d.deletedAt && (d.status === 'Issued' || d.status === 'Delivered') &&
    (Array.isArray(d.containers) && d.containers.length > 0 ? d.containers.some((c: Rec) => up(c?.containerNumber) === box) : false),
  );
}

/** The DG declaration of a hazardous job is approved by the line (or the box is already loaded). */
export function dgApprovedForJob(job: Rec | null | undefined, dgShipments: Rec[] = [], containerNumber?: string): boolean {
  if (!job) return false;
  const mine = dgShipments.filter(d => !d.deletedAt && String(d.shipmentId || '') === String(job.id));
  const box = up(containerNumber);
  const forBox = box ? mine.filter(d => !d.containerNumber || up(d.containerNumber) === box) : mine;
  return forBox.some(d => d.status === 'Carrier Approved' || d.status === 'Loaded');
}

export function boxStageGate(box: Rec, newStage: LifecycleStage | string, ctx: BoxGateContext = {}): BoxGateResult {
  const problems: BoxGateProblem[] = [];
  const dir: 'Import' | 'Export' = box?.direction === 'Import' ? 'Import' : 'Export';
  const no = String(box?.containerNumber || '').trim();
  const job = ctx.job || null;
  const from = ctx.shownStage && stageIndex(dir, ctx.shownStage) > stageIndex(dir, box?.currentStage) ? ctx.shownStage : box?.currentStage;
  const fromIdx = stageIndex(dir, from);
  const toIdx = stageIndex(dir, newStage);
  if (fromIdx >= 0 && toIdx > fromIdx + 1) {
    problems.push({ kind: 'skip', message: `This skips ${toIdx - fromIdx - 1} stage${toIdx - fromIdx - 1 === 1 ? '' : 's'} (from ${from} to ${newStage}). Enter a reason.` });
  }
  if (dir === 'Export' && (newStage === 'GATE-IN' || newStage === 'LEO/LOADED')) {
    const accepted = box?.shipmentId ? vgmAcceptedFor(box.shipmentId, no, ctx.vgms || []) : undefined;
    if (!accepted) problems.push({ kind: 'vgm', message: `${no || 'This container'} has no accepted VGM (acknowledged by the line or accepted by the terminal).` });
  }
  if (dir === 'Export' && newStage === 'GATE-IN' && job && (job.isHazardous || String(job.cargoType || '').toUpperCase() === 'DG')) {
    if (!dgApprovedForJob(job, ctx.dgShipments || [], no)) {
      problems.push({ kind: 'dg', message: `Hazardous cargo: the DG declaration for ${no || 'this container'} is not Carrier Approved yet.` });
    }
  }
  if (dir === 'Import' && toIdx >= stageIndex('Import', 'GATED OUT') && toIdx >= 0) {
    if (!issuedDoForBox(job, no, ctx.deliveryOrders || [])) {
      problems.push({ kind: 'do', message: `No issued Delivery Order lists ${no || 'this container'} yet, so it may not leave the port.` });
    }
  }
  return { problems, overrideAction: problems.some(p => p.kind === 'do') ? 'do.waiveGate' : null };
}

/** The override reason typed on the stage dialog ("[OVERRIDE: …]"; the old "[VGM OVERRIDE: …]" text still counts). */
export function overrideReasonOf(notes?: string): string {
  const m = /\[(?:VGM |DO |DG )?OVERRIDE:\s*([^\]]+)\]/i.exec(String(notes || ''));
  return m ? m[1].trim() : '';
}
