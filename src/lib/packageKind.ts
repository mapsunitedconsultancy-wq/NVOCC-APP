/**
 * Round 11c fix 5 (E1): the package kind ("Drums", "Bags", ...) is chosen next to the package count, saved with the job, and
 * printed as "<count> <kind>" everywhere packages print. There is no default kind: "Bags on Pallets" was the old wizard default
 * and is read as "no kind chosen", so an old record prints "<count> Packages".
 */
export const PACKAGE_KINDS = ['Drums', 'Bags', 'Cartons', 'Pallets', 'Bundles', 'Crates', 'Bales', 'Coils', 'Rolls', 'Packages'] as const;
export const PACKAGE_KIND_OTHER = 'Other';
export const LEGACY_DEFAULT_KIND = 'Bags on Pallets';

const SINGULAR: Record<string, string> = {
  drum: 'Drums', bag: 'Bags', carton: 'Cartons', pallet: 'Pallets', bundle: 'Bundles', crate: 'Crates', bale: 'Bales', coil: 'Coils', roll: 'Rolls', package: 'Packages', pkg: 'Packages', pkgs: 'Packages',
};

const isLegacy = (v: string) => v.trim().toLowerCase() === LEGACY_DEFAULT_KIND.toLowerCase();

/** The kind to store/print: a listed kind in its standard spelling, the typed text for "Other", '' for nothing chosen (or the old default). */
export function canonicalPackageKind(raw?: string | null): string {
  const v = String(raw ?? '').trim();
  if (!v || isLegacy(v)) return '';
  const known = PACKAGE_KINDS.find(k => k.toLowerCase() === v.toLowerCase());
  if (known) return known;
  const s = SINGULAR[v.toLowerCase()];
  if (s) return s;
  return v;
}

/** "80 Drums", or "80 Packages" when no kind was entered. Empty when there is no count. */
export function formatPackages(count: number | string | undefined | null, kind?: string | null): string {
  const n = String(count ?? '').trim();
  if (!n || n === '0') return '';
  return `${n} ${canonicalPackageKind(kind) || 'Packages'}`;
}

/** A stored "<count> <kind>" text with the old default kind removed ("80 Bags on Pallets" -> "80 Packages"). */
export function cleanPackagesText(text?: string | null): string {
  const t = String(text ?? '');
  return t.replace(/\bbags\s+on\s+pallets\b/gi, m => (m === m.toUpperCase() ? 'PACKAGES' : 'Packages'));
}

/** Splits "80 Drums" into its count and kind. */
export function splitPackagesText(text?: string | null): { count: string; kind: string } {
  const m = String(text ?? '').trim().match(/^([\d,]+)\s*(.*)$/);
  if (!m) return { count: '', kind: canonicalPackageKind(text) };
  return { count: m[1].replace(/,/g, ''), kind: canonicalPackageKind(m[2]) };
}

/** What a select shows for a stored kind: a listed kind, or "Other" with the typed text. */
export function kindSelectState(stored?: string | null): { select: string; other: string } {
  const k = canonicalPackageKind(stored);
  if (!k) return { select: '', other: '' };
  return (PACKAGE_KINDS as readonly string[]).includes(k) ? { select: k, other: '' } : { select: PACKAGE_KIND_OTHER, other: k };
}

/**
 * Fix 9 D9: the packages text for a Cargo Manifest line. The kind comes from the container line, then the B/L text, then
 * the job; with a count but no kind it prints "<count> Packages" and `kindMissing` is true so the screen can warn.
 */
export function manifestPackages(
  count: number | string | undefined | null,
  kind?: string | null,
  fallbackText?: string | null,
  jobKind?: string | null
): { text: string; kindMissing: boolean } {
  const fb = splitPackagesText(cleanPackagesText(fallbackText));
  const n = String(count ?? '').trim() || fb.count;
  if (!n || n === '0') return { text: '', kindMissing: false };
  const k = canonicalPackageKind(kind) || fb.kind || canonicalPackageKind(jobKind);
  return { text: `${n} ${k || 'Packages'}`, kindMissing: !k };
}
