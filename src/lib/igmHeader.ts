/**
 * Round 11 fix 1 (Part B 8): IGM header fields come from the company's own import job / MBL for the
 * record, and the vessel name is the vessel only (the pasted agent line is split into
 * vessel / voyage / ETA). Nothing is invented: a field the records do not have stays blank.
 */
import { parseVesselLine, parseManifestDate, formatDocDate } from './manifestDocs';

export interface IgmHeaderRecord {
  /** Origin port saved on the IGM record itself (manual line form). */
  originPortCode?: string;
  originPortName?: string;
  vesselVoyage?: string;
  vesselName?: string;
  voyageNumber?: string;
  eta?: string;
  agentOrigin?: string;
  consignments?: Array<{ mblNumber?: string; hblNumber?: string }>;
}

export interface IgmHeaderSources {
  mbls: Array<{
    mblNumber: string;
    carrierName?: string;
    vesselVoyage?: string;
    pol?: string;
    pod?: string;
    eta?: string;
    linkedHbls?: string[];
  }>;
  shipments: Array<{
    id?: string;
    jobType?: string;
    originPortCode?: string;
    originPortName?: string;
    mblNo?: string;
    hblNo?: string;
    carrierName?: string;
    vesselName?: string;
    voyageNumber?: string;
    polCode?: string;
    polName?: string;
    podCode?: string;
    podName?: string;
    eta?: string;
    overseasAgentName?: string;
  }>;
}

export interface IgmHeader {
  carrierName: string;
  vesselName: string;
  voyageNumber: string;
  eta: string;
  polCode: string;
  polName: string;
  podCode: string;
  podName: string;
  overseasAgentName: string;
  /** true when no overseas port of loading is known: the print shows a red "Port of loading missing" flag. */
  polMissing: boolean;
}

const s = (v: unknown) => String(v ?? '').trim();
const upper = (v: unknown) => s(v).toUpperCase();

/** "Jebel Ali (AEJEA)" -> { code: "AEJEA", name: "Jebel Ali" } ; "AEJEA" -> { code: "AEJEA", name: "" } */
export function splitPort(raw?: string): { code: string; name: string } {
  const v = s(raw);
  if (!v) return { code: '', name: '' };
  const m = /^(.*?)\s*\(([A-Z]{5})\)\s*$/.exec(v);
  if (m) return { code: m[2], name: m[1].trim() };
  if (/^[A-Z]{5}$/.test(v)) return { code: v, name: '' };
  return { code: '', name: v };
}

const normEta = (raw: string): string => {
  const d = parseManifestDate(raw);
  return d ? formatDocDate(d) : '';
};

export function resolveIgmHeader(record: IgmHeaderRecord, src: IgmHeaderSources): IgmHeader {
  const consignments = record.consignments || [];
  const mblNos = consignments.map(c => upper(c.mblNumber)).filter(Boolean);
  const hblNos = consignments.map(c => upper(c.hblNumber)).filter(Boolean);

  // The company's own import job for this manifest: by MBL first, then by HBL
  const job =
    src.shipments.find(sh => sh.jobType === 'Import' && mblNos.includes(upper(sh.mblNo))) ||
    src.shipments.find(sh => sh.jobType === 'Import' && hblNos.includes(upper(sh.hblNo)));
  const mbl =
    src.mbls.find(m => mblNos.includes(upper(m.mblNumber))) ||
    src.mbls.find(m => (m.linkedHbls || []).some(h => hblNos.includes(upper(h))));

  // The vessel text may be the whole pasted line: split it
  const parsed = parseVesselLine(record.vesselName || record.vesselVoyage);
  const mblVessel = parseVesselLine(mbl?.vesselVoyage);

  const vesselName = parsed.vessel || upper(job?.vesselName) || mblVessel.vessel;
  const voyageNumber = parsed.voyage || upper(record.voyageNumber).replace(/^V\.?\s*/, '') || upper(job?.voyageNumber) || mblVessel.voyage;
  const eta =
    normEta(s(record.eta)) || parsed.eta || normEta(s(job?.eta)) || normEta(s(mbl?.eta)) || mblVessel.eta;

  const pod = job?.podCode || job?.podName ? { code: s(job?.podCode), name: s(job?.podName) } : splitPort(mbl?.pod);

  // Box 5 is the LAST FOREIGN port of loading. It comes from the origin port saved on the record or the import job,
  // then from the job's / MBL's port of loading. It is never the company's own port: a port in India, or the same port as
  // the discharge port, cannot be where an import loaded, so it is left blank and flagged instead of being guessed.
  const originCandidates: Array<{ code: string; name: string }> = [
    { code: s(record.originPortCode), name: s(record.originPortName) },
    { code: s(job?.originPortCode), name: s(job?.originPortName) },
    { code: s(job?.polCode), name: s(job?.polName) },
    splitPort(mbl?.pol),
  ];
  const isForeign = (p: { code: string; name: string }) => {
    if (!p.code && !p.name) return false;
    if (p.code && /^IN/i.test(p.code)) return false;
    if (p.code && pod.code && p.code.toUpperCase() === pod.code.toUpperCase()) return false;
    if (!p.code && p.name && pod.name && p.name.toLowerCase() === pod.name.toLowerCase()) return false;
    if (/\bindia\b/i.test(p.name)) return false;
    return true;
  };
  const pol = originCandidates.find(isForeign) || { code: '', name: '' };

  return {
    carrierName: s(job?.carrierName) || s(mbl?.carrierName),
    vesselName,
    voyageNumber,
    eta,
    polCode: pol.code,
    polName: pol.name,
    polMissing: !pol.code && !pol.name,
    podCode: pod.code,
    podName: pod.name,
    overseasAgentName: s(job?.overseasAgentName) || (/^overseas agent \(verified entry\)$/i.test(s(record.agentOrigin)) ? '' : s(record.agentOrigin)),
  };
}
