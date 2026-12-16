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
