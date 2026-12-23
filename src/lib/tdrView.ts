/**
 * Round 11c (F10): the TDR / Onboard List screen.
 *
 *   - The voyage picker lists every voyage that has jobs: the saved sailings, plus any vessel / voyage that only
 *     appears on a job or HBL (it is shown with the job's own ports and dates).
 *   - "Send to Agent" goes to the overseas agent of the jobs on that voyage (Party Master e-mail). There is no
 *     prefilled outside address: with no agent e-mail the field is blank and sending is disabled.
 *   - Dates read DD-MMM-YYYY and container numbers are shown as 11 letters/digits, in one format.
 */
import type { Sailing } from '../types';
import { formatDocDate, parseManifestDate } from './manifestDocs';
import { isImportJob } from './importRoute.ts';
import { getNormalizedHblContainers, getVoyageLinkedHbls } from './voyageReadiness';

type Rec = Record<string, any>;

const norm = (v?: string | null) => String(v || '').trim().toUpperCase().replace(/\s+/g, ' ');

export function voyageKey(vessel?: string | null, voyage?: string | null): string {
  return `${norm(vessel)}|${norm(voyage)}`;
}

/** R4: only outbound (export) voyages: a voyage whose port of loading is outside India, or that belongs to an import job, is not listed. */
const isForeignPort = (code?: string | null) => {
  const c = String(code || '').trim().toUpperCase();
  return c.length >= 2 && !c.startsWith('IN');
};

export function tdrVoyages(sailings: Sailing[], shipments: Rec[], hbls: Rec[]): Sailing[] {
  const out: Sailing[] = (sailings || []).filter(s => !isForeignPort(s.polCode));
  const known = new Set(out.map(s => voyageKey(s.vesselName, s.voyageNo)));
  const importJobIds = new Set((shipments || []).filter(j => isImportJob(j)).map(j => j.id));
  const add = (j: Rec, vessel: string, voyage: string) => {
    const key = voyageKey(vessel, voyage);
    if (!vessel.trim() || !voyage.trim() || known.has(key)) return;
    known.add(key);
    out.push({
      id: `voyage:${key}`,
      vesselName: vessel.trim(),
      voyageNo: voyage.trim(),
      carrierName: j.carrierName || '',
      slotOperatorName: '',
      polCode: j.polCode || '',
      polName: j.polName || j.portOfLoading || '',
      podCode: j.podCode || '',
      podName: j.podName || j.portOfDischarge || '',
      etd: j.etd || '',
      atd: j.atd || undefined,
      eta: j.eta || '',
      docCutoff: '', vgmCutoff: '', cyCutoff: '', customsCutoff: '',
      status: 'OPEN',
      hblIds: [],
    } as Sailing);
  };
  for (const s of shipments || []) {
    if (s.status === 'cancelled' || s.deleted_at || isImportJob(s)) continue;
    add(s, s.vesselName || '', s.voyageNumber || '');
  }
  for (const h of hbls || []) {
    if (importJobIds.has(h.shipmentId) || isForeignPort(h.polCode)) continue;
    add(h, h.oceanVessel || '', h.voyageNo || '');
  }
  return out;
}

/**
 * B4: the TDR and Cargo Manifest pickers list only outbound voyages that really have containers: a linked HBL with containers,
 * a job on the voyage with containers, or containers on an MBL of the voyage. An empty voyage is left out.
 */
export function voyageHasContainers(sailing: Sailing, state: { hbls?: Rec[]; mbls?: Rec[]; shipments?: Rec[] }): boolean {
  const linked = getVoyageLinkedHbls(sailing, { hbls: (state.hbls || []) as any, mbls: (state.mbls || []) as any, shipments: (state.shipments || []) as any });
  if (linked.some(h => getNormalizedHblContainers(h).some(c => String(c.containerNumber || '').trim()))) return true;
  const key = voyageKey(sailing.vesselName, sailing.voyageNo);
  for (const j of state.shipments || []) {
    if (j.status === 'cancelled' || j.deleted_at || isImportJob(j)) continue;
    if (voyageKey(j.vesselName, j.voyageNumber) !== key) continue;
    if ((j.containers || []).some((c: Rec) => String(c?.containerNumber || '').trim())) return true;
  }
  const sVessel = norm(sailing.vesselName);
  const sVoy = norm(sailing.voyageNo);
  for (const m of state.mbls || []) {
    const vv = norm(m.vesselVoyage);
    if (vv.includes(sVessel) && vv.includes(sVoy) && (m.containerNumbers || []).some((c: string) => String(c || '').trim())) return true;
  }
  return false;
}

/** Fix 9 D9: the Cargo Manifest lists export voyages only: a voyage whose jobs are all import jobs is left out. */
export function cargoManifestVoyages(voyages: Sailing[], shipments: Rec[]): Sailing[] {
  return voyages.filter(v => {
    const key = voyageKey(v.vesselName, v.voyageNo);
    const jobs = (shipments || []).filter(j => !j.deleted_at && j.status !== 'cancelled' && voyageKey(j.vesselName, j.voyageNumber) === key);
    return jobs.length === 0 || jobs.some(j => !isImportJob(j));
  });
}

export function tdrVoyagesWithContainers(sailings: Sailing[], shipments: Rec[], hbls: Rec[], mbls: Rec[] = []): Sailing[] {
  return tdrVoyages(sailings, shipments, hbls).filter(v => voyageHasContainers(v, { hbls, mbls, shipments }));
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmail = (v?: string | null) => EMAIL.test(String(v || '').trim());

/** The agent's e-mail for a voyage: the sailing's own, else the Party Master e-mail of the overseas agent on its jobs. */
export function tdrAgentRecipient(
  sailing: Pick<Sailing, 'vesselName' | 'voyageNo' | 'destinationAgentEmail' | 'destinationAgentName'> | undefined,
  shipments: Rec[],
  parties: Rec[]
): { email: string; name: string } {
  if (!sailing) return { email: '', name: '' };
  if (isEmail(sailing.destinationAgentEmail)) {
    return { email: String(sailing.destinationAgentEmail).trim(), name: sailing.destinationAgentName || '' };
  }
  const key = voyageKey(sailing.vesselName, sailing.voyageNo);
  for (const s of shipments || []) {
    if (voyageKey(s.vesselName, s.voyageNumber) !== key || s.status === 'cancelled') continue;
    const party = (parties || []).find(p => !p.deleted_at && (p.id === s.agentId || (s.agentName && norm(p.name) === norm(s.agentName))));
    if (party && isEmail(party.email)) return { email: String(party.email).trim(), name: party.name };
  }
  return { email: '', name: sailing.destinationAgentName || '' };
}

export function tdrDateText(raw?: string | null): string {
  const d = parseManifestDate(raw);
  return d ? formatDocDate(d) : String(raw || '').trim();
}

export function tdrContainerText(raw?: string | null): string {
  return String(raw || '').replace(/[\s-]/g, '').toUpperCase();
}
