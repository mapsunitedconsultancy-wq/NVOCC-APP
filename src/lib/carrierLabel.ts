/**
 * One way to write a carrier on screen: "Name (CODE)" with the code shown ONCE,
 * even if the saved carrier name already contains it (fixes "(MAEU) (MAEU)").
 */
const KNOWN_SCAC_BY_CARRIER: Array<{ re: RegExp; scac: string; prefixes: string[]; display: string }> = [
  { re: /HAPAG/i, scac: 'HLCU', prefixes: ['HLCU', 'HLXU', 'HLC'], display: 'Hapag-Lloyd' },
  { re: /MAERSK/i, scac: 'MAEU', prefixes: ['MAEU', 'MAER', 'MSKU', 'MRKU', 'MAES'], display: 'Maersk' },
  { re: /\bMSC\b|MEDITERRANEAN/i, scac: 'MSCU', prefixes: ['MSCU', 'MEDU', 'MSC'], display: 'MSC' },
  { re: /\bCMA\b/i, scac: 'CMDU', prefixes: ['CMDU', 'CMAU', 'CMA'], display: 'CMA CGM' },
  { re: /\bONE\b|OCEAN\s+NETWORK\s+EXPRESS/i, scac: 'ONEY', prefixes: ['ONEY', 'ONEU', 'ONE'], display: 'ONE' },
];

/**
 * B19: one carrier name per line across filters, reports and lanes — "Maersk" and "Maersk Line" collapse to one
 * entry, "MSC" and "Mediterranean Shipping Company (MSC)" to one. Display only (R-g): saved records are untouched.
 * A recognised carrier returns its standard display name; any other name keeps its words but drops the
 * company-type suffix and any parenthesised code so trivial variants ("Wan Hai Line" / "Wan Hai Lines") merge.
 */
export function canonicalCarrierName(name?: string, code?: string): string {
  const n = (name || '').trim();
  const c = (code || '').trim().toUpperCase();
  const known = KNOWN_SCAC_BY_CARRIER.find(k => k.re.test(n) || (c && k.prefixes.some(p => c.startsWith(p))));
  if (known) return known.display;
  const generic = n
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\b(lines?|shipping|container|co|company|ltd|limited|pvt|private|gmbh|corp|corporation)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return generic || c || n;
}

/** The grouping key for B19 — case-insensitive canonical name (spaces removed). "ALL" stays "ALL". */
export function canonicalCarrierKey(name?: string, code?: string): string {
  if (String(name || '').trim().toUpperCase() === 'ALL') return 'ALL';
  return canonicalCarrierName(name, code).toLowerCase().replace(/\s+/g, '');
}

/**
 * B25: the carrier code shown is the real 4-letter SCAC, not a booking-office code like "MAER-MUM". A code that is
 * already a clean SCAC is kept; a recognisable carrier's office / dirty code is replaced by its standard SCAC; an
 * unrecognised code is shown as typed (we never invent one).
 */
export function canonicalScac(name?: string, code?: string): string {
  const c = (code || '').trim().toUpperCase();
  const n = (name || '').trim();
  const isCleanScac = /^[A-Z]{4}$/.test(c);
  const known = KNOWN_SCAC_BY_CARRIER.find(k => k.re.test(n) || (c && k.prefixes.some(p => c.startsWith(p))));
  if (known) {
    // A clean, already-correct SCAC for this carrier is left untouched; anything else becomes the standard SCAC.
    if (isCleanScac && known.prefixes.includes(c)) return c;
    return known.scac;
  }
  return c;
}

export function formatCarrierLabel(name?: string, code?: string): string {
  let base = (name || '').trim();
  const c = (code || '').trim();
  if (!c) return base;
  // Never glue a conflicting booking-time carrier code onto a different MBL carrier name (e.g. "Hapag-Lloyd (MAER-MUN)")
  const upperCode = c.toUpperCase();
  const codeOwner = KNOWN_SCAC_BY_CARRIER.find(k => k.prefixes.some(p => upperCode.startsWith(p)));
  if (codeOwner && base && !codeOwner.re.test(base)) {
    return base;
  }
  // B25: show the real SCAC rather than an office code.
  const displayCode = canonicalScac(base, c);
  const escaped = c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  base = base.replace(new RegExp(`\\s*\\(\\s*${escaped}\\s*\\)`, 'gi'), '').trim();
  return `${base} (${displayCode})`;
}

/** Short carrier name for dense table rows: "Ocean Network Express (ONE)" -> "ONE". */
export function shortCarrierName(name?: string, code?: string): string {
  const n = (name || '').trim();
  const c = (code || '').trim().toUpperCase();
  if (c === 'ONEY' || /\bONE\b|OCEAN\s+NETWORK\s+EXPRESS/i.test(n)) return 'ONE';
  if (c === 'CMDU' || /\bCMA\b/i.test(n)) return 'CMA CGM';
  if (c === 'HLCU' || /HAPAG/i.test(n)) return 'Hapag-Lloyd';
  if (c === 'MAEU' || c === 'MSKU' || /MAERSK/i.test(n)) return 'Maersk';
  if (c === 'MEDU' || /\bMSC\b/i.test(n)) return 'MSC';
  return n.split(' ')[0] || c || '—';
}
