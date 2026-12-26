/**
 * Fix 11 D7: how an SI's weight reaches the HBL boxes.
 * A box with its own weight on the SI keeps it. The rest of the SI total is shared out evenly over the other boxes,
 * rounded to 1 kg, the last box taking the remainder, so the HBL always adds up to the SI total (never N x total).
 */
export function splitSiBoxWeights(boxes: Array<{ grossWeightKg?: number | null }>, totalKg: number): number[] {
  const n = (boxes || []).length;
  if (n === 0) return [];
  const own = boxes.map(b => (Number(b?.grossWeightKg) > 0 ? Number(b!.grossWeightKg) : 0));
  const total = Number(totalKg) > 0 ? Number(totalKg) : 0;
  const shareIdx = own.map((w, i) => (w > 0 ? -1 : i)).filter(i => i >= 0);
  if (shareIdx.length === 0 || total === 0) return own;
  const left = Math.max(0, total - own.reduce((a, b) => a + b, 0));
  const each = Math.floor(left / shareIdx.length);
  const out = [...own];
  shareIdx.forEach((i, k) => { out[i] = k === shareIdx.length - 1 ? left - each * (shareIdx.length - 1) : each; });
  return out;
}

/** The place of issue of an HBL: the company's own city (never a fixed town). */
export function firmPlaceOfIssue(firm: { city?: string; registeredAddress?: string } | null | undefined): string {
  return String(firm?.city || firm?.registeredAddress?.split(',').slice(-2, -1)[0] || '').trim();
}
