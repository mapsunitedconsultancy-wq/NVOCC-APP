/**
 * Round 11b: shared list of ports for VGM / EGM / IGM pickers.
 * A later round may replace the list behind this helper; every manifest screen
 * reads from here so one change updates them all.
 *
 * Kandla (INIXY) is available as a POL for EGM/VGM; the list is neither
 * company-branded nor hardcoded to a single hub.
 */

export interface ManifestPortOption {
  code: string;
  name: string;
  country: string;
  /** True if the port may act as POL for exports (EGM / VGM). */
  isIndian: boolean;
}

export const MANIFEST_PORTS: ManifestPortOption[] = [
  { code: 'INMUN', name: 'Mundra', country: 'India', isIndian: true },
  { code: 'INIXY', name: 'Kandla', country: 'India', isIndian: true },
  { code: 'INNSA', name: 'Nhava Sheva', country: 'India', isIndian: true },
  { code: 'INPAV', name: 'Pipavav', country: 'India', isIndian: true },
  { code: 'INHZR', name: 'Hazira', country: 'India', isIndian: true },
  { code: 'INMAA', name: 'Chennai', country: 'India', isIndian: true },
  { code: 'INCOK', name: 'Cochin', country: 'India', isIndian: true },
  { code: 'INCCU', name: 'Kolkata', country: 'India', isIndian: true },
  { code: 'INVTZ', name: 'Visakhapatnam', country: 'India', isIndian: true },
  { code: 'INTUT', name: 'Tuticorin', country: 'India', isIndian: true },
  { code: 'AEJEA', name: 'Jebel Ali', country: 'UAE', isIndian: false },
  { code: 'AEDXB', name: 'Dubai', country: 'UAE', isIndian: false },
  { code: 'OMSOH', name: 'Sohar', country: 'Oman', isIndian: false },
  { code: 'SAJED', name: 'Jeddah', country: 'Saudi Arabia', isIndian: false },
  { code: 'DEHAM', name: 'Hamburg', country: 'Germany', isIndian: false },
  { code: 'NLRTM', name: 'Rotterdam', country: 'Netherlands', isIndian: false },
  { code: 'BEANR', name: 'Antwerp', country: 'Belgium', isIndian: false },
  { code: 'SGSIN', name: 'Singapore', country: 'Singapore', isIndian: false },
  { code: 'MYPKG', name: 'Port Klang', country: 'Malaysia', isIndian: false },
  { code: 'LKCMB', name: 'Colombo', country: 'Sri Lanka', isIndian: false },
  { code: 'CNSHA', name: 'Shanghai', country: 'China', isIndian: false },
  { code: 'CNNGB', name: 'Ningbo', country: 'China', isIndian: false },
  { code: 'USLAX', name: 'Los Angeles', country: 'USA', isIndian: false },
];

/** POL list for EGM / VGM (every Indian port, Kandla INIXY included). */
export function listIndianPols(): ManifestPortOption[] {
  return MANIFEST_PORTS.filter(p => p.isIndian);
}

/** POD list for EGM (every overseas port). */
export function listOverseasPorts(): ManifestPortOption[] {
  return MANIFEST_PORTS.filter(p => !p.isIndian);
}

/** Formats a port as "Name (LOCODE)" or '—' if unknown. */
export function formatPortLabel(code: string): string {
  const p = MANIFEST_PORTS.find(x => x.code.toUpperCase() === (code || '').trim().toUpperCase());
  return p ? `${p.name} (${p.code})` : (code || '—');
}

/** Finds a port by code (case-insensitive). */
export function findManifestPort(code?: string | null): ManifestPortOption | undefined {
  const c = (code || '').trim().toUpperCase();
  if (!c) return undefined;
  return MANIFEST_PORTS.find(p => p.code.toUpperCase() === c);
}

export const POL_MISSING_LABEL = 'POL missing';

/**
 * B15: the POL shown on a cargo manifest row. A real voyage never loads and discharges at the same port (the app's
 * own H7 rule), so when the resolved POL locode equals the POD locode — the symptom of an import sailing whose POL
 * was defaulted to the Indian discharge port (INMUN -> INMUN) — the manifest and its CSV show "POL missing" rather
 * than repeating the discharge port. Display only (R-g): the saved sailing is untouched.
 */
export function manifestPolDisplay(polDisplay: string, podDisplay: string): string {
  const loc = (s: string) => (String(s || '').match(/\(([A-Z]{5})\)/)?.[1] || String(s || '').replace(/[^A-Za-z]/g, '')).toUpperCase();
  const pol = String(polDisplay || '').trim();
  if (!pol || pol === '—') return POL_MISSING_LABEL;
  const pl = loc(pol);
  const pd = loc(podDisplay);
  if (pl && pd && pl === pd) return POL_MISSING_LABEL;
  return pol.toUpperCase();
}
