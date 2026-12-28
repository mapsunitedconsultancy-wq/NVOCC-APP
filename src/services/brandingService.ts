import { safeWriteText } from '../lib/safeStorage';
import { DEMO_TENANT_KEY, getStoredWorkspaceOwner } from '../lib/tenantWorkspace';
import { proveFields, proveUpload } from './writeProof';
import { plainDbError, type DbProblem } from '../lib/dbResult';
import { supabase, isSupabaseConfigured } from './supabase';
import { processImageFile } from '../utils/imageUtils';
import { resolveFirmImage, FIRM_IMAGE_KINDS, FIRM_IMAGE_PATH_FIELD, tenantRowColumns } from '../lib/firmProfile';

/** Older uploads (before fix 11) were in this bucket; they stay readable through their saved URL. */
export const BRANDING_STORAGE_BUCKET = 'firm-branding';
/** Fix 11 A10: branding images now live in the company's own files bucket (company policies already apply). */
export const WORKSPACE_FILES_BUCKET = 'workspace-files';

/** Fix 11 B10: this browser's copy of a branding image, keyed by its storage path (a new path replaces the copy). */
const IMAGE_CACHE_PREFIX = 'maps_branding_img:';
export function cacheBrandingImage(path: string, dataUrl: string): void {
  if (!path || !dataUrl) return;
  try { localStorage.setItem(IMAGE_CACHE_PREFIX + path, dataUrl); } catch { /* full: the image is still on the server */ }
}
export function cachedBrandingImage(path: string): string {
  if (!path) return '';
  try { return localStorage.getItem(IMAGE_CACHE_PREFIX + path) || ''; } catch { return ''; }
}
export function dropBrandingImage(path: string): void {
  try { localStorage.removeItem(IMAGE_CACHE_PREFIX + path); } catch { /* this browser's own image cache only; the file itself lives in company storage */ }
}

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

/**
 * Fix 12 C3: the company files bucket (workspace-files) accepts only PNG, JPEG and WebP images (src/lib/fileStore.ts
 * TYPES, the live bucket settings). processImageFile keeps an SVG, and any file under 220 KB, exactly as it was, so the
 * upload is always made from a PNG / JPEG / WebP copy: anything else (SVG, GIF, BMP) is redrawn to PNG first. The stored
 * path ends in the real type (.png / .jpg / .webp).
 */
export const BRANDING_UPLOAD_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

function dataUrlMime(dataUrl: string): string {
  const m = String(dataUrl || '').match(/^data:([^;,]+)/);
  return m ? m[1].toLowerCase() : '';
}

/** Draw an image (any type the browser can show) on a canvas and return it as a PNG data URL. Browser only. */
export function rasterizeToPng(dataUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined' || typeof Image === 'undefined') {
      reject(new Error('This image type cannot be stored here. Please upload a PNG or JPG.'));
      return;
    }
    const img = new Image();
    img.onerror = () => reject(new Error('This image could not be read. Please upload a PNG or JPG.'));
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, img.naturalWidth || img.width || 600);
        canvas.height = Math.max(1, img.naturalHeight || img.height || 300);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('no canvas');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        reject(new Error('This image could not be converted. Please upload a PNG or JPG.'));
      }
    };
    img.src = dataUrl;
  });
}

export async function prepareBrandingUpload(
  dataUrl: string,
  rasterize: (dataUrl: string) => Promise<string> = rasterizeToPng,
): Promise<{ dataUrl: string; blob: Blob; ext: string; contentType: string }> {
  let ready = dataUrl;
  if (!BRANDING_UPLOAD_TYPES[dataUrlMime(ready)]) ready = await rasterize(ready);
  const contentType = dataUrlMime(ready);
  const ext = BRANDING_UPLOAD_TYPES[contentType];
  if (!ext) throw new Error('This image type cannot be stored. Please upload a PNG or JPG.');
  return { dataUrl: ready, blob: dataUrlToBlob(ready), ext, contentType };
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

/**
 * Fix 11 B10: the picture to use for a company image on every screen and print (one rule: resolveFirmImage).
 * The company's saved path wins; this browser's copy of THAT path is used for instant PDF capture.
 */
export function firmImage(firm: Record<string, any> | null | undefined, kind: BrandingAssetKind): string {
  return resolveFirmImage(firm, kind, cachedBrandingImage, {
    logoUrl: readCachedBrandingAsset('logo'),
    letterheadUrl: readCachedBrandingAsset('letterhead'),
    signatureUrl: readCachedBrandingAsset('signature'),
    sealUrl: readCachedBrandingAsset('seal'),
  });
}

/**
 * Fix 11 B10: fetch the company images this browser does not have yet (by path, through a short-lived signed link)
 * and keep a copy keyed by the path. Returns the kinds that were fetched, so the page can show them.
 */
export async function fetchMissingFirmImages(firm: Record<string, any> | null | undefined): Promise<BrandingAssetKind[]> {
  if (!isSupabaseConfigured || !supabase || !firm) return [];
  const got: BrandingAssetKind[] = [];
  for (const kind of FIRM_IMAGE_KINDS) {
    const path = String((firm as any)[FIRM_IMAGE_PATH_FIELD[kind]] || '').trim();
    if (!path || cachedBrandingImage(path)) continue;
    try {
      const bucket = path.includes('/branding/') ? WORKSPACE_FILES_BUCKET : BRANDING_STORAGE_BUCKET;
      const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 300);
      if (error || !data?.signedUrl) continue;
      const res = await fetch(data.signedUrl);
      if (!res.ok) continue;
      const blob = await res.blob();
      const dataUrl: string = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result || ''));
        r.onerror = () => reject(r.error);
        r.readAsDataURL(blob);
      });
      if (!dataUrl) continue;
      cacheBrandingImage(path, dataUrl);
      got.push(kind);
    } catch { /* offline: tried again on the next load */ }
  }
  return got;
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
      } catch { /* this browser's own IndexedDB backup only; the company copy is on the server */ }
    };
  } catch { /* this browser's own IndexedDB backup only; the company copy is on the server */ }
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
  } catch { /* a full or blocked sessionStorage: sessionSaved stays false and the caller reports what was saved */ }

  // Fix 11 B13: a full browser store never deletes business lists to make room (they may not be saved yet). Only the
  // image caches are dropped (they are fetched again from the company files), then the write is tried once more.
  localSaved = safeWriteText(FIRM_IDENTITY_STORAGE_KEY, serialized);

  return localSaved || sessionSaved;
}

export function readFirmIdentityBackup(): Record<string, any> | null {
  if (typeof window === 'undefined') return null;
  let localParsed: Record<string, any> | null = null;
  let sessionParsed: Record<string, any> | null = null;

  try {
    localParsed = parseBackupJson(window.localStorage.getItem(FIRM_IDENTITY_STORAGE_KEY));
  } catch { /* this browser's own backup copy only: unreadable means "no backup here" */ }

  try {
    sessionParsed = parseBackupJson(window.sessionStorage.getItem(FIRM_IDENTITY_STORAGE_KEY));
  } catch { /* this browser's own backup copy only: unreadable means "no backup here" */ }

  if (!localParsed && !sessionParsed) return null;
  if (!localParsed) {
    try { window.localStorage.setItem(FIRM_IDENTITY_STORAGE_KEY, JSON.stringify(sessionParsed)); } catch { /* this browser's own backup copy only; the company copy is in the snapshot */ }
    return sessionParsed;
  }
  if (!sessionParsed) {
    try { window.sessionStorage.setItem(FIRM_IDENTITY_STORAGE_KEY, JSON.stringify(localParsed)); } catch { /* this browser's own backup copy only; the company copy is in the snapshot */ }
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
    // Fix 14 S9: a refusal and "this company has no row yet" are different things. The caller falls back to the saved
    // copy either way, but the reason is recorded so Settings can say so instead of showing empty boxes.
    if (error) {
      lastFirmReadProblem = plainDbError(error, 'your firm details', 'load');
      return null;
    }
    lastFirmReadProblem = null;
    if (!tenants || tenants.length === 0) return null;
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
  } catch (e) {
    lastFirmReadProblem = plainDbError(e, 'your firm details', 'load');
    return null;
  }
}

/** Fix 14 S9: why the last firm-details read came back empty, in plain English. Read once and cleared. */
let lastFirmReadProblem: DbProblem | null = null;
export function takeFirmReadProblem(): DbProblem | null {
  const p = lastFirmReadProblem;
  lastFirmReadProblem = null;
  return p;
}

/** Fix 14 S9: why the last firm-details save failed, in plain English. Read once and cleared. */
let lastFirmSaveProblem: DbProblem | null = null;
export function takeFirmSaveProblem(): DbProblem | null {
  const p = lastFirmSaveProblem;
  lastFirmSaveProblem = null;
  return p;
}

/**
 * Fix 11 B9: the firm profile is saved in the company snapshot (the only source every login reads). This writes only
 * the columns the tenants row really has (names, GSTIN, PAN, IEC), from the same save. It never writes the profile
 * into a login's own account any more (one login's copy used to replace the company profile for everyone).
 * Returns true when there was nothing to write or the row was updated.
 */
export async function saveFirmIdentityToSupabase(firmPatch: Record<string, any>): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase) return true;
  const cols = tenantRowColumns(firmPatch);
  if (!cols) return true; // banks, UPI, images and the rest live only in the company snapshot
  try {
    const owner = getStoredWorkspaceOwner();
    let tenantQuery = supabase.from('tenants').select('id');
    if (owner !== DEMO_TENANT_KEY) tenantQuery = tenantQuery.eq('id', owner);
    const { data: tenants, error: findErr } = await tenantQuery.limit(1);
    if (findErr) {
      lastFirmSaveProblem = plainDbError(findErr, 'your firm details', 'save');
      return false;
    }
    if (!tenants || tenants.length === 0) return true;
    // Fix 14 S5: the update reads the row back and compares every column, so a row-level rule that let the call
    // through without changing anything cannot pass for a save.
    const { data: saved, error } = await supabase.from('tenants')
      .update({ ...cols, updated_at: new Date().toISOString() })
      .eq('id', tenants[0].id)
      .select(Object.keys(cols).join(', '))
      .maybeSingle();
    // Fix 14 S9: the caller used to get a bare false with no reason. The profile itself is saved in the company
    // snapshot, so nothing is lost; this only says the printed names/tax numbers on the tenants row are behind.
    if (error) {
      lastFirmSaveProblem = plainDbError(error, 'your firm details', 'save');
      return false;
    }
    const notProved = proveFields(cols as Record<string, unknown>, saved as Record<string, unknown> | null, 'Your firm details');
    if (notProved) {
      lastFirmSaveProblem = notProved;
      return false;
    }
    lastFirmSaveProblem = null;
    return true;
  } catch (e) {
    lastFirmSaveProblem = plainDbError(e, 'your firm details', 'save');
    return false;
  }
}

/**
 * Fix 11 A10 / B10: processes an uploaded branding image (logo, letterhead, seal or signature) and stores it in the
 * company's own files bucket (workspace-files) under <workspaceKey>/branding/<kind>-<timestamp>.<ext> — the folder the
 * company policies already protect. The storage PATH is what the company firm profile keeps (logoPath, letterheadPath,
 * sealPath, signaturePath), so every login of the company loads the same image. A compact copy is cached in this
 * browser keyed by that path, only for instant PDF capture. Nothing is written to the tenants row or a login's metadata.
 */
export async function uploadBrandingAsset(file: File, kind: BrandingAssetKind): Promise<BrandingUploadResult> {
  const workspaceKey = getStoredWorkspaceOwner();
  const dataUrl = await processImageFile(file, kind === 'letterhead' ? 1400 : 900, 480, 0.88);

  if (!isSupabaseConfigured || !supabase) {
    return { assetUrl: dataUrl, dataUrl, storedInSupabase: false, message: 'Not saved for your colleagues: the online workspace is not connected.' };
  }
  if (!workspaceKey) {
    return { assetUrl: dataUrl, dataUrl, storedInSupabase: false, message: 'The company workspace is not known yet. Refresh the page and try again.' };
  }
  try {
    // Fix 12 C3: always a PNG / JPEG / WebP copy (an SVG is redrawn to PNG); the path ends in its real type
    const upload = await prepareBrandingUpload(dataUrl);
    const safeKey = String(workspaceKey).trim().replace(/[^A-Za-z0-9._-]+/g, '_');
    const storagePath = `${safeKey}/branding/${kind}-${Date.now()}.${upload.ext}`;
    const { error: uploadErr } = await supabase.storage
      .from(WORKSPACE_FILES_BUCKET)
      .upload(storagePath, upload.blob, { cacheControl: '3600', upsert: false, contentType: upload.contentType });
    if (uploadErr) {
      return { assetUrl: upload.dataUrl, dataUrl: upload.dataUrl, storedInSupabase: false, message: uploadErr.message };
    }
    // Fix 14 S5: ask the bucket what it really stored. An upload can be accepted and keep nothing, or keep a
    // part-written file, and the print would then show a broken image with nobody told why.
    const folder = storagePath.slice(0, storagePath.lastIndexOf('/'));
    const fileName = storagePath.slice(storagePath.lastIndexOf('/') + 1);
    const listed = await supabase.storage.from(WORKSPACE_FILES_BUCKET).list(folder, { search: fileName, limit: 1 });
    if (listed.error) {
      // the file may be there; we cannot prove it, so the browser copy is used and the person is told
      return { assetUrl: upload.dataUrl, dataUrl: upload.dataUrl, storedInSupabase: false, message: plainDbError(listed.error, 'the image', 'save').message };
    }
    const storedSize = (listed.data || []).find(f => f.name === fileName)?.metadata?.size;
    const uploadProblem = proveUpload(upload.blob.size, storedSize as number | undefined, 'The image');
    if (uploadProblem) {
      return { assetUrl: upload.dataUrl, dataUrl: upload.dataUrl, storedInSupabase: false, message: uploadProblem.message };
    }
    cacheBrandingImage(storagePath, upload.dataUrl);
    return { assetUrl: upload.dataUrl, dataUrl: upload.dataUrl, storagePath, storedInSupabase: true };
  } catch (err: any) {
    return { assetUrl: dataUrl, dataUrl, storedInSupabase: false, message: err?.message || 'The file could not be uploaded.' };
  }
}

/**
 * Clears a branding asset: the browser cache and, for an image in the company files bucket, the stored file.
 * The firm profile field is cleared by the caller (Settings), so every login stops showing it.
 * Fix 12 S7: an older image in the firm-branding bucket is NOT removed from there (that bucket is read-only now); only
 * this browser's copy and the field are cleared.
 */
export async function removeBrandingAsset(kind: BrandingAssetKind, storagePath?: string): Promise<void> {
  try { localStorage.removeItem(BRANDING_STORAGE_KEYS[kind]); } catch { /* this browser's own image cache only; the firm profile field is cleared by the caller */ }
  if (storagePath) dropBrandingImage(storagePath);
  if (isSupabaseConfigured && supabase && storagePath && storagePath.includes('/branding/')) {
    // Fix 14 S9: the field is cleared either way, so the image stops being used. A file that could not be removed is
    // reported rather than ignored, because it stays in the company's storage.
    try {
      const { error } = await supabase.storage.from(WORKSPACE_FILES_BUCKET).remove([storagePath]);
      if (error) console.warn(`[branding] the old ${kind} image is no longer used but could not be removed:`, error.message);
    } catch (e) {
      console.warn(`[branding] the old ${kind} image is no longer used but could not be removed:`, String((e as any)?.message || e));
    }
  }
}
