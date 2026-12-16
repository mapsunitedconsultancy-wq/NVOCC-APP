import { isVgmCertified } from './vgmChecks.ts';
import {
  HBL,
  HblContainerItem,
  MBL,
  Party,
  Sailing,
  Shipment,
  VgmDeclaration,
} from '../types';
import { ApprovalRequest, ChaJob, DangerousGoodsItem, EgmFiling, SalesQuotation } from '../types/v4Types';
import { formatDateDMY } from '../utils/systemClock';
import { validateContainerNo } from './iso6346';
import { isImportJob } from './importRoute';

/**
 * Single Source of Truth for Voyage Schedule Lookup (`sailings` / `vessel_voyages`)
 * Ensures EGM, Shipment Jobs, and Quotations read identical ETD/ATD/ETA/cutoffs for a voyage.
 */
export function findMatchingSailing(
  sailings: Sailing[],
  vesselName?: string,
  voyageNo?: string,
  vesselVoyage?: string
): Sailing | undefined {
  const norm = (v?: string) => (v || '').trim().toUpperCase();
  let vName = norm(vesselName);
  let vNo = norm(voyageNo);
  if ((!vName || !vNo) && vesselVoyage && vesselVoyage.includes('/')) {
    const parts = vesselVoyage.split('/');
    vName = vName || norm(parts[0]);
    vNo = vNo || norm(parts[1]);
  }
  if (!vName || !vNo) return undefined;
  return sailings.find(s => norm(s.vesselName) === vName && norm(s.voyageNo) === vNo);
}

export function syncShipmentWithSailing(shipment: Shipment, sailings: Sailing[]): Shipment {
  const s = findMatchingSailing(sailings, shipment.vesselName, shipment.voyageNumber);
  if (!s) return shipment;
  return {
    ...shipment,
    etd: s.etd || shipment.etd,
    atd: s.atd || shipment.atd,
    eta: s.eta || shipment.eta,
    cyCutoff: s.cyCutoff || shipment.cyCutoff,
    vgmCutoff: s.vgmCutoff || shipment.vgmCutoff,
    docCutoff: s.docCutoff || shipment.docCutoff,
  };
}

export function syncEgmWithSailing(filing: EgmFiling, sailings: Sailing[]): EgmFiling {
  const s = findMatchingSailing(sailings, filing.vesselName, filing.voyageNumber, filing.vesselVoyage);
  if (!s || !(s.atd || s.etd)) return filing;
  const syncedSailed = formatDateDMY(s.atd || s.etd);
  if (syncedSailed === filing.sailedDate) return filing;
  return { ...filing, sailedDate: syncedSailed };
}

export function syncQuoteWithSailing(quote: SalesQuotation, sailings: Sailing[]): SalesQuotation {
  const s = findMatchingSailing(sailings, quote.vesselName, quote.voyageNo);
  if (!s) return quote;
  return {
    ...quote,
    etd: s.etd || quote.etd,
    eta: s.eta || quote.eta,
  };
}

/**
 * Single Source of Truth for Voyage / TDR / Cargo Manifest / EGM / Pre-Alert Readiness (Group 5c)
 * Resolves: TDR1, CM2, DG3, VGM1, SH2
 */

export interface VoyageReadinessState {
  hbls: HBL[];
  mbls?: MBL[];
  shipments?: Shipment[];
  vgmDeclarations?: VgmDeclaration[];
  dgShipments?: DangerousGoodsItem[];
  chaJobs?: ChaJob[];
  egmFilings?: EgmFiling[];
  approvalRequests?: ApprovalRequest[];
  parties?: Party[];
}

export interface VoyageCheckOptions {
  requireVgm?: boolean;
  requireCustomsClearance?: boolean;
  requireSeal?: boolean;
  requireCleanGoods?: boolean;
  requireDgRelease?: boolean;
  requireEgm?: boolean;
  overrides?: Record<string, string>;
}

export interface VoyageValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
  linkedHbls: HBL[];
  activeDgItems: DangerousGoodsItem[];
}

const norm = (val?: string) => (val || '').trim().toUpperCase().replace(/\s+/g, ' ');

const alnum = (val?: string) => (val || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** R29: every 8-digit HS code already entered for a B/L: the B/L itself, its lines/containers, then the job/booking. */
export function resolveHblHsCodes(hbl: any, shipment?: any): string[] {
  const raw: string[] = [];
  const push = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(push);
    else if (typeof v === 'string' && v.trim()) raw.push(...v.split(/[,;\s/|]+/));
  };
  push(hbl?.hsCodes);
  push(hbl?.hsCode);
  (hbl?.containers || []).forEach((c: any) => { push(c?.hsCode); push(c?.hsCodes); });
  (hbl?.lines || hbl?.cargoLines || hbl?.items || []).forEach((l: any) => { push(l?.hsCode); push(l?.hsCodes); });
  if (raw.filter(x => x.trim()).length === 0 && shipment) {
    push(shipment.hsCodes);
    push(shipment.hsCode);
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of raw) {
    const t = r.trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

/** R29: Shipping Bill and LEO already entered for a B/L, from the B/L, the job and the customs-broker (CHA) record linked to it. */
export function resolveHblCustoms(
  hbl: any,
  shipment: any,
  chaList: any[]
): { sbNo: string; leoDate: string; hasSb: boolean; hasLeo: boolean } {
  const hblKey = alnum(hbl?.hblNumber);
  const jobKeys = new Set([hbl?.shipmentId, shipment?.id, shipment?.bookingNo, shipment?.jobNumber].filter(Boolean).map((x: string) => alnum(x)));
  const linked = (chaList || []).filter(j => {
    if (j?.direction === 'Import') return false;
    if (hblKey && alnum(j.hblNumber) === hblKey) return true;
    return Boolean(j.shipmentId) && jobKeys.has(alnum(j.shipmentId));
  });
  const sbFromHbl = (hbl?.shippingBills || []).find((b: any) => (b?.sbNo || '').trim());
  const leoFromHbl = (hbl?.shippingBills || []).find((b: any) => (b?.leoDate || '').trim());
  const sbFromCha = linked.find(j => (j.shippingBillNumber || '').trim());
  const leoFromCha = linked.find(j => (j.leoDate || '').trim() || j.currentStage === 'LEO' || j.currentStage === 'Loaded');
  const sbNo = (sbFromHbl?.sbNo || shipment?.shippingBillNo || sbFromCha?.shippingBillNumber || '').trim();
  const leoDate = (leoFromHbl?.leoDate || shipment?.leoDate || leoFromCha?.leoDate || (leoFromCha ? leoFromCha.currentStage : '') || '').trim();
  return { sbNo, leoDate, hasSb: Boolean(sbNo), hasLeo: Boolean(leoDate) };
}

const PLACEHOLDER_SEALS = new Set([
  '',
  'SEAL',
  'TBA',
  'TBD',
  'PENDING',
  'PENDING CFS STUFFING',
  'N/A',
  'NA',
  'NONE',
  '-',
  '—',
]);

export function isPlaceholderSeal(seal?: string): boolean {
  const cleaned = norm(seal);
  if (PLACEHOLDER_SEALS.has(cleaned)) return true;
  if (cleaned.includes('PENDING') || cleaned.includes('TBA')) return true;
  return cleaned.length < 3;
}

export function extractSealFromContainerAndSeals(text?: string): string {
  const raw = (text || '').trim();
  if (!raw) return '';
  const match = raw.match(/SEAL\s*(?:NO\.?|NBR\.?|:)?\s*([A-Z0-9-]{4,})/i);
  if (match && !isPlaceholderSeal(match[1])) {
    return match[1].toUpperCase();
  }
  return '';
}

export function getNormalizedHblContainers(hbl: HBL): HblContainerItem[] {
  if (hbl.containers && hbl.containers.length > 0) {
    return hbl.containers;
  }
  const firstMatch = (hbl.containerAndSeals || '').match(/\b([A-Z]{4}[0-9]{7})\b/);
  const cntrNo = firstMatch ? firstMatch[1].toUpperCase() : '';
  if (!cntrNo) return [];
  const extractedSeal = extractSealFromContainerAndSeals(hbl.containerAndSeals);
  // B3: the box type is read from the HBL text "(40'HC)" when it is written there; it is never assumed
  const typeFromText = ((hbl.containerAndSeals || '').match(/\(([^)]+)\)/) || ['', ''])[1].trim();
  return [
    {
      containerNumber: cntrNo,
      containerType: typeFromText,
      sealNumber: extractedSeal,
      grossWeightKg: hbl.grossWeightKg || 0,
      netWeightKg: hbl.netWeightKg || 0,
    },
  ];
}

/**
 * Resolve free-days clause from HBL / Shipment in ONE helper so validator & TDR Column L never disagree (TDR1).
 */
export function resolveHblFreeDaysClause(hbl: HBL, shipment?: Shipment, quote?: { freeDaysPod?: number } | null): string {
  if (hbl.freeDaysText && hbl.freeDaysText.trim()) {
    return hbl.freeDaysText.trim();
  }
  if (hbl.freeDaysQty !== undefined && hbl.freeDaysQty !== null && Number.isFinite(Number(hbl.freeDaysQty))) {
    const qty = String(Number(hbl.freeDaysQty)).padStart(2, '0');
    const suffix =
      hbl.freeDaysType === 'COMBINED_DEM_DET'
        ? 'COMBINED DEM/DET'
        : hbl.freeDaysType === 'LINE_DETENTION_AT_DESTINATION'
          ? 'LINE DETENTION AT DESTINATION'
          : 'DETENTION AT DESTINATION';
    return `${qty} DAYS FREE ${suffix}`;
  }
  if (shipment?.freeDaysText?.trim()) {
    return shipment.freeDaysText.trim();
  }
  if (shipment?.freeDaysQty !== undefined && shipment?.freeDaysQty !== null && Number.isFinite(Number(shipment.freeDaysQty))) {
    const qty = String(Number(shipment.freeDaysQty)).padStart(2, '0');
    return `${qty} DAYS FREE DETENTION AT DESTINATION`;
  }
  // B4: the quote the job was booked from (free days at the destination port)
  if (Number(quote?.freeDaysPod) > 0) {
    return `${String(Number(quote!.freeDaysPod)).padStart(2, '0')} DAYS FREE DETENTION AT DESTINATION`;
  }
  return '';
}

/** B4: the quote a job was booked from (its bookingCreatedId is the job id). */
export function quoteForJob<Q extends { bookingCreatedId?: string }>(shipmentId: string | undefined, quotes: Q[] | undefined): Q | undefined {
  if (!shipmentId) return undefined;
  return (quotes || []).find(q => q.bookingCreatedId === shipmentId);
}

/**
 * Union all HBLs belonging to a sailing (via hblIds, vessel+voyage match on HBL/MBL/Shipment)
 * without short-circuiting so LCL and DG HBLs on the same voyage are never dropped.
 */
export function getVoyageLinkedHbls(sailing: Sailing, state: Pick<VoyageReadinessState, 'hbls' | 'mbls' | 'shipments'>): HBL[] {
  const sVessel = norm(sailing.vesselName);
  const sVoy = norm(sailing.voyageNo);

  const matchingMblNumbers = new Set(
    (state.mbls || [])
      .filter(m => {
        const vv = norm(m.vesselVoyage);
        return vv.includes(sVessel) && vv.includes(sVoy);
      })
      .map(m => norm(m.mblNumber))
  );

  const shipmentById = new Map((state.shipments || []).map(s => [s.id, s]));
  const matchingShipmentIds = new Set(
    (state.shipments || [])
      .filter(s => s.status !== 'cancelled' && norm(s.vesselName) === sVessel && norm(s.voyageNumber) === sVoy)
      .map(s => s.id)
  );

  const seen = new Set<string>();
  const result: HBL[] = [];

  for (const h of state.hbls || []) {
    const linkedShipment = h.shipmentId ? shipmentById.get(h.shipmentId) : undefined;
    if (linkedShipment?.status === 'cancelled') continue;

    const matchExplicit = sailing.hblIds.includes(h.id) || sailing.hblIds.includes(h.hblNumber);
    const matchHblVoy = norm(h.oceanVessel) === sVessel && norm(h.voyageNo) === sVoy;
    const matchMblVoy = Boolean(h.mblNumber && matchingMblNumbers.has(norm(h.mblNumber)));
    const matchShipVoy = Boolean(h.shipmentId && matchingShipmentIds.has(h.shipmentId));

    if (matchExplicit || matchHblVoy || matchMblVoy || matchShipVoy) {
      const dedupeKey = h.id || h.hblNumber;
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        result.push(h);
      }
    }
  }

  return result;
}

export function getVoyageActiveDgItems(
  sailing: Sailing,
  linkedHbls: HBL[],
  state: Pick<VoyageReadinessState, 'dgShipments' | 'shipments'>
): DangerousGoodsItem[] {
  const sVessel = norm(sailing.vesselName);
  const sVoy = norm(sailing.voyageNo);
  const linkedHblNums = new Set(linkedHbls.map(h => norm(h.hblNumber)));
  const linkedShipIds = new Set(linkedHbls.map(h => h.shipmentId).filter(Boolean) as string[]);
  const activeVoyageShipIds = new Set(
    (state.shipments || [])
      .filter(s => s.status !== 'cancelled' && norm(s.vesselName) === sVessel && norm(s.voyageNumber) === sVoy)
      .map(s => s.id)
  );
  const explicitSailingHbls = new Set((sailing.hblIds || []).map(norm));

  return (state.dgShipments || []).filter(dg => {
    const dgVessel = norm((dg as any).vesselName);
    const dgVoy = norm((dg as any).voyageNo);
    const matchesVessel = Boolean(dgVessel && dgVessel === sVessel && (!dgVoy || dgVoy === sVoy));
    return (
      matchesVessel ||
      (dg.hblNumber && (linkedHblNums.has(norm(dg.hblNumber)) || explicitSailingHbls.has(norm(dg.hblNumber)))) ||
      (dg.shipmentId && (linkedShipIds.has(dg.shipmentId) || activeVoyageShipIds.has(dg.shipmentId)))
    );
  });
}

export function validateCleanGoodsText(text?: string): string[] {
  const raw = (text || '').trim();
  const issues: string[] = [];
  if (!raw) return issues;

  if (/\((?:DOUBLE CHARGED|DO NOT SHOW|INTERNAL|TEST ONLY|DUMMY)\)/i.test(raw)) {
    issues.push('Contains internal/debug note text.');
  }
  if (/,\s*,/.test(raw) || /(,\d{2,4})\s+\1/i.test(raw) || /\b(\d{3,})\s+\1\b/.test(raw)) {
    issues.push('Contains repeated or garbled numbers.');
  }
  if (/\b(?:TBA|TBD|DUMMY|TEST GOODS|LOREM IPSUM)\b/i.test(raw)) {
    issues.push('Contains placeholder cargo wording.');
  }
  return issues;
}

export function resolveConsigneeBlock(hbl: HBL, parties?: Party[]): string {
  const baseText = (hbl.consigneeText || '').trim();
  const partyList = parties || [];
  if (!partyList.length) return baseText;

  // Try finding a matching consignee in Party Master by name prefix or exact inclusion
  const firstLine = norm(baseText.split(/\r?\n/)[0]);
  const matched = partyList.find(p => {
    const pName = norm(p.name);
    return pName && (pName === firstLine || (firstLine.length >= 6 && pName.includes(firstLine)) || baseText.toUpperCase().includes(pName));
  });

  if (!matched) return baseText;
  const partyLines = [matched.name];
  if (matched.address && !baseText.toUpperCase().includes(matched.address.slice(0, 15).toUpperCase())) {
    partyLines.push(matched.address);
  } else if (baseText.includes('\n')) {
    return baseText;
  }
  if (matched.gstin && !baseText.includes(matched.gstin)) {
    partyLines.push(`GSTIN: ${matched.gstin}`);
  }
  if (matched.email && !baseText.includes(matched.email)) {
    partyLines.push(`Email: ${matched.email}`);
  }
  return partyLines.filter(Boolean).join('\n');
}

function parsePositivePackageCount(raw?: string | number): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }
  if (!raw) return null;
  const match = String(raw).trim().match(/^(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function checkVoyage(
  sailing: Sailing,
  state: VoyageReadinessState,
  opts: VoyageCheckOptions = {}
): VoyageValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const linkedHbls = getVoyageLinkedHbls(sailing, state);
  const activeDgItems = getVoyageActiveDgItems(sailing, linkedHbls, state);

  if (linkedHbls.length === 0) {
    errors.push(`Sailing ${sailing.vesselName} - ${sailing.voyageNo} has 0 linked HBLs.`);
  }

  // Flag active Export bookings on this voyage that have not drafted an HBL yet
  const sVessel = norm(sailing.vesselName);
  const sVoy = norm(sailing.voyageNo);
  const hblShipIds = new Set(linkedHbls.map(h => h.shipmentId).filter(Boolean) as string[]);
  for (const ship of state.shipments || []) {
    if (
      ship.status !== 'cancelled' &&
      ship.direction !== 'IMPORT' &&
      norm(ship.vesselName) === sVessel &&
      norm(ship.voyageNumber) === sVoy &&
      !hblShipIds.has(ship.id)
    ) {
      errors.push(`Booking ${ship.id} (${ship.shipperName}) on ${sailing.vesselName}/${sailing.voyageNo} has no linked HBL.`);
    }
  }

  const shipmentMap = new Map((state.shipments || []).map(s => [s.id, s]));
  const vgmList = state.vgmDeclarations || [];
  const chaList = state.chaJobs || [];
  const approvalList = state.approvalRequests || [];

  for (const hbl of linkedHbls) {
    const shipment = hbl.shipmentId ? shipmentMap.get(hbl.shipmentId) : undefined;
    const cntrs = getNormalizedHblContainers(hbl);

    if (cntrs.length === 0) {
      errors.push(`B/L ${hbl.hblNumber}: No containers attached.`);
    }

    if (!hbl.fpodName && !hbl.placeOfDelivery) {
      errors.push(`B/L ${hbl.hblNumber}: Missing Final Port of Delivery (FPOD).`);
    }

    // R29: a missing free-days clause is a warning, not a block
    const freeDays = resolveHblFreeDaysClause(hbl, shipment);
    if (!freeDays) {
      warnings.push(`B/L ${hbl.hblNumber}: Destination free days clause is not entered.`);
    }

    // 8-digit HS Code check: reads what is already entered on the B/L, its lines and the job
    const hsList = resolveHblHsCodes(hbl, shipment);
    if (hsList.length === 0) {
      errors.push(`B/L ${hbl.hblNumber}: Missing 8-digit HS Code.`);
    } else {
      for (const hs of hsList) {
        if (!/^\d{8}$/.test((hs || '').trim())) {
          errors.push(`B/L ${hbl.hblNumber}: HS Code '${hs}' must be 8 digits (ITC-HS).`);
        }
      }
    }

    if (!hbl.cargoDescription || !hbl.cargoDescription.trim()) {
      errors.push(`B/L ${hbl.hblNumber}: Missing Cargo Description.`);
    } else if (opts.requireCleanGoods) {
      const descIssues = validateCleanGoodsText(hbl.cargoDescription);
      for (const issue of descIssues) {
        errors.push(`B/L ${hbl.hblNumber}: Cargo description ${issue}`);
      }
    }

    if (!hbl.shipperName || !hbl.shipperName.trim()) {
      errors.push(`B/L ${hbl.hblNumber}: Missing Shipper.`);
    }
    if (!hbl.consigneeText || !hbl.consigneeText.trim()) {
      errors.push(`B/L ${hbl.hblNumber}: Missing Consignee.`);
    }
    if (!hbl.notifyPartyText || !hbl.notifyPartyText.trim()) {
      errors.push(`B/L ${hbl.hblNumber}: Missing Notify Party.`);
    }

    // Customs clearance check: Shipping Bill + LEO
    // Round 11c fix 4 (F4): an import voyage never asks for an EXPORT Shipping Bill or LEO date.
    const importVoyageBl = isImportJob({ jobType: (shipment as any)?.jobType, direction: (shipment as any)?.direction });
    if (opts.requireCustomsClearance && !importVoyageBl) {
      const customs = resolveHblCustoms(hbl, shipment, chaList);
      if (!customs.hasSb) {
        errors.push(`B/L ${hbl.hblNumber}: Missing Export Shipping Bill number.`);
      }
      if (!customs.hasLeo) {
        errors.push(`B/L ${hbl.hblNumber}: Let Export Order (LEO) date missing.`);
      }
    }

    // DG readiness check (DG3)
    const dgMatches = activeDgItems.filter(
      d => norm(d.hblNumber) === norm(hbl.hblNumber) || (hbl.shipmentId && d.shipmentId === hbl.shipmentId)
    );
    if (hbl.commodityClass === 'HAZARDOUS' || dgMatches.length > 0) {
      if (dgMatches.length === 0) {
        errors.push(`B/L ${hbl.hblNumber}: Marked HAZARDOUS but has no IMDG DG declaration record (DG3).`);
      } else {
        for (const dg of dgMatches) {
          if (!/^UN\d{4}$/i.test((dg.unNumber || '').trim())) {
            errors.push(`B/L ${hbl.hblNumber}: DG declaration missing valid 4-digit UN number.`);
          }
          if (!dg.imdgClass?.trim()) {
            errors.push(`B/L ${hbl.hblNumber}: DG ${dg.unNumber} missing IMDG Class.`);
          }
          const isApprovedStatus = dg.status === 'Carrier Approved' || dg.status === 'Loaded';
          const hasApprovedReq = approvalList.some(
            a => a.entityType === 'DG_RELEASE' && a.status === 'Approved' && (a.entityId === dg.id || a.entityReference === dg.hblNumber)
          );
          if (opts.requireDgRelease !== false && !isApprovedStatus && !hasApprovedReq) {
            errors.push(
              `B/L ${hbl.hblNumber}: DG ${dg.unNumber} (Class ${dg.imdgClass}) awaiting Carrier Approval / Super Admin DG Release (current: ${dg.status}).`
            );
          }
        }
      }
    }

    // Per-container checks
    let totalCntrPkgs = 0;
    let hasAllNumericCntrPkgs = cntrs.length > 0;

    for (const c of cntrs) {
      const iso = validateContainerNo(c.containerNumber);
      if (!iso.valid) {
        errors.push(`B/L ${hbl.hblNumber} / ${c.containerNumber || 'EMPTY'}: ${iso.message}`);
      }
      if (!c.grossWeightKg || c.grossWeightKg <= 0) {
        errors.push(`B/L ${hbl.hblNumber} / ${c.containerNumber}: Zero or missing gross weight.`);
      }
      // B3 / R-c: a box size that was not entered prints blank; the screen says so
      if (!String(c.containerType || c.isoSizeType || '').trim()) {
        warnings.push(`B/L ${hbl.hblNumber} / ${c.containerNumber}: Container size / type is not entered (it prints blank).`);
      }
      if (c.netWeightKg && c.grossWeightKg && c.netWeightKg > c.grossWeightKg) {
        errors.push(`B/L ${hbl.hblNumber} / ${c.containerNumber}: Net weight (${c.netWeightKg} kg) exceeds Gross weight (${c.grossWeightKg} kg).`);
      }

      if (opts.requireSeal) {
        if (isPlaceholderSeal(c.sealNumber)) {
          errors.push(`B/L ${hbl.hblNumber} / ${c.containerNumber}: Missing or placeholder container seal ('${c.sealNumber || 'EMPTY'}').`);
        }
      }

      const pkgNum = parsePositivePackageCount(c.packageCount ?? hbl.packageCountAndType);
      if (pkgNum === null) {
        hasAllNumericCntrPkgs = false;
        errors.push(`B/L ${hbl.hblNumber} / ${c.containerNumber}: Package count must be a positive number.`);
      } else if (c.packageCount !== undefined) {
        totalCntrPkgs += pkgNum;
      }

      if (opts.overrides) {
        const overrideText = opts.overrides[`${hbl.hblNumber}::${c.containerNumber}`];
        if (overrideText) {
          for (const issue of validateCleanGoodsText(overrideText)) {
            errors.push(`B/L ${hbl.hblNumber} / ${c.containerNumber} override: ${issue}`);
          }
        }
      }

      if (opts.requireVgm) {
        // B2 (Aman's decision): a VGM never blocks the TDR, the Cargo Manifest, the Sailing Pack or the pre-alert.
        // A Verified, Carrier-acknowledged or Terminal-accepted VGM passes. A missing one is a WARNING line per container.
        const linkedVgm = (v: { containerNumber?: string; hblNumber?: string; shipmentId?: string }) =>
          norm(v.containerNumber) === norm(c.containerNumber) &&
          Boolean(
            (v.hblNumber && norm(v.hblNumber) === norm(hbl.hblNumber)) ||
              (v.shipmentId && hbl.shipmentId && v.shipmentId === hbl.shipmentId)
          );
        const okVgm = vgmList.find(v => linkedVgm(v as any) && isVgmCertified(v as any));

        // Legacy c.vgmKg is read ONLY when state.vgmDeclarations was not provided at all (unit tests without a VGM list).
        if (state.vgmDeclarations !== undefined) {
          if (!okVgm) {
            const anyVgm = vgmList.find(v => linkedVgm(v as any));
            if (anyVgm) {
              warnings.push(
                `B/L ${hbl.hblNumber} / ${c.containerNumber}: SOLAS VGM (${anyVgm.id}) is '${anyVgm.status}' — verify it on the VGM screen (VGM1).`
              );
            } else {
              warnings.push(`B/L ${hbl.hblNumber} / ${c.containerNumber}: No SOLAS VGM declaration yet (VGM1).`);
            }
          } else if (!okVgm.vgmWeightKg || okVgm.vgmWeightKg <= 0) {
            warnings.push(`B/L ${hbl.hblNumber} / ${c.containerNumber}: VGM weight is not entered (VGM1).`);
          }
        } else if (!c.vgmKg || c.vgmKg <= 0) {
          warnings.push(`B/L ${hbl.hblNumber} / ${c.containerNumber}: SOLAS VGM weight not declared (VGM1).`);
        }
      }
    }

    // If per-container package counts exist on FCL HBL, verify they sum to HBL header package count
    if (hbl.containers && hbl.containers.length > 0 && hbl.containers.every(c => c.packageCount !== undefined) && hasAllNumericCntrPkgs && shipment?.serviceType !== 'LCL' && !hbl.hblNumber.includes('LCL')) {
      const headerPkg = parsePositivePackageCount(hbl.packageCountAndType);
      if (headerPkg !== null && Math.abs(totalCntrPkgs - headerPkg) > 0.01) {
        errors.push(`B/L ${hbl.hblNumber}: Container package sum (${totalCntrPkgs}) != HBL total packages (${headerPkg}).`);
      }
    }
  }

  // Optional MBL container ISO 6346 check (ensures unrepresented MBL boxes like MSCU4492104 block readiness)
  const representedCntrs = new Set<string>(
    linkedHbls.flatMap(h => getNormalizedHblContainers(h).map(c => norm(c.containerNumber))).filter(Boolean)
  );
  for (const mbl of state.mbls || []) {
    const vv = norm(mbl.vesselVoyage);
    if (!vv.includes(sVessel) || !vv.includes(sVoy)) continue;
    for (const rawC of mbl.containerNumbers || []) {
      const cNo = norm(rawC);
      if (!cNo || representedCntrs.has(cNo)) continue;
      representedCntrs.add(cNo);
      const iso = validateContainerNo(cNo);
      if (!iso.valid) {
        errors.push(`MBL ${mbl.mblNumber} / ${cNo}: ${iso.message}`);
      }
    }
  }

  // Optional EGM check
  if (opts.requireEgm && state.egmFilings) {
    const matchingEgm = state.egmFilings.find(
      e => norm(e.vesselName) === sVessel && norm(e.voyageNumber) === sVoy
    );
    if (!matchingEgm) {
      warnings.push(`No EGM manifest record found for ${sailing.vesselName} / ${sailing.voyageNo}.`);
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
    linkedHbls,
    activeDgItems,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// P10: which field blocks the export, per B/L and container, and where to fix it
// ─────────────────────────────────────────────────────────────────────────────

export interface VoyageBlocker {
  hblNumber: string;
  container: string;
  /** Short field name, e.g. "VGM", "Seal number", "HS code". */
  field: string;
  message: string;
  /** Screen that fixes it, and what to open there. */
  fix: { view: 'hbl' | 'vgm' | 'shipments' | 'cha_tracker' | 'dangerous_goods' | 'sailing_hub' | 'tdr'; label: string; param?: string };
}

const BLOCKER_FIELDS: Array<{ re: RegExp; field: string; view: VoyageBlocker['fix']['view']; label: string }> = [
  { re: /Uses of Product/i, field: 'Uses of product', view: 'hbl', label: 'Open B/L' },
  { re: /VGM/i, field: 'VGM', view: 'vgm', label: 'Open VGM' },
  { re: /seal/i, field: 'Seal number', view: 'hbl', label: 'Open B/L' },
  { re: /HS Code/i, field: 'HS code', view: 'hbl', label: 'Open B/L' },
  { re: /Shipping Bill/i, field: 'Shipping Bill number', view: 'cha_tracker', label: 'Open Customs / CHA' },
  { re: /LEO/i, field: 'LEO date', view: 'cha_tracker', label: 'Open Customs / CHA' },
  { re: /Cargo Description|Cargo description/i, field: 'Cargo description', view: 'hbl', label: 'Open B/L' },
  { re: /Shipper/i, field: 'Shipper', view: 'hbl', label: 'Open B/L' },
  { re: /Consignee/i, field: 'Consignee', view: 'hbl', label: 'Open B/L' },
  { re: /Notify/i, field: 'Notify party', view: 'hbl', label: 'Open B/L' },
  { re: /FPOD|Final Port/i, field: 'Final port of delivery', view: 'hbl', label: 'Open B/L' },
  { re: /gross weight|Net weight|weight/i, field: 'Weight', view: 'hbl', label: 'Open B/L' },
  { re: /Package/i, field: 'Package count', view: 'hbl', label: 'Open B/L' },
  { re: /ISO|container number|check digit|Container No/i, field: 'Container number', view: 'hbl', label: 'Open B/L' },
  { re: /DG|IMDG|UN number|Dangerous/i, field: 'Dangerous goods', view: 'dangerous_goods', label: 'Open Dangerous Goods' },
  { re: /No containers/i, field: 'Containers', view: 'hbl', label: 'Open B/L' },
  { re: /no linked HBL|has no linked HBL/i, field: 'House B/L', view: 'hbl', label: 'Create B/L' },
  { re: /0 linked HBLs/i, field: 'House B/L', view: 'hbl', label: 'Create B/L' },
];

/** Turns the plain error lines of checkVoyage into one row per problem with the field and the screen that fixes it. */
export function classifyVoyageErrors(errors: string[], hbls: Array<{ hblNumber?: string; shipmentId?: string }> = []): VoyageBlocker[] {
  return (errors || []).map(raw => {
    const m = raw.match(/^B\/L\s+([^\s:/]+)(?:\s*\/\s*([^:]+?))?:\s*(.*)$/);
    const booking = raw.match(/^Booking\s+(\S+)/);
    const hblNumber = m ? m[1] : '';
    const container = m && m[2] ? m[2].trim() : '';
    const message = m ? m[3] : raw;
    const rule = BLOCKER_FIELDS.find(r => r.re.test(m ? m[3] : raw));
    const hbl = hbls.find(h => h.hblNumber === hblNumber);
    const fix: VoyageBlocker['fix'] = rule
      ? { view: rule.view, label: rule.label, param: rule.view === 'vgm' ? container || undefined : rule.view === 'hbl' ? (hblNumber ? (rule.field === 'Uses of product' ? `${hblNumber}#uses-of-product` : hblNumber) : undefined) : hbl?.shipmentId }
      : { view: 'hbl', label: 'Open B/L', param: hblNumber || undefined };
    if (booking) fix.param = booking[1], fix.view = 'shipments', fix.label = 'Open job';
    return { hblNumber: hblNumber || (booking ? booking[1] : ''), container, field: rule?.field || 'Details', message, fix };
  });
}
