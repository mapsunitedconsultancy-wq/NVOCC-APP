/**
 * Fix 9 D21 / D22: vendor bill starting values and checks.
 *  - A foreign carrier / overseas agent, or a bill in a foreign currency, starts at GST 0% and TDS None with a hint to
 *    check GST (RCM / exempt) with the accountant. INR domestic bills keep today's rates. Old bills are not touched.
 *  - A container typed on a bill must be one of the job's boxes (warn and list them).
 *  - A job with a margin below 0 shows a "Loss" badge.
 */
export const FOREIGN_GST_HINT = 'Check GST (RCM / exempt) with your accountant';

const up = (v: unknown) => String(v ?? '').trim().toUpperCase();

export function isForeignVendor(p?: { type?: string; country?: string } | null): boolean {
  if (!p) return false;
  if (p.type === 'Overseas Agent') return true;
  const c = up(p.country);
  const foreignCountry = Boolean(c) && c !== 'INDIA' && c !== 'IN';
  return foreignCountry && (p.type === 'Carrier' || p.type === 'Slot Operator' || p.type === 'Co-Loader' || p.type === 'Shipping Agent');
}

/** true when the bill should start at GST 0 / TDS None */
export function isForeignBill(vendor: { type?: string; country?: string } | null | undefined, currency?: string): boolean {
  return isForeignVendor(vendor) || (Boolean(up(currency)) && up(currency) !== 'INR');
}

/** The container check: blank is fine; otherwise it must be one of the job's boxes. */
export function billContainerCheck(containerNumber: string, job?: { containers?: Array<{ containerNumber?: string }> } | null): { ok: boolean; boxes: string[] } {
  const boxes = (job?.containers || []).map(c => up(c?.containerNumber).replace(/\s+/g, '')).filter(Boolean);
  const typed = up(containerNumber).replace(/\s+/g, '');
  if (!typed) return { ok: true, boxes };
  return { ok: boxes.includes(typed), boxes };
}

export function isLossMargin(marginINR: number, awaitingRebill?: boolean): boolean {
  return !awaitingRebill && Number(marginINR) < 0;
}
