import { INDIAN_STATES } from './gstCompliance';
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

/**
 * The place of issue of an HBL: the company's own city (never a fixed town).
 * Fix 14 T5: with no city saved it is read from the address only when the address shows where the city is (a state, a PIN
 * or "India" comes after it). "Plot 1, Port Road" used to print "PLOT 1" as the place of issue.
 */
export function firmPlaceOfIssue(firm: { city?: string; registeredAddress?: string } | null | undefined): string {
  const city = String(firm?.city || '').trim();
  if (city) return city;
  const parts = String(firm?.registeredAddress || '').split(/[,\n]/).map(x => x.trim()).filter(Boolean);
  const isRegion = (x: string) => { const t = x.replace(/[\s-]*\d{6}$/, '').trim().toLowerCase(); return !t || t === 'india' || INDIAN_STATES.some(st => st.name.toLowerCase() === t); };
  const all = parts.length;
  while (parts.length > 1 && isRegion(parts[parts.length - 1])) parts.pop();
  const last = (parts[parts.length - 1] || '');
  const place = last.replace(/[\s-]*\d{6}$/, '').trim();
  return parts.length > 1 && (parts.length < all || place !== last) && !/\d/.test(place) ? place : '';
}

/** The full office address of a new company, from the separate boxes of the sign-up form. */
export function fullFirmAddress(f: { address: string; city?: string; state?: string; pincode?: string }): string {
  const line = f.address.trim().replace(/[,\s]+$/, ''), low = line.toLowerCase(), has = (x: string) => low.includes(x.toLowerCase());
  const place = [f.city, f.state].map(x => String(x || '').trim()).filter(x => x && !has(x));
  const pin = String(f.pincode || '').trim();
  return [line, ...place].filter(Boolean).join(', ') + (pin && !has(pin) ? ` - ${pin}` : '');
}
