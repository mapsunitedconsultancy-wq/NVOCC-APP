/**
 * Fix 13 B: Document check. One job, every document it has, field by field: which of them say something different.
 *
 * How a value is judged: the documents that carry a field are compared with each other; the value most of them agree on is
 * the agreed value (a tie goes to the document that decides that field: the shipper's SI for the cargo and the parties,
 * the line's booking for the vessel and ports). A document that says something else is "differs"; a document that should
 * carry the field but is blank is "missing"; one that does not carry it is "n/a". Nothing is guessed or filled in.
 *
 * Pure: no React, no network. The screens apply a fix through the record's own update function (fixFor only describes it).
 */
import { hblsOfJob } from './jobHbl';
import type { DocumentReadRecord } from '../types';
import { findSealConflicts, validateContainerNo } from './iso6346';
import { looseNameKey } from './customerStatement';
import { vgmVariance, vgmsForBox } from './vgmChecks';
import { shippingBillOf, chaRecordsFor } from './shippingBill';
import { csnRecordFor } from './csnPack';
import { normalizeVessel, normalizeVoyage, sailingKey } from './sailingKey';
import { hblContainerRows, enteredNetWeight } from './printFacts';
import { isPlaceholderSeal } from './voyageReadiness';
import { splitPackagesText, canonicalPackageKind } from './packageKind';
import { isImportJob, resolveJobRoute } from './importRoute';
import { containerAndSealsText } from './containerNumberEdit';
import { isArrivedStatus, isPreSailStatus, statusRank, STATUS_RANK } from './jobStatusRank';
import { isLiveMbl } from './mblActions';
import { HBL_AMEND_FIELDS } from './hblAmend';
import { siFieldsFound } from './siFull';
import { normalizeEquipmentType } from '../utils/equipmentMaster';
import { parseStandardDate } from '../utils/systemClock';
import { getAllPorts, portLabel, type PortEntry } from './portList';
import { latestBookingRead, portFromWords } from './readBasics';

type Rec = Record<string, any>;

export type MatchStatus = 'match' | 'differs' | 'missing' | 'n/a';
export type SourceKind = 'job' | 'booking' | 'si' | 'hbl' | 'mbl' | 'vgm' | 'sb' | 'box' | 'csn';
export type FieldKey = 'containers' | 'seal' | 'type' | 'boxGross' | 'vgm' | 'packages' | 'gross' | 'net' | 'cbm' | 'hs' | 'cargo' | 'shipper' | 'consignee' | 'notify'
  | 'iec' | 'pol' | 'pod' | 'fpod' | 'vessel' | 'freight' | 'blNumbers' | 'sbNo' | 'sbLeo';

export interface MatchCell { value: string; status: MatchStatus; note: string; raw?: unknown }
export interface MatchColumn { id: string; kind: SourceKind; label: string; recordId: string; recordNo: string; rec: Rec }
export interface MatchRow { key: string; field: FieldKey; label: string; box?: string; cells: Record<string, MatchCell>; agreed?: { value: string; raw: unknown; from: string[] } }
export interface DocumentMatch {
  jobId: string;
  columns: MatchColumn[];
  rows: MatchRow[];
  differs: number;
  missing: number;
  checkedAt: string;
  firstProblem: string;
}

export interface DocMatchState {
  shipments: Rec[]; hbls: Rec[]; mbls: Rec[]; shippingInstructions: Rec[]; vgmDeclarations: Rec[]; chaJobs: Rec[]; managedContainers: Rec[];
  aiReads?: DocumentReadRecord[];
}

// ─── one way to read and compare each kind of value ──────────────────────────────────────────────

const s = (v: unknown) => String(v ?? '').trim();
const n = (v: unknown) => { const x = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(x) && x > 0 ? x : 0; };
const nameLetters = (x: string) => looseNameKey(x).replace(/ /g, '');
/** One party written two ways: punctuation, "Pvt Ltd" forms and a town after a comma do not make a difference. */
export function sameParty(a: string, b: string): boolean {
  if (nameLetters(a) === nameLetters(b)) return true;
  const head = (x: string) => (x.includes(',') ? nameLetters(x.split(',')[0]) : '');
  const [ha, hb] = [head(a), head(b)];
  return Boolean((ha.length > 5 && ha === nameLetters(b)) || (hb.length > 5 && hb === nameLetters(a)));
}
export const boxNo = (v: unknown) => s(v).replace(/[\s-]+/g, '').toUpperCase();
const live = (r: Rec | null | undefined) => Boolean(r) && !r!.deletedAt && !r!.deleted_at;
const kg = (v: number) => `${(Math.round(v * 100) / 100).toLocaleString('en-IN')} kg`;

/** The digits of every HS code in a text or a list ("6907.21.00, 690722" -> ["69072100", "690722"]). */
export function hsList(v: unknown): string[] {
  const words = Array.isArray(v) ? v : s(v).split(/[,;\n/]+/);
  return [...new Set(words.map(w => s(w).replace(/\D/g, '')).filter(d => d.length >= 4))];
}
/** 'same', 'last-digits' (the first 6 digits agree, the rest does not) or 'different'. */
export function compareHs(a: string[], b: string[]): 'same' | 'last-digits' | 'different' {
  const heads = (l: string[]) => new Set(l.map(c => c.slice(0, 6)));
  const covered = (x: string[], y: string[]) => [...heads(x)].every(h => [...heads(y)].some(k => k.startsWith(h) || h.startsWith(k)));
  if (!covered(a, b) || !covered(b, a)) return 'different';
  const full = (x: string[], y: string[]) => x.every(c => y.some(d => d.startsWith(c) || c.startsWith(d)));
  return full(a, b) && full(b, a) ? 'same' : 'last-digits';
}

const FILLER = new Set(['AND', 'OF', 'THE', 'IN', 'FOR', 'WITH', 'TO', 'AS', 'PER', 'SAID', 'CONTAIN', 'CONTAINS', 'STC', 'HS', 'HSN', 'CODE', 'NO', 'NOS', 'FCL', 'LCL', 'CONTAINER', 'CONTAINERS', 'GOODS', 'CARGO', 'GENERAL', 'KG', 'KGS', 'PCS', 'PKGS', 'PACKAGE', 'PACKAGES']);
/** The words that name the goods: upper case, no numbers, no filler, plural "s" dropped. */
export function cargoWords(v: unknown): string[] {
  return [...new Set(s(v).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').split(' ').filter(w => w.length > 1 && !/\d/.test(w) && !FILLER.has(w)).map(w => (w.length > 3 ? w.replace(/(?<!S)S$/, '') : w)))];
}
/** The goods read the same when one description holds all the goods words of the other. */
export function sameCargo(a: unknown, b: unknown): boolean {
  const x = cargoWords(a); const y = cargoWords(b);
  if (x.length === 0 || y.length === 0) return s(a).toUpperCase() === s(b).toUpperCase();
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.every(w => long.includes(w));
}

const firstLine = (v: unknown) => s(v).split('\n')[0].trim();
const toOrder = (v: unknown) => /^\s*to\s+(the\s+)?order\b/i.test(s(v));

interface Val { text: string; raw: any }
type Got = Val | null | undefined; // null = the document should say it and is blank; undefined = it does not carry this field
type Eq = (a: any, b: any) => boolean;

const EQ = {
  text: ((a, b) => s(a).toUpperCase() === s(b).toUpperCase()) as Eq,
  // "L.L.C" and "LLC", "Pvt Ltd" and "Private Limited" are the same name
  // "Demo Imports LLC, Dubai" is the same party as "DEMO IMPORTS L.L.C": the words after a comma may be the town
  name: ((a: string, b: string) => sameParty(a, b)) as Eq,
  kilos: ((a: number, b: number) => Math.abs(a - b) <= 1) as Eq,
  cbm: ((a: number, b: number) => Math.abs(a - b) <= 0.05) as Eq,
  boxes: ((a: string[], b: string[]) => a.length === b.length && a.every(x => b.includes(x))) as Eq,
  hs: ((a: string[], b: string[]) => compareHs(a, b) === 'same') as Eq,
  cargo: sameCargo as Eq,
  packs: ((a: { count: string; kind: string }, b: { count: string; kind: string }) => {
    const plain = (k: string) => !k || k === 'Packages';
    return Number(a.count) === Number(b.count) && (plain(a.kind) || plain(b.kind) || a.kind.toUpperCase() === b.kind.toUpperCase());
  }) as Eq,
  port: ((a: { code: string; name: string }, b: { code: string; name: string }) => (a.code && b.code ? a.code === b.code : a.name.toUpperCase() === b.name.toUpperCase())) as Eq,
  vessel: ((a: Rec, b: Rec) => (normalizeVoyage(a.voyage) && normalizeVoyage(b.voyage) ? sailingKey(a.vessel, a.voyage) === sailingKey(b.vessel, b.voyage) : normalizeVessel(a.vessel) === normalizeVessel(b.vessel))) as Eq,
};

const CARGO_FIRST: SourceKind[] = ['si', 'hbl', 'sb', 'job', 'booking', 'mbl', 'vgm', 'box', 'csn'];
const VOYAGE_FIRST: SourceKind[] = ['booking', 'job', 'mbl', 'hbl', 'si', 'box', 'csn', 'sb', 'vgm'];
const LINE_DECIDES: FieldKey[] = ['vessel', 'pol', 'pod', 'fpod', 'type'];

/** The value most documents agree on; a tie goes to the document that decides this kind of field. */
function agreedOf(field: FieldKey, votes: Array<{ kind: SourceKind; val: Val }>, eq: Eq): Val | null {
  if (votes.length === 0) return null;
  const order = LINE_DECIDES.includes(field) ? VOYAGE_FIRST : CARGO_FIRST;
  const scored = votes.map(v => ({ v, score: votes.filter(w => eq(v.val.raw, w.val.raw)).length, rank: order.indexOf(v.kind) }));
  scored.sort((a, b) => b.score - a.score || a.rank - b.rank);
  return scored[0].v.val;
}

const names = (cols: MatchColumn[]) => [...new Set(cols.map(c => c.label))].join(', ');

// ─── the documents of a job ──────────────────────────────────────────────────────────────────────

function columnsOf(job: Rec, st: Index): MatchColumn[] {
  const col = (kind: SourceKind, rec: Rec, label: string, recordId = s(rec.id), recordNo = label): MatchColumn => ({ id: `${kind}:${recordId}`, kind, label, recordId, recordNo, rec });
  const out: MatchColumn[] = [col('job', job, 'Job', s(job.id), s(job.id))];
  const read = latestBookingRead(st.aiReads, s(job.id));
  if (read) out.push(col('booking', read, "Line's booking"));
  const hbls = st.hblsOf(job);
  // one SI per HBL (the newest); SIs not turned into an HBL yet: only the newest
  const sis: Rec[] = [];
  const seen = new Set<string>();
  for (const si of st.sisOf(job, hbls)) {
    const k = s(si.convertedHblNo || si.matchedHblNumber);
    if (seen.has(k) || (!k && sis.length > 0)) continue;
    seen.add(k); sis.push(si);
  }
  sis.forEach(si => out.push(col('si', si, sis.length > 1 ? `SI ${s(si.siNumber)}` : 'SI', s(si.id), s(si.siNumber) || s(si.id))));
  hbls.forEach(h => out.push(col('hbl', h, hbls.length > 1 ? `HBL ${s(h.hblNumber)}` : 'HBL', s(h.id), s(h.hblNumber))));
  const mbls = st.mblsOf(job, hbls);
  mbls.forEach(m => out.push(col('mbl', m, mbls.length > 1 ? `MBL ${s(m.mblNumber)}` : 'MBL', s(m.id), s(m.mblNumber))));
  const boxes = [...new Set([...(job.containers || []), ...hbls.flatMap(h => hblContainerRows(h))].map((c: Rec) => boxNo(c.containerNumber)).filter(Boolean))];
  const vgms = boxes.flatMap(b => vgmsForBox(job.id, b, st.vgmDeclarations).slice(0, 1));
  if (vgms.length > 0 || !isImportJob(job)) out.push(col('vgm', { list: vgms }, 'VGM', s(job.id), 'VGM'));
  const sb = shippingBillOf(job, st.chaJobs, hbls[0]);
  if (!isImportJob(job)) out.push(col('sb', { ...sb, cha: chaRecordsFor(job, st.chaJobs, hbls[0]) }, 'Shipping Bill', s(job.id), sb.sbNo || 'Shipping Bill'));
  const control = st.boxesOf(job);
  if (control.length > 0) out.push(col('box', { list: control }, 'Container Control', s(job.id), 'Container Control'));
  if (isImportJob(job)) hbls.forEach(h => out.push(col('csn', { ...csnRecordFor(h as any), hbl: h }, hbls.length > 1 ? `CSN ${s(h.hblNumber)}` : 'CSN', s(h.id), s(h.hblNumber))));
  return out;
}

const siBoxes = (si: Rec): Rec[] => {
  const p = si.parsedData || {};
  const lines = (p.containerLines || []).filter((c: Rec) => boxNo(c.containerNumber));
  return lines.length ? lines : p.containers || [];
};
/** The boxes a document lists: number, seal, type, cargo gross (each blank when not written). */
function boxesIn(c: MatchColumn, st: Index): Array<{ no: string; seal: string; type: string; gross: number }> {
  const make = (no: unknown, seal: unknown, type: unknown, gross: unknown) => ({ no: boxNo(no), seal: s(seal), type: s(type), gross: n(gross) });
  const list = ((): ReturnType<typeof make>[] => {
    switch (c.kind) {
      case 'job': {
        const boxes: Rec[] = c.rec.containers || [];
        // the booking form splits the total evenly over the boxes: that is not a weight anyone wrote for the box
        const split = boxes.length > 1 && new Set(boxes.map(b => Math.round(n(b.cargoWeight)))).size === 1;
        return boxes.map(b => make(b.containerNumber, b.sealNumber, b.equipmentType, split ? 0 : b.cargoWeight));
      }
      case 'si': return siBoxes(c.rec).map(b => make(b.containerNumber, b.sealNumber, b.sizeType, b.grossKg));
      case 'hbl': return hblContainerRows(c.rec).map(b => make(b.containerNumber, b.sealNumber, b.containerType, b.grossWeightKg));
      case 'mbl': {
        const nos: string[] = c.rec.containerNumbers || [];
        const seals: string[] = (c.rec.sealNumbers || []).length === nos.length ? c.rec.sealNumbers : [];
        const read = st.mblReadOf(c.recordId);
        return nos.map((no, i) => { const r = read?.containers?.find(x => boxNo(x.number) === boxNo(no)); return make(no, seals[i] || r?.seal, r?.type, r?.grossKg); });
      }
      case 'vgm': return (c.rec.list as Rec[]).map(v => make(v.containerNumber, '', v.equipmentType, 0));
      case 'box': return (c.rec.list as Rec[]).map(b => make(b.containerNumber, b.sealNumber, b.equipmentType, 0));
      default: return [];
    }
  })();
  return list.filter(b => b.no);
}

/** What a document says for one field of the whole job. */
function valueIn(field: FieldKey, c: MatchColumn, job: Rec, st: Index): Got {
  const r = c.rec; const p: Rec = r.parsedData || {}; const v: Rec = r.values || {};
  const word = (x: unknown, expected = false): Got => (s(x) ? { text: s(x), raw: s(x) } : expected ? null : undefined);
  const num = (x: unknown, unit: string, expected = false): Got => (n(x) ? { text: unit === 'kg' ? kg(n(x)) : `${n(x)} ${unit}`, raw: n(x) } : expected ? null : undefined);
  const port = (code: unknown, name: unknown, expected = false): Got => {
    const hit = portFromWords(s(code), st.ports) || portFromWords(s(name), st.ports);
    if (hit) return { text: portLabel(hit), raw: { code: hit.code, name: hit.name } };
    return s(name) || s(code) ? { text: s(name) || s(code), raw: { code: '', name: s(name) || s(code) } } : expected ? null : undefined;
  };
  switch (field) {
    case 'packages': {
      const make = (t: { count: string; kind: string }, expected = false): Got => (n(t.count) ? { text: `${n(t.count).toLocaleString('en-IN')} ${t.kind || 'Packages'}`, raw: t } : expected ? null : undefined);
      if (c.kind === 'job') return make({ count: s(r.packagesCount), kind: canonicalPackageKind(r.packageType) });
      if (c.kind === 'si') return make(splitPackagesText(p.packageCount), true);
      if (c.kind === 'hbl') return make(splitPackagesText(r.packageCountAndType), true);
      if (c.kind === 'mbl') return make(splitPackagesText(r.packageCount));
      return undefined;
    }
    case 'gross':
      if (c.kind === 'job') return num(r.grossWeight, 'kg');
      if (c.kind === 'si') return num(p.grossWeightKg, 'kg', true);
      if (c.kind === 'hbl') return num(r.grossWeightKg, 'kg', true);
      if (c.kind === 'mbl') return num(r.totalWeightKg, 'kg', true);
      return undefined;
    case 'net':
      if (c.kind === 'job') return num(enteredNetWeight(r.grossWeight, r.netWeight), 'kg');
      if (c.kind === 'si') return num((p.containerLines || []).reduce((a: number, b: Rec) => a + n(b.netKg), 0), 'kg');
      if (c.kind === 'hbl') return num(enteredNetWeight(r.grossWeightKg, r.netWeightKg), 'kg');
      return undefined;
    case 'cbm':
      if (c.kind === 'job') return num(r.volumeCbm, 'CBM');
      if (c.kind === 'si') return num(p.volumeCbm, 'CBM');
      if (c.kind === 'hbl') return num(r.measurementCbm, 'CBM');
      return undefined;
    case 'hs': {
      const make = (list: string[], expected = false): Got => (list.length ? { text: list.join(', '), raw: list } : expected ? null : undefined);
      if (c.kind === 'job') return make(hsList((r.hsCodes || []).length ? r.hsCodes : r.hsCode));
      if (c.kind === 'si') return make(hsList(p.hsCode));
      if (c.kind === 'hbl') return make(hsList(r.hsCodes || []), true);
      return undefined;
    }
    case 'cargo':
      if (c.kind === 'job') return word(r.cargoDescription);
      if (c.kind === 'booking') return word(v.commodity);
      if (c.kind === 'si') return word(p.cargoDescription, true);
      if (c.kind === 'hbl') return word(r.cargoDescription, true);
      if (c.kind === 'mbl') return word(r.cargoDescription);
      return undefined;
    case 'shipper':
      if (c.kind === 'job') return word(r.shipperName);
      if (c.kind === 'si') return word(p.shipperName, true);
      if (c.kind === 'hbl') return word(firstLine(r.shipperName), true);
      return undefined;
    case 'consignee':
      if (c.kind === 'job') return word(r.consigneeName);
      if (c.kind === 'si') return word(firstLine(p.consigneeName), true);
      if (c.kind === 'hbl') return word(firstLine(r.consigneeText), true);
      return undefined;
    case 'notify': {
      const same = (x: unknown, consignee: unknown) => (/^same\s+as\s+consignee/i.test(s(x)) ? firstLine(consignee) : firstLine(x));
      if (c.kind === 'job') return word(same(r.notifyPartyName, r.consigneeName));
      if (c.kind === 'si') return word(same(p.notifyParty, p.consigneeName));
      if (c.kind === 'hbl') return word(same(r.notifyPartyText, r.consigneeText));
      return undefined;
    }
    case 'pol': {
      if (c.kind === 'job') { const route = resolveJobRoute({ ...(r as any) }); return route.originMissing ? null : port(route.polCode, route.polName, true); }
      if (c.kind === 'booking') return port('', v.pol);
      if (c.kind === 'si') return port('', p.pol);
      if (c.kind === 'hbl') return port(r.polCode, r.portOfLoading, true);
      if (c.kind === 'mbl') return port('', r.pol, true);
      return undefined;
    }
    case 'pod':
      if (c.kind === 'job') return port(r.podCode, r.podName, true);
      if (c.kind === 'booking') return port('', v.pod);
      if (c.kind === 'si') return port('', p.pod);
      if (c.kind === 'hbl') return port(r.podCode, r.portOfDischarge, true);
      if (c.kind === 'mbl') return port('', r.pod, true);
      return undefined;
    case 'fpod':
      if (c.kind === 'job') return port(r.fpodCode, r.fpodName || r.placeOfDelivery);
      if (c.kind === 'booking') return port('', v.fpod);
      if (c.kind === 'si') return port('', p.placeOfDelivery);
      if (c.kind === 'hbl') return port(r.fpodCode, r.fpodName || r.placeOfDelivery);
      if (c.kind === 'csn') return port('', r.finalDestination);
      return undefined;
    case 'vessel': {
      const make = (vessel: unknown, voyage: unknown, expected = false): Got => (s(vessel) ? { text: [s(vessel), s(voyage)].filter(Boolean).join(' / '), raw: { vessel: s(vessel), voyage: s(voyage) } } : expected ? null : undefined);
      const split = (t: unknown, expected = false): Got => { const x = s(t); const i = x.lastIndexOf('/'); return i < 0 ? make(x, '', expected) : make(x.slice(0, i), x.slice(i + 1), expected); };
      if (c.kind === 'job') return make(r.vesselName, r.voyageNumber, true);
      if (c.kind === 'booking') return make(v.vessel, v.voyage);
      if (c.kind === 'si') return split(p.vesselVoyage);
      if (c.kind === 'hbl') return make(r.oceanVessel, r.voyageNo, true);
      if (c.kind === 'mbl') return split(r.vesselVoyage, true);
      return undefined;
    }
    case 'freight':
      if (c.kind === 'si') return word(p.freightTerms);
      if (c.kind === 'hbl') return word(r.freightTerm);
      return undefined;
    case 'sbNo': {
      if (c.kind === 'job') return word(r.shippingBillNo);
      if (c.kind === 'si') return word(p.shippingBillNo);
      if (c.kind === 'hbl') return word((r.shippingBills || []).map((b: Rec) => s(b.sbNo)).filter(Boolean).join(', '));
      if (c.kind === 'sb') return word((r.cha as Rec[]).map(x => s(x.shippingBillNumber)).find(Boolean));
      return undefined;
    }
    default: return undefined;
  }
}

const BLANK: MatchCell = { value: '—', status: 'n/a', note: '' };

// ─── the check ───────────────────────────────────────────────────────────────────────────────────

interface Index extends DocMatchState {
  ports: PortEntry[];
  hblsOf: (job: Rec) => Rec[];
  sisOf: (job: Rec, hbls: Rec[]) => Rec[];
  mblsOf: (job: Rec, hbls: Rec[]) => Rec[];
  boxesOf: (job: Rec) => Rec[];
  mblReadOf: (mblId: string) => DocumentReadRecord | undefined;
}

function group<T>(list: T[], key: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of list) { const k = key(x); if (!k) continue; const at = m.get(k); if (at) at.push(x); else m.set(k, [x]); }
  return m;
}

function indexState(state: DocMatchState): Index {
  const hbls = (state.hbls || []).filter(h => live(h) && h.status !== 'Cancelled');
  const byJob = group(hbls, h => s(h.shipmentId));
  const sis = (state.shippingInstructions || []).filter(x => live(x) && x.status !== 'Rejected' && siFieldsFound(x.parsedData) > 0);
  const siByJob = group(sis, x => s(x.matchedShipmentId));
  const siByHbl = group(sis, x => s(x.convertedHblNo || x.matchedHblNumber));
  const mbls = (state.mbls || []).filter(m => live(m) && isLiveMbl(m as any));
  const boxes = group((state.managedContainers || []).filter(live), c => s(c.shipmentId));
  const reads = group((state.aiReads || []).filter(x => x.docKind === 'carrier_mbl' && !x.deleted_at), x => s(x.mblId));
  const uniq = (l: Rec[]) => [...new Map(l.map(x => [s(x.id), x])).values()];
  return {
    ...state, ports: getAllPorts(),
    hblsOf: job => hblsOfJob(byJob.get(s(job.id)), job), // Fix 14 T2: the job's own BL first
    sisOf: (job, hs) => uniq([...(siByJob.get(s(job.id)) || []), ...hs.flatMap(h => siByHbl.get(s(h.hblNumber)) || [])]),
    mblsOf: (job, hs) => mbls.filter(m => s(m.shipmentId) === s(job.id) || hs.some(h => (m.linkedHbls || []).includes(h.hblNumber) || (s(h.mblNumber) && s(h.mblNumber) === s(m.mblNumber))) || (s(job.mblNo) && s(job.mblNo) === s(m.mblNumber))),
    boxesOf: job => boxes.get(s(job.id)) || [],
    mblReadOf: mblId => (reads.get(s(mblId)) || []).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0],
  };
}

const JOB_FIELDS: Array<{ field: FieldKey; label: string; eq: Eq; perHbl?: boolean; total?: boolean }> = [
  { field: 'shipper', label: 'Shipper', eq: EQ.name, perHbl: true },
  { field: 'consignee', label: 'Consignee', eq: EQ.name, perHbl: true },
  { field: 'notify', label: 'Notify party', eq: EQ.name, perHbl: true },
  { field: 'vessel', label: 'Vessel / voyage', eq: EQ.vessel },
  { field: 'pol', label: 'Port of loading', eq: EQ.port },
  { field: 'pod', label: 'Port of discharge', eq: EQ.port },
  { field: 'fpod', label: 'Final port', eq: EQ.port, perHbl: true },
  { field: 'packages', label: 'Packages', eq: EQ.packs, total: true },
  { field: 'gross', label: 'Gross weight', eq: EQ.kilos, total: true },
  { field: 'net', label: 'Net weight', eq: EQ.kilos, total: true },
  { field: 'cbm', label: 'CBM', eq: EQ.cbm, total: true },
  { field: 'cargo', label: 'Cargo description', eq: EQ.cargo, perHbl: true },
  { field: 'hs', label: 'HS code', eq: EQ.hs, perHbl: true },
  { field: 'freight', label: 'Freight terms', eq: EQ.text, perHbl: true },
  { field: 'sbNo', label: 'Shipping bill no', eq: (a, b) => { const l = (x: unknown) => s(x).split(/[,;/]\s*/).map(y => y.replace(/\D/g, '')).filter(Boolean); return l(a).some(x => l(b).includes(x)); }, perHbl: true },
];

function checkJob(job: Rec, st: Index, now: Date): DocumentMatch {
  const columns = columnsOf(job, st);
  const rows: MatchRow[] = [];
  const blank = (): Record<string, MatchCell> => Object.fromEntries(columns.map(c => [c.id, { ...BLANK }]));
  const hblCols = columns.filter(c => c.kind === 'hbl');
  const siCols = columns.filter(c => c.kind === 'si');
  const mblCols = columns.filter(c => c.kind === 'mbl');
  const several = hblCols.length > 1;

  /** Judge one row: `parts` that belong together (several HBLs of one job) are compared as one. */
  const judge = (key: string, field: FieldKey, label: string, eq: Eq, got: Array<{ cols: MatchColumn[]; kind: SourceKind; val: Got; shown?: Array<Got>; note?: string }>, box?: string) => {
    const cells = blank();
    // the CSN copies the HBL and Container Control mostly copies the job: they are checked, they do not vote twice
    const votes = got.filter(g => g.val && g.kind !== 'csn').map(g => ({ kind: g.kind, val: g.val as Val }));
    const agreed = agreedOf(field, votes, eq);
    if (!agreed) return;
    const from: string[] = [];
    for (const g of got) {
      g.cols.forEach((c, i) => {
        const shown = g.shown ? g.shown[i] : g.val;
        if (g.val === undefined) { cells[c.id] = { ...BLANK, note: g.note || '' }; return; }
        if (g.val === null) { cells[c.id] = { value: '—', status: 'missing', note: g.note || `Not written on the ${c.label}` }; return; }
        const ok = eq(g.val.raw, agreed.raw);
        if (ok) from.push(c.label);
        cells[c.id] = { value: shown?.text || g.val.text, raw: g.val.raw, status: ok ? 'match' : 'differs', note: g.note || '' };
      });
    }
    for (const c of columns) {
      const cell = cells[c.id];
      if (cell.status !== 'differs') continue;
      let note = `${[...new Set(from)].join(', ')} ${new Set(from).size === 1 ? 'says' : 'say'} ${agreed.text}`;
      if (field === 'hs' && compareHs(cell.raw as string[], agreed.raw) === 'last-digits') note = `The first 6 digits agree, the last digits differ. ${note}`;
      if (field === 'containers') {
        const extra = (cell.raw as string[]).filter(b => !agreed.raw.includes(b)); const gone = (agreed.raw as string[]).filter(b => !(cell.raw as string[]).includes(b));
        note = [extra.length ? `Only here: ${extra.join(', ')}` : '', gone.length ? `Not here: ${gone.join(', ')}` : ''].filter(Boolean).join('. ');
      }
      cell.note = [cell.note, note].filter(Boolean).join('. ');
    }
    rows.push({ key, field, label, ...(box ? { box } : {}), cells, agreed: { value: agreed.text, raw: agreed.raw, from: [...new Set(from)] } });
  };

  // ── container numbers: the set of each document ──
  const others = new Map(mblCols.map(c => [c.id, (st.hbls || []).filter(h => live(h) && h.status !== 'Cancelled' && s(h.shipmentId) !== s(job.id) && ((c.rec.linkedHbls || []).includes(h.hblNumber) || (s(h.mblNumber) && s(h.mblNumber) === s(c.rec.mblNumber))))]));
  const setOf = (cols: MatchColumn[], expected: boolean, drop: Set<string> = new Set()): Got => {
    const list = [...new Set(cols.flatMap(c => boxesIn(c, st).map(b => b.no)))].filter(b => !drop.has(b)).sort();
    return list.length ? { text: list.join(', '), raw: list } : expected ? null : undefined;
  };
  const jobBoxes = new Set((job.containers || []).map((c: Rec) => boxNo(c.containerNumber)).filter(Boolean));
  const setGot = [
    ...columns.filter(c => c.kind === 'job').map(c => ({ cols: [c], kind: c.kind, val: setOf([c], true) })),
    ...(siCols.length ? [{ cols: siCols, kind: 'si' as const, val: setOf(siCols, true), shown: siCols.map(c => setOf([c], false)) }] : []),
    ...(hblCols.length ? [{ cols: hblCols, kind: 'hbl' as const, val: setOf(hblCols, true), shown: hblCols.map(c => setOf([c], false)) }] : []),
    // an MBL can cover other jobs too: their boxes are not this job's difference
    ...mblCols.map(c => {
      const drop = new Set((others.get(c.id) || []).flatMap(h => hblContainerRows(h).map(b => boxNo(b.containerNumber))).filter(b => b && !jobBoxes.has(b)));
      return { cols: [c], kind: c.kind, val: setOf([c], true, drop), note: drop.size ? `This MBL also covers ${drop.size} container${drop.size === 1 ? '' : 's'} of other jobs` : '' };
    }),
    ...columns.filter(c => c.kind === 'box').map(c => ({ cols: [c], kind: c.kind, val: setOf([c], false) })),
  ];
  judge('containers', 'containers', 'Container numbers', EQ.boxes, setGot);
  const setRow = rows.find(r => r.key === 'containers');
  // several HBLs: only the one with a foreign box is wrong, not the HBL whose boxes all belong to the job
  const agreedBoxes = (setRow?.agreed?.raw as string[]) || [];
  const blCols = columns.filter(c => c.kind === 'hbl');
  if (setRow && agreedBoxes.length > 0 && blCols.length > 1) {
    const mine = blCols.map(c => ({ c, nos: boxesIn(c, st).map(b => b.no) }));
    const covered = new Set(mine.flatMap(x => x.nos));
    if (agreedBoxes.every(no => covered.has(no))) for (const x of mine) if (x.nos.length > 0 && x.nos.every(no => agreedBoxes.includes(no))) setRow.cells[x.c.id] = { ...setRow.cells[x.c.id], status: 'match', note: '' };
  }
  if (setRow) for (const c of columns) {
    const bad = boxesIn(c, st).map(b => ({ no: b.no, res: validateContainerNo(b.no) })).filter(b => !b.res.valid);
    if (bad.length === 0) continue;
    const cell = setRow.cells[c.id];
    if (cell.status === 'n/a' && c.kind !== 'vgm') continue;
    setRow.cells[c.id] = { ...cell, value: cell.value === '—' ? bad.map(b => b.no).join(', ') : cell.value, status: 'differs', note: [`${bad.map(b => `${b.no}: ${b.res.message}`).join('; ')}`, cell.note].filter(Boolean).join('. ') };
  }

  // ── each box: seal, type, cargo weight, VGM ──
  const allBoxes: string[] = [...new Set([...((setRow?.agreed?.raw as string[]) || []), ...columns.flatMap(c => boxesIn(c, st).map(b => b.no))])];
  const inCol = new Map(columns.map(c => [c.id, new Map(boxesIn(c, st).map(b => [b.no, b]))]));
  for (const no of allBoxes) {
    const carriers = columns.filter(c => inCol.get(c.id)!.has(no));
    if (carriers.length < 2) continue; // only one document knows this box: the container row already says so
    const perBox = (make: (b: { seal: string; type: string; gross: number }, c: MatchColumn) => Got) => carriers.map(c => ({ cols: [c], kind: c.kind, val: make(inCol.get(c.id)!.get(no)!, c) }));
    const should = (c: MatchColumn) => c.kind === 'hbl' || c.kind === 'si';
    judge(`seal:${no}`, 'seal', 'Seal', EQ.text, perBox((b, c) => (b.seal && !isPlaceholderSeal(b.seal) ? { text: b.seal.toUpperCase(), raw: b.seal.toUpperCase() } : should(c) ? null : undefined)), no);
    // one seal on two boxes of the same document (the app's own seal rule)
    const sealRow = rows.find(r => r.key === `seal:${no}`);
    if (sealRow) for (const c of carriers) {
      const mine = inCol.get(c.id)!.get(no)!.seal.toUpperCase();
      if (!mine || isPlaceholderSeal(mine)) continue;
      const twin = [...inCol.get(c.id)!.values()].find(b => b.no !== no && b.seal.toUpperCase() === mine);
      const clash = twin ? findSealConflicts([{ containerNumber: twin.no, sealNumber: mine }, { containerNumber: no, sealNumber: mine }], undefined, []) : null;
      if (clash?.hasConflict) { const cell = sealRow.cells[c.id]; sealRow.cells[c.id] = { ...cell, status: 'differs', note: [clash.message, cell.note].filter(Boolean).join(' ') }; }
    }
    judge(`type:${no}`, 'type', 'Size / type', EQ.text, perBox((b, c) => (b.type ? { text: normalizeEquipmentType(b.type), raw: normalizeEquipmentType(b.type) } : c.kind === 'hbl' ? null : undefined)), no);
    judge(`boxGross:${no}`, 'boxGross', 'Cargo weight', EQ.kilos, perBox(b => (b.gross ? { text: kg(b.gross), raw: b.gross } : undefined)), no);
    // VGM = cargo + tare: the app's own VGM rule (vgmVariance), with the cargo weight the B/L (else SI, else job) gives this box
    const vgmCol = columns.find(c => c.kind === 'vgm');
    if (vgmCol) {
      const cells = blank();
      const v: Rec | undefined = (vgmCol.rec.list as Rec[]).find(x => boxNo(x.containerNumber) === no);
      const src = ['hbl', 'si', 'job'].map(k => carriers.find(c => c.kind === k && inCol.get(c.id)!.get(no)!.gross > 0)).find(Boolean);
      const cargo = src ? inCol.get(src.id)!.get(no)!.gross : (allBoxes.length === 1 ? n(hblCols[0]?.rec.grossWeightKg) || n(job.grossWeight) : 0);
      if (!v) cells[vgmCol.id] = { value: '—', status: 'missing', note: 'No VGM recorded for this container yet' };
      else {
        const reading = n(v.weighbridgeReadingKg) || n(v.vgmWeightKg);
        const gap = vgmVariance({ method: 'METHOD_1', weighbridgeReadingKg: reading, cargoWeightKg: cargo, tareWeightKg: n(v.tareWeightKg) });
        cells[vgmCol.id] = reading
          ? { value: kg(reading), raw: reading, status: gap.hasWarning ? 'differs' : cargo ? 'match' : 'n/a', note: cargo ? `${kg(cargo)} cargo + ${kg(n(v.tareWeightKg))} tare = ${kg(cargo + n(v.tareWeightKg))}${gap.hasWarning ? `: ${kg(gap.varianceKg)} apart` : ''}` : 'No cargo weight for this container to compare with' }
          : { value: '—', status: 'missing', note: 'The VGM has no weight yet' };
      }
      if (src) cells[src.id] = { value: `${kg(cargo)} cargo`, raw: cargo, status: 'n/a', note: 'Compared with the VGM (cargo + tare)' };
      rows.push({ key: `vgm:${no}`, field: 'vgm', label: 'VGM', box: no, cells });
    }
  }
  // the box number written differently on two documents (a tie) has no per-box rows: the container row carries it

  // ── the job's own fields ──
  const orderBl = [...hblCols.map(c => c.rec.consigneeText), ...siCols.map(c => c.rec.parsedData?.consigneeName)].some(toOrder);
  for (const f of JOB_FIELDS) {
    const say = (c: MatchColumn): { val: Got; note?: string } => {
      if (f.field === 'consignee' && c.kind === 'job' && orderBl) return { val: undefined, note: 'To-order B/L: the job holds the buyer, not the consignee printed' };
      if (c.kind === 'mbl' && ['shipper', 'consignee', 'notify'].includes(f.field)) return { val: undefined, note: 'The MBL names the NVOCC and its agent, not the shipper and consignee' };
      return { val: valueIn(f.field, c, job, st) };
    };
    if (several && f.perHbl) {
      // each HBL with its own SI (and CSN); the job holds one shipper, so it is compared only when it has one HBL
      for (const h of hblCols) {
        const own = columns.filter(c => c.id === h.id || (c.kind === 'si' && [c.rec.convertedHblNo, c.rec.matchedHblNumber].map(s).includes(h.recordNo)) || (c.kind === 'csn' && c.recordId === h.recordId));
        judge(`${f.field}:${h.recordId}`, f.field, `${f.label} (${h.recordNo})`, f.eq, own.map(c => ({ cols: [c], kind: c.kind, ...say(c) })));
      }
      continue;
    }
    if (f.total) {
      const sum = (cols: MatchColumn[]): Got => {
        const vals = cols.map(c => valueIn(f.field, c, job, st));
        if (vals.some(x => !x)) return vals.every(x => x === undefined) ? undefined : null;
        if (cols.length === 1) return vals[0];
        if (f.field === 'packages') { const kinds = new Set(vals.map(x => (x as Val).raw.kind)); const count = vals.reduce((a, x) => a + n((x as Val).raw.count), 0); const kind = kinds.size === 1 ? [...kinds][0] : 'Packages'; return { text: `${count.toLocaleString('en-IN')} ${kind || 'Packages'}`, raw: { count: String(count), kind } }; }
        const t = Math.round(vals.reduce((a, x) => a + Number((x as Val).raw), 0) * 1000) / 1000;
        return { text: f.field === 'cbm' ? `${t} CBM` : kg(t), raw: t };
      };
      const fam = (cols: MatchColumn[], kind: SourceKind) => (cols.length ? [{ cols, kind, val: sum(cols), shown: cols.map(c => valueIn(f.field, c, job, st)), note: cols.length > 1 && sum(cols) ? `Together ${(sum(cols) as Val).text}` : '' }] : []);
      const mblPart = mblCols.map(c => {
        const val = valueIn(f.field, c, job, st);
        const rest = others.get(c.id) || [];
        if (f.field !== 'gross' || !val || rest.length === 0) return { cols: [c], kind: c.kind, val: rest.length && val ? undefined : val, note: rest.length && val ? `This MBL also covers ${rest.length} HBL${rest.length === 1 ? '' : 's'} of other jobs` : '' };
        const share = Number(val.raw) - rest.reduce((a, h) => a + n(h.grossWeightKg), 0);
        return { cols: [c], kind: c.kind, val: { text: kg(share), raw: share }, shown: [val], note: `${val.text} less ${rest.length} HBL${rest.length === 1 ? '' : 's'} of other jobs leaves ${kg(share)} for this job` };
      });
      judge(f.field, f.field, f.label, f.eq, [...columns.filter(c => !['hbl', 'si', 'mbl'].includes(c.kind)).map(c => ({ cols: [c], kind: c.kind, ...say(c) })), ...fam(siCols, 'si'), ...fam(hblCols, 'hbl'), ...mblPart]);
      continue;
    }
    judge(f.field, f.field, f.label, f.eq, columns.map(c => ({ cols: [c], kind: c.kind, ...say(c) })));
  }

  // ── the IEC of an Indian consignee (import CSN) ──
  if (isImportJob(job)) for (const h of hblCols) {
    const cells = blank();
    const read = (c: MatchColumn) => (c.kind === 'si' ? s(c.rec.parsedData?.consigneeIec) : c.kind === 'csn' && c.recordId === h.recordId ? s(c.rec.consigneeIec) : '');
    const si = siCols.find(c => !several || [c.rec.convertedHblNo, c.rec.matchedHblNumber].map(s).includes(h.recordNo));
    const csn = columns.find(c => c.kind === 'csn' && c.recordId === h.recordId)!;
    const a = si ? read(si) : ''; const b = read(csn);
    if (si && a) cells[si.id] = { value: a, raw: a, status: b && a !== b ? 'differs' : 'match', note: b && a !== b ? `The CSN says ${b}` : '' };
    cells[csn.id] = b ? { value: b, raw: b, status: a && a !== b ? 'differs' : 'match', note: a && a !== b ? `The SI says ${a}` : '' } : { value: '—', status: 'missing', note: 'The consignee is in India: the CSN needs the IEC' };
    if (a && b && a !== b) cells[si!.id].status = 'match';
    rows.push({ key: `iec:${h.recordId}`, field: 'iec', label: several ? `Consignee IEC (${h.recordNo})` : 'Consignee IEC', cells, ...(a || b ? { agreed: { value: a || b, raw: a || b, from: [a ? 'SI' : 'CSN'] } } : {}) });
  }

  // ── SCMTR: the HBL number is not the MBL number ──
  if (hblCols.length > 0) {
    const cells = blank();
    const mblNos = new Set(mblCols.map(c => boxNo(c.recordNo)).filter(Boolean));
    for (const c of hblCols) {
      const same = Boolean(c.recordNo) && (mblNos.has(boxNo(c.recordNo)) || boxNo(c.rec.mblNumber) === boxNo(c.recordNo));
      cells[c.id] = { value: c.recordNo || '—', status: same ? 'differs' : 'match', note: same ? 'The HBL number is the same as the MBL number. SCMTR needs two different numbers.' : '' };
    }
    for (const c of mblCols) cells[c.id] = { value: c.recordNo || '—', status: 'n/a', note: '' };
    rows.push({ key: 'blNumbers', field: 'blNumbers', label: 'B/L numbers', cells });
  }

  // ── shipping bill and LEO before an export sails ──
  const sbCol = columns.find(c => c.kind === 'sb');
  if (sbCol) {
    const cells = blank();
    const { hasSb, hasLeo, sbNo, leoDate } = sbCol.rec as any;
    const gone = [!hasSb ? 'the shipping bill number' : '', !hasLeo ? 'the LEO' : ''].filter(Boolean);
    cells[sbCol.id] = { value: [hasSb ? `SB ${sbNo}` : 'No SB', hasLeo ? `LEO ${leoDate}` : 'No LEO'].join(' · '), status: gone.length ? 'missing' : 'match', note: gone.length ? `Record ${gone.join(' and ')} before the vessel sails` : '' };
    rows.push({ key: 'sbLeo', field: 'sbLeo', label: 'Shipping bill and LEO', cells });
  }

  const cellsOf = rows.flatMap(r => columns.map(c => ({ r, c, cell: r.cells[c.id] })));
  const red = cellsOf.filter(x => x.cell.status === 'differs');
  const first = red[0];
  return {
    jobId: s(job.id), columns, rows,
    differs: red.length,
    missing: cellsOf.filter(x => x.cell.status === 'missing').length,
    checkedAt: now.toISOString(),
    firstProblem: first ? `${first.r.label}${first.r.box ? ` of ${first.r.box}` : ''} on the ${first.c.label}: ${first.cell.value}. ${first.cell.note}` : '',
  };
}

/** Checks many jobs over one state: the lists are indexed once and each job is checked once. */
export function documentMatcher(state: DocMatchState, now: Date): (jobId: string) => DocumentMatch | null {
  const st = indexState(state);
  const jobs = new Map((state.shipments || []).filter(live).map(j => [s(j.id), j]));
  const done = new Map<string, DocumentMatch>();
  return jobId => {
    const job = jobs.get(s(jobId));
    if (!job) return null;
    if (!done.has(jobId)) done.set(jobId, checkJob(job, st, now));
    return done.get(jobId)!;
  };
}
export const buildDocumentMatch = (jobId: string, state: DocMatchState, now: Date): DocumentMatch | null => documentMatcher(state, now)(jobId);

/** Is there anything to compare yet? (a job alone, or with an empty VGM / SB column, has no second document) */
export const hasDocuments = (m: DocumentMatch | null | undefined): boolean => Boolean(m) && m!.columns.some(c => ['booking', 'si', 'hbl', 'mbl'].includes(c.kind));

export { differencesText, hblDifferenceWarnings } from './docMatchText';

/** Export jobs with a difference whose vessel leaves within `days` (today included, India time). */
export function jobsWithDifferencesSailing(state: DocMatchState, match: (jobId: string) => DocumentMatch | null, now: Date, days = 7): Array<{ jobId: string; differs: number; etd: string }> {
  const from = now.getTime() - 86_400_000; const to = now.getTime() + days * 86_400_000;
  return (state.shipments || []).filter(j => live(j) && !isImportJob(j as any) && isPreSailStatus(j.status) && s(j.etd)).filter(j => {
    const t = parseStandardDate(s(j.etd)).getTime();
    return Number.isFinite(t) && t >= from && t <= to;
  }).map(j => ({ jobId: s(j.id), differs: match(s(j.id))?.differs || 0, etd: s(j.etd) })).filter(x => x.differs > 0);
}

// ─── putting a value right ───────────────────────────────────────────────────────────────────────

export type Fix =
  | { type: 'update'; record: 'job' | 'si' | 'hbl' | 'mbl'; id: string; patch: Rec; label: string }
  | { type: 'amend'; hblId: string; values: Record<string, string>; patch: Rec; label: string }
  | { type: 'blocked'; why: string };

const no = (why: string): Fix => ({ type: 'blocked', why });

/** What must happen to put `raw` (the value another document gives) on this column's record. Describes it only; nothing is saved here. */
export function fixFor(match: DocumentMatch, rowKey: string, colId: string, raw: any): Fix {
  const row = match.rows.find(r => r.key === rowKey); const col = match.columns.find(c => c.id === colId);
  if (!row || !col) return no('This field is no longer on the check. Close and open it again.');
  const r = col.rec; const f = row.field; const box = row.box || '';
  const swapBox = (list: string[]): { from: string; to: string } | null => {
    const extra = list.filter(b => !(raw as string[]).includes(b)); const gone = (raw as string[]).filter(b => !list.includes(b));
    return extra.length === 1 && gone.length === 1 ? { from: extra[0], to: gone[0] } : null;
  };
  const inBoxes = (list: Rec[], key: string, value: unknown): Rec[] => (list || []).map(c => (boxNo(c.containerNumber) === box ? { ...c, [key]: value } : c));
  const cur = (row.cells[colId].raw as string[]) || [];

  if (col.kind === 'job') {
    const closed = isImportJob(r as any) ? isArrivedStatus(r.status) || statusRank(r.status) >= STATUS_RANK.delivered : !isPreSailStatus(r.status);
    if (closed) return no(isImportJob(r as any) ? 'The job has arrived, so its booking details are closed.' : 'The job has sailed, so its booking details are closed.');
    const up = (patch: Rec): Fix => ({ type: 'update', record: 'job', id: col.recordId, patch, label: `job ${col.recordId}` });
    switch (f) {
      case 'containers': { const sw = swapBox(cur); return sw ? up({ containers: (r.containers || []).map((c: Rec) => (boxNo(c.containerNumber) === sw.from ? { ...c, containerNumber: sw.to } : c)) }) : no("Enter the container numbers on the job's Containers tab."); }
      case 'seal': return up({ containers: inBoxes(r.containers, 'sealNumber', raw) });
      case 'type': return up({ containers: inBoxes(r.containers, 'equipmentType', raw) });
      case 'boxGross': return up({ containers: inBoxes(r.containers, 'cargoWeight', raw) });
      case 'packages': return up({ packagesCount: n(raw.count), ...(raw.kind ? { packageType: raw.kind } : {}) });
      case 'gross': return up({ grossWeight: raw });
      case 'net': return up({ netWeight: raw });
      case 'cbm': return up({ volumeCbm: raw });
      case 'hs': return up({ hsCode: raw[0], hsCodes: raw });
      case 'cargo': return up({ cargoDescription: raw });
      case 'notify': return up({ notifyPartyName: raw });
      case 'vessel': return up({ vesselName: raw.vessel, ...(raw.voyage ? { voyageNumber: raw.voyage } : {}) });
      case 'sbNo': return up({ shippingBillNo: raw });
      case 'pol': case 'pod': case 'fpod': return no('Change the port with "Edit route" on the job page.');
      case 'shipper': case 'consignee': return no('The job takes its parties from Party Master. Change the party on the job.');
      default: return no('Change this on the job page.');
    }
  }
  if (col.kind === 'si') {
    if (s(r.status).startsWith('Converted')) return no('This SI is already turned into an HBL draft, so it is locked. Change the HBL.');
    const p: Rec = r.parsedData || {};
    const up = (patch: Rec): Fix => ({ type: 'update', record: 'si', id: col.recordId, patch: { parsedData: { ...p, ...patch } }, label: `SI ${col.recordNo}` });
    const lines = (key: string, value: unknown, only = box) => ({ ...(p.containerLines ? { containerLines: p.containerLines.map((c: Rec) => (boxNo(c.containerNumber) === only ? { ...c, [key]: value } : c)) } : {}), ...(p.containers ? { containers: p.containers.map((c: Rec) => (boxNo(c.containerNumber) === only && key in c ? { ...c, [key]: value } : c)) } : {}) });
    switch (f) {
      case 'containers': { const sw = swapBox(cur); return sw ? up(lines('containerNumber', sw.to, sw.from)) : no('Correct the container list on the SI.'); }
      case 'seal': return up(lines('sealNumber', raw));
      case 'type': return up(lines('sizeType', raw));
      case 'boxGross': return up(lines('grossKg', raw));
      case 'packages': return up({ packageCount: `${raw.count} ${raw.kind || 'Packages'}` });
      case 'gross': return up({ grossWeightKg: raw });
      case 'cbm': return up({ volumeCbm: raw });
      case 'hs': return up({ hsCode: raw.join(', ') });
      case 'cargo': return up({ cargoDescription: raw });
      case 'shipper': return up({ shipperName: raw });
      case 'consignee': return up({ consigneeName: raw });
      case 'notify': return up({ notifyParty: raw });
      case 'pol': return up({ pol: portLabel(raw) });
      case 'pod': return up({ pod: portLabel(raw) });
      case 'fpod': return up({ placeOfDelivery: portLabel(raw) });
      case 'vessel': return up({ vesselVoyage: [raw.vessel, raw.voyage].filter(Boolean).join(' / ') });
      case 'freight': return up({ freightTerms: raw });
      case 'iec': return up({ consigneeIec: raw });
      case 'sbNo': return up({ shippingBillNo: raw });
      default: return no('Change this on the SI.');
    }
  }
  if (col.kind === 'hbl' || (col.kind === 'csn' && f === 'iec')) {
    const h: Rec = col.kind === 'csn' ? r.hbl : r;
    if (f === 'iec') return { type: 'update', record: 'hbl', id: s(h.id), patch: { csn: { ...(h.csn || {}), consigneeIec: raw } }, label: `the CSN of ${s(h.hblNumber)}` };
    const nameIn = (text: unknown) => { const [, ...rest] = s(text).split('\n'); return [raw, ...rest].join('\n'); };
    // the words on the B/L ("containerAndSeals") and its container rows change together
    const boxesPatch = (list: Rec[]): Rec => ({ containers: list, containerAndSeals: containerAndSealsText(list as any) });
    const own: Rec[] = h.containers || [];
    const inText = (from: string, to: string) => ({ containerAndSeals: s(h.containerAndSeals).replace(from, to) });
    const patch = ((): Rec | string => {
      switch (f) {
        case 'containers': { const mine = hblContainerRows(h).map(b => boxNo(b.containerNumber)); const sw = swapBox(mine.length ? mine : cur); if (!sw) return 'Correct the container list on the HBL.'; return own.length ? boxesPatch(own.map(c => (boxNo(c.containerNumber) === sw.from ? { ...c, containerNumber: sw.to } : c))) : inText(sw.from, sw.to); }
        case 'seal': return own.length ? boxesPatch(inBoxes(own, 'sealNumber', raw)) : row.cells[colId].value !== '—' ? inText(row.cells[colId].value, raw) : { containerAndSeals: s(h.containerAndSeals).split('\n').map((l: string) => (boxNo(l).includes(box) ? `${l.trim()} / Seal: ${raw}` : l)).join('\n') };
        case 'type': return own.length ? { containers: inBoxes(own, 'containerType', raw) } : 'Correct the container type on the HBL.';
        case 'boxGross': return own.length ? { containers: inBoxes(own, 'grossWeightKg', raw) } : 'Correct the container weight on the HBL.';
        case 'packages': return { packageCountAndType: `${raw.count} ${raw.kind || 'Packages'}` };
        case 'gross': return match.columns.filter(c => c.kind === 'hbl').length > 1 ? 'This job has several HBLs. Correct the weight on the HBL that is wrong.' : { grossWeightKg: raw };
        case 'net': return match.columns.filter(c => c.kind === 'hbl').length > 1 ? 'This job has several HBLs. Correct the weight on the HBL that is wrong.' : { netWeightKg: raw };
        case 'cbm': return match.columns.filter(c => c.kind === 'hbl').length > 1 ? 'This job has several HBLs. Correct the CBM on the HBL that is wrong.' : { measurementCbm: raw };
        case 'hs': return { hsCodes: raw };
        case 'cargo': return { cargoDescription: raw };
        case 'shipper': return { shipperName: raw };
        case 'consignee': return { consigneeText: nameIn(h.consigneeText) };
        case 'notify': return { notifyPartyText: /^same\s+as/i.test(s(h.notifyPartyText)) ? raw : nameIn(h.notifyPartyText) };
        case 'pol': return { polCode: raw.code, portOfLoading: raw.name };
        case 'pod': return { podCode: raw.code, portOfDischarge: raw.name };
        case 'fpod': return { fpodCode: raw.code, fpodName: raw.name, placeOfDelivery: raw.name };
        case 'vessel': return { oceanVessel: raw.vessel, ...(raw.voyage ? { voyageNo: raw.voyage } : {}) };
        case 'freight': return { freightTerm: raw };
        case 'blNumbers': return 'The HBL number comes from the number series. Correct the MBL number.';
        default: return 'Change this on the HBL.';
      }
    })();
    if (typeof patch === 'string') return no(patch);
    if (s(h.status) === 'Draft') return { type: 'update', record: 'hbl', id: s(h.id), patch, label: `HBL ${s(h.hblNumber)}` };
    // issued: only through the amendment form (reason + revision)
    const onForm = new Set<string>(HBL_AMEND_FIELDS.map(x => String(x.key)));
    const text = Object.fromEntries(Object.entries(patch).filter(([k, v]) => onForm.has(k) && (typeof v === 'string' || typeof v === 'number')).map(([k, v]) => [k, String(v)]));
    return { type: 'amend', hblId: s(h.id), values: text, patch, label: 'Issued: change it through an HBL amendment' };
  }
  if (col.kind === 'mbl') {
    if (s(r.status) !== 'Carrier Draft') return no(`The MBL is ${s(r.status).toLowerCase()}. Ask the line to correct it.`);
    const up = (patch: Rec): Fix => ({ type: 'update', record: 'mbl', id: col.recordId, patch, label: `MBL ${col.recordNo}` });
    const nos: string[] = r.containerNumbers || [];
    switch (f) {
      case 'containers': { const sw = swapBox(cur); return sw ? up({ containerNumbers: nos.map(x => (boxNo(x) === sw.from ? sw.to : x)) }) : no('Correct the container list on the MBL.'); }
      case 'seal': { const seals = (r.sealNumbers || []).length === nos.length ? [...r.sealNumbers] : nos.map(() => ''); const i = nos.findIndex(x => boxNo(x) === box); if (i < 0) return no('This container is not on the MBL.'); seals[i] = raw; return up({ sealNumbers: seals }); }
      case 'gross': return /other jobs/.test(row.cells[colId].note) ? no('This MBL covers other jobs too. Correct its total on the MBL.') : up({ totalWeightKg: raw });
      case 'packages': return up({ packageCount: `${raw.count} ${raw.kind || 'Packages'}` });
      case 'cargo': return up({ cargoDescription: raw });
      case 'pol': return up({ pol: portLabel(raw) });
      case 'pod': return up({ pod: portLabel(raw) });
      case 'vessel': return up({ vesselVoyage: [raw.vessel, raw.voyage].filter(Boolean).join(' / ') });
      default: return no('Change this on the MBL.');
    }
  }
  if (col.kind === 'booking') return no("This is what the line's booking says. Ask the line for a corrected booking.");
  if (col.kind === 'vgm') return no('Correct the weight on the VGM page.');
  if (col.kind === 'sb') return no('Correct it in Customs (CHA).');
  if (col.kind === 'box') return no('Correct it in Container Control.');
  return no('Change this on its own screen.');
}

/** The message asking the line to correct its draft: field, what the draft says, what is correct. '' when the MBL has no difference. */
export function lineCorrectionText(match: DocumentMatch, mblColId: string, from: string): string {
  const col = match.columns.find(c => c.id === mblColId);
  if (!col) return '';
  const lines = match.rows.filter(r => r.cells[mblColId].status === 'differs' && r.agreed).map((r, i) => `${i + 1}. ${r.label}${r.box ? ` (${r.box})` : ''}\n   Your draft: ${r.cells[mblColId].value}\n   Correct: ${r.agreed!.value}`);
  if (lines.length === 0) return '';
  const booking = s(col.rec.carrierBookingRef);
  return [`Please correct the draft B/L ${col.recordNo}${booking ? ` (booking ${booking})` : ''}${s(col.rec.vesselVoyage) ? `, ${s(col.rec.vesselVoyage)}` : ''}:`, '', ...lines, '', 'Please send the corrected draft for our check before it is issued.', '', `Regards,${from ? `\n${from}` : ''}`].join('\n');
}

/** Which documents a job has, in words ("Job, SI, HBL and MBL"). */
export function comparedText(m: DocumentMatch): string {
  const used = m.columns.filter(c => m.rows.some(r => r.cells[c.id].status !== 'n/a'));
  const list = names(used).split(', ');
  return list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0] || '';
}
