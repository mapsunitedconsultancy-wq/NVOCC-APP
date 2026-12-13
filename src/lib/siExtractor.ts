import { validateContainerLoadCapacity, validateContainerNo } from './iso6346';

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
    value: m[1].trim(),
    sourceSpan: m[0].trim(),
    confidence: exactConf,
    inferred: false,
  };
}

export function extractShippingInstructionFromText(rawContent: string): SiExtractionResult {
  const raw = rawContent || '';

  const bookingRef = pickLine(raw, /(?:booking\s*(?:ref|no|#)?|bkg\s*(?:ref|no)?)\s*[:\-]\s*([^\r\n]+)/i, 98);
  const shipperName = pickLine(raw, /(?:shipper|exporter)\s*[:\-]\s*([^\r\n]+)/i, 95);
  const consigneeName = pickLine(raw, /(?:consignee|buyer)\s*[:\-]\s*([^\r\n]+)/i, 95);
  const notifyParty = pickLine(raw, /(?:notify(?:\s*party)?)\s*[:\-]\s*([^\r\n]+)/i, 94);
  const pol = pickLine(raw, /(?:port\s*of\s*loading|loading\s*port|pol)\s*[:\-]\s*([^\r\n]+)/i, 97);
  const pod = pickLine(raw, /(?:port\s*of\s*discharge|discharge\s*port|discharge|pod|destination)\s*[:\-]\s*([^\r\n]+)/i, 96);
  const cargoDescription = pickLine(raw, /(?:commodity|cargo(?:\s*description)?|goods|description)\s*[:\-]\s*([^\r\n]+)/i, 95);
  const hsCode = pickLine(raw, /(?:hs\s*code|hsn|itc[-\s]*hs)\s*[:\-]?\s*(\d{4,8})/i, 99);
  const vesselVoyage = pickLine(raw, /(?:vessel\s*(?:\/?\s*voy(?:age)?)?|vsl\s*\/?\s*voy)\s*[:\-]\s*([^\r\n]+)/i, 93);

  // Extract explicit package line first; otherwise keep only exact packaging phrase in cargo/quantity without inventing numbers
  let packageCount = pickLine(raw, /(?:packages|pkgs|packing|cartons|boxes)\s*[:\-]\s*([^\r\n]+)/i, 95);
  if (!packageCount.value) {
    const numPkgMatch = raw.match(/\b(\d[\d,]*\s+(?:Boxes|Cartons|Bags|Jumbo Bags|Bulk Bags?|Pallets|Drums|Bundles))\b/i);
    if (numPkgMatch) {
      packageCount = {
        value: numPkgMatch[1].trim(),
        sourceSpan: numPkgMatch[0].trim(),
        confidence: 90,
        inferred: false,
      };
    } else if (/in\s+(Bulk\s+Bags?|Jumbo\s+Bags?)/i.test(raw)) {
      const m = raw.match(/in\s+(Bulk\s+Bags?|Jumbo\s+Bags?)/i)!;
      packageCount = {
        value: m[1].trim(),
        sourceSpan: m[0].trim(),
        confidence: 82,
        inferred: false,
      };
    }
  }

  // Equipment summary e.g. "10 x 20' Dry Containers", "2x20GP", "1x40HC"
  let equipmentSummary = pickLine(raw, /(?:quantity|equipment|cntr\s*qty)\s*[:\-]\s*([^\r\n]+)/i, 94);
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

  // Gross weight with MT vs KG handling
  let grossWeightKg: ExtractedFieldProvenance<number> = {
    value: 0,
    sourceSpan: '',
    confidence: 0,
    inferred: false,
  };
  const wtMatch = raw.match(/(?:gross\s*(?:wt|weight)|weight|wt)\s*[:\-]?\s*([\d,]+(?:\.\d+)?)\s*(kgs?|mt|tons?)?/i);
  if (wtMatch) {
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
    }
  }

  // Extract explicit ISO container numbers without duplicating identical numbers
  const rawCntrs = Array.from(new Set(raw.toUpperCase().match(/\b[A-Z]{4}\d{7}\b/g) || []));
  const containers = rawCntrs.map(code => {
    const iso = validateContainerNo(code);
    return {
      containerNumber: code,
      sealNumber: '',
      sizeType: equipmentSummary.value.includes('20') ? "20'GP" : "40'HC",
      isoValid: iso.valid,
      isoMessage: iso.message,
    };
  });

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
  const sumConf = trackedFields.reduce((acc, f) => acc + f.confidence, 0);
  const overallConfidence = Math.round(sumConf / trackedFields.length);

  const qtyMatch = equipmentSummary.value.match(/(\d+)\s*x/i);
  const parsedCount = qtyMatch ? Math.max(1, Number(qtyMatch[1])) : Math.max(1, containers.length);
  const inferredEqType = equipmentSummary.value.includes('20') ? "20'GP" : "40'HC";
  const capRes = validateContainerLoadCapacity(inferredEqType, parsedCount, grossWeightKg.value || 0);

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
    return { matched: false, matchedMbl, matchedHbl, matchedContainer: false, reason: `MBL ${mblRef || '(blank)'} not in MBL Register` };
  }
  if (!matchedHbl) {
    return { matched: false, matchedMbl, matchedHbl, matchedContainer: false, reason: `HBL ${hblRef || '(blank)'} not in HBL Register` };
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
  const vClean = vesselVoyage.value;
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

  const eta = pickLine(raw, /eta(?:\s*[A-Z\s]+)?\s*[:\-]\s*([^\r\n|]+)/i, 92);
  const mblNumber = pickLine(raw, /mbl\s*(?:no|#)?\s*[:\-]\s*([A-Z0-9\-/]+)/i, 97);
  const hblNumber = pickLine(raw, /hbl\s*(?:no|#)?\s*[:\-]\s*([A-Z0-9\-/]+)/i, 97);
  const shipper = pickLine(raw, /(?:shpr|shipper)\s*[:\-]\s*([^|\r\n]+)/i, 94);
  const consignee = pickLine(raw, /(?:cnee|consignee)\s*[:\-]\s*([^|\r\n]+)/i, 94);
  const gstin = pickLine(raw, /gstin\s*[:\-]\s*([0-9A-Z]{15})/i, 98);
  const iec = pickLine(raw, /iec\s*[:\-]\s*([0-9A-Z]{10})/i, 98);
  const sealNumber = pickLine(raw, /seal\s*[:\-]\s*([A-Z0-9-]+)/i, 95);
  const cargoDescription = pickLine(raw, /(?:cargo|commodity)\s*[:\-]\s*([^|\r\n]+)/i, 90);
  const pkg = pickLine(raw, /(\d+\s*(?:DRUMS|BAGS|BOXES|CARTONS|PALLETS|BUNDLES|PKGS))/i, 88);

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

  const cntrs = Array.from(new Set(raw.toUpperCase().match(/\b[A-Z]{4}\d{7}\b/g) || [])).map(c => {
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
    vesselName: vesselName || 'UNSPECIFIED VESSEL',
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
