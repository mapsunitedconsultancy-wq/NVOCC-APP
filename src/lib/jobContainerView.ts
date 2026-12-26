/**
 * Fix 9 D3 / D15: what the job's Containers tab shows for a box comes from the container record (the same fleet row
 * Container Control shows) and the VGM declaration, not from the copy typed on the booking.
 */
import { resolveVgmTotal } from './vgmCalc';

type Rec = Record<string, any>;
const norm = (s: unknown) => String(s ?? '').replace(/\s+/g, '').toUpperCase();

export interface JobBoxView {
  location: string;
  stage: string;
  /** "EIR Out E-1042" / "EIR In E-1043", or "—" */
  eirText: string;
  /** the declared VGM in kg, or null when there is no VGM declaration for the box */
  vgmKg: number | null;
  /** "Method 1 (weighed)" / "Method 2 (calculated)", or "No VGM declaration" */
  vgmMethod: string;
}

/** The latest VGM declaration of a box (rejected ones are skipped). */
export function vgmForBox(containerNumber: unknown, vgms: Rec[] = [], shipmentId?: string): Rec | undefined {
  const no = norm(containerNumber);
  if (!no) return undefined;
  return [...vgms]
    .filter(v => norm(v.containerNumber) === no && v.status !== 'Rejected' && (!shipmentId || !v.shipmentId || v.shipmentId === shipmentId))
    .sort((a, b) => String(b.updatedAt || b.createdAt || b.weighbridgeDate || '').localeCompare(String(a.updatedAt || a.createdAt || a.weighbridgeDate || '')))[0];
}

export function jobBoxView(jobBox: Rec, fleetRow: Rec | undefined, vgms: Rec[] = [], shipmentId?: string, isImport = false): JobBoxView {
  const r = fleetRow || {};
  const location = String(r.cfsLocation || r.cfsName || jobBox?.currentLocation || '').split(',')[0].trim() || '—';
  const stage = String(r.currentStage || '').trim() || '—';
  const lastEir = [...(r.eirLog || [])].reverse()[0];
  const eirText = lastEir
    ? `EIR ${String(lastEir.direction || '').toUpperCase() === 'IN' ? 'In' : 'Out'}${lastEir.eirNumber ? ` ${lastEir.eirNumber}` : ''}`
    : '—';
  const v = vgmForBox(jobBox?.containerNumber || r.containerNumber, vgms, shipmentId);
  // B13: VGM (SOLAS VI verified gross mass) is an EXPORT requirement — an import box never shows "No VGM declaration".
  if (!v) return { location, stage, eirText, vgmKg: null, vgmMethod: isImport ? '—' : 'No VGM declaration' };
  const total = resolveVgmTotal({
    method: v.method, weighbridgeReadingKg: v.weighbridgeReadingKg, cargoKg: v.cargoWeightKg,
    packingKg: v.packingWeightKg, dunnageKg: v.dunnageWeightKg, tareKg: v.tareWeightKg,
  } as any);
  return {
    location, stage, eirText,
    vgmKg: total.totalKg > 0 ? total.totalKg : null,
    vgmMethod: v.method === 'METHOD_1' ? 'Method 1 (weighed)' : 'Method 2 (calculated)',
  };
}

/** Fix 9 D5: an EIR note as people read it: "EIR E1 (out)" -> "EIR Out E1", "EIR E2 (in)" -> "EIR In E2". Other text is kept. */
export function eirNoteText(notes: unknown): string {
  const t = String(notes ?? '');
  return t.replace(/EIR\s*([A-Za-z0-9\-\/]*)\s*\((out|in)\)/gi, (_m, no: string, dir: string) => `EIR ${dir.toLowerCase() === 'in' ? 'In' : 'Out'}${no ? ` ${no}` : ''}`);
}
