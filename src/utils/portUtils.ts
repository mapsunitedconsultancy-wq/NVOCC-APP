/**
 * Canonical UN/LOCODE lookup & port name formatter so multi-word port names
 * (e.g. "Port of Hamburg", "Jebel Ali", "Nhava Sheva") are never truncated.
 */
export const PORT_LOCODE_MAP: Record<string, string> = {
  mundra: 'INMUN',
  hamburg: 'DEHAM',
  'jebel ali': 'AEJEA',
  jebel: 'AEJEA',
  rotterdam: 'NLRTM',
  'los angeles': 'USLAX',
  'long beach': 'USLGB',
  kandla: 'INIXY',
  'nhava sheva': 'INNSA',
  jnpt: 'INNSA',
  chennai: 'INMAA',
  'port klang': 'MYPKG',
  klang: 'MYPKG',
  colombo: 'LKCMB',
  dubai: 'AEDXB',
  sohar: 'OMSOH',
  'khor fakkan': 'AEKLF',
  jeddah: 'SAJED',
  singapore: 'SGSIN',
  antwerp: 'BEANR',
  felixstowe: 'GBFXT',
  durban: 'ZADUR',
  shanghai: 'CNSHA',
  ningbo: 'CNNGB',
  busan: 'KRPUS',
  tokyo: 'JPTYO',
  yokohama: 'JPYOK',
};

/**
 * B15: resolve a port's 5-letter UN/LOCODE from a saved code (if already a clean LOCODE) or, failing that, from the
 * port name via PORT_LOCODE_MAP. Returns '' when neither is known — the caller must not invent one (R-c).
 */
export function resolvePortLocode(name?: string, code?: string): string {
  const c = (code || '').replace(/[^A-Za-z]/g, '').toUpperCase();
  if (/^[A-Z]{5}$/.test(c)) return c;
  const lower = (name || '').trim().toLowerCase();
  if (!lower) return '';
  const matched = Object.entries(PORT_LOCODE_MAP).find(([key]) => lower.includes(key));
  return matched ? matched[1] : '';
}

export function sanitizePortText(raw?: string): string {
  let clean = (raw || '').trim();
  if (!clean) return '';
  // Collapse duplicated trailing UN/LOCODE like "MUNDRA (INMUN) (INMUN)" or truncated "(ROTTE" / "(ROTTE)"
  clean = clean
    .replace(/\(([A-Z]{5})\)\s*\(\1\)/gi, '($1)')
    .replace(/\(\s*Rotte[a-z]*\s*\)?/gi, '(NLRTM)')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return clean;
}

/**
 * Resolves a human-readable port display string with optional UN/LOCODE,
 * preserving full multi-word port names (never calling .split(' ')[0]) and preventing doubled codes.
 */
export function getPortDisplayName(portName?: string, portCode?: string): string {
  const cleanName = sanitizePortText(portName);
  const cleanCode = (portCode || '').trim().toUpperCase();

  if (!cleanName) {
    return cleanCode ? cleanCode : '—';
  }

  // Already contains a parenthesized 5-letter LOCODE like "Port of Hamburg (DEHAM)"
  if (/\([A-Z]{5}\)/.test(cleanName)) {
    return cleanName;
  }

  if (/^[A-Z]{5}$/.test(cleanCode)) {
    return `${cleanName} (${cleanCode})`;
  }

  const lower = cleanName.toLowerCase();
  const matched = Object.entries(PORT_LOCODE_MAP).find(([key]) => lower.includes(key));
  return matched ? `${cleanName} (${matched[1]})` : cleanName;
}

/**
 * Strips any parenthesized/country suffix cleanly without breaking multi-word port names
 * like "Port of Hamburg" or "Jebel Ali" (used in compact Delivery Order fields).
 */
export function getFullPortLabel(portName?: string, fallbackCode?: string): string {
  const withoutParens = (portName || '').replace(/\s*\([^)]*\)/g, '').split(',')[0].trim();
  return withoutParens || (fallbackCode || '').trim() || '—';
}
