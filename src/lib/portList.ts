/**
 * Round 11c, C1: the shared port list. Pure functions (no React) so every rule can be tested.
 *
 * Every screen that asks for a port (booking, quote, MBL, LCL, EGM, IGM, DO) reads THIS list:
 *   built-in world list (src/data/portCatalog.ts)  +  the ports this company added itself (Settings > Ports).
 * A company's own ports are never visible to another company (they live in that company's own workspace).
 */
import { COUNTRY_NAMES, PORT_CATALOG, type PortEntry, type PortKind } from '../data/portCatalog';

export type { PortEntry, PortKind };
export { PORT_CATALOG, COUNTRY_NAMES };

export const PORT_KINDS: PortKind[] = ['Seaport', 'ICD', 'CFS', 'Inland'];

let companyPorts: PortEntry[] = [];

/** Called by the app when the company's own ports load or change. */
export function registerCompanyPorts(list: PortEntry[] | undefined | null): void {
  companyPorts = Array.isArray(list) ? list.filter(p => p && p.id && p.name) : [];
}

export function getCompanyPorts(): PortEntry[] {
  return companyPorts;
}

/** Built-in list plus this company's own ports (a company port with the same id replaces the built-in one). */
export function getAllPorts(extra: PortEntry[] = companyPorts): PortEntry[] {
  const own = new Set((extra || []).map(p => p.id));
  return [...(extra || []), ...PORT_CATALOG.filter(p => !own.has(p.id))];
}

const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** "Mundra (INMUN)", or just "Mundra" when the code is not known. */
export function portLabel(p: Pick<PortEntry, 'name' | 'code'> | null | undefined): string {
  if (!p) return '';
  if (!p.code) return p.name;
  // A name that already has a bracketed note ("ICD Ahmedabad (Khodiyar)") gets the code in square brackets.
  return p.name.includes('(') ? `${p.name} [${p.code}]` : `${p.name} (${p.code})`;
}

/** Old data used the code INJNP for Nhava Sheva; the UN/LOCODE is INNSA. */
const CODE_ALIASES: Record<string, string> = { INJNP: 'INNSA', INMUN1: 'INMUN', INIXY1: 'INIXY', INNSA1: 'INNSA', INPAV1: 'INPAV' };

/**
 * Finds a port from a code ("INMUN"), a label ("Mundra (INMUN)"), a name ("Mundra") or an id. Returns null when unknown.
 * Exact code / id first, then exact name, then a label whose parenthesised code matches.
 */
export function findPort(value: string | null | undefined, ports: PortEntry[] = getAllPorts()): PortEntry | null {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const upper = raw.toUpperCase();
  const code = CODE_ALIASES[upper] || upper;
  let hit = ports.find(p => p.id.toUpperCase() === upper) || (code.length === 5 ? ports.find(p => p.code === code && p.kind === 'Seaport') : undefined) || (code.length === 5 ? ports.find(p => p.code === code) : undefined);
  if (hit) return hit;
  const inParens = /[(\[]([A-Za-z]{2}[A-Za-z0-9]{3})[)\]]\s*$/.exec(raw);
  if (inParens) {
    const c = inParens[1].toUpperCase();
    hit = ports.find(p => p.code === c && p.kind === 'Seaport') || ports.find(p => p.code === c);
    if (hit) return hit;
  }
  const withoutCode = raw.replace(/\s*[(\[]([A-Za-z]{2}[A-Za-z0-9]{3})[)\]]\s*$/, '');
  const full = norm(withoutCode);
  const bare = norm(withoutCode.replace(/\([^)]*\)/g, ''));
  if (!bare) return null;
  return ports.find(p => norm(p.name) === full) || ports.find(p => norm(p.name) === bare) || ports.find(p => norm(p.name.replace(/\([^)]*\)/g, '')) === bare) || null;
}

export interface PortSearchOptions {
  /** Only these kinds (default: all). */
  kinds?: PortKind[];
  /** Only these country codes, e.g. ['IN']. */
  countries?: string[];
  /** Leave these country codes out (for example ['IN'] when the question is about an overseas port). */
  excludeCountries?: string[];
  limit?: number;
}

/**
 * Search by name or code. Ranking: exact code, code starts with, name starts with, word starts with, name contains,
 * then country / region. Empty query returns the first `limit` entries (India first, then the rest by name).
 */
export function searchPorts(query: string, ports: PortEntry[] = getAllPorts(), opts: PortSearchOptions = {}): PortEntry[] {
  const limit = opts.limit ?? 60;
  let pool = ports;
  if (opts.kinds && opts.kinds.length) pool = pool.filter(p => opts.kinds!.includes(p.kind));
  if (opts.countries && opts.countries.length) pool = pool.filter(p => opts.countries!.includes(p.countryCode));
  if (opts.excludeCountries && opts.excludeCountries.length) pool = pool.filter(p => !opts.excludeCountries!.includes(p.countryCode));
  const q = norm(query);
  const qCode = String(query || '').trim().toUpperCase();
  if (!q) {
    return [...pool]
      .sort((a, b) => (a.countryCode === 'IN' ? 0 : 1) - (b.countryCode === 'IN' ? 0 : 1) || a.name.localeCompare(b.name))
      .slice(0, limit);
  }
  const scored: Array<{ p: PortEntry; score: number }> = [];
  for (const p of pool) {
    const name = norm(p.name);
    const code = p.code.toLowerCase();
    const aka = norm(p.aka || '');
    let score = -1;
    if (p.code && p.code === qCode) score = 100;
    else if (p.code && code.startsWith(q.replace(/ /g, ''))) score = 90;
    else if (name === q) score = 95;
    else if (name.startsWith(q)) score = 80;
    else if (name.split(' ').some(w => w.startsWith(q))) score = 70;
    else if (name.includes(q)) score = 60;
    else if (aka && (aka.split(' ').some(w => w.startsWith(q)) || aka.includes(q))) score = 55;
    else if (norm(p.country).startsWith(q) || norm(p.region).includes(q)) score = 30;
    // Fix 9 C2: the company's own ports (Settings > Ports) come first among equal matches.
    if (score >= 0) scored.push({ p, score: p.custom ? score + 15 : score });
  }
  return scored
    .sort((a, b) => b.score - a.score || (a.p.countryCode === 'IN' ? 0 : 1) - (b.p.countryCode === 'IN' ? 0 : 1) || a.p.name.localeCompare(b.p.name))
    .slice(0, limit)
    .map(s => s.p);
}

/** True for Indian seaports (the ports an Indian forwarder can call at). */
export function isIndianSeaport(p: PortEntry | null | undefined): boolean {
  return !!p && p.countryCode === 'IN' && p.kind === 'Seaport';
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// A company adds a missing port, ICD or CFS (Settings > Ports)
// ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface NewPortInput {
  name: string;
  code?: string;
  country: string; // country name OR 2-letter code
  kind: PortKind;
}

export function resolveCountry(input: string): { code: string; name: string } | null {
  const raw = String(input || '').trim();
  if (!raw) return null;
  const up = raw.toUpperCase();
  if (up.length === 2 && COUNTRY_NAMES[up]) return { code: up, name: COUNTRY_NAMES[up] };
  const found = Object.entries(COUNTRY_NAMES).find(([, name]) => norm(name) === norm(raw));
  return found ? { code: found[0], name: found[1] } : null;
}

export interface NewPortResult {
  ok: boolean;
  error?: string;
  port?: PortEntry;
}

/**
 * Checks a port a Super Admin wants to add. A UN/LOCODE is optional (blank is fine), but when given it must have
 * the right shape (2 letters of the country + 3 letters/digits) and must not belong to another port.
 */
export function validateNewPort(input: NewPortInput, existing: PortEntry[] = getAllPorts()): NewPortResult {
  const name = String(input.name || '').trim().replace(/\s+/g, ' ');
  if (name.length < 2) return { ok: false, error: 'Enter the name of the port, ICD or CFS.' };
  if (!PORT_KINDS.includes(input.kind)) return { ok: false, error: 'Choose the type: Seaport, ICD, CFS or Inland.' };
  const country = resolveCountry(input.country);
  if (!country) return { ok: false, error: 'Choose the country from the list.' };
  const code = String(input.code || '').trim().toUpperCase().replace(/\s+/g, '');
  if (code) {
    if (!/^[A-Z]{2}[A-Z0-9]{3}$/.test(code)) return { ok: false, error: 'UN/LOCODE must be 5 characters: 2 letters of the country and 3 letters or digits (for example INMUN). Leave it blank if you are not sure.' };
    if (code.slice(0, 2) !== country.code) return { ok: false, error: `UN/LOCODE ${code} starts with ${code.slice(0, 2)}, but the country is ${country.name} (${country.code}).` };
    const clash = existing.find(p => p.code === code && p.kind === input.kind);
    if (clash) return { ok: false, error: `${code} is already used by ${clash.name}.` };
  }
  const sameName = existing.find(p => p.countryCode === country.code && p.kind === input.kind && norm(p.name) === norm(name));
  if (sameName) return { ok: false, error: `${sameName.name} is already in the list.` };
  const id = code ? `${code}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}` : `${country.code}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}`;
  return {
    ok: true,
    port: { id: `c-${id}`, code, name, country: country.name, countryCode: country.code, region: country.code === 'IN' ? 'India' : 'Added by company', kind: input.kind, custom: true },
  };
}

/**
 * The port a company works from (its "home port"), taken from the company profile's operating port code
 * (INMUN1 -> Mundra). Returns null when it cannot be read: callers then leave the field blank, they never invent a port.
 */
export function homePortOf(primaryPort: string | null | undefined, ports: PortEntry[] = getAllPorts()): PortEntry | null {
  return findPort(String(primaryPort || '').replace(/\d+$/, ''), ports);
}

/** The company's home port: the operating port saved in its profile (or chosen at sign-up), or null when unknown. */
export function companyHomePort(firm: { primaryPort?: string } | null | undefined, ports: PortEntry[] = getAllPorts()): PortEntry | null {
  let code = String(firm?.primaryPort || '').trim();
  if (!code && typeof localStorage !== 'undefined') {
    try { code = localStorage.getItem('maps_pref_port') || ''; } catch { /* ignore */ }
  }
  return homePortOf(code, ports);
}
