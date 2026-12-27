/**
 * Round 11c fix 5 (G6): an IMPORT voyage offers IGM / Arrival Notice / DO, never the export outputs (EGM, TDR).
 * A voyage is an import when every job booked on it is an import; with no jobs yet, when it loads overseas and discharges in India.
 */
type Rec = Record<string, any>;
const norm = (v?: string) => String(v ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
const voy = (v?: string) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export function isImportSailing(sailing: Rec, shipments: Rec[]): boolean {
  const jobs = (shipments || []).filter(j => !j.deleted_at && norm(j.vesselName) === norm(sailing.vesselName) && voy(j.voyageNumber) === voy(sailing.voyageNo));
  if (jobs.length > 0) return jobs.every(j => j.jobType === 'Import');
  const pol = String(sailing.polCode || '').toUpperCase();
  const pod = String(sailing.podCode || '').toUpperCase();
  return Boolean(pol && pod) && !pol.startsWith('IN') && pod.startsWith('IN');
}

/**
 * B15: the EGM picker and the quote sailing list offer only EXPORT voyages whose POL is a real Indian load port
 * (an export loads in India). Import voyages and voyages with no POL are left out, so an import sailing saved as
 * INMUN -> INMUN never appears as an export option. Display/selection only (R-g): saved sailings are untouched.
 */
export function exportSailingOptions<T extends Rec>(sailings: T[], shipments: Rec[]): T[] {
  return (sailings || []).filter(sl => {
    if (isImportSailing(sl, shipments)) return false;
    const pol = String(sl.polCode || '').trim().toUpperCase();
    const pod = String(sl.podCode || '').trim().toUpperCase();
    // An export loads in India and discharges elsewhere; POL must be present and not equal to POD.
    if (!pol || !pol.startsWith('IN')) return false;
    if (pod && pol === pod) return false;
    return true;
  });
}

export type SailingOutput = { key: string; label: string; view: string };

/** The output buttons of a voyage card. Export keeps EGM, TDR, Manifest; import has IGM, Arrival Notice, DO, Manifest. */
export function sailingOutputs(isImport: boolean): SailingOutput[] {
  return isImport
    ? [
        { key: 'igm', label: '1. IGM', view: 'import_manifest' },
        { key: 'arrival', label: '2. Arrival Notice', view: 'arrival_notices' },
        { key: 'do', label: '3. Delivery Order', view: 'delivery_orders' },
        { key: 'manifest', label: '4. Manifest', view: 'cargo_manifest' },
      ]
    : [
        { key: 'egm', label: '1. EGM', view: 'export_manifest' },
        { key: 'tdr', label: '2. TDR List', view: 'tdr' },
        { key: 'manifest', label: '3. Manifest', view: 'cargo_manifest' },
      ];
}
