import { DEMO_TENANT_KEY, getStoredWorkspaceOwner } from '../lib/tenantWorkspace';
import { supabase, isSupabaseConfigured, persistAuthSession, readStoredAuthSession } from './supabase';
import { processImageFile } from '../utils/imageUtils';

export const BRANDING_STORAGE_BUCKET = 'firm-branding';

export type BrandingAssetKind = 'logo' | 'seal' | 'letterhead' | 'signature';

export interface BrandingUploadResult {
  /** Guaranteed render-ready URI (inline dataUrl cached cleanly for zero-CORS PDFs, or verified URL) */
  assetUrl: string;
  /** Compressed local data URI fallback */
  dataUrl: string;
  /** Cloud URL inside Supabase Storage when reachable */
  publicUrl?: string;
  /** Storage path inside the Supabase bucket */
  storagePath?: string;
  storedInSupabase: boolean;
  message?: string;
}

export const BRANDING_STORAGE_KEYS: Record<BrandingAssetKind, string> = {
  logo: 'maps_firm_logo',
  seal: 'maps_company_seal',
  letterhead: 'maps_firm_letterhead',
  signature: 'maps_firm_signature',
};

export function readCachedBrandingAsset(kind: BrandingAssetKind): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(BRANDING_STORAGE_KEYS[kind]) || '';
  } catch {
    return '';
  }
}

function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const header = parts[0] || '';
  const body = parts[1] || '';
  const mimeMatch = header.match(/data:([^;]+)/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';

  if (header.includes(';base64')) {
    const byteString = atob(body);
    const bytes = new Uint8Array(byteString.length);
    for (let i = 0; i < byteString.length; i++) {
      bytes[i] = byteString.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  }
  return new Blob([decodeURIComponent(body)], { type: mime });
}

async function verifyRemoteImageUrlReachable(url: string): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, { method: 'GET', mode: 'cors', cache: 'no-store', signal: controller.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

async function persistBrandingMetadataToSupabaseUser(patch: Record<string, string | undefined>): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const existingBranding = (session?.user?.user_metadata as any)?.branding || {};
    await supabase.auth.updateUser({
      data: {
        branding: {
          ...existingBranding,
          ...patch,
          updatedAt: new Date().toISOString(),
        },
      },
    });
  } catch {
    // Non-blocking sync
  }
}

export async function saveBrandingTaglineToSupabase(tagline: string): Promise<void> {
  await persistBrandingMetadataToSupabaseUser({ letterheadTagline: tagline });
}

export const FIRM_IDENTITY_STORAGE_KEY = 'maps_firm_identity';
const FIRM_IDB_NAME = 'maps_nvocc_firm_db';
const FIRM_IDB_STORE = 'firm_store';

function idbWriteFirmIdentity(identity: Record<string, any>): void {
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') return;
  try {
    const req = window.indexedDB.open(FIRM_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(FIRM_IDB_STORE)) {
        db.createObjectStore(FIRM_IDB_STORE);
      }
    };
    req.onsuccess = () => {
      try {
        const db = req.result;
        const tx = db.transaction(FIRM_IDB_STORE, 'readwrite');
        tx.objectStore(FIRM_IDB_STORE).put({ ...identity, __workspaceOwner: getStoredWorkspaceOwner() }, FIRM_IDENTITY_STORAGE_KEY);
        tx.oncomplete = () => db.close();
      } catch {}
    };
  } catch {}
}

export async function readFirmIdentityFromIndexedDB(): Promise<Record<string, any> | null> {
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') return null;
  return new Promise(resolve => {
    try {
      const req = window.indexedDB.open(FIRM_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(FIRM_IDB_STORE)) {
          db.createObjectStore(FIRM_IDB_STORE);
        }
      };
      req.onsuccess = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(FIRM_IDB_STORE)) {
            db.close();
            resolve(null);
            return;
          }
          const tx = db.transaction(FIRM_IDB_STORE, 'readonly');
          const getReq = tx.objectStore(FIRM_IDB_STORE).get(FIRM_IDENTITY_STORAGE_KEY);
          getReq.onsuccess = () => {
            const val = getReq.result;
            db.close();
            // A saved company profile is only used for the company it was saved for (older copies = demo company)
            const okOwner = val && typeof val === 'object' && (val.__workspaceOwner || DEMO_TENANT_KEY) === getStoredWorkspaceOwner();
            resolve(okOwner ? val : null);
          };
          getReq.onerror = () => {
            db.close();
            resolve(null);
          };
        } catch {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function parseBackupJson(raw: string | null): Record<string, any> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function getBackupTimestamp(obj: Record<string, any> | null): number {
  if (!obj?.firmUpdatedAt) return 0;
  const ts = Date.parse(String(obj.firmUpdatedAt));
  return Number.isFinite(ts) ? ts : 0;
}

export function writeFirmIdentityBackup(identity: Record<string, any>): boolean {
  if (typeof window === 'undefined') return false;
  const normalized = {
    ...identity,
    firmUpdatedAt: identity.firmUpdatedAt || new Date().toISOString(),
  };
  const serialized = JSON.stringify(normalized);
  let sessionSaved = false;
  let localSaved = false;

  // Always mirror into IndexedDB (high quota, survives reloads & tab restarts)
  idbWriteFirmIdentity(normalized);

  // Always mirror into sessionStorage (separate 5MB quota, survives F5 page reloads)
  try {
    window.sessionStorage.setItem(FIRM_IDENTITY_STORAGE_KEY, serialized);
    sessionSaved = true;
  } catch {}

  try {
    window.localStorage.setItem(FIRM_IDENTITY_STORAGE_KEY, serialized);
    localSaved = true;
  } catch {
    // Recover from full localStorage quota by evicting non-critical / regeneratable caches
    const evictableKeys = [
      'maps_audit',
      'maps_audit_logs',
      'maps_comms',
      'maps_communications',
      'maps_firm_identity_tmp',
      'maps_egm_filings',
      'maps_managed_containers_v2',
      'maps_sales_quotations',
      'maps_igm_records',
      'maps_shipping_instructions',
      'maps_cha_jobs',
      'maps_trucking_trips',
      'maps_dg_shipments',
      'maps_vendor_bills',
      'maps_vgm_declarations',
      'maps_sailings',
      'maps_arrival_notices',
      'maps_docs',
      'maps_firm_details',
    ];
    for (const key of evictableKeys) {
      try {
        window.localStorage.removeItem(key);
        window.localStorage.setItem(FIRM_IDENTITY_STORAGE_KEY, serialized);
        localSaved = true;
        break;
      } catch {}
    }
  }

  return localSaved || sessionSaved;
}

export function readFirmIdentityBackup(): Record<string, any> | null {
  if (typeof window === 'undefined') return null;
  let localParsed: Record<string, any> | null = null;
  let sessionParsed: Record<string, any> | null = null;

  try {
    localParsed = parseBackupJson(window.localStorage.getItem(FIRM_IDENTITY_STORAGE_KEY));
  } catch {}

  try {
    sessionParsed = parseBackupJson(window.sessionStorage.getItem(FIRM_IDENTITY_STORAGE_KEY));
  } catch {}

  if (!localParsed && !sessionParsed) return null;
  if (!localParsed) {
    try { window.localStorage.setItem(FIRM_IDENTITY_STORAGE_KEY, JSON.stringify(sessionParsed)); } catch {}
    return sessionParsed;
  }
  if (!sessionParsed) {
    try { window.sessionStorage.setItem(FIRM_IDENTITY_STORAGE_KEY, JSON.stringify(localParsed)); } catch {}
    return localParsed;
  }

  const localTs = getBackupTimestamp(localParsed);
  const sessionTs = getBackupTimestamp(sessionParsed);
  return sessionTs > localTs ? sessionParsed : localParsed;
}

export async function readFirmIdentityFromTenants(): Promise<Record<string, any> | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  try {
    // A new sign-up has its own company row; only the old shared (demo) workspace reads the first row.
    const owner = getStoredWorkspaceOwner();
    let query = supabase.from('tenants').select('legal_name, trade_name, gstin, pan, iec, updated_at');
    if (owner !== DEMO_TENANT_KEY) query = query.eq('id', owner);
    const { data: tenants, error } = await query.limit(1);
    if (error || !tenants || tenants.length === 0) return null;
    const t = tenants[0] as any;
    if (!t.legal_name && !t.trade_name) return null;
    return {
      legalName: t.legal_name || t.trade_name,
      tradeName: t.trade_name || t.legal_name,
      ...(t.gstin ? { gstin: t.gstin } : {}),
      ...(t.pan ? { pan: t.pan } : {}),
      ...(t.iec ? { iec: t.iec } : {}),
      ...(t.updated_at ? { firmUpdatedAt: t.updated_at } : {}),
    };
  } catch {
    return null;
  }
}

export async function saveFirmIdentityToSupabase(firmPatch: Record<string, any>): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase) return true;
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const fallbackSession = session || readStoredAuthSession();
    const activeUser = fallbackSession?.user;
    if (!activeUser) return false;
    const existingFirm = (activeUser.user_metadata as any)?.firm || {};
    const updatedFirm = {
      ...existingFirm,
      ...firmPatch,
      firmUpdatedAt: firmPatch.firmUpdatedAt || new Date().toISOString(),
    };

    const { data: updatedAuth, error: authError } = await supabase.auth.updateUser({
      data: {
        firm: updatedFirm,
      },
    });

    if (!authError && updatedAuth?.user) {
      const currentStored = readStoredAuthSession();
      if (currentStored) {
        persistAuthSession({ ...currentStored, user: updatedAuth.user });
      }
    }

    let tenantUpdated = false;
    try {
      const owner = getStoredWorkspaceOwner();
      let tenantQuery = supabase.from('tenants').select('id');
      if (owner !== DEMO_TENANT_KEY) tenantQuery = tenantQuery.eq('id', owner);
      const { data: tenants } = await tenantQuery.limit(1);
      if (tenants && tenants.length > 0) {
        const { error: tenantError } = await supabase
          .from('tenants')
          .update({
            legal_name: updatedFirm.legalName,
            trade_name: updatedFirm.tradeName,
            gstin: updatedFirm.gstin || null,
            pan: updatedFirm.pan || null,
            iec: updatedFirm.iec || null,
            updated_at: updatedFirm.firmUpdatedAt,
          })
          .eq('id', tenants[0].id);
        tenantUpdated = !tenantError;
      }
    } catch {
      // Non-blocking tenant table update
    }

    return !authError || tenantUpdated;
  } catch {
    return false;
  }
}

/**
 * Processes an uploaded branding image (logo, letterhead, seal, or signature),
 * caches a compact data URL locally for instant zero-CORS PDF capture, and
 * uploads to Supabase Storage bucket (`firm-branding`) + auth user metadata.
 */
export async function uploadBrandingAsset(
  file: File,
  kind: BrandingAssetKind,
  tenantKeyArg = ''
): Promise<BrandingUploadResult> {
  // Each company stores its branding under its OWN key (never the shared "default-firm" folder of the demo company)
  const ownerKey = getStoredWorkspaceOwner();
  const tenantKey = tenantKeyArg || (ownerKey !== DEMO_TENANT_KEY ? ownerKey : 'default-firm');
  const dataUrl = await processImageFile(file, kind === 'letterhead' ? 1400 : 900, 480, 0.88);

  try {
    localStorage.setItem(BRANDING_STORAGE_KEYS[kind], dataUrl);
  } catch {
    // Quota guard; in-memory state + Supabase URL still works
  }

  if (!isSupabaseConfigured || !supabase) {
    return {
      assetUrl: dataUrl,
      dataUrl,
      storedInSupabase: false,
      message: 'Saved locally (Supabase Storage disabled in offline mode).',
    };
  }

  try {
    const { data: sessionRes } = await supabase.auth.getSession();
    const userId = sessionRes?.session?.user?.id || 'anonymous';
    const safeTenant = tenantKey.toLowerCase().replace(/[^a-z0-9-_]/g, '-').slice(0, 32) || 'firm';
    const ext = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
    const storagePath = `${safeTenant}/${userId}/${kind}-${Date.now()}.${ext}`;

    const uploadPayload = (file.type.includes('svg') || /\.svg$/i.test(file.name)) ? file : dataUrlToBlob(dataUrl);
    const { error: uploadErr } = await supabase.storage
      .from(BRANDING_STORAGE_BUCKET)
      .upload(storagePath, uploadPayload, {
        cacheControl: '3600',
        upsert: true,
        contentType: uploadPayload.type || file.type || 'image/png',
      });

    if (uploadErr) {
      return {
        assetUrl: dataUrl,
        dataUrl,
        storedInSupabase: false,
        message: uploadErr.message,
      };
    }

    const { data: publicUrlData } = supabase.storage
      .from(BRANDING_STORAGE_BUCKET)
      .getPublicUrl(storagePath);

    let cloudUrl = publicUrlData?.publicUrl;

    // Verify public read access; if bucket is private, fall back cleanly to a 1-year signed URL
    if (cloudUrl) {
      const publicOk = await verifyRemoteImageUrlReachable(cloudUrl);
      if (!publicOk) {
        const { data: signedData } = await supabase.storage
          .from(BRANDING_STORAGE_BUCKET)
          .createSignedUrl(storagePath, 60 * 60 * 24 * 365);
        cloudUrl = signedData?.signedUrl || cloudUrl;
      }
    }

    if (cloudUrl && (kind === 'logo' || kind === 'letterhead')) {
      const column = kind === 'logo' ? 'logo_url' : 'letterhead_url';
      try {
        const logoUpdate = supabase
          .from('tenants')
          .update({ [column]: cloudUrl, updated_at: new Date().toISOString() });
        // A company only ever updates its OWN tenant row
        await (ownerKey !== DEMO_TENANT_KEY ? logoUpdate.eq('id', ownerKey) : logoUpdate.eq('code', tenantKey));
      } catch {
        // Non-blocking if tenant uses metadata
      }
    }

    const metaKey =
      kind === 'logo' ? 'logoUrl' :
      kind === 'letterhead' ? 'letterheadUrl' :
      kind === 'signature' ? 'signatureUrl' :
      'sealUrl';
    const pathKey = `${kind}StoragePath`;

    await persistBrandingMetadataToSupabaseUser({
      [metaKey]: cloudUrl || undefined,
      [pathKey]: storagePath,
    });

    // Prefer dataUrl locally when available for zero-CORS, instant html2canvas PDF capture,
    // while cloudUrl persists in Supabase Storage & user_metadata for cross-device hydration.
    return {
      assetUrl: dataUrl || cloudUrl || '',
      dataUrl,
      publicUrl: cloudUrl,
      storagePath,
      storedInSupabase: Boolean(cloudUrl),
      message: cloudUrl ? `Synced to Supabase Storage (${BRANDING_STORAGE_BUCKET})` : undefined,
    };
  } catch (err: any) {
    return {
      assetUrl: dataUrl,
      dataUrl,
      storedInSupabase: false,
      message: err?.message || 'Supabase Storage upload unavailable; kept local asset.',
    };
  }
}

/**
 * Clears a branding asset from localStorage, Supabase user metadata, and Supabase Storage.
 */
export async function removeBrandingAsset(kind: BrandingAssetKind, storagePath?: string): Promise<void> {
  try {
    localStorage.removeItem(BRANDING_STORAGE_KEYS[kind]);
  } catch {}

  const metaKey =
    kind === 'logo' ? 'logoUrl' :
    kind === 'letterhead' ? 'letterheadUrl' :
    kind === 'signature' ? 'signatureUrl' :
    'sealUrl';
  const pathKey = `${kind}StoragePath`;
  await persistBrandingMetadataToSupabaseUser({ [metaKey]: '', [pathKey]: '' });

  if (isSupabaseConfigured && supabase && storagePath) {
    try {
      await supabase.storage.from(BRANDING_STORAGE_BUCKET).remove([storagePath]);
    } catch {}
  }
}
