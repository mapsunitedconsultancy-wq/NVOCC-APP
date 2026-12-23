/**
 * Fix 9 C3: the full Shipping Instruction reading.
 * Builds on extractShippingInstructionFromText (which stays the one text parser) and adds:
 *   container lines, marks, freight terms, booking no., place of receipt / delivery, number of original B/Ls,
 *   totals summed across container lines (2 x 21,500 kg = 43,000 kg), tidied stray commas, the booking linked to its job,
 *   the status words (New / Parsed / Converted / Rejected) and the "Fields found" count.
 * Nothing is invented: a field not in the text stays empty.
 */
import type { ShippingInstruction, SiContainerLine } from '../types/v4Types';
import { extractShippingInstructionFromText, labelRegex, SI_PACKAGE_UNITS, statedEquipmentType, type SiExtractionResult } from './siExtractor';

const num = (t: string) => Number(String(t || '').replace(/,/g, ''));
const fmtN = (n: number) => n.toLocaleString('en-US');

/** "Morbi,, Gujarat ," -> "Morbi, Gujarat" */
export function tidySiText(v: unknown): string {
  return String(v ?? '')
    .replace(/\s*,(?:\s*,)+/g, ',')
    .replace(/\s+,/g, ',')
    .replace(/,(?=\S)/g, ', ')
    .replace(/[,;\s]+$/g, '')
    .replace(/^[,;\s]+/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const CONTAINER_G = /\b[A-Z]{4}\d{7}\b/g;

/** The text of each container: from the line naming it up to the next container's line. */
function containerBlocks(raw: string): Array<{ code: string; text: string; line: string }> {
  const lines = String(raw || '').split(/\r?\n/);
  const starts: Array<{ code: string; idx: number }> = [];
  const seen = new Set<string>();
  lines.forEach((l, idx) => {
    for (const code of l.toUpperCase().match(CONTAINER_G) || []) {
      if (seen.has(code)) continue;
      seen.add(code);
      starts.push({ code, idx });
    }
  });
  return starts.map((s, i) => {
    const sameLine = starts.filter(x => x.idx === s.idx);
    // Several boxes on one line ("FCIU1 & FCIU2"): each gets only its own line, nothing below.
    const end = sameLine.length > 1 ? s.idx + 1 : (starts.find((x, j) => j > i && x.idx > s.idx)?.idx ?? lines.length);
    const block = lines.slice(s.idx, end);
    // A block stops at a "total" line so the totals are not read as one box's figures.
    const cut = block.findIndex((l, k) => k > 0 && /\btotal\b/i.test(l));
    return { code: s.code, text: (cut > 0 ? block.slice(0, cut) : block).join('\n'), line: lines[s.idx] };
  });
}

const PKG_RE = new RegExp(`(\\d[\\d,]*)\\s*(${SI_PACKAGE_UNITS})\\b`, 'i');
const WEIGHT_RE = /(?<!net\s*(?:wt|weight)?\s*[:\-]?\s*)(?<!tare\s*[:\-]?\s*)(\d[\d,]*(?:\.\d+)?)\s*(kgs?|mt|tons?)\b/i;

function readLine(code: string, text: string, fallbackType: string): SiContainerLine {
  const after = text.slice(text.toUpperCase().indexOf(code) + code.length);
  // "SEAL ML123456" / "Seal No: ML123456" first, then the token after a slash ("MSCU1234567 / ML123456").
  const labelled = /\bseal(?:\s*(?:no\.?|#|number))?\s*[:\-]?\s*(?!seal\b)([A-Z0-9-]{4,})/i.exec(text)?.[1] || '';
  const slash = /^\s*(?:[,;]\s*)?(?:\/|-)\s*([A-Z0-9-]{4,})/i.exec(after)?.[1] || '';
  const seal = labelled || (/^seals?$/i.test(slash) ? '' : slash);
  const pk = PKG_RE.exec(text);
  const wt = WEIGHT_RE.exec(text.replace(/\b(?:net|tare)\s*(?:wt|weight)?\s*[:\-]?\s*\d[\d,]*(?:\.\d+)?\s*(?:kgs?|mt|tons?)\b/gi, ''));
  const cbm = /(\d+(?:\.\d+)?)\s*cbm\b/i.exec(text);
  let kg = 0;
  if (wt) {
    const n = num(wt[1]);
    kg = /^(mt|ton)/i.test(wt[2]) ? Math.round(n * 1000) : Math.round(n);
  }
  return {
    count: 1,
    sizeType: statedEquipmentType(text.replace(code, '')) || fallbackType,
    containerNumber: code,
    sealNumber: /^[A-Z]{4}\d{7}$/i.test(seal) ? '' : seal.toUpperCase(),
    packages: pk ? num(pk[1]) : 0,
    packageKind: pk ? pk[2].toUpperCase() : '',
    grossKg: kg,
    cbm: cbm ? Number(cbm[1]) : 0,
  };
}

export interface SiFullResult {
  report: SiExtractionResult;
  parsedData: NonNullable<ShippingInstruction['parsedData']>;
  /** Job id the booking number in the text points to ('' when none). */
  linkedShipmentId: string;
}

function pick(raw: string, labels: string): string {
  const m = raw.match(labelRegex(labels));
  return m && m[1] ? tidySiText(m[1]) : '';
}

/** The job a booking number (or a job number written in the SI) belongs to. */
export function linkSiToJob(raw: string, bookingRef: string, shipments: Array<{ id: string; [k: string]: any }> = []): string {
  const ref = String(bookingRef || '').trim().toUpperCase();
  const keys = (s: any) => [s.id, s.bookingNo, s.bookingNumber, s.carrierBookingNo, s.carrierBookingNumber, s.referenceNo]
    .map(v => String(v || '').trim().toUpperCase()).filter(Boolean);
  if (ref) {
    const hit = shipments.find(s => keys(s).includes(ref));
    if (hit) return hit.id;
  }
  const text = String(raw || '').toUpperCase();
  const inText = shipments.filter(s => keys(s).some(k => k.length >= 6 && new RegExp(`(^|[^A-Z0-9-])${k.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}($|[^A-Z0-9-])`).test(text)));
  return inText.length === 1 ? inText[0].id : '';
}

export function extractSiFull(raw: string, shipments: Array<{ id: string; [k: string]: any }> = []): SiFullResult {
  const report = extractShippingInstructionFromText(raw);
  const f = report.fields;
  const statedType = statedEquipmentType(f.equipmentSummary.value || '');
  const lines = containerBlocks(raw).map(b => readLine(b.code, b.text, statedType));
  // Seal numbers the base parser found on the container's own line win (same rule as before).
  for (const l of lines) {
    const c = report.containers.find(x => x.containerNumber === l.containerNumber);
    if (c?.sealNumber && !/^seals?$/i.test(c.sealNumber) && !l.sealNumber) l.sealNumber = c.sealNumber;
  }

  // ── gross weight: stated total > sum of container lines > "N x W kg" > several gross lines > the one figure
  let grossKg = f.grossWeightKg.value || 0;
  const statedTotalWeight = /total/i.test(f.grossWeightKg.sourceSpan);
  if (!statedTotalWeight) {
    const lineKg = lines.filter(l => l.grossKg > 0);
    const multi = /(\d+)\s*x\s*(\d[\d,]*(?:\.\d+)?)\s*(kgs?|mt|tons?)\b/i.exec(raw);
    const grossAll = Array.from(raw.matchAll(/gross\s*(?:wt|weight)\s*[:\-]?\s*(\d[\d,]*(?:\.\d+)?)\s*(kgs?|mt|tons?)?/gi));
    if (lineKg.length >= 2) grossKg = lineKg.reduce((a, l) => a + l.grossKg, 0);
    else if (multi) grossKg = Math.round(Number(multi[1]) * num(multi[2]) * (/^(mt|ton)/i.test(multi[3]) ? 1000 : 1));
    else if (grossAll.length >= 2) grossKg = grossAll.reduce((a, m) => a + Math.round(num(m[1]) * (/^(mt|ton)/i.test(m[2] || '') ? 1000 : 1)), 0);
  }

  // ── packages: stated total > sum of container lines > "N x P unit" > several "Packages:" lines > the one figure
  let packageCount = f.packageCount.value || '';
  let packageKind = (packageCount.match(/[A-Z][A-Z ]+$/i)?.[0] || '').trim().toUpperCase();
  if (!/total/i.test(f.packageCount.sourceSpan)) {
    const linePk = lines.filter(l => l.packages > 0);
    const multi = new RegExp(`(\\d+)\\s*x\\s*(\\d[\\d,]*)\\s*(${SI_PACKAGE_UNITS})\\b`, 'i').exec(raw);
    const pkAll = Array.from(raw.matchAll(new RegExp(`\\b(?:packages|pkgs|no\\.?\\s*of\\s*packages)\\s*[:\\-]\\s*(\\d[\\d,]*)\\s*(${SI_PACKAGE_UNITS})?`, 'gi')));
    if (linePk.length >= 2 && new Set(linePk.map(l => l.packageKind)).size === 1) {
      const sum = linePk.reduce((a, l) => a + l.packages, 0);
      packageKind = linePk[0].packageKind;
      packageCount = `${fmtN(sum)} ${packageKind}`;
    } else if (multi) {
      packageKind = multi[3].toUpperCase();
      packageCount = `${fmtN(Number(multi[1]) * num(multi[2]))} ${packageKind}`;
    } else if (pkAll.length >= 2) {
      const sum = pkAll.reduce((a, m) => a + num(m[1]), 0);
      packageKind = (pkAll.find(m => m[2])?.[2] || packageKind || 'PACKAGES').toUpperCase();
      packageCount = `${fmtN(sum)} ${packageKind}`;
    }
  }

  // ── the other SI fields (only when written in the text)
  const freightM = /\bfreight\s*(?:terms?)?\s*[:\-]?\s*(prepaid|collect)\b/i.exec(raw) || /\b(prepaid|collect)\b/i.exec(raw);
  const freightTerms = freightM ? ((freightM[1][0].toUpperCase() + freightM[1].slice(1).toLowerCase()) as 'Prepaid' | 'Collect') : '';
  const origM = /\b(?:no\.?\s*of\s*)?originals?\s*(?:b\/?ls?)?\s*[:\-]\s*(\d)\b/i.exec(raw)
    || /\b(\d|one|two|three)\s*(?:\(\d\)\s*)?original\s*b\/?ls?\b/i.exec(raw);
  const words: Record<string, number> = { one: 1, two: 2, three: 3 };
  const originalBls = origM ? (words[origM[1].toLowerCase()] || Number(origM[1]) || 0) : 0;
  const cbmM = /\b(?:total\s*)?(?:volume|measurement|cbm)\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*(?:cbm|m3)?/i.exec(raw);
  const bookingNo = tidySiText(f.bookingRef.value);

  const parsedData: NonNullable<ShippingInstruction['parsedData']> = {
    shipperName: tidySiText(f.shipperName.value) || undefined,
    consigneeName: tidySiText(f.consigneeName.value) || undefined,
    notifyParty: tidySiText(f.notifyParty.value) || undefined,
    pol: tidySiText(f.pol.value) || undefined,
    pod: tidySiText(f.pod.value) || undefined,
    cargoDescription: tidySiText(f.cargoDescription.value) || undefined,
    hsCode: f.hsCode.value || undefined,
    packageCount: packageCount || undefined,
    packageKind: packageKind || undefined,
    equipmentSummary: tidySiText(f.equipmentSummary.value) || undefined,
    vesselVoyage: tidySiText(f.vesselVoyage.value) || undefined,
    grossWeightKg: grossKg > 0 ? grossKg : undefined,
    volumeCbm: cbmM ? Number(cbmM[1]) : (lines.some(l => l.cbm) ? Math.round(lines.reduce((a, l) => a + l.cbm, 0) * 1000) / 1000 : undefined),
    containers: report.containers.length > 0
      ? report.containers.map(c => {
          const line = lines.find(l => l.containerNumber === c.containerNumber);
          return { containerNumber: c.containerNumber, sealNumber: line?.sealNumber || (/^seals?$/i.test(c.sealNumber) ? '' : c.sealNumber), sizeType: line?.sizeType || c.sizeType };
        })
      : undefined,
    containerLines: lines.length > 0 ? lines : undefined,
    marksAndNumbers: pick(raw, 'marks(?:\\s*(?:&|and)\\s*n(?:o|umber)s?\\.?)?|shipping\\s*marks') || undefined,
    freightTerms: freightTerms || undefined,
    bookingNo: bookingNo || undefined,
    placeOfReceipt: pick(raw, 'place\\s*of\\s*receipt|por') || undefined,
    placeOfDelivery: pick(raw, 'place\\s*of\\s*delivery|final\\s*destination|fpod') || undefined,
    originalBls: originalBls > 0 ? originalBls : undefined,
  };
  return { report, parsedData, linkedShipmentId: linkSiToJob(raw, bookingNo, shipments) };
}

/** Fields the "Fields found" column counts (a count of filled fields; no percentage claim). */
export const SI_COUNTED_FIELDS = [
  'shipperName', 'shipperAddress', 'consigneeName', 'consigneeAddress', 'notifyParty', 'pol', 'pod', 'placeOfReceipt',
  'placeOfDelivery', 'vesselVoyage', 'bookingNo', 'cargoDescription', 'hsCode', 'usesOfProduct', 'packageCount',
  'grossWeightKg', 'volumeCbm', 'equipmentSummary', 'containers', 'marksAndNumbers', 'freightTerms', 'originalBls',
  'specialInstructions',
] as const;

export function siFieldsFound(parsed: ShippingInstruction['parsedData'] | null | undefined): number {
  const p: any = parsed || {};
  return SI_COUNTED_FIELDS.filter(k => {
    const v = p[k];
    if (Array.isArray(v)) return v.length > 0;
    if (typeof v === 'number') return v > 0;
    return String(v ?? '').trim() !== '';
  }).length;
}

/** Status words shown on screen. Old "Unparsed" shows as New; "Converted to HBL Draft" shows as Converted. */
export function siStatusLabel(status: string | null | undefined): 'New' | 'Parsed' | 'Converted' | 'Rejected' {
  const s = String(status || '').trim();
  if (s === 'Parsed') return 'Parsed';
  if (s === 'Converted to HBL Draft' || s === 'Converted') return 'Converted';
  if (s === 'Rejected') return 'Rejected';
  return 'New';
}

/** The sidebar badge: SIs still to review (New + Parsed). */
export function siToReviewCount(list: Array<{ status?: string }> = []): number {
  return list.filter(si => { const l = siStatusLabel(si.status); return l === 'New' || l === 'Parsed'; }).length;
}

/** Status after a (re)read: Parsed when at least 4 fields were found, else New. */
export function siStatusAfterRead(parsed: ShippingInstruction['parsedData']): 'Parsed' | 'New' {
  return siFieldsFound(parsed) >= 4 ? 'Parsed' : 'New';
}
