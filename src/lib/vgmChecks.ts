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
