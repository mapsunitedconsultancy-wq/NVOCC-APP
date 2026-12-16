/**
 * Round 11c fix 2 (Part 1.6): work out the POL and POD a job should show on every screen (Shipments Register,
 * job detail, tracking, public tracker, MBL, HBL, DO, DSR, Customer Portal).
 *
 * For an IMPORT job: POL is the overseas origin port (originPortName / MBL POL / HBL POL / placeOfReceipt).
 * POD is the Indian port of discharge (podName).
 *
 * For EXPORT (or anything else): POL is polName, POD is podName (unchanged).
 *
 * If the origin port is missing on an import, the UI must show "Origin port missing" (never a default like INMUN).
 */

const INDIAN_PORT_PATTERN = /^IN[A-Z]{3}$/i;

export const ORIGIN_MISSING_LABEL = 'Origin port missing';

export interface JobRouteInput {
  jobType?: string | null;
  direction?: string | null;
  polCode?: string | null;
  polName?: string | null;
  podCode?: string | null;
  podName?: string | null;
  originPortCode?: string | null;
  originPortName?: string | null;
  placeOfReceipt?: string | null;
  mbl?: { polCode?: string | null; polName?: string | null; podCode?: string | null; podName?: string | null } | null;
  hbl?: { polCode?: string | null; portOfLoading?: string | null; podCode?: string | null; portOfDischarge?: string | null } | null;
}

export interface JobRoute {
  isImport: boolean;
  polCode: string;
  polName: string;
  podCode: string;
  podName: string;
  /** True when this is an import and no overseas origin port could be worked out. */
  originMissing: boolean;
}

function isIndianCode(code?: string | null): boolean {
  return Boolean(code && INDIAN_PORT_PATTERN.test(code.trim()));
}

function clean(s?: string | null): string {
  return (s || '').trim();
}

function portKeys(raw?: string | null): { code: string; name: string } {
  const t = clean(raw);
  const code = (t.match(/\(([A-Za-z]{5})\)/)?.[1] || (/^[A-Za-z]{5}$/.test(t) ? t : '')).toUpperCase();
  const name = t.replace(/\s*\([^)]*\)/g, '').replace(/[^A-Za-z]/g, '').toUpperCase();
  return { code, name: /^[A-Z]{5}$/.test(name) && code ? '' : name };
}

/** C3: true when two port texts ("Mundra", "Mundra (INMUN)", "INMUN") are the same port. */
export function isSamePort(a?: string | null, b?: string | null): boolean {
  const x = portKeys(a);
  const y = portKeys(b);
  if (x.code && y.code && x.code === y.code) return true;
  return Boolean(x.name && y.name && x.name === y.name);
}

/** C3: the message shown when a bill of lading would load and discharge at the same port. */
export function samePortMessage(port: string): string {
  return `Port of loading and port of discharge are both ${clean(port)}. A bill of lading needs two different ports: change one of them.`;
}

export function isImportJob(input: Pick<JobRouteInput, 'jobType' | 'direction'>): boolean {
  const j = clean(input.jobType).toLowerCase();
  const d = clean(input.direction).toLowerCase();
  return j === 'import' || d === 'import' || d === 'inbound';
}

export function resolveJobRoute(input: JobRouteInput): JobRoute {
  const importJob = isImportJob(input);
  if (!importJob) {
    return {
      isImport: false,
      polCode: clean(input.polCode),
      polName: clean(input.polName),
      podCode: clean(input.podCode),
      podName: clean(input.podName),
      originMissing: false,
    };
  }

  // Candidate origin (POL on an import), in priority order: explicit origin field, MBL POL, HBL POL, placeOfReceipt.
  // We skip any candidate that is an Indian port code (that would be the POD, not the overseas origin).
  const candidates: Array<{ code: string; name: string }> = [
    { code: clean(input.originPortCode), name: clean(input.originPortName) },
    { code: clean(input.mbl?.polCode), name: clean(input.mbl?.polName) },
    { code: clean(input.hbl?.polCode), name: clean(input.hbl?.portOfLoading) },
    { code: clean(input.polCode), name: clean(input.polName) },
    { code: '', name: clean(input.placeOfReceipt) },
  ];
  let chosen = { code: '', name: '' };
  const podText = clean(input.podName) || clean(input.podCode);
  for (const c of candidates) {
    if (!c.code && !c.name) continue;
    if (c.code && isIndianCode(c.code)) continue; // Indian code is POD, never POL on an import
    // C3: a candidate that is the same port as the Indian POD is not an origin (an import never prints Mundra -> Mundra)
    if (podText && (isSamePort(c.name || c.code, podText) || isSamePort(c.code, clean(input.podCode)))) continue;
    chosen = c;
    break;
  }

  // POD on an import is the Indian port of discharge: prefer the job's own podCode/podName when it is Indian.
  // If polCode happens to be Indian (bad legacy data), promote it to POD.
  let podCode = clean(input.podCode);
  let podName = clean(input.podName);
  if (!isIndianCode(podCode) && isIndianCode(input.polCode)) {
    podCode = clean(input.polCode);
    podName = clean(input.polName);
  }
  if (!podCode && !podName) {
    podCode = clean(input.mbl?.podCode) || clean(input.hbl?.podCode);
    podName = clean(input.mbl?.podName) || clean(input.hbl?.portOfDischarge);
  }

  const originMissing = !chosen.code && !chosen.name;
  return {
    isImport: true,
    polCode: chosen.code,
    polName: chosen.name || (originMissing ? ORIGIN_MISSING_LABEL : chosen.code),
    podCode,
    podName,
    originMissing,
  };
}

/** Short display of an import POL for a register column: either the origin port code or the red "missing" label. */
export function importPolDisplay(input: JobRouteInput): { text: string; missing: boolean } {
  const r = resolveJobRoute(input);
  if (r.isImport && r.originMissing) return { text: ORIGIN_MISSING_LABEL, missing: true };
  const bits = [r.polName, r.polCode].filter(Boolean);
  return { text: bits.length ? bits.join(' (') + (r.polCode ? ')' : '') : '—', missing: false };
}
