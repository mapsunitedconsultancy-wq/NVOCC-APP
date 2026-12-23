/**
 * Fix 9, C2: the full UN/LOCODE port list and the HS 2022 six-digit list.
 *
 * Both files are big, so they are NOT part of the app start: the first search loads them (a separate
 * download, code-split by Vite). Until then the pickers show the short built-in list.
 * Pure functions are exported so the rules can be tested with the JSON read from disk.
 */
import { PORT_CATALOG, type PortEntry, type PortKind } from '../data/portCatalog';

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Ports
// ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface UnPortFile {
  source: string;
  version: string;
  countries: Record<string, string>;
  /** [code, name, kind P/I/L, lat?, lon?] */
  ports: Array<[string, string, string, number?, number?]>;
}

const KIND_OF: Record<string, PortKind> = { P: 'Seaport', I: 'ICD', L: 'Inland' };

/** Turns the compact file into port entries. The built-in list wins for names; UN/LOCODE adds coordinates. */
export function buildFullPortList(file: UnPortFile | null | undefined, builtIn: PortEntry[] = PORT_CATALOG): PortEntry[] {
  if (!file || !Array.isArray(file.ports)) return builtIn;
  const coords = new Map<string, [number, number]>();
  const extra: PortEntry[] = [];
  const builtInCodes = new Set(builtIn.map(p => p.code).filter(Boolean));
  for (const row of file.ports) {
    const [code, name, kind, lat, lon] = row;
    if (typeof lat === 'number' && typeof lon === 'number') coords.set(code, [lat, lon]);
    if (builtInCodes.has(code)) continue;
    const cc = code.slice(0, 2);
    const country = file.countries?.[cc] || cc;
    extra.push({
      id: code,
      code,
      name,
      country,
      countryCode: cc,
      region: country,
      kind: KIND_OF[kind] || 'Seaport',
      ...(typeof lat === 'number' && typeof lon === 'number' ? { lat, lon } : {}),
    });
  }
  const withCoords = builtIn.map(p => {
    const c = p.code ? coords.get(p.code) : undefined;
    return c && p.lat === undefined ? { ...p, lat: c[0], lon: c[1] } : p;
  });
  return [...withCoords, ...extra];
}

let fullPorts: PortEntry[] | null = null;
let fullPortsMeta: { source: string; version: string } | null = null;
let portLoad: Promise<PortEntry[]> | null = null;
const portListeners = new Set<() => void>();

/** Already-loaded full list, or null when it has not been loaded yet. */
export function getLoadedFullPorts(): PortEntry[] | null {
  return fullPorts;
}

export function getFullPortsMeta() {
  return fullPortsMeta;
}

/** Used by tests (and by the loader) to put a list in place. */
export function setFullPortFile(file: UnPortFile | null): PortEntry[] {
  fullPorts = buildFullPortList(file);
  fullPortsMeta = file ? { source: file.source, version: file.version } : null;
  portListeners.forEach(fn => fn());
  return fullPorts;
}

/** Loads the full list once (separate download). Failure keeps the built-in list. */
export function loadFullPortList(): Promise<PortEntry[]> {
  if (fullPorts) return Promise.resolve(fullPorts);
  if (!portLoad) {
    // `?url` makes the file a separate asset: it is only downloaded here, on the first search.
    portLoad = import('../data/unlocode-ports.json?url')
      .then(m => fetch(m.default))
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(json => setFullPortFile(json as UnPortFile))
      .catch(() => { portLoad = null; return PORT_CATALOG; });
  }
  return portLoad;
}

export function onFullPortsLoaded(fn: () => void): () => void {
  portListeners.add(fn);
  return () => { portListeners.delete(fn); };
}

/** Coordinates of a port code from the loaded list (or the entry itself). null when unknown. */
export function portCoordinates(code: string, list: PortEntry[] | null = fullPorts): [number, number] | null {
  const c = String(code || '').trim().toUpperCase();
  if (!c || !list) return null;
  const hit = list.find(p => p.code === c && typeof p.lat === 'number');
  return hit ? [hit.lat as number, hit.lon as number] : null;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// HS codes
// ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface HsFile {
  source: string;
  version: string;
  headings: Record<string, string>;
  codes: Array<[string, string]>;
}

export interface HsRow {
  code: string;
  desc: string;
}

let hsFile: HsFile | null = null;
let hsIndex: Map<string, string> | null = null;
let hsLoad: Promise<HsFile | null> | null = null;
const hsListeners = new Set<() => void>();

export function setHsFile(file: HsFile | null): void {
  hsFile = file;
  hsIndex = file ? new Map(file.codes.map(([c, d]) => [c, d])) : null;
  hsListeners.forEach(fn => fn());
}

export function getLoadedHs(): HsFile | null {
  return hsFile;
}

export function loadHsList(): Promise<HsFile | null> {
  if (hsFile) return Promise.resolve(hsFile);
  if (!hsLoad) {
    hsLoad = import('../data/hs6.json?url')
      .then(m => fetch(m.default))
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(json => { setHsFile(json as HsFile); return hsFile; })
      .catch(() => { hsLoad = null; return null; });
  }
  return hsLoad;
}

export function onHsLoaded(fn: () => void): () => void {
  hsListeners.add(fn);
  return () => { hsListeners.delete(fn); };
}

export interface HsCheck {
  /** 'empty' nothing typed; 'ok' first 6 digits are in the list; 'unknown' not in the list; 'short' fewer than 6 digits; 'loading' list not loaded. */
  state: 'empty' | 'ok' | 'unknown' | 'short' | 'loading';
  code6?: string;
  description?: string;
  heading?: string;
  message?: string;
}

/**
 * An 8-digit ITC-HS code (or a 6-digit HS code) is accepted when its first 6 digits are in the HS list,
 * and shows that subheading's description. Otherwise: "HS code not in the HS list, check it".
 */
export function checkHsCode(raw: unknown, file: HsFile | null = hsFile): HsCheck {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return { state: 'empty' };
  if (!file) return { state: 'loading', message: 'Loading the HS list…' };
  if (digits.length < 6) return { state: 'short', message: 'Type at least 6 digits (8 for ITC-HS).' };
  const code6 = digits.slice(0, 6);
  const index = file === hsFile && hsIndex ? hsIndex : new Map(file.codes.map(([c, d]) => [c, d]));
  const desc = index.get(code6);
  if (!desc) return { state: 'unknown', code6, message: 'HS code not in the HS list, check it' };
  return { state: 'ok', code6, description: desc, heading: file.headings?.[code6.slice(0, 4)] || '' };
}

/** Search by code or words. Codes the company already used come first. */
export function searchHs(query: string, file: HsFile | null = hsFile, usedCodes: string[] = [], limit = 40): HsRow[] {
  const q = String(query || '').trim().toLowerCase();
  const used = Array.from(new Set(usedCodes.map(c => String(c || '').replace(/\D/g, '')).filter(c => c.length >= 6)));
  const all: HsRow[] = file ? file.codes.map(([code, desc]) => ({ code, desc })) : [];
  const usedRows: HsRow[] = used.map(c => {
    const d = file ? checkHsCode(c, file) : null;
    return { code: c, desc: d?.description || 'Used before' };
  });
  if (!q) return [...usedRows, ...all.filter(r => !used.includes(r.code))].slice(0, limit);
  const digits = q.replace(/\D/g, '');
  const words = q.split(/\s+/).filter(Boolean);
  const matches = (r: HsRow) =>
    (digits && digits.length === q.replace(/\s/g, '').length ? r.code.startsWith(digits.slice(0, 6)) || digits.startsWith(r.code) : false) ||
    words.every(w => r.desc.toLowerCase().includes(w));
  const usedHit = usedRows.filter(matches);
  const usedSet = new Set(usedHit.map(r => r.code));
  return [...usedHit, ...all.filter(r => !usedSet.has(r.code) && matches(r))].slice(0, limit);
}
