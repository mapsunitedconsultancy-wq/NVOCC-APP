/**
 * Fix 10 A2: the firm profile is a COMPANY setting shared by every login of the company, not a per-user copy.
 *
 * Before fix 10 the address, bank accounts, UPI, logo, seal, letterhead and signature were saved only in each
 * user's Supabase user_metadata, so a colleague who signed in on another login saw none of it (their quote / HBL /
 * invoice PDFs stopped at "Primary Bank Account", the statement said "Bank details not set").
 *
 * Fix: the profile now travels inside the synced company snapshot under `firmProfile`. Every login reads and writes
 * the same object. These are the pure rules, tested without React.
 *
 *  - toStorableFirmProfile: the company-shared view that is written to the snapshot. Base64 image data: URLs are
 *    never put in the snapshot (they live in their own browser keys / Supabase Storage, R-l); only the cloud URL and
 *    the storage path travel, so the snapshot stays small.
 *  - mergeFirmProfileFromSnapshot: how a loaded company profile is merged onto the firm details the browser holds.
 *    The company profile wins for every shared field; a local base64 image cache is kept for zero-CORS PDFs.
 */

export const FIRM_PROFILE_IMAGE_FIELDS = ['logoUrl', 'letterheadUrl', 'signatureUrl', 'sealUrl'] as const;
type ImageField = (typeof FIRM_PROFILE_IMAGE_FIELDS)[number];

function isDataUrl(v: any): boolean {
  return typeof v === 'string' && v.startsWith('data:');
}

/** The company-shared view of the firm profile that is stored in the snapshot. Base64 images are dropped. */
export function toStorableFirmProfile(firm: Record<string, any>, sealUrl?: string | null): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(firm || {})) {
    if (v === undefined) continue;
    if (k === 'brandName' || k === 'brandUrl') continue; // the MAPS product brand is not a company setting
    if ((FIRM_PROFILE_IMAGE_FIELDS as readonly string[]).includes(k)) {
      out[k] = isDataUrl(v) ? '' : v; // keep cloud URLs only, never base64
    } else {
      out[k] = v;
    }
  }
  if (sealUrl !== undefined) out.sealUrl = isDataUrl(sealUrl) ? '' : (sealUrl || '');
  return out;
}

/** True when a firm profile holds real company content (so it is worth sharing / copying). */
export function firmProfileHasContent(p: Record<string, any> | null | undefined): boolean {
  if (!p || typeof p !== 'object') return false;
  const hasBank = Array.isArray(p.bankAccounts) && p.bankAccounts.length > 0;
  return Boolean(
    (p.registeredAddress && String(p.registeredAddress).trim()) ||
    (p.gstin && String(p.gstin).trim()) ||
    (p.pan && String(p.pan).trim()) ||
    (p.iec && String(p.iec).trim()) ||
    hasBank ||
    (p.logoUrl && String(p.logoUrl).trim()) ||
    (p.signatureUrl && String(p.signatureUrl).trim()) ||
    (p.mtoRegistrationNumber && String(p.mtoRegistrationNumber).trim())
  );
}

/**
 * Merge a company profile loaded from the snapshot onto the firm details the browser holds.
 * Returns the merged firm object (without sealUrl) and the seal separately, or null when the snapshot
 * carries no real profile (so nothing overwrites a profile the browser already has).
 */
export function mergeFirmProfileFromSnapshot(
  current: Record<string, any>,
  snapProfile: Record<string, any> | null | undefined,
  localImageCache: Partial<Record<ImageField, string>> = {},
): { firm: Record<string, any>; sealUrl: string | null } | null {
  if (!firmProfileHasContent(snapProfile)) return null;
  const profile = snapProfile as Record<string, any>;
  const merged: Record<string, any> = { ...current };
  for (const [k, v] of Object.entries(profile)) {
    if (k === 'sealUrl') continue; // the seal is applied separately (it is not a firmDetails field)
    merged[k] = v;
  }
  for (const field of FIRM_PROFILE_IMAGE_FIELDS) {
    if (field === 'sealUrl') continue;
    const cached = localImageCache[field];
    if (cached) merged[field] = cached; // prefer the local base64 copy for display / PDF capture
  }
  const sealUrl = localImageCache.sealUrl || (profile.sealUrl ? String(profile.sealUrl) : null) || null;
  return { firm: merged, sealUrl };
}
