/**
 * Round 11 fix 1: view-models for the VGM / EGM / IGM prints.
 *
 * Every figure and wording rule that a print shows is worked out here (pure, no React), so the
 * rules can be tested and the three prints cannot drift from the screens that feed them.
 *
 * Rule of thumb for all three: a value that is not on the company's own records stays BLANK.
 * Nothing is defaulted to a MAPS / demo value.
 */
import { igmHblCount } from './igmLine';
import { teuOfEquipment } from '../utils/equipmentMaster';
import { buildManifestNumber } from './manifestNumbering';
import { igmLineNumbers, igmPackages } from './igmLine';
import {
  bucketSailings,
  daysSinceSailed,
  formatDocDate,
  igmFilingView,
  isFutureSailedDate,
  isRealLodgmentRef,
  checkIec,
  parseManifestDate,
  parseVesselLine,
} from './manifestDocs';
import { cargoGrossKg, resolveContainerLimits, resolveVgmTotal, vgmDifferenceNote, vgmHeadroomKg } from './vgmCalc';
import { formatPortLabel } from './manifestPorts';
import { getEquipmentSpec } from '../utils/equipmentMaster';

export interface PrintFirm {
  tradeName?: string;
  legalName?: string;
  letterheadTagline?: string;
  registeredAddress?: string;
  iec?: string;
  gstin?: string;
  customsBrokerLicence?: string;
  vgmOfficerName?: string;
  vgmOfficerDesignation?: string;
  manifestFormatsApproved?: boolean;
}

export interface PrintCtx {
  firm: PrintFirm;
  /** Uploaded company logo (Settings > Branding) or ''. With no logo the company name is shown alone. */
  logoUrl: string;
  /** Prefix resolved with resolveDocPrefix(); '' when the company has not set one yet. */
  docPrefix: string;
  fy: string;
  /** Next serial per document kind (from the numbering settings). */
  seqs?: Partial<Record<'VGM' | 'EGM' | 'IGM', number>>;
  now: Date;
}

const str = (v: unknown) => String(v ?? '').trim();

export function companyDisplayName(firm: PrintFirm): string {
  return str(firm.tradeName || firm.legalName);
}

/** Header band content shared by all three prints (full-width navy band, logo + name left, title right). */
export interface HeaderBandModel {
  logoUrl: string;
  /** Always the company's own name; never a MAPS default. */
  companyName: string;
  subLine: string;
}

export function headerBand(ctx: PrintCtx, fallbackSub: string): HeaderBandModel {
  return {
    logoUrl: str(ctx.logoUrl),
    companyName: companyDisplayName(ctx.firm),
    subLine: str(ctx.firm.letterheadTagline) || fallbackSub,
  };
}

/**
 * Fix 11 B6: a manifest print shows the number SAVED on its record (given by the server when the record was made).
 * A record without one shows "Not numbered": a number is never worked out at print time (it gave every voyage 0001,
 * and a number made from a counter changed after a delete). `serial` is read only when an old record saved one.
 */
export function docNumber(kind: 'VGM' | 'EGM' | 'IGM', explicit: unknown, ctx: PrintCtx, serial: unknown): { number: string; prefixMissing: boolean } {
  const given = str(explicit);
  if (given) return { number: given, prefixMissing: false };
  const seq = Number(serial);
  if (serial !== undefined && serial !== null && serial !== '' && Number.isFinite(seq) && seq > 0 && ctx.docPrefix) {
    return { number: buildManifestNumber(kind, ctx.docPrefix, seq, { fy: ctx.fy }), prefixMissing: false };
  }
  return { number: 'Not numbered', prefixMissing: !ctx.docPrefix };
}

// ─────────────────────────────────────────────────────────────────────────────
// VGM
// ─────────────────────────────────────────────────────────────────────────────

export function splitContainerNumber(raw: string): { owner: string; serial: string; check: string; ownerCode: string } {
  const c = str(raw).replace(/\s+/g, '').toUpperCase();
  if (/^[A-Z]{4}\d{7}$/.test(c)) {
    return { owner: c.slice(0, 4), serial: c.slice(4, 10), check: c.slice(10), ownerCode: c.slice(0, 3) };
  }
  return { owner: c, serial: '', check: '', ownerCode: c.slice(0, 3) };
}

export interface VgmPrintModel {
  header: HeaderBandModel;
  vgmNumber: string;
  prefixMissing: boolean;
  containerNumber: string;
  container: { owner: string; serial: string; check: string; ownerCode: string };
  sizeType: string;
  isoCode: string;
  sealNumber: string;
  method: 'METHOD_1' | 'METHOD_2';
  /** Box 2 rows, dunnage ALWAYS present (0 when none). */
  rows: Array<{ label: string; note: string; kg: number }>;
  cargoGrossKg: number;
  dunnageKg: number;
  tareKg: number;
  totalVgmKg: number;
  /** cargo gross + dunnage + tare, always shown for comparison with a weighed Method 1 figure (B5). */
  calculatedKg: number;
  /** True when a weighed (Method 1) VGM differs from cargo + dunnage + tare. */
  weighedDiffers: boolean;
  differenceNote: string;
  maxGrossKg: number;
  maxPayloadKg: number;
  headroomKg: number;
  exceedsMax: boolean;
  weighbridgeName: string;
  weighbridgeSlipNo: string;
  weighbridgeDate: string;
  vgmCutoff: string;
  vesselName: string;
  voyageNumber: string;
  imoNumber: string;
  bookingRef: string;
  hblNumber: string;
  shipper: { name: string; address: string; iec: string; gstin: string };
  /** The company's own VGM officer: the person submitting ON BEHALF of the shipper (never the shipper's signatory). */
  officerName: string;
  officerDesignation: string;
  /** H2: the SHIPPER's authorised signatory, entered on the VGM; blank until entered. */
  shipperSignatoryName: string;
  shipperSignatoryDesignation: string;
  cbLicence: string;
  dgApprovalNo: string;
  dgApprovalValidTill: string;
  lineAckRef: string;
  isAcknowledged: boolean;
  /** H3: what really happened to this VGM: nothing yet, verified by us, sent, carrier acknowledged, terminal accepted. */
  stage: VgmStage;
  showDraft: boolean;
}

export type VgmStage = 'draft' | 'verified' | 'sent' | 'carrier' | 'terminal';

/** H3: the banner says "transmitted" only when a send was recorded; a hand-marked or verified VGM is never called sent. */
export function vgmStage(d: any): VgmStage {
  if (!d) return 'draft';
  if (d.terminalAcceptedAt) return 'terminal';
  if (d.status === 'Acknowledged' && d.carrierAckMarkedBy) return 'carrier';
  if ((d.status === 'Acknowledged' || d.status === 'Submitted to Line') && d.submittedToLineAt) return 'sent';
  if (d.status === 'Acknowledged') return 'carrier';
  if (d.status === 'Submitted to Line') return 'sent';
  if (d.status === 'Verified') return 'verified';
  return 'draft';
}

export function buildVgmPrintModel(data: any, ctx: PrintCtx): VgmPrintModel {
  const d = data || {};
  const firstCntr = d.containers?.[0] || {};
  const containerNumber = str(d.containerNumber || firstCntr.containerNumber).toUpperCase();
  const equipmentType = str(d.equipmentType || firstCntr.equipmentType || firstCntr.containerType);
  const spec = getEquipmentSpec(equipmentType || str(d.isoCode) || undefined);
  // Container limits: the container's own record first, then the ISO table for its type (B2).
  const limits = resolveContainerLimits({
    isoCode: str(d.isoCode) || spec.isoCode,
    equipmentType: equipmentType || undefined,
    tareKg: d.tareWeightKg ?? firstCntr.tareWeight ?? firstCntr.tareKg,
    maxGrossKg: firstCntr.maxGrossKg,
    maxPayloadKg: firstCntr.maxPayloadKg,
  });
  const cargo = cargoGrossKg({
    cargoKg: Number(d.cargoWeightKg ?? firstCntr.grossWeight ?? firstCntr.cargoWeight ?? 0),
    packingKg: Number(d.packingWeightKg || 0),
  });
  const dunnage = Number(d.dunnageWeightKg || 0);
  const tare = limits.tareKg;
  const method: 'METHOD_1' | 'METHOD_2' =
    d.method === 'METHOD_2' || firstCntr.vgmMethod === 'SM2' || firstCntr.vgmMethod === 'Method 2' ? 'METHOD_2' : 'METHOD_1';
  // Method 2: VGM = cargo gross + dunnage + tare, exactly; a stored total is never used (B1).
  // Method 1: the weighed reading is the VGM and is kept as is; a difference to the sum is flagged (B5).
  const resolved = resolveVgmTotal({
    method,
    weighbridgeReadingKg: Number(d.weighbridgeReadingKg || 0),
    cargoKg: cargo,
    dunnageKg: dunnage,
    tareKg: tare,
  });
  const total = resolved.totalKg;
  const headroom = vgmHeadroomKg(limits.maxGrossKg, total);
  const serial = d.vgmSerial ?? d.serial;
  const num = docNumber('VGM', d.vgmNumber, ctx, serial);
  // Acknowledged by the carrier (reference optional when marked by hand) or accepted by the terminal
  const isAcknowledged = d.status === 'Acknowledged' || Boolean(d.terminalAcceptedAt);
  const sizeType = str(d.equipmentType) || spec.type;

  return {
    header: headerBand(ctx, 'NVOCC · SOLAS AUTHORISED SHIPPER'),
    vgmNumber: num.number,
    prefixMissing: num.prefixMissing,
    containerNumber,
    container: splitContainerNumber(containerNumber),
    sizeType,
    isoCode: str(d.isoCode) || limits.isoCode || spec.isoCode,
    sealNumber: str(d.sealNumber || firstCntr.sealNumber),
    method,
    rows: [
      { label: 'Cargo Gross Weight', note: 'All cargo items inside the container (product + primary packaging)', kg: cargo },
      { label: 'Dunnage, Lashing & Securing', note: 'Wooden planks, airbags, straps, corner blocks', kg: dunnage },
      { label: 'Container Tare Weight', note: 'Container empty weight (ISO plate)', kg: tare },
    ],
    cargoGrossKg: cargo,
    dunnageKg: dunnage,
    tareKg: tare,
    totalVgmKg: total,
    calculatedKg: resolved.calculatedKg,
    weighedDiffers: resolved.differs,
    differenceNote: vgmDifferenceNote(resolved),
    maxGrossKg: limits.maxGrossKg,
    maxPayloadKg: limits.maxPayloadKg,
    headroomKg: headroom,
    exceedsMax: total > limits.maxGrossKg,
    // B14: only what is on the record; never a default weighbridge name
    weighbridgeName: str(d.weighbridgeName),
    weighbridgeSlipNo: str(d.weighbridgeSlipNo),
    weighbridgeDate: str(d.weighbridgeDate || d.signedAt),
    vgmCutoff: str(d.vgmCutoff),
    vesselName: str(d.vesselName),
    voyageNumber: str(d.voyageNumber),
    imoNumber: str(d.imoNumber),
    // P7: the real booking number only; an internal job id is never printed as a booking number
    bookingRef: str(d.bookingRef),
    hblNumber: str(d.hblNumber || d.hblNo),
    shipper: {
      name: str(d.shipperName),
      address: str(d.shipperAddress),
      iec: str(d.shipperIec),
      gstin: str(d.shipperGstin),
    },
    // B12: the named VGM officer comes from the record, then the company settings; blank when unknown
    // P7: Settings (Firm Identity) first, then what was typed on the declaration; blank when unknown
    officerName: str(ctx.firm.vgmOfficerName || d.vgmOfficerName || d.signatoryName),
    officerDesignation: str(ctx.firm.vgmOfficerDesignation || d.signatoryDesignation),
    // H2: the shipper's own signatory, typed on the VGM. The company's officer is never printed as the shipper's signatory.
    shipperSignatoryName: str(d.shipperSignatoryName),
    shipperSignatoryDesignation: str(d.shipperSignatoryDesignation),
    cbLicence: str(ctx.firm.customsBrokerLicence),
    dgApprovalNo: str(d.dgApprovalNo),
    dgApprovalValidTill: str(d.dgApprovalValidTill),
    lineAckRef: str(d.lineAckRef),
    isAcknowledged,
    stage: vgmStage(d),
    // A verified VGM is no longer a draft: only an unverified one carries the DRAFT mark (H3)
    showDraft: !ctx.firm.manifestFormatsApproved || vgmStage(d) === 'draft',
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// EGM
// ─────────────────────────────────────────────────────────────────────────────

export interface EgmPrintModel {
  header: HeaderBandModel;
  egmNumber: string;
  prefixMissing: boolean;
  carrierName: string;
  vesselName: string;
  voyageNumber: string;
  imoNumber: string;
  flag: string;
  sailedDate: string;
  sailedInFuture: boolean;
  /** P8: vessel particulars that are still empty (IMO, flag, berth); the screen warns before printing. */
  identityMissing: string[];
  berth: string;
  rotationNo: string;
  polName: string;
  polCode: string;
  podName: string;
  podCode: string;
  nextPort: string;
  filingDeadline: string;
  hoursLabel: string;
  lines: Array<any>;
  totals: { hbls: number; containers: number; teu: number; grossKg: number };
  missingLeo: number;
  allLeoCleared: boolean;
  /** Fix 9 D8: every export job of the voyage is on the EGM and every line is complete */
  fileReady: boolean;
  /** Box 11 / "SOLAS VGM Certified" may only be shown when this is true. */
  vgmAllAccepted: boolean;
  vgmMissing: string[];
  isFiled: boolean;
  iemNumber: string;
  filedAt: string;
  chaLicense: string;
  showDraft: boolean;
}

export function buildEgmPrintModel(data: any, ctx: PrintCtx): EgmPrintModel {
  const d = data || {};
  const lines: Array<any> = Array.isArray(d.lines) ? d.lines : [];
  const num = docNumber('EGM', d.egmNumber, ctx, d.egmSerial ?? d.serial);

  // One weight everywhere: the line's own gross weight (same value the builder shows)
  const grossKg = lines.reduce((s, l) => s + (Number(l.grossWeightKg) || 0), 0);
  const seen = new Set<string>();
  let teu = 0;
  for (const l of lines) {
    const ctrs: Array<any> = Array.isArray(l.containers) && l.containers.length > 0
      ? l.containers
      : (l.containerNumber ? [{ containerNumber: l.containerNumber, sizeType: l.sizeType }] : []);
    for (const c of ctrs) {
      const key = str(c.containerNumber).toUpperCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      teu += c.teu ?? teuOfEquipment(c.sizeType); // Fix 11 C5: unknown size = 0, never 1
    }
  }

  const sailed = str(d.sailedDate);
  const parsedSailed = parseManifestDate(sailed);
  const deadline = (() => {
    if (!parsedSailed) return str(d.filingDeadline) || '';
    const dt = new Date(parsedSailed.getTime());
    dt.setDate(dt.getDate() + 7);
    return formatDocDate(dt);
  })();
  const missingLeo = lines.filter(l => !str(l.leoDate)).length;
  const allVgm = d.allVgmAccepted === true && lines.length > 0;
  const iemNumber = str(d.iemNumber);
  const isFiled = d.status === 'Filed' && Boolean(iemNumber);
  const days = daysSinceSailed(sailed, ctx.now);
  const hoursLabel = days === null || days < 0 ? '' : days > 7 ? `OVERDUE by ${days - 7}d` : `${Math.max(0, 7 - days) * 24}h REMAINING`;

  return {
    header: headerBand(ctx, 'NVOCC · ICEGATE FILING AGENT'),
    egmNumber: num.number,
    prefixMissing: num.prefixMissing,
    carrierName: str(d.carrierName),
    vesselName: str(d.vesselName),
    voyageNumber: str(d.voyageNumber),
    imoNumber: str(d.imoNumber),
    flag: str(d.flag),
    // P8: DD-MMM-YYYY, exactly as entered; never defaulted to today
    sailedDate: parsedSailed ? formatDocDate(parsedSailed) : sailed,
    sailedInFuture: isFutureSailedDate(sailed, ctx.now),
    berth: str(d.berth),
    identityMissing: [!str(d.imoNumber) && 'IMO number', !str(d.flag) && 'flag', !str(d.berth) && 'berth'].filter(Boolean) as string[],
    rotationNo: str(d.rotationNo),
    polName: str(d.polName) || formatPortLabel(str(d.polCode)),
    polCode: str(d.polCode),
    podName: str(d.podName) || formatPortLabel(str(d.podCode)),
    podCode: str(d.podCode),
    nextPort: str(d.nextPort || d.fpod),
    filingDeadline: deadline,
    hoursLabel,
    lines,
    totals: { hbls: lines.length, containers: seen.size, teu, grossKg },
    missingLeo,
    allLeoCleared: lines.length > 0 && missingLeo === 0,
    fileReady: d.fileReady === true,
    vgmAllAccepted: allVgm,
    vgmMissing: Array.isArray(d.vgmMissing) ? d.vgmMissing : [],
    isFiled,
    iemNumber,
    filedAt: str(d.filedAt),
    chaLicense: str(d.chaLicense || ctx.firm.customsBrokerLicence),
    showDraft: !ctx.firm.manifestFormatsApproved || !isFiled,
  };
}

/** Box 11 wording: the SOLAS VGM clause is only included when every container has an accepted VGM. */
export function egmDeclarationText(vgmAllAccepted: boolean): string {
  const vgmClause = vgmAllAccepted ? ', that all containers have been SOLAS VGM certified' : '';
  return (
    'I/We hereby declare that the particulars given above are true, complete and correct, that each consignment listed carries a ' +
    `valid Shipping Bill with Let Export Order (LEO) granted${vgmClause}, and that this ` +
    'Export General Manifest is filed in compliance with Section 41 of the Customs Act 1962. I accept liability under Section 116 ' +
    'of the Customs Act for any shortage, misdescription, or omission.'
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// IGM
// ─────────────────────────────────────────────────────────────────────────────

export interface IgmPrintLine {
  lineIgmNumber: string;
  mblNumber: string;
  hblNumber: string;
  shipperName: string;
  consigneeName: string;
  consigneeIec: string;
  iec: ReturnType<typeof checkIec>;
  containerNumber: string;
  sealNumber: string;
  sizeType: string;
  grossWeightKg: number;
  packageCount: string;
  cargoDescription: string;
  hsCode: string;
  matched: boolean;
  /** Fix 9 C5: item 1, 2, 3 ... per MBL line; sub-line 1, 2 ... per HBL under it. */
  item: number;
  subLine: number;
  cargoMovement: string;
  natureOfCargo: string;
  itemType: string;
  finalDestination: string;
  cfsCode: string;
  packagesNumber: number;
  packageKind: string;
  marks: string;
}

export interface IgmPrintModel {
  header: HeaderBandModel;
  igmNumber: string;
  prefixMissing: boolean;
  carrierName: string;
  carrierAgent: string;
  vesselName: string;
  voyageNumber: string;
  imoNumber: string;
  flag: string;
  rotationNo: string;
  eta: string;
  berth: string;
  polName: string;
  /** No overseas port of loading is known: Box 5 prints blank with a red flag. */
  polMissing: boolean;
  polCode: string;
  podName: string;
  podCode: string;
  overseasAgent: string;
  overseasAgentAddress: string;
  overseasAgentContact: string;
  lines: IgmPrintLine[];
  totals: { lines: number; hbls: number; containers: number; grossKg: number; matchedPct: number; iecFlagged: number };
  filing: ReturnType<typeof igmFilingView>;
  lodgmentRef: string;
  filedAt: string;
  showDraft: boolean;
}

export function buildIgmPrintModel(data: any, ctx: PrintCtx): IgmPrintModel {
  const d = data || {};
  // B8: the vessel field may hold the whole pasted line; split it into vessel / voyage / ETA
  const parsed = parseVesselLine(d.vesselName);
  const vesselName = parsed.vessel || str(d.vesselName);
  const rawVoyage = str(d.voyageNumber).replace(/^(?:VOYAGE|VOY\.?|V\.?)\s*/i, '').trim();
  const voyageNumber = parsed.voyage || (/^[A-Z0-9][A-Z0-9-]{0,11}$/i.test(rawVoyage) ? rawVoyage.toUpperCase() : '');
  const eta = str(d.eta) && str(d.eta).toUpperCase() !== 'TBD' ? normaliseEta(str(d.eta)) : parsed.eta;
  const rawLines: Array<any> = Array.isArray(d.lines) ? d.lines : [];
  const numbers = igmLineNumbers(rawLines.map(l => ({ mblNumber: str(l.mblNumber), hblNumber: str(l.hblNumber) })));
  const lines: IgmPrintLine[] = rawLines.map((l, idx) => {
    const iec = checkIec(l.consigneeIec);
    const pk = igmPackages({ packageCount: str(l.packageCount), packagesNumber: l.packagesNumber, packageKind: l.packageKind });
    return {
      item: numbers[idx].item,
      subLine: numbers[idx].subLine,
      cargoMovement: str(l.cargoMovement),
      natureOfCargo: str(l.natureOfCargo),
      itemType: str(l.itemType),
      finalDestination: str(l.finalDestination),
      cfsCode: str(l.cfsCode),
      packagesNumber: pk.number,
      packageKind: pk.kind,
      marks: str(l.marks),
      lineIgmNumber: str(l.lineIgmNumber),
      mblNumber: str(l.mblNumber),
      hblNumber: str(l.hblNumber),
      shipperName: str(l.shipperName),
      consigneeName: str(l.consigneeName),
      consigneeIec: str(l.consigneeIec),
      iec,
      containerNumber: str(l.containerNumber),
      sealNumber: str(l.sealNumber),
      sizeType: str(l.sizeType),
      grossWeightKg: Number(l.grossWeightKg) || 0,
      packageCount: str(l.packageCount),
      cargoDescription: str(l.cargoDescription),
      hsCode: str(l.hsCode),
      matched: l.lineMatched === true || l.matched === true,
    };
  });
  const lodgmentRef = isRealLodgmentRef(d.lodgmentRef) ? str(d.lodgmentRef) : '';
  const etaDate = parseManifestDate(eta);
  const arrived = etaDate ? etaDate.getTime() <= ctx.now.getTime() : false;
  const filing = igmFilingView({ status: d.status, lodgmentRef, arrivedAlready: arrived });
  const num = docNumber('IGM', d.igmNumber, ctx, d.igmSerial ?? d.serial);
  const matched = lines.filter(l => l.matched).length;

  return {
    header: headerBand(ctx, 'NVOCC · ICEGATE FILING AGENT'),
    igmNumber: num.number,
    prefixMissing: num.prefixMissing,
    carrierName: str(d.carrierName),
    carrierAgent: str(d.carrierAgent),
    vesselName,
    voyageNumber,
    imoNumber: str(d.imoNumber),
    flag: str(d.flag),
    rotationNo: str(d.rotationNo),
    eta,
    berth: str(d.berth),
    polName: str(d.polName) || formatPortLabel(str(d.polCode)),
    polCode: str(d.polCode),
    polMissing: !str(d.polName) && !str(d.polCode),
    podName: str(d.podName) || formatPortLabel(str(d.podCode)),
    podCode: str(d.podCode),
    overseasAgent: str(d.overseasAgentName),
    overseasAgentAddress: str(d.overseasAgentAddress),
    overseasAgentContact: str(d.overseasAgentContact),
    lines,
    totals: {
      lines: lines.length,
      // Fix 14 T3: a House BL with several boxes has one line per box and is still one HBL
      hbls: igmHblCount(lines.map(l => ({ hblNumber: l.hblNumber, mblNumber: l.mblNumber }))),
      containers: new Set(lines.map(l => l.containerNumber).filter(Boolean)).size,
      grossKg: lines.reduce((s, l) => s + l.grossWeightKg, 0),
      matchedPct: lines.length ? Math.round((matched / lines.length) * 100) : 0,
      iecFlagged: lines.filter(l => l.iec.flagged).length,
    },
    filing,
    lodgmentRef,
    // The date of the Line IGM number (only when a number was received); never presented as a filing date
    filedAt: filing.state === 'line-igm-received' ? str(d.filedAt) : '',
    showDraft: !ctx.firm.manifestFormatsApproved || filing.state === 'draft',
  };
}

/** Fix 9 C5: the IGM lines as CSV rows (header first). Blank stays blank; a DRAFT IGM says so in the first row. */
export function igmCsvRows(m: IgmPrintModel): string[][] {
  const head = ['IGM no.', 'Vessel', 'Voyage', 'ETA', 'Item no.', 'Sub-line no.', 'Line IGM no.', 'MBL no.', 'HBL no.', 'Shipper', 'Consignee', 'Consignee IEC',
    'Container no.', 'Seal no.', 'Size / type', 'No. of packages', 'Kind of packages', 'Gross weight (kg)', 'Cargo description', 'HS code',
    'Cargo movement', 'Nature of cargo', 'Item type', 'Port of final destination', 'CFS / ICD code', 'Marks and numbers'];
  const rows = m.lines.map(l => [m.igmNumber, m.vesselName, m.voyageNumber, m.eta, String(l.item), String(l.subLine), l.lineIgmNumber, l.mblNumber, l.hblNumber,
    l.shipperName, l.consigneeName, l.consigneeIec, l.containerNumber, l.sealNumber, l.sizeType, l.packagesNumber ? String(l.packagesNumber) : '', l.packageKind,
    l.grossWeightKg ? String(l.grossWeightKg) : '', l.cargoDescription, l.hsCode, l.cargoMovement, l.natureOfCargo, l.itemType, l.finalDestination, l.cfsCode, l.marks]);
  const note = m.showDraft ? [['DRAFT - check with your customs broker before filing. Cargo movement codes: check with your customs broker.']] : [['Cargo movement codes: check with your customs broker.']];
  return [...note, head, ...rows];
}

/** "19-DEC-2026" / "19/12/2026" -> "19-Dec-2026"; anything unparseable is returned as given. */
export function normaliseEta(raw: string): string {
  const d = parseManifestDate(raw);
  return d ? formatDocDate(d) : raw;
}

export { bucketSailings };
