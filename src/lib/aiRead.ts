/**
 * Fix 13 A4 / A6: what happens to a document read after it comes back (from the AI or from the free text reading).
 * Pure functions: which fields a person may accept, and how accepted fields become the app's own form values.
 * Nothing here saves anything and nothing is guessed: a value that has no match in the app's lists is named, not replaced.
 */
import {
  AI_KINDS, rowHasValue, type AiConfidence, type AiDocKind, type AiField, type AiFieldDef, type AiFields, type AiRow,
} from '../../supabase/functions/_shared/aiSchemas';
import type { DocumentItem, DocumentReadRecord, Party, Sailing, Shipment } from '../types';
import { formatFileSize, type FileRef } from './fileStore';
import { newRecordId } from './recordIds';
import type { VENDOR_COST_HEADS } from './vendorBills';
import { validateContainerNo } from './iso6346';
import { findPort, getAllPorts, type PortEntry, portLabel } from './portList';
import { canonicalCarrierKey } from './carrierLabel';
import { looseNameKey } from './customerStatement';
import { fromDateInputValue, fromDateTimeInputValue, toDateInputValue } from './dateField';
import { parseCutoffDateTime } from './time';
import { statedEquipmentType } from './siExtractor';
import { normalizeVessel, normalizeVoyage } from './sailingKey';

type Rec = Record<string, any>;

export const CONFIDENCE_WORDS: Record<AiConfidence, string> = { high: 'sure', medium: 'check', low: 'not sure' };

/** One line of the review panel. */
export interface ReviewItem {
  id: string;
  /** '' for the document's own fields, "Container 2" for list rows */
  group: string;
  def: AiFieldDef;
  field: AiField;
}

export function reviewItems(kind: AiDocKind, fields: AiFields): ReviewItem[] {
  const def = AI_KINDS[kind];
  const out: ReviewItem[] = def.fields.map(f => ({ id: f.key, group: '', def: f, field: fields[f.key] as AiField }));
  for (const l of def.lists) {
    ((fields[l.key] as AiRow[]) || []).forEach((row, i) => {
      for (const c of l.columns) out.push({ id: `${l.key}[${i}].${c.key}`, group: `${l.rowLabel} ${i + 1}`, def: c, field: row[c.key] as AiField });
    });
  }
  return out;
}

const isContainerNo = (item: Pick<ReviewItem, 'id'>) => /^containers\[\d+\]\.number$/.test(item.id) || item.id === 'containerRef';

/** Why this value may not be accepted ('' = it may). A wrong container check digit is never accepted. */
export function acceptProblem(item: Pick<ReviewItem, 'id' | 'def'>, value: string | number | null): string {
  if (value === null || value === undefined || String(value).trim() === '') return 'Nothing to accept: the field is empty.';
  if (item.def.type === 'number' && !Number.isFinite(Number(String(value).replace(/,/g, '')))) return 'This must be a number.';
  if ((item.def.type === 'date' || item.def.type === 'datetime') && !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(String(value))) return 'Pick the date: it is not certain from the document.';
  if (item.def.options && !item.def.options.includes(String(value))) return `Choose one of: ${item.def.options.join(', ')}.`;
  if (isContainerNo(item)) {
    const iso = validateContainerNo(String(value).replace(/[\s-]/g, '').toUpperCase());
    if (!iso.valid) return iso.message;
  }
  return '';
}

/** The colour word shown: a field that may not be accepted is always red. */
export function shownConfidence(item: ReviewItem): AiConfidence {
  if (item.field.value === null) return 'low';
  return acceptProblem(item, item.field.value) ? 'low' : item.field.confidence;
}

/** "Accept all sure fields": only green ones, never amber or red. Returns their ids. */
export function sureItemIds(items: ReviewItem[]): string[] {
  return items.filter(i => i.field.value !== null && i.field.confidence === 'high' && !acceptProblem(i, i.field.value)).map(i => i.id);
}

/** Only the accepted fields (with a person's corrections), everything else null; list rows with nothing accepted are left out. */
export function acceptedFields(kind: AiDocKind, fields: AiFields, accepted: ReadonlySet<string>, edits: Record<string, string | number | null> = {}): AiFields {
  const def = AI_KINDS[kind];
  const pick = (id: string, d: AiFieldDef, f: AiField): AiField => {
    const value = id in edits ? edits[id] : f?.value ?? null;
    if (!accepted.has(id) || acceptProblem({ id, def: d }, value)) return { value: null, confidence: 'low', foundText: '' };
    let v: string | number = d.type === 'number' ? Number(String(value).replace(/,/g, '')) : String(value).trim();
    if (isContainerNo({ id })) v = String(v).replace(/[\s-]/g, '').toUpperCase();
    return { value: v, confidence: 'high', foundText: f?.foundText || '' };
  };
  const out: AiRow = {};
  for (const f of def.fields) out[f.key] = pick(f.key, f, fields[f.key] as AiField);
  for (const l of def.lists) {
    out[l.key] = ((fields[l.key] as AiRow[]) || []).map((row, i) => {
      const r: AiRow = {};
      for (const c of l.columns) r[c.key] = pick(`${l.key}[${i}].${c.key}`, c, row[c.key] as AiField);
      // surcharges and other lists inside a row follow the row
      for (const inner of l.lists || []) r[inner.key] = row[inner.key] || [];
      return r;
    }).filter(r => l.columns.some(c => (r[c.key] as AiField).value !== null)).filter(rowHasValue);
  }
  return out;
}

export const text = (f: AiFields | AiRow, key: string): string => { const v = (f[key] as AiField | undefined)?.value; return v === null || v === undefined ? '' : String(v).trim(); };
export const num = (f: AiFields | AiRow, key: string): number | null => { const v = (f[key] as AiField | undefined)?.value; return typeof v === 'number' && Number.isFinite(v) ? v : null; };
export const rowsOf = (f: AiFields, key: string): AiRow[] => (Array.isArray(f[key]) ? (f[key] as AiRow[]) : []);

export function countValues(kind: AiDocKind, fields: AiFields): number {
  return reviewItems(kind, fields).filter(i => i.field?.value !== null && i.field?.value !== undefined).length;
}

/** "2026-12-29T17:00" (as written, India time) -> with the offset spelled out. A date without a time stays a date. */
export const isoIst = (v: string): string => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? `${v}:00+05:30` : v);

/** An ISO date / cut-off -> the job's own format ("29-Dec-2026", "29-Dec-2026 17:00"). */
export function isoToJobDate(v: string): string {
  return /T\d{2}:\d{2}/.test(v) ? fromDateTimeInputValue(v) : fromDateInputValue(v);
}

/** A port written in any usual way: "Mundra (INMUN)", "INMUN", "INMUN - Mundra", "Mundra, India". null when not in the list. */
export function portFromWords(words: string, ports: PortEntry[] = getAllPorts()): PortEntry | null {
  const w = String(words || '').trim();
  if (!w) return null;
  const whole = findPort(w, ports);
  if (whole) return whole;
  for (const m of w.toUpperCase().matchAll(/(?<![A-Z0-9])([A-Z]{2}[A-Z0-9]{3})(?![A-Z0-9])/g)) {
    const hit = ports.find(p => p.code === m[1] && p.kind === 'Seaport') || ports.find(p => p.code === m[1]);
    if (hit) return hit;
  }
  return findPort(w.split(/\s*[,/(–-]\s*/)[0], ports);
}

const live = (p: Party) => !p.deleted_at && !p.isSelf;

/** The Party Master carrier with this name (aliases like "Maersk Line" included). Never creates one. */
export function carrierFromWords(name: string, parties: Party[]): Party | null {
  const key = canonicalCarrierKey(name);
  if (!key) return null;
  const carriers = parties.filter(p => live(p) && p.type === 'Carrier');
  return carriers.find(p => canonicalCarrierKey(p.name, p.code) === key) || carriers.find(p => looseNameKey(p.name) === looseNameKey(name)) || null;
}

// ─── the line's booking ──────────────────────────────────────────────────────────────────────────

export interface ShipmentPrefill {
  bookingNo?: string; carrierId?: string; vesselName?: string; voyageNumber?: string; serviceName?: string;
  placeOfReceipt?: string; polCode?: string; podCode?: string; fpodCode?: string;
  etd?: string; eta?: string; cargoDescription?: string;
  equipment: Array<{ type: string; count: number }>;
  emptyPickupDepot?: string; emptyPickupValidTill?: string; gateInTerminal?: string;
  /** ISO, India time: "2026-12-29T17:00:00+05:30" (only the date when the line wrote no time) */
  siCutoff?: string; vgmCutoff?: string; cyCutoff?: string; customsCutoff?: string;
  freeDaysPol?: number; freeDaysPod?: number; bookingRemarks?: string; bookingDate?: string;
  /** Plain notes for things the document says that the app's lists do not have (never replaced by a default). */
  notes: string[];
}

export function bookingReadToShipmentPrefill(f: AiFields, ctx: { parties: Party[]; ports?: PortEntry[] }): ShipmentPrefill {
  const notes: string[] = [];
  const out: ShipmentPrefill = { equipment: [], notes };
  const take = (key: keyof ShipmentPrefill, v: unknown) => { if (v !== '' && v !== null && v !== undefined) (out as any)[key] = v; };
  take('bookingNo', text(f, 'bookingNo'));
  take('vesselName', text(f, 'vessel').toUpperCase());
  take('voyageNumber', text(f, 'voyage').toUpperCase());
  take('serviceName', text(f, 'service'));
  take('placeOfReceipt', text(f, 'placeOfReceipt'));
  take('cargoDescription', text(f, 'commodity'));
  take('emptyPickupDepot', text(f, 'emptyPickupDepot'));
  take('gateInTerminal', text(f, 'gateInTerminal'));
  take('bookingRemarks', text(f, 'remarks'));
  for (const k of ['etd', 'eta', 'emptyPickupValidTill', 'bookingDate'] as const) take(k, text(f, k));
  take('siCutoff', isoIst(text(f, 'siCutoff')));
  take('vgmCutoff', isoIst(text(f, 'vgmCutoff')));
  take('cyCutoff', isoIst(text(f, 'gateCutoff')));
  take('customsCutoff', isoIst(text(f, 'customsCutoff')));
  take('freeDaysPol', num(f, 'freeDaysPol'));
  take('freeDaysPod', num(f, 'freeDaysPod'));
  const line = text(f, 'carrier');
  if (line) {
    const c = carrierFromWords(line, ctx.parties);
    if (c) out.carrierId = c.id; else notes.push(`Shipping line "${line}" is not in Party Master. Add it there, then choose it in step 2.`);
  }
  for (const [key, field, label] of [['polCode', 'pol', 'Port of loading'], ['podCode', 'pod', 'Port of discharge'], ['fpodCode', 'fpod', 'Final port']] as const) {
    const w = text(f, field);
    if (!w) continue;
    const p = portFromWords(w, ctx.ports);
    if (p) out[key] = p.code; else notes.push(`${label} "${w}" is not in the port list. Choose it in step 3.`);
  }
  for (const r of rowsOf(f, 'equipment')) {
    const type = statedEquipmentType(text(r, 'type')) || '';
    const count = Math.round(num(r, 'count') || 0);
    if (type && count > 0 && count <= 200) out.equipment.push({ type, count });
    else if (text(r, 'type')) notes.push(`Equipment "${text(r, 'type')}" could not be used. Set the boxes in step 4.`);
  }
  return out;
}

/** The job fields a booking read fills (dates in the job's own format). Used for a new job and for ticked rows of an update. */
export function prefillToJobFields(p: ShipmentPrefill): Partial<Shipment> {
  const out: Partial<Shipment> = {};
  const put = (k: keyof Shipment, v: unknown) => { if (v !== undefined && v !== '') (out as any)[k] = v; };
  put('customsCutoff', p.customsCutoff && isoToJobDate(p.customsCutoff));
  put('emptyPickupDepot', p.emptyPickupDepot);
  put('emptyPickupValidTill', p.emptyPickupValidTill && isoToJobDate(p.emptyPickupValidTill));
  put('gateInTerminal', p.gateInTerminal);
  put('serviceName', p.serviceName);
  put('bookingRemarks', p.bookingRemarks);
  put('bookingDate', p.bookingDate && isoToJobDate(p.bookingDate));
  if (p.freeDaysPol !== undefined && p.freeDaysPol >= 0) out.freeDaysPol = p.freeDaysPol;
  if (p.freeDaysPod !== undefined && p.freeDaysPod > 0) { out.freeDaysQty = p.freeDaysPod; out.freeDaysType = 'DETENTION_AT_DESTINATION'; }
  return out;
}

export interface BookingDiffRow {
  key: string;
  label: string;
  lineSays: string;
  jobHas: string;
  /** What ticking the row changes on the job; null = shown for information (change it by hand). */
  updates: Partial<Shipment> | null;
  note?: string;
}

const sameWords = (a: unknown, b: unknown) => String(a ?? '').trim().replace(/\s+/g, ' ').toUpperCase() === String(b ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
const sameTime = (a: string, b: string) => {
  const x = parseCutoffDateTime(a); const y = parseCutoffDateTime(b);
  return Boolean(x && y && x.getTime() === y.getTime());
};

/** "line says / job has": only the fields that really differ. */
export function bookingUpdateDiff(job: Shipment, p: ShipmentPrefill, ctx: { parties: Party[]; ports?: PortEntry[] }): BookingDiffRow[] {
  const rows: BookingDiffRow[] = [];
  const add = (key: string, label: string, lineSays: unknown, jobHas: unknown, same: boolean, updates: Partial<Shipment> | null, note?: string) => {
    if (lineSays === undefined || lineSays === '' || same) return;
    rows.push({ key, label, lineSays: String(lineSays), jobHas: String(jobHas ?? '').trim() || '—', updates, ...(note ? { note } : {}) });
  };
  add('bookingNo', 'Booking no', p.bookingNo, job.bookingNo, sameWords(p.bookingNo, job.bookingNo), { bookingNo: p.bookingNo });
  if (p.carrierId) {
    const c = ctx.parties.find(x => x.id === p.carrierId);
    add('carrier', 'Shipping line', c?.name, job.carrierName, canonicalCarrierKey(c?.name, c?.code) === canonicalCarrierKey(job.carrierName, job.carrierScac), { carrierId: c?.id, carrierName: c?.name, carrierScac: c?.code });
  }
  add('vessel', 'Vessel', p.vesselName, job.vesselName, normalizeVessel(p.vesselName) === normalizeVessel(job.vesselName), { vesselName: p.vesselName });
  add('voyage', 'Voyage', p.voyageNumber, job.voyageNumber, normalizeVoyage(p.voyageNumber) === normalizeVoyage(job.voyageNumber), { voyageNumber: p.voyageNumber });
  const ports = ctx.ports || getAllPorts();
  for (const [key, label, name] of [['polCode', 'Port of loading', 'polName'], ['podCode', 'Port of discharge', 'podName'], ['fpodCode', 'Final port', 'fpodName']] as const) {
    const code = p[key];
    if (!code) continue;
    const e = ports.find(x => x.code === code);
    const full = e ? `${e.name}, ${e.country}` : code;
    add(key, label, `${full} (${code})`, job[key] ? `${job[name] || ''} (${job[key]})`.trim() : '', code === String(job[key] || '').toUpperCase(), { [key]: code, [name]: full } as Partial<Shipment>);
  }
  for (const [key, label] of [['etd', 'ETD'], ['eta', 'ETA']] as const) {
    const v = p[key];
    if (v) add(key, label, isoToJobDate(v), job[key], toDateInputValue(job[key]) === v, { [key]: isoToJobDate(v) } as Partial<Shipment>);
  }
  for (const [key, label, also] of [['siCutoff', 'SI cut-off', 'docCutoff'], ['vgmCutoff', 'VGM cut-off', ''], ['cyCutoff', 'Gate-in cut-off', ''], ['customsCutoff', 'Customs cut-off', '']] as const) {
    const v = p[key];
    if (!v) continue;
    const jobDate = isoToJobDate(v);
    add(key, label, jobDate, job[key], sameTime(jobDate, String(job[key] || '')), { [key]: jobDate, ...(also ? { [also]: jobDate } : {}) } as Partial<Shipment>);
  }
  const extra = prefillToJobFields(p);
  for (const [key, label] of [['emptyPickupDepot', 'Empty pick-up depot'], ['emptyPickupValidTill', 'Empty pick-up valid till'], ['gateInTerminal', 'Gate-in terminal'], ['serviceName', 'Service'], ['bookingRemarks', 'Remarks']] as const) {
    add(key, label, extra[key], job[key], sameWords(extra[key], job[key]), { [key]: extra[key] } as Partial<Shipment>);
  }
  if (extra.freeDaysPol !== undefined) add('freeDaysPol', 'Free days at POL', extra.freeDaysPol, job.freeDaysPol, extra.freeDaysPol === job.freeDaysPol, { freeDaysPol: extra.freeDaysPol });
  if (extra.freeDaysQty) add('freeDaysPod', 'Free days at POD', extra.freeDaysQty, job.freeDaysQty, extra.freeDaysQty === Number(job.freeDaysQty), { freeDaysQty: extra.freeDaysQty, freeDaysType: extra.freeDaysType });
  if (p.cargoDescription) add('commodity', 'Commodity', p.cargoDescription, job.cargoDescription, sameWords(p.cargoDescription, job.cargoDescription), { cargoDescription: p.cargoDescription });
  if (p.equipment.length) {
    const words = (list: Array<{ type: string; count: number }>) => list.filter(e => e.count > 0).sort((a, b) => a.type.localeCompare(b.type)).map(e => `${e.count} x ${e.type}`).join(', ');
    const tally = new Map<string, number>();
    for (const c of job.containers || []) { const t = statedEquipmentType(c.equipmentType) || c.equipmentType; tally.set(t, (tally.get(t) || 0) + 1); }
    const lineTally = new Map<string, number>();
    for (const e of p.equipment) lineTally.set(e.type, (lineTally.get(e.type) || 0) + e.count);
    const asList = (m: Map<string, number>) => [...m].map(([type, count]) => ({ type, count }));
    add('equipment', 'Equipment', words(asList(lineTally)), words(asList(tally)), words(asList(lineTally)) === words(asList(tally)), null, 'Change the boxes in the Containers tab.');
  }
  return rows;
}

/** The vessel's own cut-offs that differ from the line's booking (Sailing "Doc cut-off" is the SI cut-off). null = none differ. */
export function sailingCutoffUpdates(sailing: Sailing, p: ShipmentPrefill): { updates: Partial<Sailing>; changes: Array<{ label: string; from: string; to: string }> } | null {
  const updates: Partial<Sailing> = {};
  const changes: Array<{ label: string; from: string; to: string }> = [];
  for (const [key, from, label] of [['docCutoff', 'siCutoff', 'SI cut-off'], ['vgmCutoff', 'vgmCutoff', 'VGM cut-off'], ['cyCutoff', 'cyCutoff', 'Gate-in cut-off'], ['customsCutoff', 'customsCutoff', 'Customs cut-off']] as const) {
    const v = p[from];
    if (!v) continue;
    const to = isoToJobDate(v);
    if (sameTime(to, String(sailing[key] || ''))) continue;
    updates[key] = to;
    changes.push({ label, from: String(sailing[key] || '').trim() || '—', to });
  }
  return changes.length ? { updates, changes } : null;
}

// ─── the shipper's SI ────────────────────────────────────────────────────────────────────────────

/** The SI record's own fields from a read. `rawContent` is the accepted values as labelled lines, so the SI screen shows what was used. */
export function siReadToRecord(f: AiFields): { senderName: string; rawContent: string; parsedData: Rec } {
  const t = (k: string) => text(f, k) || undefined;
  const boxes = rowsOf(f, 'containers').map(r => ({
    count: 1, sizeType: statedEquipmentType(text(r, 'type')) || text(r, 'type'), containerNumber: text(r, 'number'), sealNumber: text(r, 'seal').toUpperCase(),
    packages: num(r, 'packages') || 0, packageKind: text(r, 'packageKind'), grossKg: num(r, 'grossKg') || 0, ...(num(r, 'netKg') ? { netKg: num(r, 'netKg')! } : {}), cbm: num(r, 'cbm') || 0,
  }));
  const sum = (k: 'packages' | 'grossKg' | 'cbm') => Math.round(boxes.reduce((a, b) => a + b[k], 0) * 1000) / 1000;
  const kinds = [...new Set(boxes.map(b => b.packageKind.toUpperCase()).filter(Boolean))];
  const packageKind = kinds.length === 1 ? boxes.find(b => b.packageKind)!.packageKind : kinds.length > 1 ? 'PACKAGES' : '';
  const vesselVoyage = [text(f, 'vessel'), text(f, 'voyage')].filter(Boolean).join(' / ');
  const sizes = new Map<string, number>();
  for (const b of boxes) if (b.sizeType) sizes.set(b.sizeType, (sizes.get(b.sizeType) || 0) + 1);
  const equipmentSummary = [...sizes].map(([type, c]) => `${c} x ${type}`).join(' + ');
  const parsedData: Rec = {
    shipperName: t('shipperName'), shipperAddress: t('shipperAddress'), consigneeName: t('consigneeName'), consigneeAddress: t('consigneeAddress'),
    notifyParty: t('notifyName'), notifyAddress: t('notifyAddress'), pol: t('pol'), pod: t('pod'), placeOfDelivery: t('fpod'),
    cargoDescription: t('cargoDescription'), hsCode: t('hsCodes'), marksAndNumbers: t('marks'), vesselVoyage: vesselVoyage || undefined, bookingNo: t('bookingNo'),
    freightTerms: t('freightTerms'), originalBls: num(f, 'originals') || undefined, blType: t('blType'),
    consigneeIec: t('consigneeIec'), shipperIec: t('shipperIec'), shipperGstin: t('gstin'),
    shipperInvoiceNo: t('shipperInvoiceNo'), shippingBillNo: t('shippingBillNo'), shippingBillDate: text(f, 'shippingBillDate') ? isoToJobDate(text(f, 'shippingBillDate')) : undefined,
    packageKind: packageKind || undefined,
    packageCount: sum('packages') > 0 ? `${sum('packages')} ${packageKind || 'PACKAGES'}` : undefined,
    grossWeightKg: sum('grossKg') || undefined, volumeCbm: sum('cbm') || undefined, equipmentSummary: equipmentSummary || undefined,
    containerLines: boxes,
    containers: boxes.filter(b => b.containerNumber).map(b => ({ containerNumber: b.containerNumber, sealNumber: b.sealNumber, sizeType: b.sizeType })),
  };
  for (const k of Object.keys(parsedData)) if (parsedData[k] === undefined) delete parsedData[k];
  const line = (label: string, v: unknown) => (v ? `${label}: ${String(v).replace(/\s*\n\s*/g, ', ')}` : '');
  const rawContent = [
    line('Shipper', [text(f, 'shipperName'), text(f, 'shipperAddress')].filter(Boolean).join(', ')),
    line('Consignee', [text(f, 'consigneeName'), text(f, 'consigneeAddress')].filter(Boolean).join(', ')),
    line('Notify', [text(f, 'notifyName'), text(f, 'notifyAddress')].filter(Boolean).join(', ')),
    line('Shipper IEC', parsedData.shipperIec), line('Consignee IEC', parsedData.consigneeIec), line('GSTIN', parsedData.shipperGstin),
    line('Booking No', parsedData.bookingNo), line('POL', parsedData.pol), line('POD', parsedData.pod), line('Place of Delivery', parsedData.placeOfDelivery), line('Vessel', vesselVoyage),
    line('Marks', parsedData.marksAndNumbers), line('Cargo', parsedData.cargoDescription), line('HS Code', parsedData.hsCode),
    line('Packages', parsedData.packageCount), line('Gross Weight', parsedData.grossWeightKg ? `${parsedData.grossWeightKg} KG` : ''), line('Measurement', parsedData.volumeCbm ? `${parsedData.volumeCbm} CBM` : ''),
    line('Equipment', equipmentSummary), line('Freight', parsedData.freightTerms), line('B/L type', parsedData.blType), line('Originals', parsedData.originalBls),
    line('Invoice No', parsedData.shipperInvoiceNo), line('Shipping Bill No', parsedData.shippingBillNo), line('Shipping Bill Date', parsedData.shippingBillDate),
    ...boxes.map(b => [b.containerNumber || b.sizeType, b.sealNumber, b.containerNumber ? b.sizeType : '', b.packages ? `${b.packages} ${b.packageKind || 'PACKAGES'}` : '', b.grossKg ? `${b.grossKg} KG` : '', b.cbm ? `${b.cbm} CBM` : ''].filter(Boolean).join(' / ')),
  ].filter(Boolean).join('\n');
  return { senderName: text(f, 'shipperName'), rawContent, parsedData };
}

// ─── the line's MBL ──────────────────────────────────────────────────────────────────────────────

export interface MblPrefill {
  mblNumber: string; carrier: string; bookingRef: string; shipper: string; consigneeName: string; consigneeAddress: string; notifyName: string; notifyAddress: string;
  vesselVoyage: string; pol: string; pod: string; containers: string[]; totalWeightKg: number; paymentStatus: 'Paid' | 'Collect' | ''; notes: string[];
}
/** The first line of a printed party block is the name, the rest the address. */
const block = (v: string) => { const [name = '', ...rest] = v.split(/\n/).map(x => x.trim()).filter(Boolean); return { name: name.toUpperCase(), address: rest.join(', ') }; };
export function mblReadToForm(f: AiFields, ports: PortEntry[]): MblPrefill {
  const notes: string[] = [];
  const port = (key: string, label: string) => {
    const w = text(f, key);
    if (!w) return '';
    const p = portFromWords(w, ports);
    if (!p) notes.push(`${label} "${w}" is not in the port list. Choose it by hand.`);
    return p ? portLabel(p) : '';
  };
  const c = block(text(f, 'consignee')); const n = block(text(f, 'notify'));
  const terms = text(f, 'freightTerms');
  return {
    mblNumber: text(f, 'mblNo').toUpperCase(), carrier: text(f, 'carrier'), bookingRef: text(f, 'bookingNo').toUpperCase(), shipper: block(text(f, 'shipper')).name,
    consigneeName: c.name, consigneeAddress: c.address, notifyName: n.name, notifyAddress: n.address,
    vesselVoyage: [text(f, 'vessel'), text(f, 'voyage')].filter(Boolean).join(' / ').toUpperCase(), pol: port('pol', 'Port of loading'), pod: port('pod', 'Port of discharge'),
    containers: rowsOf(f, 'containers').map(r => text(r, 'number').replace(/[\s-]/g, '').toUpperCase()).filter(Boolean),
    totalWeightKg: num(f, 'totalWeightKg') || Math.round(rowsOf(f, 'containers').reduce((a, r) => a + (num(r, 'grossKg') || 0), 0) * 1000) / 1000,
    paymentStatus: /collect/i.test(terms) ? 'Collect' : /pre-?paid|paid/i.test(terms) ? 'Paid' : '', notes,
  };
}

// ─── vendor bills ────────────────────────────────────────────────────────────────────────────────

/** The existing party of a bill: the GSTIN first, then the name. null when there is none (a party is never created here). */
export function matchVendorParty(parties: Party[], vendor: { gstin?: string; name?: string }): { party: Party; by: 'GSTIN' | 'name' } | null {
  const list = (parties || []).filter(live);
  const g = String(vendor.gstin || '').replace(/\s/g, '').toUpperCase();
  if (g) {
    const hit = list.find(p => String(p.gstin || '').replace(/\s/g, '').toUpperCase() === g);
    if (hit) return { party: hit, by: 'GSTIN' };
  }
  const n = looseNameKey(vendor.name);
  const hit = n ? list.find(p => looseNameKey(p.name) === n) : undefined;
  return hit ? { party: hit, by: 'name' } : null;
}

const refKey = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Jobs named on the bill by booking, B/L, container or job number. The person picks; nothing is linked by itself. */
export function suggestJobsForBill(f: AiFields, ctx: { shipments: Shipment[]; hbls?: Rec[]; mbls?: Rec[] }): Array<{ jobId: string; why: string }> {
  const out: Array<{ jobId: string; why: string }> = [];
  const add = (jobId: unknown, why: string) => { const id = String(jobId || ''); if (id && ctx.shipments.some(s => s.id === id && !s.deleted_at) && !out.some(o => o.jobId === id)) out.push({ jobId: id, why }); };
  const job = refKey(text(f, 'jobRef')); const bkg = refKey(text(f, 'bookingRef')); const bl = refKey(text(f, 'blRef')); const box = refKey(text(f, 'containerRef'));
  if (job) ctx.shipments.filter(s => refKey(s.id) === job).forEach(s => add(s.id, `job no ${text(f, 'jobRef')}`));
  if (bkg) ctx.shipments.filter(s => refKey(s.bookingNo) === bkg).forEach(s => add(s.id, `booking no ${text(f, 'bookingRef')}`));
  if (bl) {
    ctx.shipments.filter(s => refKey(s.mblNo) === bl || refKey(s.hblNo) === bl).forEach(s => add(s.id, `B/L ${text(f, 'blRef')}`));
    (ctx.hbls || []).filter(h => refKey(h.hblNumber) === bl || refKey(h.mblNumber) === bl).forEach(h => add(h.shipmentId, `B/L ${text(f, 'blRef')}`));
    (ctx.mbls || []).filter(m => refKey(m.mblNumber) === bl).forEach(m => add(m.shipmentId, `B/L ${text(f, 'blRef')}`));
  }
  if (box) ctx.shipments.filter(s => (s.containers || []).some(c => refKey(c.containerNumber) === box)).forEach(s => add(s.id, `container ${text(f, 'containerRef')}`));
  return out;
}

/** The cost head a bill line is booked to, from its own words ('' = the person picks). */
export function costHeadOf(description: string): (typeof VENDOR_COST_HEADS)[number] | '' {
  const d = description.toUpperCase();
  const rules: Array<[RegExp, (typeof VENDOR_COST_HEADS)[number]]> = [
    [/\bTHC\b|TERMINAL HANDLING/, 'THC'], [/\bVGM\b|WEIGHMENT/, 'VGM'], [/DETENTION|DEMURRAGE/, 'Detention'], [/OCEAN FREIGHT|SEA FREIGHT|BASIC FREIGHT|\bO\/?F\b|\bBAF\b|BUNKER/, 'Ocean Freight'],
    [/TRANSPORT|TRUCK|HAULAGE|CARTAGE|LOLO|LIFT ?ON/, 'Transport'], [/CUSTOMS CLEARANCE|\bCHA\b|AGENCY CHARGE/, 'CHA'], [/\bCFS\b|STUFFING|DESTUFFING/, 'CFS'], [/\bB\/?L\b|DOCUMENT|\bDOC\b|\bSEAL\b|\bBL FEE/, 'Documentation'],
  ];
  return rules.find(([re]) => re.test(d))?.[1] || '';
}

export interface BillPrefill {
  vendorName: string; vendorGstin: string; party: Party | null; matchedBy: 'GSTIN' | 'name' | '';
  billNumber: string; billDate: string; dueDate: string; currency: 'INR' | 'USD' | 'EUR' | 'AED' | '';
  lines: Array<{ description: string; amount: number; currency: 'INR' | 'USD' | 'EUR' | 'AED' | ''; sac: string }>;
  /** one GST rate for the whole bill (the form keeps one); null when the lines carry different rates or none is written */
  gstRate: number | null;
  notes: string[];
}
const BILL_CCY = ['INR', 'USD', 'EUR', 'AED'] as const;
const billCurrency = (v: string): BillPrefill['currency'] => {
  const u = v.trim().toUpperCase().replace(/^RS\.?$|^₹$|^RUPEES?$/, 'INR').replace(/^US\$$|^\$$/, 'USD').replace(/^€$/, 'EUR');
  return (BILL_CCY as readonly string[]).includes(u) ? (u as BillPrefill['currency']) : '';
};

export function vendorReadToBill(f: AiFields, parties: Party[]): BillPrefill {
  const notes: string[] = [];
  const m = matchVendorParty(parties, { gstin: text(f, 'vendorGstin'), name: text(f, 'vendorName') });
  if (!m && text(f, 'vendorName')) notes.push(`"${text(f, 'vendorName')}" is not in Party Master. Choose the vendor, or add it there first.`);
  const currency = billCurrency(text(f, 'currency'));
  if (text(f, 'currency') && !currency) notes.push(`Currency "${text(f, 'currency')}" cannot be used on a bill here. Enter the amounts by hand.`);
  const rates = new Set<number>();
  const lines: BillPrefill['lines'] = [];
  for (const r of rowsOf(f, 'lines')) {
    const amount = num(r, 'amount');
    if (amount === null) continue;
    const rate = num(r, 'gstRate');
    if (rate !== null) rates.add(rate);
    const lineCcy = text(r, 'currency') ? billCurrency(text(r, 'currency')) : currency;
    if (text(r, 'currency') && !lineCcy) { notes.push(`Line "${text(r, 'description')}" is in ${text(r, 'currency')}, which a bill here cannot hold. Enter it by hand.`); continue; }
    lines.push({ description: text(r, 'description'), amount, currency: lineCcy, sac: text(r, 'sac') });
  }
  const taxable = num(f, 'taxableTotal');
  if (lines.length === 0 && taxable !== null) lines.push({ description: '', amount: taxable, currency, sac: '' });
  if (rates.size > 1) notes.push(`The lines carry different GST rates (${[...rates].sort((a, b) => a - b).join('%, ')}%). Set the GST by hand.`);
  if (lines.length && taxable !== null) {
    const total = Math.round(lines.reduce((a, l) => a + l.amount, 0) * 100) / 100;
    if (new Set(lines.map(l => l.currency)).size === 1 && Math.abs(total - taxable) > 1) notes.push(`The lines add up to ${total} but the bill says ${taxable} before GST. Check the lines.`);
  }
  return {
    vendorName: m?.party.name || text(f, 'vendorName'), vendorGstin: text(f, 'vendorGstin').replace(/\s/g, '').toUpperCase() || m?.party.gstin || '', party: m?.party || null, matchedBy: m?.by || '',
    billNumber: text(f, 'invoiceNo'), billDate: text(f, 'invoiceDate'), dueDate: text(f, 'dueDate'), currency, lines, gstRate: rates.size === 1 ? [...rates][0] : null, notes,
  };
}

// ─── the record kept of each accepted read (A6) ──────────────────────────────────────────────────

export function buildReadRecord(kind: AiDocKind, f: AiFields, meta: Pick<DocumentReadRecord, 'method' | 'source'> & Partial<DocumentReadRecord>): Omit<DocumentReadRecord, 'id' | 'by' | 'at'> {
  const values: Record<string, string | number> = {};
  for (const d of AI_KINDS[kind].fields) { const v = (f[d.key] as AiField)?.value; if (v !== null && v !== undefined) values[d.key] = typeof v === 'string' ? v.slice(0, 500) : v; }
  const rec: Omit<DocumentReadRecord, 'id' | 'by' | 'at'> = { ...meta, docKind: kind, acceptedCount: countValues(kind, f), values };
  const eq = rowsOf(f, 'equipment').map(r => ({ type: statedEquipmentType(text(r, 'type')) || text(r, 'type'), count: num(r, 'count') || 0 })).filter(e => e.type && e.count);
  if (eq.length) rec.equipment = eq;
  const boxes = rowsOf(f, 'containers').map(r => ({ number: text(r, 'number') || undefined, seal: text(r, 'seal') || undefined, type: text(r, 'type') || undefined, packages: num(r, 'packages') ?? undefined, grossKg: num(r, 'grossKg') ?? undefined }));
  if (boxes.length) rec.containers = boxes;
  return rec;
}

const VAULT_CATEGORY: Record<AiDocKind, DocumentItem['category']> = { booking_confirmation: 'Other', shipping_instruction: 'Other', carrier_mbl: 'MBL', vendor_invoice: 'Other', rate_sheet: 'Other' };
/** The Vault record of a file that was uploaded for reading (null when the file stayed in the browser). */
export function readFileToVault(read: { docKind: AiDocKind; source: string; fileRef?: FileRef }, shipmentId: string | undefined, by: string, uploadedAt: string): DocumentItem | null {
  const ref = read.fileRef;
  if (!ref?.storagePath) return null;
  return {
    id: newRecordId('doc'), ...(shipmentId ? { shipmentId } : {}), title: `${AI_KINDS[read.docKind].title} · ${ref.fileName.replace(/\.[^.]+$/, '')}`, category: VAULT_CATEGORY[read.docKind],
    fileName: ref.fileName, fileSize: formatFileSize(ref.sizeBytes), mimeType: ref.mimeType, file: ref, uploadedAt, uploadedBy: by, status: 'Verified',
  };
}

export const kindTitle = (kind: AiDocKind): string => AI_KINDS[kind].title;

export const latestBookingRead = (reads: DocumentReadRecord[] | undefined, jobId: string): DocumentReadRecord | undefined =>
  (reads || []).filter(r => r.docKind === 'booking_confirmation' && r.shipmentId === jobId && !r.deleted_at).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "28-Dec 14:05" in India time. */
export function shortIst(iso: string | Date): string {
  const t = new Date(iso);
  if (isNaN(t.getTime())) return '';
  const i = new Date(t.getTime() + 330 * 60_000);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${p(i.getUTCDate())}-${MON[i.getUTCMonth()]} ${p(i.getUTCHours())}:${p(i.getUTCMinutes())}`;
}
/** Job page: "Filled from the line's booking (read on 28-Dec 14:05 by Aman)". */
export const filledFromText = (r: DocumentReadRecord): string => `Filled from the line's booking (read on ${shortIst(r.at)} by ${r.by})`;
