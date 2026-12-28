/**
 * Round 11c fix 3: facts that the HBL, MBL, DO, arrival notice and manifests print, worked out once from the records.
 * Rule: a print shows only what was entered or what a linked record holds. Nothing sample, computed or invented.
 */
import { resolveJobRoute, isImportJob } from './importRoute.ts';
import { candidates } from './listIndex.ts';

type Rec = Record<string, any>;

const clean = (v: unknown): string => (v === undefined || v === null ? '' : String(v)).trim();

/** Placeholder words that must never print (rule 3). */
const PLACEHOLDER_RE = /^(overseas exporter|overseas agent|review required|review|tbd|authorized representative|overseas agent \(verified entry\)|to order of destination agent|jebel ali destination agent|mundra destination agent|—|-)$|^[a-z .'-]+ destination agent\s*(\([^)]*\))?$/i;
export function printable(v: unknown): string {
  const s = clean(v);
  return s && !PLACEHOLDER_RE.test(s) ? s : '';
}
/** "—" for an empty value so a print never shows a blank cell that looks like a bug. */
export function orDash(v: unknown): string {
  return printable(v) || '—';
}

/**
 * C2 / H6: the shipper and consignee an MBL prints.
 *  - Import MBL: shipper = the overseas agent / origin forwarder on the job, consignee = the company itself.
 *  - Export MBL: shipper = the company, consignee = the destination agent on the job (or typed on the MBL).
 * Helper text is never printed; a blank party is returned as '' and the caller warns.
 */
export function mblParties(
  mbl: Rec | undefined | null,
  job: Rec | undefined | null,
  firm: Rec | undefined | null,
  parties: Rec[] = []
): { isImport: boolean; shipper: { name: string; address: string; gstin: string }; consignee: { name: string; address: string; gstin: string }; warnings: string[] } {
  const isImport = isImportJob({ jobType: job?.jobType, direction: job?.direction });
  const ownName = clean(firm?.legalName) || clean(firm?.tradeName);
  const own = { name: ownName, address: clean(firm?.registeredAddress), gstin: clean(firm?.gstin) };
  const isOwn = (n: string) => Boolean(n) && n.toUpperCase() === ownName.toUpperCase();
  const addressOf = (name: string): string => {
    const party = (parties || []).find(p => clean(p.name).toUpperCase() === name.toUpperCase());
    if (!party) return '';
    const addr = clean(party.address);
    const country = clean(party.country);
    return [addr, country && !new RegExp(country, 'i').test(addr) ? country : ''].filter(Boolean).join('\n');
  };
  const warnings: string[] = [];
  let shipper = own;
  let consignee = { name: '', address: '', gstin: '' };
  if (isImport) {
    let name = printable(mbl?.shipperName);
    if (!name || isOwn(name)) name = printable(job?.overseasAgentName) || printable(job?.shipperName);
    shipper = { name, address: name ? addressOf(name) : '', gstin: '' };
    consignee = own;
    if (!name) warnings.push('Shipper is blank: add the overseas agent / origin forwarder on the job.');
  } else {
    const name = printable(mbl?.consigneeName) || printable(job?.agentName);
    consignee = { name, address: name ? addressOf(name) : '', gstin: '' };
    if (!name) warnings.push('Consignee is blank: this job has no destination agent. Add one on the job.');
  }
  return { isImport, shipper, consignee, warnings };
}

/** R13 / R32: the parent MBL of an HBL, derived on display from the HBL, the MBL's own list or the job. No data changes. */
export function parentMblNumber(hbl: Rec | undefined | null, mbls: Rec[] = [], shipments: Rec[] = []): string {
  if (!hbl) return '';
  const own = clean(hbl.mblNumber);
  if (own) return own;
  const byList = (mbls || []).find(m => (m.linkedHbls || []).includes(hbl.hblNumber));
  if (byList) return clean(byList.mblNumber);
  const job = (shipments || []).find(s => s.id === hbl.shipmentId);
  if (job && clean(job.mblNo)) return clean(job.mblNo);
  const byJob = (mbls || []).find(m => hbl.shipmentId && m.shipmentId === hbl.shipmentId);
  return byJob ? clean(byJob.mblNumber) : '';
}

/** R12 / R32: an import HBL or MBL runs origin POL -> Indian POD. Older HBLs get the origin from the job on display. */
export function routeForHbl(hbl: Rec | undefined | null, job: Rec | undefined | null, mbl?: Rec | null) {
  const r = resolveJobRoute({
    jobType: job?.jobType, direction: job?.direction,
    polCode: hbl?.polCode || job?.polCode, polName: hbl?.portOfLoading || job?.polName,
    podCode: hbl?.podCode || job?.podCode, podName: hbl?.portOfDischarge || job?.podName,
    originPortCode: job?.originPortCode, originPortName: job?.originPortName,
    placeOfReceipt: job?.placeOfReceipt,
    mbl: mbl ? { polName: mbl.pol, podName: mbl.pod } : null,
    hbl: hbl ? { polCode: hbl.polCode, portOfLoading: hbl.portOfLoading, podCode: hbl.podCode, portOfDischarge: hbl.portOfDischarge } : null,
  });
  return r;
}

export function routeForMbl(mbl: Rec | undefined | null, job: Rec | undefined | null) {
  return resolveJobRoute({
    jobType: job?.jobType, direction: job?.direction,
    polCode: job?.polCode, polName: mbl?.pol || job?.polName,
    podCode: job?.podCode, podName: mbl?.pod || job?.podName,
    originPortCode: job?.originPortCode, originPortName: job?.originPortName,
    placeOfReceipt: job?.placeOfReceipt,
    mbl: mbl ? { polName: mbl.pol, podName: mbl.pod } : null,
  });
}

const COUNTED = new Set(['Verified', 'Submitted to Line', 'Acknowledged']);

/** R3: the verified gross mass (VGM) of one box from the VGM record; null when no verified VGM exists (prints blank). */
export function vgmKgForContainer(declarations: Rec[] = [], containerNumber: string, shipmentId?: string): number | null {
  const box = clean(containerNumber).toUpperCase();
  if (!box) return null;
  let found: Rec | undefined;
  for (const d of candidates(declarations, 'vgmBox', x => [clean(x.containerNumber).toUpperCase()], [box])) {
    if (clean(d.containerNumber).toUpperCase() !== box) continue;
    if (shipmentId && d.shipmentId && d.shipmentId !== shipmentId) continue;
    if (!COUNTED.has(d.status)) continue;
    found = d; // later records win
  }
  if (!found) return null;
  const weighed = found.method === 'METHOD_1' ? Number(found.weighbridgeReadingKg) : 0;
  const kg = weighed > 0 ? weighed : Number(found.vgmWeightKg);
  return kg > 0 ? Math.round(kg) : null;
}

/** "ISO size/type" text for a container, only from the linked container record; empty when unknown. */
export function boxTypeText(c: Rec | undefined | null): string {
  return clean(c?.equipmentType || c?.containerType || c?.isoSizeType);
}

/**
 * R8: the dangerous-goods line printed on an HBL / manifest. Empty for general cargo.
 * `lookup` finds the UN number in the DG database (class, packing group and proper shipping name) when the record has only the number.
 */
export function dgLine(src: Rec | undefined | null, lookup?: (un: string) => Rec | undefined): string {
  if (!src) return '';
  const hazardous = src.isHazardous === true || src.commodityClass === 'HAZARDOUS' || Boolean(clean(src.unNumber));
  if (!hazardous) return '';
  const un = clean(src.unNumber).replace(/^UN\s*/i, '');
  const ref = un && lookup ? lookup(un) : undefined;
  const parts = [
    un ? `UN ${un}` : '',
    clean(src.dgClass || ref?.imdgClass) ? `CLASS ${clean(src.dgClass || ref?.imdgClass)}` : '',
    clean(src.packingGroup || ref?.packingGroup) ? `PG ${clean(src.packingGroup || ref?.packingGroup)}` : '',
    clean(src.properShippingName || src.dgProperShippingName || ref?.properShippingName),
  ].filter(Boolean);
  return parts.length ? `DANGEROUS GOODS: ${parts.join(' · ')}` : 'DANGEROUS GOODS';
}

export { isImportJob };

/** Join the parts that have a value; never prints a lone "/" or a dangling separator. */
export function joinParts(parts: unknown[], sep = ' / '): string {
  return parts.map(p => printable(p)).filter(Boolean).join(sep);
}

/**
 * P3 / R11: a consignee or notify block prints the party name AND its full address.
 * `text` is what the HBL holds; when it has only a name, the address comes from the job or the Party Master.
 */
export function resolvePartyBlock(text: unknown, job?: Rec | null, parties: Rec[] = [], side: 'consignee' | 'notify' = 'consignee'): { name: string; address: string } {
  const raw = clean(text);
  const lines = raw.split('\n').map(l => l.trim()).filter(Boolean);
  let name = lines[0] || '';
  let address = lines.slice(1).join('\n');
  if (/^same as consignee$/i.test(name)) return { name: '', address: '' }; // caller prints the consignee block
  if (!address && name) {
    const lower = name.toLowerCase();
    const party = (parties || []).find(p => clean(p.name).toLowerCase() === lower);
    if (party && clean(party.address)) address = clean(party.address) + (clean(party.country) && !new RegExp(clean(party.country), 'i').test(party.address) ? `\n${clean(party.country)}` : '');
    if (!address && job) {
      if (side === 'consignee' && clean(job.consigneeName).toLowerCase() === lower) address = clean(job.consigneeAddress);
      if (side === 'notify' && clean(job.notifyPartyName).toLowerCase() === lower) address = clean(job.notifyPartyAddress);
    }
  }
  return { name, address };
}

/** R26: marks that the system generated from internal codes (e.g. "MAPS / ALNO-DUB / MAPS-240342") never print. */
export function printableMarks(marks: unknown, jobId?: string): string {
  const m = clean(marks);
  if (!m) return '';
  const id = clean(jobId);
  if (id && m.includes(id) && /^[A-Z0-9-]+\s*\/\s*[A-Z0-9-]+\s*\/\s*[A-Z0-9-]+$/i.test(m)) return '';
  if (/^[A-Z]{2,6}\s*\/\s*[A-Z]{3,6}-[A-Z]{3}\s*\/\s*\S+$/.test(m) && /ALNO|GULF|MAPS/i.test(m)) return '';
  return m;
}

/** Container rows an HBL prints: its own list, else the container numbers (and seals) written on the HBL. No computed weights. */
export function hblContainerRows(hbl: Rec | undefined | null): Rec[] {
  if (!hbl) return [];
  if (Array.isArray(hbl.containers) && hbl.containers.length > 0) return hbl.containers;
  const text = clean(hbl.containerAndSeals);
  return text.split('\n').map(l => l.trim()).filter(Boolean).map(line => {
    const no = (line.match(/[A-Z]{4}\d{7}/) || [''])[0];
    if (!no) return null;
    const seal = (line.match(/Seal:\s*([A-Za-z0-9-]+)/i) || ['', ''])[1];
    const type = (line.match(/\(([^)]+)\)/) || ['', ''])[1];
    return { containerNumber: no, containerType: type, sealNumber: seal };
  }).filter(Boolean) as Rec[];
}

/** Totals row for the annexure: packages, gross, net, CBM. A total is blank when no row has that value entered. */
export function annexureTotals(rows: Rec[]): { packages: number | null; gross: number | null; net: number | null; cbm: number | null } {
  const sum = (key: string) => {
    let any = false; let t = 0;
    for (const r of rows) { const n = Number(String(r[key] ?? '').replace(/,/g, '')); if (Number.isFinite(n) && n > 0) { any = true; t += n; } }
    return any ? t : null;
  };
  return { packages: sum('packageCount'), gross: sum('grossWeightKg'), net: sum('netWeightKg'), cbm: sum('volumeCbm') };
}

/**
 * R3: a net weight that is exactly 98% (or 92%) of the gross was worked out by an older version of the booking form,
 * not entered. Such a figure is treated as "not entered" so no print or form shows it.
 */
export function enteredNetWeight(gross: unknown, net: unknown): number {
  const g = Number(gross) || 0;
  const n = Number(net) || 0;
  if (n <= 0) return 0;
  if (g > 0 && (n === Math.round(g * 0.98) || n === Math.round(g * 0.92))) return 0;
  return n;
}

/**
 * R3 / P4: the container rows an MBL prints. Type, size and seal come only from the containers linked to the MBL
 * (the linked HBLs' own container lists, else the job's containers). The VGM is the VGM record's verified mass, blank when none.
 */
export function mblContainerRows(mbl: Rec | undefined | null, job: Rec | undefined | null, hbls: Rec[] = [], declarations: Rec[] = []) {
  if (!mbl) return [] as Array<{ containerNumber: string; sealNumber: string; sizeType: string; vgmKg: number | null; hblNumbers: string[] }>;
  const linked = (hbls || []).filter(h => (mbl.linkedHbls || []).includes(h.hblNumber) || (clean(h.mblNumber) && h.mblNumber === mbl.mblNumber));
  const hblBoxes: Rec[] = linked.flatMap(h => hblContainerRows(h).map((c: Rec) => ({ ...c, _hbl: h.hblNumber })));
  const jobBoxes: Rec[] = job?.containers || [];
  const numbers: string[] = (mbl.containerNumbers && mbl.containerNumbers.length > 0)
    ? mbl.containerNumbers
    : Array.from(new Set([...hblBoxes.map(c => clean(c.containerNumber)), ...jobBoxes.map(c => clean(c.containerNumber))].filter(Boolean)));
  return numbers.map(no => {
    const fromHbl = hblBoxes.find(c => clean(c.containerNumber).toUpperCase() === clean(no).toUpperCase());
    const fromJob = jobBoxes.find(c => clean(c.containerNumber).toUpperCase() === clean(no).toUpperCase());
    return {
      containerNumber: no,
      sealNumber: clean(fromHbl?.sealNumber || fromJob?.sealNumber),
      sizeType: clean(fromHbl?.containerType || fromJob?.equipmentType),
      vgmKg: vgmKgForContainer(declarations, no, job?.id),
      hblNumbers: linked.filter(h => hblContainerRows(h).some(c => clean(c.containerNumber).toUpperCase() === clean(no).toUpperCase())).map(h => h.hblNumber),
    };
  });
}
