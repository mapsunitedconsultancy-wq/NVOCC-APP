import { buildTrackingUrl } from './tenantPrintGate';

/**
 * Round 10: the tracking link used inside message templates.
 * - A new company uses ONLY the "Tracking Base URL" it saved in Settings. It never falls back to the platform
 *   address (nvocc.mapsai.in) or to its website.
 * - The demo company keeps the old behaviour.
 * Returns '' when a new company has not set one.
 */
export function companyTrackingBase(
  firm: { website?: string; trackingBaseUrl?: string } | null | undefined,
  isNewCompany: boolean
): string {
  if (!isNewCompany) return buildTrackingUrl(firm, '').replace(/\/$/, '');
  const own = (firm?.trackingBaseUrl || '').trim();
  if (!own) return '';
  return buildTrackingUrl({ trackingBaseUrl: own }, '').replace(/\/$/, '');
}

/**
 * Puts the tracking link into a template. Fix 14 S1: the link ends in the job's own tracking code (a job number there opens
 * nothing for a customer). With no address or no code, the whole "Track: ...link/[ID]" part is taken out, so a customer
 * never receives a broken or someone else's link.
 */
export function applyTrackingLinks(text: string, trackBase: string, token: string): string {
  if (trackBase && token) return text.replace(/\{\{firm\.tracking_url\}\}(?:\/\S*)?/g, () => `${trackBase}/${encodeURIComponent(token)}`);
  return text
    .replace(/\s*(?:Track(?:\s*\/\s*accept)?:?\s*)?\{\{firm\.tracking_url\}\}(?:\/\S*)?/gi, '')
    .trim();
}
