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
