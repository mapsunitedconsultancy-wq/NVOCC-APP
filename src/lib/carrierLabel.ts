/**
 * One way to write a carrier on screen: "Name (CODE)" with the code shown ONCE,
 * even if the saved carrier name already contains it (fixes "(MAEU) (MAEU)").
 */
export function formatCarrierLabel(name?: string, code?: string): string {
  let base = (name || '').trim();
  const c = (code || '').trim();
  if (!c) return base;
  const escaped = c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  base = base.replace(new RegExp(`\\s*\\(\\s*${escaped}\\s*\\)`, 'gi'), '').trim();
  return `${base} (${c})`;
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
