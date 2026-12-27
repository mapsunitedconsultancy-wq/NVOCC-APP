/**
 * Fix 11 B13: one safe way to read and write the browser copy of company data (every `maps_*` key).
 *  - a corrupt or half-written value never breaks the app: the read gives the fallback instead of throwing;
 *  - a full browser store never deletes business data to make room: only image caches are dropped (they can be fetched
 *    again from the company files), then the write is tried once more. If it still does not fit, the write is skipped
 *    and a listener is told, so the app can say "Browser storage is full; your work is still saved to the server".
 * Pure enough to test with a fake storage object.
 */

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key(index: number): string | null;
  readonly length: number;
}

function defaultStore(): StorageLike | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

/** Keys that only cache images and may be dropped when the browser store is full (fetched again from storage). */
export const IMAGE_CACHE_KEY_PREFIXES = ['maps_branding_img:', 'maps_img_cache:'];
export const IMAGE_CACHE_KEYS = ['maps_firm_logo', 'maps_firm_letterhead', 'maps_firm_signature', 'maps_company_seal'];

type FullListener = (key: string) => void;
const fullListeners = new Set<FullListener>();
/** Called when a write did not fit even after dropping the image caches. Returns an unsubscribe function. */
export function onBrowserStorageFull(fn: FullListener): () => void {
  fullListeners.add(fn);
  return () => { fullListeners.delete(fn); };
}

/** Parse a saved value; a missing or corrupt value gives `fallback` (never throws). */
export function safeReadJson<T>(key: string, fallback: T, store: StorageLike | null = defaultStore()): T {
  if (!store) return fallback;
  let raw: string | null = null;
  try { raw = store.getItem(key); } catch { return fallback; }
  if (raw === null || raw === undefined || raw === '') return fallback;
  try {
    const v = JSON.parse(raw);
    return (v === null || v === undefined) ? fallback : (v as T);
  } catch {
    return fallback;
  }
}

/** Same as safeReadJson, but the value must be an array (anything else gives the fallback). */
export function safeReadList<T>(key: string, fallback: T[], store: StorageLike | null = defaultStore()): T[] {
  const v = safeReadJson<any>(key, null, store);
  return Array.isArray(v) ? (v as T[]) : fallback;
}

/** Same as safeReadJson, but the value must be a plain object. */
export function safeReadObject<T extends Record<string, any>>(key: string, fallback: T, store: StorageLike | null = defaultStore()): T {
  const v = safeReadJson<any>(key, null, store);
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as T) : fallback;
}

function isQuotaError(e: any): boolean {
  const n = String(e?.name || '');
  const m = String(e?.message || '').toLowerCase();
  return n === 'QuotaExceededError' || n === 'NS_ERROR_DOM_QUOTA_REACHED' || e?.code === 22 || e?.code === 1014 || m.includes('quota');
}

/** Drop only the image caches. Returns how many keys were removed. Business keys are never touched. */
export function dropImageCaches(store: StorageLike | null = defaultStore(), keep?: string): number {
  if (!store) return 0;
  const doomed: string[] = [];
  try {
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (!k || k === keep) continue;
      if (IMAGE_CACHE_KEYS.includes(k) || IMAGE_CACHE_KEY_PREFIXES.some(p => k.startsWith(p))) doomed.push(k);
    }
  } catch { return 0; }
  for (const k of doomed) { try { store.removeItem(k); } catch { /* ignore */ } }
  return doomed.length;
}

/** Write text; on a full store drop the image caches and try once more. Returns false when it still did not fit. */
export function safeWriteText(key: string, text: string, store: StorageLike | null = defaultStore()): boolean {
  if (!store) return false;
  try { store.setItem(key, text); return true; } catch (e) {
    if (!isQuotaError(e)) return false;
  }
  dropImageCaches(store, key);
  try { store.setItem(key, text); return true; } catch {
    fullListeners.forEach(fn => { try { fn(key); } catch { /* ignore */ } });
    return false;
  }
}

/** Write a value as JSON (see safeWriteText). */
export function safeWriteJson(key: string, value: unknown, store: StorageLike | null = defaultStore()): boolean {
  let text: string;
  try { text = JSON.stringify(value === undefined ? null : value); } catch { return false; }
  return safeWriteText(key, text, store);
}

export const BROWSER_STORAGE_FULL_MESSAGE = 'Browser storage is full; your work is still saved to the server.';
