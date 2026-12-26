/**
 * Round 10: VGM "differs from cargo + tare" warning.
 * No difference is shown until the weights are actually entered (an empty form must not say "differs by 3,950 KG").
 */
export function vgmVariance(params: {
  method: 'METHOD_1' | 'METHOD_2' | string;
  weighbridgeReadingKg: number;
  cargoWeightKg: number;
  tareWeightKg: number;
  toleranceKg?: number;
}): { varianceKg: number; hasWarning: boolean } {
  const reading = Number(params.weighbridgeReadingKg) || 0;
  const cargo = Number(params.cargoWeightKg) || 0;
  if (params.method !== 'METHOD_1' || reading <= 0 || cargo <= 0) return { varianceKg: 0, hasWarning: false };
  const varianceKg = Math.abs(reading - (cargo + params.tareWeightKg));
  return { varianceKg, hasWarning: varianceKg > (params.toleranceKg ?? 500) };
}

/**
 * Round 11c fix 3 (R4, P8, P10): a VGM is "acknowledged / accepted" when the carrier acknowledged it (sent VERMAS or marked by
 * hand) or the terminal accepted it (marked by hand). Both manual actions are logged in the audit log.
 */
export function isVgmAcknowledged(v: { status?: string; terminalAcceptedAt?: string } | null | undefined): boolean {
  return Boolean(v) && (v!.status === 'Acknowledged' || Boolean(v!.terminalAcceptedAt));
}

/** EGM Box 11: a Verified VGM (or anything later) counts; a Draft or Rejected one does not. */
export function isVgmCertified(v: { status?: string; terminalAcceptedAt?: string } | null | undefined): boolean {
  return Boolean(v) && (isVgmAcknowledged(v) || v!.status === 'Verified' || v!.status === 'Submitted to Line');
}

/**
 * Fix 9 (A8): the carrier acknowledgement is TYPED by the user when the line confirms (reference + date). Without a typed
 * reference and a date nothing is changed (returns null). No acknowledgement is ever made up by the app.
 */
export function vgmCarrierAckPatch(typedRef: string, ackDateIso: string, by: string, prev: { submittedToLineAt?: string } = {}) {
  const ref = String(typedRef || '').trim();
  const date = String(ackDateIso || '').trim();
  if (!ref || !/^\d{4}-\d{2}-\d{2}/.test(date)) return null;
  return {
    status: 'Acknowledged' as const,
    lineAckRef: ref,
    lineAckAt: date,
    submittedToLineAt: prev.submittedToLineAt || date,
    carrierAckMarkedBy: by,
  };
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Fix 11 C7: ONE rule for "is the VGM of this box accepted?" and "which VGM is open for this box?".
// A VGM counts for a box only when it is for THAT job and THAT box, is live (not deleted, not replaced by a newer one),
// and is Acknowledged by the line or has a terminal acceptance recorded (isVgmAcknowledged). The newest such record wins.
// A Draft, a Verified-but-not-sent, a Submitted (not acknowledged yet) or a Rejected VGM does not count. Gate-in,
// loading, sailing, HBL issue, the job page and the tracker all call vgmAcceptedFor.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
type Rec = Record<string, any>;

const box = (s: unknown) => String(s ?? '').replace(/\s+/g, '').toUpperCase();
const isLive = (v: Rec | null | undefined) => Boolean(v) && !v!.deletedAt && !v!.deleted_at && !v!.replacedById;
const when = (v: Rec) => String(v.terminalAcceptedAt || v.lineAckAt || v.submittedToLineAt || v.createdAt || '');

/** The live VGM records of one box on one job, newest first. */
export function vgmsForBox(jobId: string | undefined | null, containerNo: string, vgms: Rec[] = []): Rec[] {
  const jid = String(jobId ?? '').trim();
  const no = box(containerNo);
  if (!jid || !no) return [];
  return (vgms || [])
    .filter(v => isLive(v) && String(v.shipmentId ?? '').trim() === jid && box(v.containerNumber) === no)
    .sort((a, b) => when(b).localeCompare(when(a)));
}

/** The accepted VGM of this box on this job (the newest live one), or undefined. */
export function vgmAcceptedFor(job: { id?: string } | string | null | undefined, containerNo: string, vgms: Rec[] = []): Rec | undefined {
  const jid = typeof job === 'string' ? job : job?.id;
  return vgmsForBox(jid, containerNo, vgms).find(v => isVgmAcknowledged(v));
}

/** Every box of the job that has a number but no accepted VGM. */
export function boxesWithoutAcceptedVgm(job: Rec | null | undefined, vgms: Rec[] = []): string[] {
  if (!job) return [];
  return (job.containers || [])
    .map((c: Rec) => box(c.containerNumber))
    .filter((no: string) => no && !vgmAcceptedFor(job.id, no, vgms));
}

/** The open VGM (not rejected) already recorded for this job + box: a second one must replace it, not sit beside it. */
export function openVgmFor(jobId: string | undefined | null, containerNo: string, vgms: Rec[] = []): Rec | undefined {
  return vgmsForBox(jobId, containerNo, vgms).find(v => v.status !== 'Rejected');
}

/** True when the box number is one of the job's boxes. */
export function boxIsOnJob(job: Rec | null | undefined, containerNo: string): boolean {
  const no = box(containerNo);
  return Boolean(no) && (job?.containers || []).some((c: Rec) => box(c.containerNumber) === no);
}
