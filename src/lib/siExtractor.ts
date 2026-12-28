import { validateContainerLoadCapacity, validateContainerNo } from './iso6346';
import { findPort, portLabel } from './portList';

/**
 * Deterministic Source-Only Shipping Instruction & Manifest Extractor (Group 5e: SI1, IGM2)
 * Every field carries { value, sourceSpan, confidence, inferred }.
 * Never invents legal names, HS codes, or packing specs absent from rawContent.
 */

export interface ExtractedFieldProvenance<T = string> {
  value: T;
  sourceSpan: string;
  confidence: number; // 0..100
  inferred: boolean;
}

export interface SiExtractionResult {
  fields: {
    shipperName: ExtractedFieldProvenance;
    consigneeName: ExtractedFieldProvenance;
    notifyParty: ExtractedFieldProvenance;
    pol: ExtractedFieldProvenance;
    pod: ExtractedFieldProvenance;
    cargoDescription: ExtractedFieldProvenance;
    hsCode: ExtractedFieldProvenance;
    packageCount: ExtractedFieldProvenance;
    equipmentSummary: ExtractedFieldProvenance;
    vesselVoyage: ExtractedFieldProvenance;
    grossWeightKg: ExtractedFieldProvenance<number>;
    bookingRef: ExtractedFieldProvenance;
    /** Round 11c fix 2 (Part 2.2): GSTIN and IEC fill their own fields and are stripped from the Shipper address. */
    shipperGstin: ExtractedFieldProvenance;
    shipperIec: ExtractedFieldProvenance;
  };
  containers: Array<{
    containerNumber: string;
    sealNumber: string;
    sizeType: string;
    isoValid: boolean;
    isoMessage: string;
  }>;
  weightCapacityCheck: {
    valid: boolean;
    error?: string;
    warning?: string;
    containerCount: number;
    equipmentType: string;
  };
  overallConfidence: number;
}

function emptyProv(inferred = false): ExtractedFieldProvenance<string> {
  return { value: '', sourceSpan: '', confidence: 0, inferred };
}

function pickLine(raw: string, regex: RegExp, exactConf = 96): ExtractedFieldProvenance<string> {
  const m = raw.match(regex);
  if (!m || !m[1] || !m[1].trim()) return emptyProv();
  return {
    value: m[1].trim().replace(/[,;.\s]+$/, ''),
    sourceSpan: m[0].trim(),
    confidence: exactConf,
    inferred: false,
  };
}

/**
 * Round 11c (C7): every label ends the value before it. A message that holds several labels on ONE line
 * ("Shipper: A Consignee: B POL: Mundra POD: Jebel Ali ...") used to put the whole line into the first field.
 */
const SI_LABELS =
  'booking\\s*(?:ref|no|#)?|bkg(?:\\s*(?:ref|no))?|shipper|exporter|consignee|buyer|notify(?:\\s*party)?|' +
  'port\\s*of\\s*loading|loading\\s*port|pol|port\\s*of\\s*discharge|discharge\\s*port|pod|destination|' +
  'commodity|cargo(?:\\s*description)?|goods|description|hs\\s*code|hsn|vessel|vsl|packages|pkgs|packing|cartons|boxes|' +
  'quantity|equipment|cntr\\s*qty|gross\\s*(?:wt|weight)|total\\s*(?:gross\\s*)?(?:wt|weight)|net\\s*(?:wt|weight)|weight|wt|' +
  'containers?(?:\\s*no)?|seals?(?:\\s*no)?|marks|' +
  // Fix 9 C3: the new SI fields end the value before them too.
  'freight(?:\\s*terms?)?|place\\s*of\\s*receipt|place\\s*of\\s*delivery|final\\s*destination|original\\s*b\\/?ls?|no\\.?\\s*of\\s*originals';
const SI_VALUE_END = `(?=\\s*(?:[|;\\r\\n]|\\s+(?:${SI_LABELS})(?![A-Za-z])\\s*[:\\-]\\s|,\\s+(?:pol|pod|hs|hsn|vessel|vsl|etd|eta|gross|net|total|port\\s*of)\\b)|\\s*$)`;
export function labelRegex(labelAlt: string): RegExp {
  return new RegExp(`\\b(?:${labelAlt})(?![A-Za-z])\\s*[:\\-]\\s*(.+?)${SI_VALUE_END}`, 'i');
}

/**
 * F1: plain labelled text with no colon, e.g. "Vessel MAERSK KUTCH 652W, POL Mundra, POD Jebel Ali, HS 39021000".
 * The value runs to the next comma, semicolon, line end or label. Used only when the colon form found nothing.
 */
function looseLabelRegex(labelAlt: string): RegExp {
  return new RegExp(`\\b(?:${labelAlt})(?![A-Za-z])\\s+(?!(?:${SI_LABELS})(?![A-Za-z]))(.+?)(?=\\s*[,;|\\r\\n]|\\s(?:${SI_LABELS})(?![A-Za-z])\\s|\\s*$)`, 'i');
}

/** A port written in the text matched to the app's port list: "Mundra" -> "Mundra (INMUN)". Unknown names stay as typed. */
function matchPortField(f: ExtractedFieldProvenance<string>): ExtractedFieldProvenance<string> {
  if (!f.value) return f;
  const hit = findPort(f.value);
  return hit ? { ...f, value: portLabel(hit) } : f;
}

export const SI_PACKAGE_UNITS = 'Boxes|Cartons|Bags|Jumbo Bags|Bulk Bags?|Pallets|Drums|Bundles|Packages|Pkgs|Pieces|Pcs|Rolls|Crates|Cases|Barrels|Sacks|Bales|Coils|Reels';

/**
 * Package count: a stated TOTAL wins; "N bags per container" is multiplied by the number of containers; the same
 * unit listed on several container lines is added up. Otherwise the first (only) figure is used.
 */
export function readPackageCount(raw: string, containerCount: number): ExtractedFieldProvenance<string> {
  const units = SI_PACKAGE_UNITS;
  const fmt = (n: number, unit: string) => `${n.toLocaleString('en-US')} ${unit.trim().toUpperCase()}`;
  const num = (t: string) => Number(t.replace(/,/g, ''));
  // 1. an explicit total
  const totalA = new RegExp(`\\btotal\\b[^\\d\\r\\n]{0,30}?(\\d[\\d,]*)[ \\t]*(${units})`, 'i').exec(raw);
  const totalB = new RegExp(`(\\d[\\d,]*)[ \\t]*(${units})[ \\t]*(?:\\(?\\s*in\\s+)?total\\b`, 'i').exec(raw);
  const total = totalA || totalB;
  if (total && num(total[1]) > 0) {
    return { value: fmt(num(total[1]), total[2]), sourceSpan: total[0].trim(), confidence: 94, inferred: false };
  }
  // 2. every "N unit" figure with what follows it
  // Fix 14 T2: the figure and its unit stand on one line, and "Packages:" is a label, not a unit (the HS code on the line
  // above "Packages: 2380 CARTONS" was read as 69,072,100 packages)
  const re = new RegExp(`(\\d[\\d,]*)[ \\t]*(${units})\\b(?![ \\t]*:)([^\\r\\n|;]{0,24})`, 'gi');
  const hits: Array<{ n: number; unit: string; tail: string; span: string; line: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    const n = num(m[1]);
    if (!Number.isFinite(n) || n <= 0) continue;
    const lineStart = raw.lastIndexOf('\n', m.index) + 1;
    const lineEndRaw = raw.indexOf('\n', m.index);
    hits.push({ n, unit: m[2], tail: m[3] || '', span: m[0].trim(), line: raw.slice(lineStart, lineEndRaw < 0 ? raw.length : lineEndRaw) });
  }
  if (hits.length === 0) {
    const bulk = /in\s+(Bulk\s+Bags?|Jumbo\s+Bags?)/i.exec(raw);
    return bulk ? { value: bulk[1].trim(), sourceSpan: bulk[0].trim(), confidence: 82, inferred: false } : emptyProv();
  }
  const perContainer = (h: { tail: string }) => /\b(?:per|each|\/)\s*(?:container|cntr|cont|box|fcl)|\beach\b/i.test(h.tail);
  const first = hits[0];
  if (perContainer(first) && containerCount > 1) {
    return { value: fmt(first.n * containerCount, first.unit), sourceSpan: `${first.span}${first.tail}`.trim(), confidence: 86, inferred: false };
  }
  const sameUnit = hits.filter(h => h.unit.toLowerCase() === first.unit.toLowerCase());
  const distinctLines = new Set(sameUnit.map(h => h.line));
  const lineHasContainer = (l: string) => /\b[A-Z]{4}\d{7}\b/i.test(l);
  if (sameUnit.length > 1 && distinctLines.size === sameUnit.length && sameUnit.every(h => lineHasContainer(h.line))) {
    const sum = sameUnit.reduce((acc, h) => acc + h.n, 0);
    return { value: fmt(sum, first.unit), sourceSpan: sameUnit.map(h => h.span).join(' + '), confidence: 88, inferred: false };
  }
  return { value: fmt(first.n, first.unit), sourceSpan: first.span, confidence: 90, inferred: false };
}

/**
 * Fix 14 T2: the container numbers in a text. A booking or BL number of the same shape (four letters, seven digits) that
 * is named as one ("Booking No: SMPL7001234") is not a container, so it is never checked or listed as one.
 */
export function containerNumbersIn(text: string): string[] {
  const t = (text || '').toUpperCase();
  const out = new Set<string>();
  for (const m of t.matchAll(/\b[A-Z]{4}\d{7}\b/g)) {
    if (/(?:\bBOOKING|\bBKG|\bB\/?L|\bMBL|\bHBL|\bBILL OF LADING)[ \t]*(?:REFERENCE|REF|NUMBER|NO|#)?\.?[ \t]*[:\-#]?[ \t]*$/.test(t.slice(0, m.index))) continue;
    out.add(m[0]);
  }
  return [...out];
}

/** The equipment size and type only when the text states it ("2 x 20GP", "1x40HC", "40' HC"). */
export function statedEquipmentType(text: string): string {
  const m = /(?<![0-9])(20|40|45)\s*['\u2032]?\s*(GP|DC|HC|HQ|RF|OT|FR|Dry|Reefer)?/i.exec(text || '');
  if (!m) return '';
  const kind = (m[2] || '').toUpperCase();
  if (m[1] === '20') return kind === 'RF' ? "20'RF" : "20'GP";
  if (kind === 'HC' || kind === 'HQ') return `${m[1]}'HC`;
  if (kind === 'RF') return `${m[1]}'RF`;
  return m[1] === '45' ? "45'HC" : "40'GP";
}

/** Round 11c fix 2 (Part 2.2): GSTIN / IEC pulled out of free text so they fill their own fields, not the Shipper address. */
const GSTIN_PATTERN = /\b(\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z][Z][0-9A-Z])\b/;
const IEC_PATTERN = /\b(?:IEC(?:\s*(?:CODE|NO|#))?\s*[:\-]?\s*)?(\d{10})\b/i;

function extractIdentifier(raw: string, pat: RegExp, conf = 94): ExtractedFieldProvenance<string> {
  const m = pat.exec(raw);
  if (!m) return emptyProv();
  return { value: m[1].toUpperCase(), sourceSpan: m[0].trim(), confidence: conf, inferred: false };
}

function stripIdentifiers(v: string): string {
  let out = v;
  out = out.replace(/\s*\bgstin?\b\s*[:\-#]?\s*\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z][Z][0-9A-Z]\b/gi, '');
  out = out.replace(/\s*\bIEC\s*(?:CODE|NO|#)?\s*[:\-]?\s*\d{10}\b/gi, '');
  out = out.replace(/\s*\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z][Z][0-9A-Z]\b/g, '');
  return out.replace(/[,;|\s]+$/, '').trim();
}

export function extractShippingInstructionFromText(rawContent: string): SiExtractionResult {
  const raw = rawContent || '';

  const bookingRef = pickLine(raw, labelRegex('booking\\s*(?:ref|no|#)?|bkg\\s*(?:ref|no)?'), 98);
  const shipperRaw = pickLine(raw, labelRegex('shipper|exporter'), 95);
  const shipperName: ExtractedFieldProvenance<string> = shipperRaw.value
    ? { ...shipperRaw, value: stripIdentifiers(shipperRaw.value) || shipperRaw.value }
    : shipperRaw;
  // GSTIN / IEC can appear anywhere in the pasted Shipper block; both fill their own fields.
  const shipperGstin = extractIdentifier(shipperRaw.sourceSpan || raw, GSTIN_PATTERN, 97);
  const shipperIec = extractIdentifier(shipperRaw.sourceSpan || raw, IEC_PATTERN, 92);
  const consigneeName = pickLine(raw, labelRegex('consignee|buyer'), 95);
  const notifyParty = pickLine(raw, labelRegex('notify(?:\\s*party)?'), 94);
  const POL_LABELS = 'port\\s*of\\s*loading|loading\\s*port|pol';
  const POD_LABELS = 'port\\s*of\\s*discharge|discharge\\s*port|discharge|pod|destination';
  const pol = matchPortField(pickLine(raw, labelRegex(POL_LABELS), 97).value ? pickLine(raw, labelRegex(POL_LABELS), 97) : pickLine(raw, looseLabelRegex(POL_LABELS), 92));
  const pod = matchPortField(pickLine(raw, labelRegex(POD_LABELS), 96).value ? pickLine(raw, labelRegex(POD_LABELS), 96) : pickLine(raw, looseLabelRegex(POD_LABELS), 92));
  const cargoDescription = pickLine(raw, labelRegex('commodity|cargo(?:\\s*description)?|goods|description'), 95);
  const hsCode = pickLine(raw, /\b(?:hs(?:\s*code)?|hsn|itc[-\s]*hs)\s*[:\-]?\s*(\d{4,8})/i, 99);
  const VESSEL_LABELS = 'vessel\\s*(?:\\/?\\s*voy(?:age)?)?|vsl\\s*\\/?\\s*voy';
  const vesselColon = pickLine(raw, labelRegex(VESSEL_LABELS), 93);
  const vesselRaw = vesselColon.value ? vesselColon : pickLine(raw, looseLabelRegex(VESSEL_LABELS), 90);
  // "MAERSK KUTCH 652W" -> "MAERSK KUTCH / 652W" (a last word with a digit is the voyage)
  const vesselVoyage = (() => {
    const v = vesselRaw.value;
    const m = /^(.*\S)\s+(?!\/)([A-Z]{0,3}\d[A-Z0-9-]{1,7})$/i.exec(v);
    if (!v || /\//.test(v) || /\b(?:voy|voyage|v\.)/i.test(v) || !m) return vesselRaw;
    return { ...vesselRaw, value: `${m[1]} / ${m[2].toUpperCase()}` };
  })();

  // Equipment summary e.g. "10 x 20' Dry Containers", "2x20GP", "1x40HC"
  let equipmentSummary = pickLine(raw, labelRegex('quantity|equipment|cntr\\s*qty'), 94);
  if (!equipmentSummary.value) {
    const eqInline = raw.match(/\b(\d+\s*x\s*(?:20|40|45)'?\s*(?:GP|HC|HQ|RF|OT|FR|Dry\s*Containers?|Reefer)?)\b/i);
    if (eqInline) {
      equipmentSummary = {
        value: eqInline[1].trim(),
        sourceSpan: eqInline[0].trim(),
        confidence: 91,
        inferred: false,
      };
    }
  }

  // Gross weight with MT vs KG handling. A stated total gross wins, then gross, then plain weight; never net / tare.
  let grossWeightKg: ExtractedFieldProvenance<number> = {
    value: 0,
    sourceSpan: '',
    confidence: 0,
    inferred: false,
  };
  const wtPatterns = [
    /total\s*(?:gross\s*)?(?:wt|weight)\s*[:\-]?\s*([\d,]+(?:\.\d+)?)\s*(kgs?|mt|tons?)?/i,
    /gross\s*(?:wt|weight)\s*[:\-]?\s*([\d,]+(?:\.\d+)?)\s*(kgs?|mt|tons?)?/i,
    /(?<!net\s)(?<!tare\s)\b(?:weight|wt)\s*[:\-]?\s*([\d,]+(?:\.\d+)?)\s*(kgs?|mt|tons?)?/i,
  ];
  for (const re of wtPatterns) {
    const wtMatch = raw.match(re);
    if (!wtMatch) continue;
    const num = Number(wtMatch[1].replace(/,/g, ''));
    if (Number.isFinite(num) && num > 0) {
      const unit = (wtMatch[2] || 'KG').toUpperCase();
      const kg = unit.startsWith('MT') || unit.startsWith('TON') ? Math.round(num * 1000) : Math.round(num);
      grossWeightKg = {
        value: kg,
        sourceSpan: wtMatch[0].trim(),
        confidence: 96,
        inferred: false,
      };
      break;
    }
  }

  // Extract explicit ISO container numbers without duplicating identical numbers
  const rawCntrs = containerNumbersIn(raw);
  const statedType = statedEquipmentType(equipmentSummary.value || raw);
  const sealFor = (code: string): string => {
    // "MSKU1234567 / MH123456", "MSKU1234567 seal MH123456" or "MSKU1234567, seal no: MH123456" on the container's line
    const line = raw.split(/\r?\n/).find(l => l.toUpperCase().includes(code)) || '';
    const after = line.slice(line.toUpperCase().indexOf(code) + code.length);
    const m = /^\s*(?:[,;]\s*)?(?:\/|-|seal(?:\s*(?:no|#))?\s*[:\-]?)\s*([A-Z0-9-]{4,})/i.exec(after);
    if (m && !/^[A-Z]{4}\d{7}$/i.test(m[1])) return m[1].toUpperCase();
    // a single seal named once in the text, for a single container
    if (rawCntrs.length === 1) {
      const one = /\bseals?(?:\s*(?:no|#))?\s*[:\-]?\s*([A-Z0-9-]{4,})/i.exec(raw);
      if (one) return one[1].toUpperCase();
    }
    return '';
  };
  const containers = rawCntrs.map(code => {
    const iso = validateContainerNo(code);
    return {
      containerNumber: code,
      sealNumber: sealFor(code),
      // Never assumed: a size is shown only when the text states it
      sizeType: statedType,
      isoValid: iso.valid,
      isoMessage: iso.message,
    };
  });

  const qtyMatch = equipmentSummary.value.match(/(\d+)\s*x/i);
  const parsedCount = qtyMatch ? Math.max(1, Number(qtyMatch[1])) : Math.max(1, containers.length);
  const packageCount = readPackageCount(raw, Math.max(parsedCount, containers.length, 1));

  // Compute genuine average confidence across core SI fields (never fixed 89%)
  const trackedFields = [
    shipperName,
    consigneeName,
    pol,
    pod,
    cargoDescription,
    grossWeightKg,
    equipmentSummary.value ? equipmentSummary : { confidence: containers.length > 0 ? 95 : 0 },
    hsCode,
  ];
  // F1: the confidence is the share of the SI fields that were found (each found field counts its own confidence)
  const searched = [...trackedFields, vesselVoyage, packageCount];
  const sumConf = searched.reduce((acc, f) => acc + f.confidence, 0);
  const overallConfidence = Math.round(sumConf / searched.length);

  const inferredEqType = statedType;
  const capRes = inferredEqType
    ? validateContainerLoadCapacity(inferredEqType, parsedCount, grossWeightKg.value || 0)
    : { valid: true, error: undefined as string | undefined, warning: undefined as string | undefined };

  return {
    fields: {
      shipperName,
      consigneeName,
      notifyParty,
      pol,
      pod,
      cargoDescription,
      hsCode,
      packageCount,
      equipmentSummary,
      vesselVoyage,
      grossWeightKg,
      bookingRef,
      shipperGstin,
      shipperIec,
    },
    containers,
    weightCapacityCheck: {
      valid: capRes.valid,
      error: capRes.error,
      warning: capRes.warning,
      containerCount: parsedCount,
      equipmentType: inferredEqType,
    },
    overallConfidence,
  };
}

export interface IgmParsedDraft {
  vesselVoyage: ExtractedFieldProvenance;
  vesselName: string;
  voyageNumber: string;
  eta: ExtractedFieldProvenance;
  mblNumber: ExtractedFieldProvenance;
  hblNumber: ExtractedFieldProvenance;
  shipper: ExtractedFieldProvenance;
  consignee: ExtractedFieldProvenance;
  gstin: ExtractedFieldProvenance;
  iec: ExtractedFieldProvenance;
  sealNumber: ExtractedFieldProvenance;
  packageCount: ExtractedFieldProvenance;
  equipmentSummary: ExtractedFieldProvenance;
  cargoDescription: ExtractedFieldProvenance;
  grossWeightKg: ExtractedFieldProvenance<number>;
  containers: Array<{
    containerNumber: string;
    isoValid: boolean;
    isoMessage: string;
    expectedCheckDigit?: number;
  }>;
  weightCapacityCheck: {
    valid: boolean;
    error?: string;
    warning?: string;
    containerCount: number;
    equipmentType: string;
  };
}

/**
 * Line-by-line IGM match evaluator against MBL + HBL + Container master (IGM1).
 */
export function evaluateIgmConsignmentMatch(
  consignment: { mblNumber?: string; hblNumber?: string; containerNumber?: string },
  mbls: Array<{ mblNumber: string; containerNumbers?: string[] }>,
  hbls: Array<{ hblNumber: string; containers?: Array<{ containerNumber: string }>; containerAndSeals?: string }>
): {
  matched: boolean;
  matchedMbl: boolean;
  matchedHbl: boolean;
  matchedContainer: boolean;
  reason: string;
} {
  const mblRef = (consignment.mblNumber || '').trim().toUpperCase();
  const hblRef = (consignment.hblNumber || '').trim().toUpperCase();
  const cntrRef = (consignment.containerNumber || '').trim().toUpperCase();

  const mblObj = mblRef ? mbls.find(m => m.mblNumber.toUpperCase() === mblRef) : undefined;
  const hblObj = hblRef ? hbls.find(h => h.hblNumber.toUpperCase() === hblRef) : undefined;
  const matchedMbl = Boolean(mblObj);
  const matchedHbl = Boolean(hblObj);

  if (!matchedMbl) {
    return { matched: false, matchedMbl, matchedHbl, matchedContainer: false, reason: mblRef ? `MBL ${mblRef} not in MBL Register` : 'No MBL number yet: record the MBL and link it to the job' };
  }
  if (!matchedHbl) {
    return { matched: false, matchedMbl, matchedHbl, matchedContainer: false, reason: hblRef ? `HBL ${hblRef} not in HBL Register` : 'No HBL number on this line' };
  }
  if (!cntrRef) {
    return { matched: false, matchedMbl, matchedHbl, matchedContainer: false, reason: 'Container number missing on IGM line' };
  }
  const cntrOnMbl = (mblObj!.containerNumbers || []).some(cn => cn.trim().toUpperCase() === cntrRef);
  const cntrOnHbl =
    (hblObj!.containers || []).some(hc => hc.containerNumber.trim().toUpperCase() === cntrRef) ||
    (hblObj!.containerAndSeals || '').toUpperCase().includes(cntrRef);
  const matchedContainer = cntrOnMbl && cntrOnHbl;

  if (!cntrOnMbl && !cntrOnHbl) {
    return { matched: false, matchedMbl, matchedHbl, matchedContainer, reason: `Box ${cntrRef} absent from MBL & HBL` };
  }
  if (!cntrOnMbl) {
    return { matched: false, matchedMbl, matchedHbl, matchedContainer, reason: `Box ${cntrRef} not on MBL ${mblRef}` };
  }
  if (!cntrOnHbl) {
    return { matched: false, matchedMbl, matchedHbl, matchedContainer, reason: `Box ${cntrRef} not on HBL ${hblRef}` };
  }
  return { matched: true, matchedMbl: true, matchedHbl: true, matchedContainer: true, reason: 'MBL + HBL + Container matched' };
}

export function extractIgmDraftFromText(rawText: string): IgmParsedDraft {
  const raw = rawText || '';
  const vesselVoyage = pickLine(raw, /(?:vessel\s*\/?\s*voyage|vessel)\s*[:\-]\s*([^\r\n]+)/i, 95);
  // Round 11c (C6): "MSC ALPHA V.650W - ETA MUNDRA 19-DEC-2026" - the ETA part is not part of the vessel or the voyage
  const rawVesselLine = vesselVoyage.value;
  const etaCut = rawVesselLine.search(/\bETA\b/i);
  const vClean = (etaCut >= 0 ? rawVesselLine.slice(0, etaCut) : rawVesselLine).replace(/[\s\-–—|,;:]+$/g, '').trim();
  let vesselName = vClean;
  let voyageNumber = '';
  const slashParts = vClean.split('/');
  if (slashParts.length >= 2) {
    vesselName = slashParts[0].trim();
    voyageNumber = slashParts[1].trim();
  } else {
    const vMatch = vClean.match(/^(.+?)\s+V\.?\s*([A-Z0-9]+)/i);
    if (vMatch) {
      vesselName = vMatch[1].trim();
      voyageNumber = vMatch[2].trim();
    }
  }

  let eta = pickLine(raw, /eta(?:\s*[A-Z\s]+)?\s*[:\-]\s*([^\r\n|]+)/i, 92);
  if (!eta.value) {
    // "ETA MUNDRA 19-DEC-2026" (no colon), also inside the vessel line
    const etaInline = raw.match(/\bETA\b[^\r\n|]*?(\d{1,2}[-/. ](?:[A-Za-z]{3,9}|\d{1,2})[-/. ,]*\d{2,4})/i);
    if (etaInline) eta = { value: etaInline[1].trim(), sourceSpan: etaInline[0].trim(), confidence: 90, inferred: false };
  }
  const mblNumber = pickLine(raw, /mbl\s*(?:no|#)?\s*[:\-]\s*([A-Z0-9\-/]+)/i, 97);
  const hblNumber = pickLine(raw, /hbl\s*(?:no|#)?\s*[:\-]\s*([A-Z0-9\-/]+)/i, 97);
  const shipper = pickLine(raw, /(?:shpr|shipper)\s*[:\-]\s*([^|\r\n]+)/i, 94);
  const consignee = pickLine(raw, /(?:cnee|consignee)\s*[:\-]\s*([^|\r\n]+)/i, 94);
  const gstin = pickLine(raw, /gstin\s*[:\-]\s*([0-9A-Z]{15})/i, 98);
  // IEC may be written "IEC: x", "IEC NO x", "IEC CODE: x", "IEC NUMBER - x" or "IEC x"
  const iec = pickLine(raw, /\biec(?:\s*(?:no\.?|number|code))?\s*[:\-#]?\s*([0-9A-Z]{10})\b/i, 98);
  const sealNumber = pickLine(raw, /seal\s*[:\-]\s*([A-Z0-9-]+)/i, 95);
  let cargoDescription = pickLine(raw, /(?:cargo|commodity|goods|description\s*of\s*goods|desc)\s*[:\-]\s*([^|\r\n]+)/i, 90);
  if (!cargoDescription.value) {
    // No label: the words that follow the weight ("... 25,730 KG | ALUMINIUM SCRAP")
    const afterWeight = raw.match(/(?:KG|KGS|MT|TONS?)\b\s*[,|\-–]?\s*([A-Za-z][A-Za-z &/().,-]{2,60}?)\s*(?:[|\r\n]|$)/i);
    const cand = afterWeight ? afterWeight[1].trim() : '';
    if (cand && !/\b(?:iec|gstin|mbl|hbl|seal|eta|vessel|shipper|consignee|cnee|shpr)\b/i.test(cand)) {
      cargoDescription = { value: cand.toUpperCase(), sourceSpan: afterWeight![0].trim(), confidence: 70, inferred: true };
    }
  }
  const pkg = pickLine(raw, /(\d[\d,]*[ \t]*(?:DRUMS|BAGS|BOXES|CARTONS|PALLETS|BUNDLES|PKGS))/i, 88);

  let equipmentSummary = pickLine(raw, /(?:quantity|equipment|cntr\s*qty)\s*[:\-]\s*([^|\r\n]+)/i, 94);
  if (!equipmentSummary.value) {
    const eqInline = raw.match(/\b(\d+\s*x\s*(?:20|40|45)'?\s*(?:GP|HC|HQ|RF|OT|FR|Dry\s*Containers?|Reefer)?)\b/i);
    if (eqInline) {
      equipmentSummary = { value: eqInline[1].trim(), sourceSpan: eqInline[0].trim(), confidence: 91, inferred: false };
    }
  }

  const wtMatch = raw.match(/([\d,]+(?:\.\d+)?)\s*(KG|KGS|MT|TONS?)\b/i);
  const grossWeightKg: ExtractedFieldProvenance<number> = wtMatch
    ? (() => {
        const num = Number(wtMatch[1].replace(/,/g, ''));
        const unit = wtMatch[2].toUpperCase();
        const kg = unit.startsWith('MT') || unit.startsWith('TON') ? Math.round(num * 1000) : Math.round(num);
        return { value: kg, sourceSpan: wtMatch[0], confidence: 95, inferred: false };
      })()
    : { value: 0, sourceSpan: '', confidence: 0, inferred: false };

  const cntrs = containerNumbersIn(raw).map(c => {
    const iso = validateContainerNo(c);
    return {
      containerNumber: c,
      isoValid: iso.valid,
      isoMessage: iso.message,
      expectedCheckDigit: iso.expectedCheckDigit,
    };
  });

  const qtyMatch = equipmentSummary.value.match(/(\d+)\s*x/i);
  const parsedCount = qtyMatch ? Math.max(1, Number(qtyMatch[1])) : Math.max(1, cntrs.length);
  const inferredEqType = equipmentSummary.value.includes('20') || /\b20\s*(?:GP|FT|')/i.test(raw) ? "20'GP" : "40'HC";
  const capRes = validateContainerLoadCapacity(inferredEqType, parsedCount, grossWeightKg.value || 0);

  return {
    vesselVoyage,
    vesselName: vesselName || '',
    voyageNumber,
    eta,
    mblNumber,
    hblNumber,
    shipper,
    consignee,
    gstin,
    iec,
    sealNumber,
    packageCount: pkg,
    equipmentSummary,
    cargoDescription,
    grossWeightKg,
    containers: cntrs,
    weightCapacityCheck: {
      valid: capRes.valid,
      error: capRes.error,
      warning: capRes.warning,
      containerCount: parsedCount,
      equipmentType: inferredEqType,
    },
  };
}
