/**
 * Fix 9 D16: Sailing Hub reads. An HBL row shows its own job's containers; the departure date falls back to the jobs'
 * when the sailing has none; the new-sailing HBL picker lists only HBLs that fit the vessel, voyage, POL and direction
 * and that are not on another sailing. Nothing is invented: no "1 Container", no made-up dates.
 */
import type { HBL, Sailing, Shipment } from '../types';
import { isImportJob } from './importRoute';
import { sailingKey } from './sailingKey';

const norm = (v?: string | null) => String(v || '').trim().toUpperCase().replace(/\s+/g, ' ');
// Fix 11 C4: the one sailing key ("V.012E" = "012 E")
const vkey = (vessel?: string | null, voyage?: string | null) => sailingKey(vessel, voyage);

export function hblJob(hbl: Pick<HBL, 'shipmentId' | 'hblNumber'>, shipments: Shipment[]): Shipment | undefined {
  return (shipments || []).find(s => s.id === hbl.shipmentId) || (shipments || []).find(s => norm(s.hblNo) && norm(s.hblNo) === norm(hbl.hblNumber));
}

/** The HBL's container numbers, else its job's; '—' when neither has any. */
export function hblBoxesText(hbl: Pick<HBL, 'shipmentId' | 'hblNumber' | 'containers'>, shipments: Shipment[]): string {
  const own = (hbl.containers || []).map(c => String(c?.containerNumber || '').trim()).filter(Boolean);
  if (own.length) return own.join(', ');
  const job = hblJob(hbl, shipments);
  const jobBoxes = (job?.containers || []).map(c => String(c?.containerNumber || '').trim()).filter(Boolean);
  return jobBoxes.length ? jobBoxes.join(', ') : '—';
}

/** ATD, else ETD of the sailing, else the first ATD / ETD on its jobs; '' when none was entered. */
export function sailingDepartureDate(s: Pick<Sailing, 'atd' | 'etd' | 'vesselName' | 'voyageNo'>, shipments: Shipment[]): string {
  const own = String(s.atd || s.etd || '').trim();
  if (own) return own;
  const key = vkey(s.vesselName, s.voyageNo);
  for (const j of shipments || []) {
    if (j.deleted_at || (j.status as string) === 'cancelled' || vkey(j.vesselName, j.voyageNumber) !== key) continue;
    const d = String((j as any).atd || j.etd || '').trim();
    if (d) return d;
  }
  return '';
}

export interface HblCandidate { hbl: HBL; reason: string }

/**
 * HBLs for a new sailing: same vessel + voyage, same POL, same direction (an Indian POL = export) and not on another
 * live sailing. `other` lists the rest with the reason it does not fit.
 */
export function sailingHblCandidates(
  form: { vesselName: string; voyageNo: string; polCode: string },
  hbls: HBL[],
  shipments: Shipment[],
  sailings: Sailing[]
): { fit: HBL[]; other: HblCandidate[] } {
  const key = vkey(form.vesselName, form.voyageNo);
  const pol = norm(form.polCode);
  const exportSide = pol ? pol.startsWith('IN') : true;
  const onSailing = new Map<string, string>();
  for (const s of sailings || []) {
    if ((s.status as string) === 'CANCELLED') continue;
    for (const id of s.hblIds || []) onSailing.set(id, `${s.vesselName} ${s.voyageNo}`);
  }
  const fit: HBL[] = [];
  const other: HblCandidate[] = [];
  for (const h of hbls || []) {
    if ((h.status as string) === 'Cancelled') continue;
    const job = hblJob(h, shipments);
    const reasons: string[] = [];
    if (!norm(form.vesselName) || !norm(form.voyageNo)) reasons.push('vessel / voyage not typed yet');
    else if (vkey(h.oceanVessel || job?.vesselName, h.voyageNo || job?.voyageNumber) !== key) reasons.push('other vessel / voyage');
    const hPol = norm(h.polCode || job?.polCode);
    if (pol && hPol && hPol !== pol) reasons.push(`POL ${hPol}`);
    if (job && isImportJob(job) === exportSide) reasons.push(exportSide ? 'import job' : 'export job');
    const on = onSailing.get(h.id);
    if (on) reasons.push(`already on sailing ${on}`);
    if (reasons.length === 0) fit.push(h); else other.push({ hbl: h, reason: reasons.join(', ') });
  }
  return { fit, other };
}

/**
 * Fix 9 D24: the LCL manifest header's vessel and voyage come from the sailing record that matches the MBL's
 * "vessel / voyage" text; with no matching sailing the voyage stays blank (never the last word of the text).
 */
export function lclManifestVoyage(mblVesselVoyage: string | undefined, sailings: Sailing[]): { vessel: string; voyage: string; fromSailing: boolean } {
  const vv = norm(mblVesselVoyage);
  if (!vv) return { vessel: '', voyage: '', fromSailing: false };
  const s = (sailings || []).find(x => norm(x.vesselName) && norm(x.voyageNo) && vv.includes(norm(x.vesselName)) && vv.includes(norm(x.voyageNo)));
  if (s) return { vessel: s.vesselName, voyage: s.voyageNo, fromSailing: true };
  return { vessel: String(mblVesselVoyage || '').trim(), voyage: '', fromSailing: false };
}
