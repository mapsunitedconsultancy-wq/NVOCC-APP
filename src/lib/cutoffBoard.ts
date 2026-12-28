/**
 * Fix 13 C: the cut-off board. For every vessel still to sail: which job still misses what, how long is left, and one
 * message per shipper that lists only what is still missing. Pure: the screens, My tasks, the DSR and Ask all call this.
 *
 * Nothing is invented: a cut-off nobody typed shows "Cut-off not set"; a late fee shows only when the company typed it.
 */
import type { CommunicationMessage, HBL, Party, Sailing, Shipment, ShippingInstruction } from '../types';
import { formatDateStandard, formatSystemTime, getSystemDateISO, parseStandardDate } from '../utils/systemClock';
import { canonicalCarrierKey } from './carrierLabel';
import { CUTOFF_LABELS, cutoffChanges, type CutoffField } from './cutoffHistory';
import { stageIndex } from './containerStageSync';
import { dgApprovedForJob } from './boxStageGate';
import type { CutoffSettings } from './fix13Types';
import { isImportJob } from './importRoute';
import { isLiveHbl } from './hblAmend';
import { isPreSailStatus, STATUS_RANK, statusRank } from './jobStatusRank';
import { looseNameKey } from './customerStatement';
import { mailtoLink, waMeLink } from './messagingAdapter';
import { findJobSailing, jobSailingKey } from './sailingKey';
import { isImportSailing } from './sailingKind';
import { shippingBillOf } from './shippingBill';
import { siStatusLabel } from './siFull';
import { parseCutoffDateTime } from './time';
import { openVgmFor, vgmAcceptedFor } from './vgmChecks';
import { fillTemplate, type WaTemplate } from './waTemplates';

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();
const HOUR = 3600000;
const DAY = 24 * HOUR;

export const CUTOFF_NOT_SET = 'Cut-off not set';
/** Red when this many hours or less are left. */
export const RED_HOURS = 12;
/** A changed cut-off is flagged this long. */
export const CHANGED_HOURS = 48;

export { CUTOFF_LABELS, cutoffChanges, type CutoffField };
/** The job's own field used when the vessel has no such cut-off. */
const JOB_FIELD: Record<CutoffField, 'siCutoff' | 'vgmCutoff' | 'cyCutoff' | 'customsCutoff'> = { docCutoff: 'siCutoff', vgmCutoff: 'vgmCutoff', cyCutoff: 'cyCutoff', customsCutoff: 'customsCutoff' };

export type ItemKey = 'si' | 'vgm' | 'gate' | 'sb' | 'dg' | 'draft';
export const ITEM_LABELS: Record<ItemKey, string> = { si: 'SI', vgm: 'VGM', gate: 'Gate-in', sb: 'SB + LEO', dg: 'DG', draft: 'Draft B/L' };
export const ITEM_KEYS: ItemKey[] = ['si', 'vgm', 'gate', 'sb', 'dg', 'draft'];

export interface CutoffItem {
  key: ItemKey;
  label: string;
  /** 'info' is only shown (never counted): the draft B/L has no customer approval in the app. 'n/a' = does not apply. */
  state: 'done' | 'missing' | 'late' | 'info' | 'n/a';
  /** what exactly is missing, in the words sent to the shipper ('' when nothing is asked from the shipper) */
  ask: string;
  /** what the staff see */
  detail: string;
  cutoffRaw: string;
  /** null = not set */
  cutoffAt: number | null;
  cutoffText: string;
  /** "4 h 20 m", "late", "Cut-off not set", '' when done */
  leftText: string;
  hoursLeft: number | null;
  lateFee?: string;
}

export type JobColour = 'green' | 'amber' | 'red';
export interface CutoffJob {
  jobId: string;
  jobNo: string;
  bookingNo: string;
  shipperId: string;
  shipperName: string;
  assignedTo: string;
  carrierName: string;
  items: CutoffItem[];
  colour: JobColour;
  missing: CutoffItem[];
  nextAt: number | null;
  chasedAt: string;
}

export interface CutoffChange { field: CutoffField; label: string; from: string; to: string; at: string; by: string; source?: string }
export interface CutoffVessel {
  key: string;
  sailingId: string;
  vesselName: string;
  voyageNo: string;
  carrierName: string;
  polCode: string;
  podCode: string;
  etd: string;
  etdText: string;
  cutoffs: Array<{ field: CutoffField; label: string; raw: string; text: string }>;
  jobs: CutoffJob[];
  total: number;
  ready: number;
  atRisk: number;
  red: number;
  amber: number;
  rollOver: boolean;
  changes: CutoffChange[];
  /** soonest cut-off that still has something missing */
  nextAt: number | null;
}

export interface CutoffState {
  shipments: Shipment[];
  sailings: Sailing[];
  hbls?: HBL[];
  shippingInstructions?: ShippingInstruction[];
  vgms?: Rec[];
  chaJobs?: Rec[];
  dgShipments?: Rec[];
  managedContainers?: Rec[];
  communications?: CommunicationMessage[];
  cutoffSettings?: CutoffSettings;
}

/** "29-Dec-2026 17:00 IST"; only the date when no time was written; "Cut-off not set" when blank. */
export function cutoffText(raw: string | undefined | null): string {
  const v = s(raw);
  if (!v) return CUTOFF_NOT_SET;
  const d = parseCutoffDateTime(v);
  if (!d) return v;
  return /\d{1,2}:\d{2}/.test(v) ? `${formatDateStandard(d)} ${formatSystemTime(d)} IST` : formatDateStandard(d);
}

/** "2 d 3 h", "4 h 20 m", "35 m". */
export function timeLeftText(ms: number): string {
  if (ms <= 0) return 'late';
  const mins = Math.floor(ms / 60000);
  const d = Math.floor(mins / 1440); const h = Math.floor((mins % 1440) / 60); const m = mins % 60;
  if (d > 0) return `${d} d ${h} h`;
  return h > 0 ? `${h} h ${m} m` : `${m} m`;
}

const istShort = (v: string | number | Date) => {
  const d = v instanceof Date ? v : new Date(v);
  return isNaN(d.getTime()) ? '' : `${formatDateStandard(d).slice(0, 6)} ${formatSystemTime(d)}`;
};

/** The cut-off of a job: its vessel's, else the one written on the job. The booking confirmation prints the same. */
export function jobCutoff(job: Rec | null | undefined, sailing: Rec | null | undefined, field: CutoffField): string {
  return s(sailing?.[field]) || s(job?.[JOB_FIELD[field]]);
}

const live = (r: Rec | null | undefined) => Boolean(r) && !r!.deletedAt && !r!.deleted_at && !r!.deleted;
const boxNo = (v: unknown) => s(v).replace(/\s+/g, '').toUpperCase();
const isDgJob = (j: Rec) => Boolean(j.isHazardous) || String(j.cargoType || '').toUpperCase() === 'DG';

interface Idx { hbls: Map<string, HBL[]>; sis: Map<string, ShippingInstruction[]>; vgms: Map<string, Rec[]>; dg: Map<string, Rec[]>; boxes: Map<string, Rec[]>; chased: Map<string, string> }
const group = <T extends Rec>(list: T[] | undefined, key: (x: T) => string) => {
  const m = new Map<string, T[]>();
  for (const x of list || []) { if (!live(x)) continue; const k = key(x); if (!k) continue; const a = m.get(k); if (a) a.push(x); else m.set(k, [x]); }
  return m;
};
function indexState(st: CutoffState): Idx {
  const chased = new Map<string, string>();
  for (const c of st.communications || []) {
    // a draft nobody opened is not a chase
    if (c.templateKey !== CHASE_TEMPLATE || c.status === 'Draft' || c.status === 'Not sent') continue;
    for (const id of c.shipmentIds?.length ? c.shipmentIds : [c.shipmentId || '']) if (id && !chased.has(id)) chased.set(id, c.timestamp); // newest first
  }
  return {
    hbls: group((st.hbls || []) as any[], h => s(h.shipmentId)) as Map<string, HBL[]>,
    sis: group((st.shippingInstructions || []) as any[], x => s(x.matchedShipmentId)) as any,
    vgms: group(st.vgms, v => s(v.shipmentId)), dg: group(st.dgShipments, v => s(v.shipmentId)), boxes: group(st.managedContainers, v => s(v.shipmentId)), chased,
  };
}

/** The late SI fee the company typed for this line ("USD 140"), '' when blank. */
export function lateSiFee(carrierName: string, settings: CutoffSettings | undefined): string {
  const f = settings?.[`fee:${canonicalCarrierKey(carrierName)}`];
  return f && Number(f.amount) > 0 ? `${f.currency || 'USD'} ${Number(f.amount).toLocaleString('en-IN')}` : '';
}

function itemsOf(job: Rec, sailing: Rec | undefined, st: CutoffState, ix: Idx, now: number): CutoffItem[] {
  const hbls = (ix.hbls.get(job.id) || []).filter(h => isLiveHbl(h as any));
  const issued = hbls.some(h => h.status !== 'Draft');
  const boxes: Rec[] = job.containers || [];
  const numbers = boxes.map(c => boxNo(c.containerNumber)).filter(Boolean);
  const unnumbered = boxes.length - numbers.length;
  const boxWord = (n: number) => `${n} container${n === 1 ? '' : 's'}`;

  const mk = (key: ItemKey, field: CutoffField, done: boolean, detail: string, ask: string, forced?: CutoffItem['state']): CutoffItem => {
    const raw = jobCutoff(job, sailing, field);
    const at = parseCutoffDateTime(raw)?.getTime() ?? null;
    const left = at === null ? null : at - now;
    const state = forced || (done ? 'done' : left !== null && left <= 0 ? 'late' : 'missing');
    const open = state === 'missing' || state === 'late';
    const fee = key === 'si' && state === 'late' ? lateSiFee(s(job.carrierName) || s(sailing?.carrierName), st.cutoffSettings) : '';
    return {
      key, label: ITEM_LABELS[key], state, detail, ask: open ? ask : '', cutoffRaw: raw, cutoffAt: at, cutoffText: cutoffText(raw),
      leftText: !open ? '' : at === null ? (raw || CUTOFF_NOT_SET) : timeLeftText(left!), hoursLeft: left === null ? null : left / HOUR,
      ...(fee ? { lateFee: `Late SI fee about ${fee}` } : {}),
    };
  };

  // SI: checked (Parsed / Converted) counts; one that only arrived still needs OUR check, so the shipper is not chased for it
  const sis = (ix.sis.get(job.id) || []).filter(x => siStatusLabel(x.status) !== 'Rejected');
  const siChecked = issued || sis.some(x => siStatusLabel(x.status) !== 'New');
  const si = mk('si', 'docCutoff', siChecked, siChecked ? 'SI received' : sis.length ? 'SI received, not checked yet' : 'SI not received', sis.length ? '' : 'Shipping instructions (SI)');

  const vgmList = ix.vgms.get(job.id) || [];
  const noVgm = numbers.filter(n => !vgmAcceptedFor(job.id, n, vgmList));
  const toSend = noVgm.filter(n => !openVgmFor(job.id, n, vgmList) || openVgmFor(job.id, n, vgmList)!.status === 'Draft');
  const vgmDone = boxes.length > 0 && !unnumbered && noVgm.length === 0;
  const vgm = mk('vgm', 'vgmCutoff', vgmDone,
    vgmDone ? 'VGM accepted' : [noVgm.length ? (toSend.length ? `VGM not received: ${toSend.join(', ')}` : `Waiting for the line to accept: ${noVgm.join(', ')}`) : '', unnumbered ? `${boxWord(unnumbered)} without a number` : '', boxes.length ? '' : 'No container on the job'].filter(Boolean).join('; '),
    toSend.length || unnumbered || !boxes.length ? `VGM${toSend.length ? ` for ${toSend.join(', ')}` : ''}${unnumbered ? `${toSend.length ? ' and' : ' and container number for'} ${boxWord(unnumbered)}${toSend.length ? ' without a number' : ''}` : ''}` : '');

  const managed = ix.boxes.get(job.id) || [];
  const gateIdx = stageIndex('Export', 'GATE-IN');
  const isIn = (n: string) => managed.some(m => boxNo(m.containerNumber) === n && stageIndex('Export', m.currentStage) >= gateIdx);
  const notIn = numbers.filter(n => !isIn(n));
  const gateDone = Boolean(s(job.portGateInDate)) || statusRank(job.status) >= STATUS_RANK.at_port || (boxes.length > 0 && !unnumbered && notIn.length === 0);
  const gate = mk('gate', 'cyCutoff', gateDone, gateDone ? 'Gated in' : numbers.length ? `Not gated in: ${notIn.join(', ') || boxWord(unnumbered)}` : 'Not gated in', `Gate-in${notIn.length ? ` of ${notIn.join(', ')}` : ''}`);

  const bill = shippingBillOf(job, st.chaJobs || [], hbls[0]);
  const sbDone = bill.hasSb && bill.hasLeo;
  const need = [bill.hasSb ? '' : 'Shipping bill', bill.hasLeo ? '' : 'LEO'].filter(Boolean).join(' and ');
  const sb = mk('sb', 'customsCutoff', sbDone, sbDone ? 'Shipping bill and LEO done' : `${need} missing`, need);

  const dgOk = isDgJob(job) && dgApprovedForJob(job, ix.dg.get(job.id) || []);
  const dg = isDgJob(job) ? mk('dg', 'docCutoff', dgOk, dgOk ? 'DG approved by the line' : 'DG not approved by the line', (ix.dg.get(job.id) || []).length ? '' : 'DG declaration') : mk('dg', 'docCutoff', false, 'Not hazardous', '', 'n/a');
  const draft = mk('draft', 'docCutoff', issued, issued ? 'B/L issued' : hbls.length ? 'Draft B/L ready, not issued' : 'No draft B/L yet', '', issued ? 'done' : 'info');
  return [si, vgm, gate, sb, dg, draft];
}

/** What a job still misses, whatever vessel it is on (used by the DSR and Ask). */
export function pendingItemsOf(job: Shipment, st: CutoffState, now: Date): CutoffItem[] {
  return itemsOf(job, findJobSailing(job as any, st.sailings || []), st, indexState({ ...st, communications: [] }), now.getTime()).filter(i => i.state === 'missing' || i.state === 'late');
}
/** The same for many jobs at once (one index for all of them). */
export function pendingItemsReader(st: CutoffState, now: Date): (job: Shipment) => CutoffItem[] {
  const ix = indexState({ ...st, communications: [] });
  return job => itemsOf(job, findJobSailing(job as any, st.sailings || []), st, ix, now.getTime()).filter(i => i.state === 'missing' || i.state === 'late');
}

/** Is this job still to load: a live export that has not sailed? */
export const isCutoffJob = (j: Rec) => live(j) && j.status !== 'cancelled' && !isImportJob(j as any) && (isPreSailStatus(j.status) ? j.status !== 'on_vessel' : statusRank(j.status) < 0);

function jobColour(items: CutoffItem[]): JobColour {
  const open = items.filter(i => i.state === 'missing' || i.state === 'late');
  if (!open.length) return 'green';
  return open.some(i => i.state === 'late' || (i.hoursLeft !== null && i.hoursLeft <= RED_HOURS)) ? 'red' : 'amber';
}

/** The cut-off changes of the last 48 hours, newest value per cut-off. */
export function recentCutoffChanges(sailing: Rec | undefined, now: Date): CutoffChange[] {
  const out = new Map<string, CutoffChange>();
  for (const h of sailing?.cutoffHistory || []) {
    const t = new Date(h.at).getTime();
    if (isNaN(t) || now.getTime() - t > CHANGED_HOURS * HOUR || t > now.getTime() + 60000) continue;
    const first = out.get(h.field);
    out.set(h.field, { ...h, label: CUTOFF_LABELS[h.field as CutoffField], from: first ? first.from : h.from });
  }
  return [...out.values()].filter(c => c.from !== c.to);
}

export function buildCutoffBoard(st: CutoffState, now: Date): CutoffVessel[] {
  const t = now.getTime();
  const ix = indexState(st);
  const sailings = (st.sailings || []).filter(x => live(x) && (x.status as string) !== 'CANCELLED');
  const groups = new Map<string, { sailing?: Sailing; jobs: Shipment[] }>();
  for (const x of sailings) {
    if (x.status === 'SAILED' || x.status === 'MANIFESTED' || s(x.atd)) continue;
    groups.set(x.id, { sailing: x, jobs: [] });
  }
  for (const j of st.shipments || []) {
    if (!isCutoffJob(j)) continue;
    const x = findJobSailing(j as any, sailings);
    if (x) { groups.get(x.id)?.jobs.push(j); continue; }
    // a job whose vessel has no sailing record yet still shows, with the cut-offs written on the job itself
    const k = jobSailingKey(j);
    if (!k) continue;
    const g = groups.get(`job:${k}`);
    if (g) g.jobs.push(j); else groups.set(`job:${k}`, { jobs: [j] });
  }
  const out: CutoffVessel[] = [];
  for (const [key, g] of groups) {
    const x = g.sailing;
    const first = g.jobs[0];
    if (x && !g.jobs.length && isImportSailing(x, st.shipments || [])) continue;
    const etd = s(x?.etd) || s(first?.etd);
    const etdTime = etd ? parseStandardDate(etd).getTime() : NaN;
    const fields: CutoffField[] = ['docCutoff', 'vgmCutoff', 'cyCutoff', 'customsCutoff'];
    const cutoffs = fields.map(field => { const raw = x ? jobCutoff(first, x, field) : jobCutoff(first, null, field); return { field, label: CUTOFF_LABELS[field], raw, text: cutoffText(raw) }; });
    const anyAhead = cutoffs.some(c => { const d = parseCutoffDateTime(c.raw); return d && d.getTime() > t; });
    const etdNear = !isNaN(etdTime) && etdTime >= t - 2 * DAY && etdTime <= t + 14 * DAY;
    if (!anyAhead && !etdNear) continue;
    const jobs: CutoffJob[] = g.jobs.map(j => {
      const items = itemsOf(j, x, st, ix, t);
      const missing = items.filter(i => i.state === 'missing' || i.state === 'late');
      const next = missing.map(i => i.cutoffAt).filter((n): n is number => n !== null);
      return {
        jobId: j.id, jobNo: s(j.referenceNo) || j.id, bookingNo: s(j.bookingNo), shipperId: s(j.shipperId), shipperName: s(j.shipperName), assignedTo: s(j.assignedTo),
        carrierName: s(j.carrierName) || s(x?.carrierName), items, colour: jobColour(items), missing, nextAt: next.length ? Math.min(...next) : null, chasedAt: istShortOfStamp(ix.chased.get(j.id)),
      };
    });
    const rank: Record<JobColour, number> = { red: 0, amber: 1, green: 2 };
    jobs.sort((a, b) => rank[a.colour] - rank[b.colour] || (a.nextAt ?? Infinity) - (b.nextAt ?? Infinity) || a.jobNo.localeCompare(b.jobNo));
    const nexts = jobs.map(j => j.nextAt).filter((n): n is number => n !== null);
    const red = jobs.filter(j => j.colour === 'red').length;
    const amber = jobs.filter(j => j.colour === 'amber').length;
    out.push({
      key, sailingId: x?.id || '', vesselName: s(x?.vesselName) || s(first?.vesselName), voyageNo: s(x?.voyageNo) || s(first?.voyageNumber), carrierName: s(x?.carrierName) || s(first?.carrierName),
      polCode: s(x?.polCode) || s(first?.polCode), podCode: s(x?.podCode) || s(first?.podCode), etd, etdText: etd ? formatDateStandard(etd) : '—', cutoffs, jobs,
      total: jobs.length, ready: jobs.length - red - amber, atRisk: red + amber, red, amber,
      rollOver: jobs.some(j => j.items.some(i => i.key === 'gate' && i.state === 'late')),
      changes: recentCutoffChanges(x, now), nextAt: nexts.length ? Math.min(...nexts) : null,
    });
  }
  return out.sort((a, b) => (a.nextAt ?? Infinity) - (b.nextAt ?? Infinity) || (parseStandardDate(a.etd || '').getTime() || Infinity) - (parseStandardDate(b.etd || '').getTime() || Infinity) || a.vesselName.localeCompare(b.vesselName));
}

/** communications carry the app's own "28 Dec 2026 01:29 IST" / "DD-MMM-YYYY HH:mm" stamp (already India time). */
function istShortOfStamp(stamp?: string): string {
  if (!stamp) return '';
  const m = /^(\d{1,2})[- ]([A-Za-z]{3})[- ]\d{4},?\s+(\d{2}:\d{2})/.exec(stamp);
  return m ? `${m[1].padStart(2, '0')}-${m[2]} ${m[3]}` : istShort(stamp) || stamp;
}

/** Jobs with a cut-off in the next `hours` hours (or already passed) and something still missing for it. */
export function jobsDueWithin(board: CutoffVessel[], now: Date, hours = 24): Array<{ vessel: CutoffVessel; job: CutoffJob; items: CutoffItem[] }> {
  const end = now.getTime() + hours * HOUR;
  return board.flatMap(vessel => vessel.jobs.map(job => ({ vessel, job, items: job.missing.filter(i => i.cutoffAt !== null && i.cutoffAt > now.getTime() && i.cutoffAt <= end) }))).filter(x => x.items.length > 0);
}

/** Fix 14 N6: jobs with something missing for a cut-off of today or tomorrow (India days); one that passed earlier today is still listed. */
export function jobsDueTodayTomorrow(board: CutoffVessel[], now: Date): Array<{ vessel: CutoffVessel; job: CutoffJob; items: CutoffItem[] }> {
  const start = new Date(`${getSystemDateISO(now)}T00:00:00+05:30`).getTime(); const end = start + 2 * DAY;
  return board.flatMap(vessel => vessel.jobs.map(job => ({ vessel, job, items: job.missing.filter(i => i.cutoffAt !== null && i.cutoffAt >= start && i.cutoffAt < end) }))).filter(x => x.items.length > 0)
    .sort((a, b) => Math.min(...a.items.map(i => i.cutoffAt!)) - Math.min(...b.items.map(i => i.cutoffAt!)));
}

export interface BoardFilter { mine?: string; redOnly?: boolean; carrier?: string; vesselKey?: string }
export function filterBoard(board: CutoffVessel[], f: BoardFilter): CutoffVessel[] {
  const line = f.carrier ? canonicalCarrierKey(f.carrier) : '';
  const narrowed = Boolean(f.mine || f.redOnly);
  return board
    .filter(v => (!f.vesselKey || v.key === f.vesselKey) && (!line || canonicalCarrierKey(v.carrierName) === line))
    .map(v => (narrowed ? { ...v, jobs: v.jobs.filter(j => (!f.mine || j.assignedTo.toLowerCase() === f.mine.toLowerCase()) && (!f.redOnly || j.colour === 'red')) } : v))
    .filter(v => !narrowed || v.jobs.length > 0);
}

// ─── messages ────────────────────────────────────────────────────────────────────────────────────

export const CHASE_TEMPLATE = 'cutoff_chase';
export const CHANGED_TEMPLATE = 'cutoff_changed';

export interface ChaseMessage {
  key: string;
  partyName: string;
  partyId: string;
  contact: string;
  phone: string;
  email: string;
  jobIds: string[];
  jobNos: string[];
  text: string;
  /** the e-mail's own text when it differs from the WhatsApp text (Fix 13 F3) */
  emailBody?: string;
  subject: string;
  templateKey: string;
  waLink: string;
  mailLink: string;
}

const partyOf = (job: CutoffJob, parties: Party[]) => (parties || []).find(p => p.id && p.id === job.shipperId && live(p as any)) || (parties || []).find(p => live(p as any) && looseNameKey(p.name) === looseNameKey(job.shipperName));

function shipperGroups(pairs: Array<{ vessel: CutoffVessel; job: CutoffJob }>, parties: Party[]) {
  const m = new Map<string, { party?: Party; name: string; pairs: Array<{ vessel: CutoffVessel; job: CutoffJob }> }>();
  for (const p of pairs) {
    const party = partyOf(p.job, parties);
    const key = party?.id || `name:${looseNameKey(p.job.shipperName)}`;
    const g = m.get(key);
    if (g) g.pairs.push(p); else m.set(key, { party, name: party?.name || p.job.shipperName || 'Shipper not set', pairs: [p] });
  }
  return m;
}

function finish(key: string, g: { party?: Party; name: string; pairs: Array<{ vessel: CutoffVessel; job: CutoffJob }> }, templateKey: string, templates: WaTemplate[], items: string, company: string, subject: string): ChaseMessage {
  const p = g.party as Rec | undefined;
  const contact = s(p?.primaryContactName);
  const phone = s(p?.whatsapp) || s(p?.whatsappNumber) || s(p?.phone);
  const email = s(p?.email);
  const vessels = [...new Set(g.pairs.map(x => `${x.vessel.vesselName} ${x.vessel.voyageNo}`.trim()))].join(', ');
  const tpl = templates.find(x => x.id === templateKey);
  const text = fillTemplate(tpl?.text || '', { contact: contact || g.name, party: g.name, vessel: vessels, items, company }).text;
  return {
    key, partyName: g.name, partyId: s(p?.id), contact, phone, email, jobIds: g.pairs.map(x => x.job.jobId), jobNos: g.pairs.map(x => x.job.jobNo), text, subject: `${subject} – ${vessels}`, templateKey,
    waLink: waMeLink(phone, text), mailLink: email ? mailtoLink({ to: email, subject: `${subject} – ${vessels}`, body: text }) : '',
  };
}

const jobLine = (vessel: CutoffVessel, job: CutoffJob, many: boolean) => `Job ${job.jobNo}${job.bookingNo ? `, booking ${job.bookingNo}` : ''}${many ? ` (${vessel.vesselName} ${vessel.voyageNo})` : ''}`;

/** One message per shipper: for each of their jobs only what is still missing FROM THEM, with the cut-off in India time. */
export function buildChaseMessages(board: CutoffVessel[], parties: Party[], templates: WaTemplate[], company: string): ChaseMessage[] {
  const pairs = board.flatMap(vessel => vessel.jobs.filter(j => j.missing.some(i => i.ask)).map(job => ({ vessel, job })));
  return [...shipperGroups(pairs, parties)].map(([key, g]) => {
    const many = new Set(g.pairs.map(x => x.vessel.key)).size > 1;
    const items = g.pairs.map(({ vessel, job }) => [jobLine(vessel, job, many), ...job.missing.filter(i => i.ask).map(i => `- ${i.ask}: ${i.cutoffAt === null ? 'cut-off to be confirmed' : i.state === 'late' ? `cut-off was ${i.cutoffText}` : `cut-off ${i.cutoffText}`}`)].join('\n')).join('\n\n');
    return finish(key, g, CHASE_TEMPLATE, templates, items, company, 'Pending before the cut-off');
  });
}

/** One message per shipper on this vessel with the new cut-off times. */
export function buildCutoffChangedMessages(vessel: CutoffVessel, parties: Party[], templates: WaTemplate[], company: string, changes: CutoffChange[] = vessel.changes): ChaseMessage[] {
  if (!changes.length) return [];
  const lines = changes.map(c => `- ${c.label} cut-off: ${cutoffText(c.to)}${s(c.from) ? ` (was ${cutoffText(c.from)})` : ''}`).join('\n');
  return [...shipperGroups(vessel.jobs.map(job => ({ vessel, job })), parties)].map(([key, g]) =>
    finish(key, g, CHANGED_TEMPLATE, templates, `${lines}\n\nYour ${g.pairs.length === 1 ? 'job' : 'jobs'}: ${g.pairs.map(x => x.job.jobNo).join(', ')}`, company, 'Cut-off changed'));
}

/** The log rows for Communication Hub (Draft until the person opens them). */
export const chaseLogRow = (m: ChaseMessage, channel: 'WhatsApp' | 'Email', status: 'Draft' | 'Opened' = 'Draft'): Omit<CommunicationMessage, 'id' | 'timestamp'> => ({
  shipmentId: m.jobIds[0], shipmentIds: m.jobIds, partyName: m.partyName, channel, direction: 'Outbound', recipient: (channel === 'Email' ? m.email : m.phone) || m.partyName,
  ...(channel === 'Email' ? { subject: m.subject } : {}), body: channel === 'Email' ? m.emailBody || m.text : m.text, status, templateKey: m.templateKey,
});

// ─── a changed cut-off ───────────────────────────────────────────────────────────────────────────

/** "changed from 29-Dec 17:00" */
export const changedText = (c: CutoffChange) => `${c.label} changed from ${cutoffText(c.from).replace(/-\d{4}/, '').replace(' IST', '')}`;

/** For My tasks: the India day is what "today" means here. */
export const istDay = (d: Date) => getSystemDateISO(d);
