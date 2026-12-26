import { cleanPackagesText, manifestPackages } from '../lib/packageKind';
import { manifestSlotOperator } from '../lib/cargoManifestRecord';
import { shippingBillOf } from '../lib/shippingBill';
import { getPortDisplayName } from './portUtils';
import { manifestPolDisplay } from '../lib/manifestPorts';
import { parseManifestDate, formatDocDate } from '../lib/manifestDocs';
import { HBL, HblContainerItem, MBL, Party, Sailing, Shipment } from '../types';
import { formatDateStandard } from './systemClock';
import { getEquipmentSpec } from './equipmentMaster';
import { teuOfEquipment } from './equipmentMaster';
import { validateISO6346 } from './validators';
import { XlsxCell, XlsxSheetSpec, buildXlsxBytes, buildZipBlob, ZipEntry } from './xlsxExporter';
import { enteredNetWeight } from '../lib/printFacts';
import { resolveUsesOfProduct } from '../lib/usesOfProduct';
import {
  checkVoyage,
  getNormalizedHblContainers,
  getVoyageActiveDgItems,
  resolveConsigneeBlock,
  resolveHblHsCodes,
  quoteForJob,
  resolveHblFreeDaysClause,
  resolveHblCustoms,
  VoyageReadinessState,
} from '../lib/voyageReadiness';

export interface TdrRow {
  srNo: number;
  blNumber: string;
  containerNo: string;
  sizeShorthand: string;
  dc: string;
  grossWeightKg: number;
  commClass: string;
  polName: string;
  podName: string;
  fpodName: string;
  shipperCustomerBlock: string;
  freeDaysText: string;
  teu: number;
}

export interface ValidationResult {
  isValid: boolean;
  errors: string[];
  /** B2: things to check that never block a download (a missing VGM, a missing "Uses of Product" ...). */
  warnings?: string[];
}

/** B3: the size / TEU of a box. A type that was not entered gives a blank size and 0 TEU, never a "40HC" guess. */
export function equipmentSpecOrBlank(type?: string): { tradeShorthand: string; teu: number } {
  if (!String(type || '').trim()) return { tradeShorthand: '', teu: 0 };
  const spec = getEquipmentSpec(type);
  // Fix 11 C5: the one TEU count (a size that cannot be read is 0, not the 40'HC default)
  const teu = teuOfEquipment(type);
  return { tradeShorthand: teu > 0 ? spec.tradeShorthand : String(type || '').trim(), teu };
}

export function getHblContainersNormalized(hbl: HBL): HblContainerItem[] {
  return getNormalizedHblContainers(hbl);
}

export function sanitizeShipperForAgent(shipperAddress: string): string {
  return String(shipperAddress || '')
    .split(/\r?\n/)
    .map(line =>
      line
        .replace(/,?\s*GSTIN\s*:?\s*[0-9A-Z]{15}/gi, '')
        .replace(/,?\s*IEC\s*:?\s*[0-9A-Z]{10}/gi, '')
        .replace(/,?\s*(?:Tel|Phone|Mob|Mobile)\s*:?\s*[^|\n]+/gi, '')
        .replace(/,?\s*Email\s*:?\s*\S+@\S+/gi, '')
        .replace(/\|\s*$/g, '')
        .trim()
    )
    .filter(line => line.length > 0 && !/^(GSTIN|IEC|TEL|PHONE|EMAIL)\s*:?$/i.test(line))
    .join('\n');
}

/**
 * Unified Pre-Export Validator for TDR, Cargo Manifest & Sailing Hub (Part D-3, CM2, TDR1, SH2)
 */
export function validateTdrExport(
  sailing: Sailing,
  hbls: HBL[],
  options?: {
    requireVgm?: boolean;
    requireCustomsClearance?: boolean;
    requireSeal?: boolean;
    requireCleanGoods?: boolean;
    state?: Partial<VoyageReadinessState>;
  }
): ValidationResult {
  const res = checkVoyage(
    sailing,
    {
      hbls,
      ...options?.state,
    },
    {
      requireVgm: options?.requireVgm,
      requireCustomsClearance: options?.requireCustomsClearance,
      requireSeal: options?.requireSeal,
      requireCleanGoods: options?.requireCleanGoods,
    }
  );
  return { isValid: res.isValid, errors: res.errors, warnings: res.warnings };
}

/**
 * Builds TDR rows sorted by B/L No then Container No (1 row per container, Part D-2, TDR2, DG3)
 */
export function buildTdrRows(
  sailing: Sailing,
  hbls: HBL[],
  options?: {
    sanitizeForAgent?: boolean;
    dgItems?: Array<{ hblNumber?: string; shipmentId?: string; imdgClass?: string; unNumber?: string; packingGroup?: string; containerNumber?: string; containerType?: string; grossWeightKg?: number; properShippingName?: string; vesselName?: string; voyageNo?: string }>;
    mbls?: MBL[];
    /** B4: the jobs and the quotes they were booked from, so the destination free days are read from the job / quote / HBL */
    shipments?: Shipment[];
    salesQuotations?: Array<{ bookingCreatedId?: string; freeDaysPod?: number }>;
    lclContainers?: Array<{ containerNumber: string; equipmentType?: string; portOfLoading?: string; portOfDischarge?: string; totalWeightKg?: number; vesselVoyage?: string }>;
  }
): { rows: TdrRow[]; totalTeu: number; totalGrossKg: number } {
  const rawRows: Omit<TdrRow, 'srNo'>[] = [];
  const sanitize = options?.sanitizeForAgent !== false;
  const seenCntrs = new Set<string>();
  const seenDgKeys = new Set<string>();

  for (const hbl of hbls) {
    const cntrs = getHblContainersNormalized(hbl);
    const matchingDg = (options?.dgItems || []).find(
      d => (d.hblNumber && d.hblNumber === hbl.hblNumber) || (d.shipmentId && d.shipmentId === hbl.shipmentId)
    );
    if (matchingDg) {
      seenDgKeys.add(`${matchingDg.hblNumber || ''}::${matchingDg.unNumber || ''}`);
    }
    const hblShipment = (options?.shipments || []).find(sh => sh.id === hbl.shipmentId);
    const isHaz = hbl.commodityClass === 'HAZARDOUS' || Boolean(matchingDg);
    const dcLabel = matchingDg
      ? `IMDG ${matchingDg.imdgClass || ''} / ${matchingDg.unNumber || ''}${matchingDg.packingGroup ? ` / PG ${matchingDg.packingGroup}` : ''}`.trim()
      : isHaz
      ? 'IMDG'
      : '-';

    for (const c of cntrs) {
      if (c.containerNumber) seenCntrs.add(c.containerNumber.toUpperCase());
      const spec = equipmentSpecOrBlank(c.containerType || c.isoSizeType);
      const addrClean = sanitize ? sanitizeShipperForAgent(hbl.shipperAddress) : hbl.shipperAddress;
      const shipperBlock = [hbl.shipperName, addrClean].filter(Boolean).join('\n').trim();
      const freeText = resolveHblFreeDaysClause(hbl, hblShipment, quoteForJob(hbl.shipmentId, options?.salesQuotations));
      rawRows.push({
        blNumber: hbl.hblNumber,
        containerNo: c.containerNumber,
        sizeShorthand: spec.tradeShorthand,
        dc: dcLabel,
        grossWeightKg: Number(c.grossWeightKg || hbl.grossWeightKg || 0),
        commClass: isHaz ? 'HAZARDOUS' : (hbl.commodityClass || 'GENERAL'),
        polName: hbl.portOfLoading.toUpperCase(),
        podName: hbl.portOfDischarge.toUpperCase(),
        fpodName: (hbl.fpodName || hbl.placeOfDelivery || hbl.portOfDischarge).toUpperCase(),
        shipperCustomerBlock: shipperBlock,
        freeDaysText: freeText,
        teu: spec.teu
      });
    }
  }

  // Include DG bookings linked to this voyage even when HBL/container row is standalone (DG3)
  const activeDg = getVoyageActiveDgItems(sailing, hbls, { dgShipments: options?.dgItems as any });
  for (const dg of activeDg) {
    const dgKey = `${dg.hblNumber || ''}::${dg.unNumber || ''}`;
    if (seenDgKeys.has(dgKey)) continue;
    const cntrNo = (dg.containerNumber || 'CONTAINER TBA').toUpperCase();
    if (dg.containerNumber) seenCntrs.add(cntrNo);
    const spec = equipmentSpecOrBlank(dg.containerType);
    rawRows.push({
      blNumber: dg.hblNumber || dg.shipmentId || dg.unNumber,
      containerNo: cntrNo,
      sizeShorthand: spec.tradeShorthand,
      dc: `IMDG ${dg.imdgClass} / ${dg.unNumber}${dg.packingGroup ? ` / PG ${dg.packingGroup}` : ''}`,
      grossWeightKg: Number(dg.grossWeightKg || 0),
      commClass: 'HAZARDOUS',
      polName: (sailing.polName || sailing.polCode || '').toUpperCase(),
      podName: (sailing.podName || sailing.podCode || '').toUpperCase(),
      fpodName: (sailing.podName || sailing.podCode || '').toUpperCase(),
      shipperCustomerBlock: `${dg.unNumber} · ${dg.properShippingName}`,
      freeDaysText: 'DG BOOKING',
      teu: spec.teu,
    });
  }

  // Include unrepresented MBL containers on this voyage (DG3 / voyage completeness)
  const sVsl = sailing.vesselName.toUpperCase();
  const sVoy = sailing.voyageNo.toUpperCase();
  for (const mbl of options?.mbls || []) {
    const vv = (mbl.vesselVoyage || '').toUpperCase();
    if (!vv.includes(sVsl) || !vv.includes(sVoy)) continue;
    for (const rawC of mbl.containerNumbers || []) {
      const cNo = rawC.trim().toUpperCase();
      if (!cNo || seenCntrs.has(cNo)) continue;
      seenCntrs.add(cNo);
      rawRows.push({
        blNumber: mbl.mblNumber,
        containerNo: cNo,
        sizeShorthand: '',
        dc: '-',
        grossWeightKg: 0,
        commClass: 'GENERAL',
        polName: mbl.pol.toUpperCase(),
        podName: mbl.pod.toUpperCase(),
        fpodName: mbl.pod.toUpperCase(),
        shipperCustomerBlock: mbl.shipperName || mbl.carrierName,
        freeDaysText: 'MBL SLOT',
        teu: 0,
      });
    }
  }

  // Sort by B/L No then Container No (Part D-3)
  rawRows.sort((a, b) => a.blNumber.localeCompare(b.blNumber) || a.containerNo.localeCompare(b.containerNo));

  const rows: TdrRow[] = rawRows.map((r, idx) => ({ srNo: idx + 1, ...r }));
  const totalTeu = rows.reduce((s, r) => s + r.teu, 0);
  const totalGrossKg = rows.reduce((s, r) => s + r.grossWeightKg, 0);

  return { rows, totalTeu, totalGrossKg };
}

/**
 * Produces Official TDR ONBOARD LIST XlsxSheetSpec (Part D-1 & D-2)
 */
export function buildTdrXlsxSpec(
  sailing: Sailing,
  hbls: HBL[],
  firmLegalName: string,
  options?: {
    sanitizeForAgent?: boolean;
    dgItems?: Array<{ hblNumber?: string; shipmentId?: string; imdgClass?: string; unNumber?: string; packingGroup?: string; containerNumber?: string; containerType?: string; grossWeightKg?: number; properShippingName?: string; vesselName?: string; voyageNo?: string }>;
    mbls?: MBL[];
    shipments?: Shipment[];
    salesQuotations?: Array<{ bookingCreatedId?: string; freeDaysPod?: number }>;
  }
): XlsxSheetSpec {
  const { rows, totalTeu, totalGrossKg } = buildTdrRows(sailing, hbls, options);
  const cells: XlsxCell[] = [
    { row: 1, col: 1, value: 'AGENT:', style: 'bold' },
    { row: 1, col: 3, value: firmLegalName.toUpperCase(), style: 'bold' },
    { row: 2, col: 1, value: 'VSL/VOY :', style: 'bold' },
    { row: 2, col: 3, value: `${sailing.vesselName.toUpperCase()} -${sailing.voyageNo.toUpperCase()}`, style: 'bold' },
    { row: 3, col: 1, value: sailing.atd ? 'SAILED' : 'ETD', style: 'bold' },
    { row: 3, col: 3, value: formatDateStandard(sailing.atd || sailing.etd), style: 'bold' },
    { row: 4, col: 1, value: 'ROUTE', style: 'bold' },
    { row: 4, col: 3, value: [sailing.polName || sailing.polCode, sailing.podName || sailing.podCode].filter(Boolean).join(' → ').toUpperCase(), style: 'bold' },
  ];

  const headers = [
    'SR NO',
    'B/L No',
    'CNTR NBR',
    'SIZE',
    'DC',
    'GR.WT',
    'COMM-GEN/HAZ',
    'POL',
    'POD',
    'FPOD',
    'SHIPPER/ CUSTOMER',
    'FREE DAYS'
  ];
  headers.forEach((h, i) => cells.push({ row: 5, col: i + 1, value: h, style: 'header' }));

  rows.forEach((r, idx) => {
    const rowIdx = 6 + idx;
    cells.push(
      { row: rowIdx, col: 1, value: r.srNo, isNumber: true, style: 'default' },
      { row: rowIdx, col: 2, value: r.blNumber, style: 'default' },
      { row: rowIdx, col: 3, value: r.containerNo, style: 'default' },
      { row: rowIdx, col: 4, value: r.sizeShorthand, style: 'default' },
      { row: rowIdx, col: 5, value: r.dc, style: 'default' },
      { row: rowIdx, col: 6, value: r.grossWeightKg > 0 ? r.grossWeightKg : '', isNumber: r.grossWeightKg > 0, style: 'default' },
      { row: rowIdx, col: 7, value: r.commClass, style: 'default' },
      { row: rowIdx, col: 8, value: r.polName, style: 'default' },
      { row: rowIdx, col: 9, value: r.podName, style: 'default' },
      { row: rowIdx, col: 10, value: r.fpodName, style: 'default' },
      { row: rowIdx, col: 11, value: r.shipperCustomerBlock, style: 'wrap' },
      { row: rowIdx, col: 12, value: r.freeDaysText, style: 'default' }
    );
  });

  // Footer totals row (Part D-3)
  const totalRow = 6 + rows.length;
  cells.push(
    { row: totalRow, col: 1, value: 'TOTAL', style: 'total' },
    { row: totalRow, col: 2, value: `${rows.length} CONTAINERS`, style: 'total' },
    { row: totalRow, col: 3, value: `${totalTeu} TEU`, style: 'total' },
    { row: totalRow, col: 4, value: '', style: 'total' },
    { row: totalRow, col: 5, value: '', style: 'total' },
    { row: totalRow, col: 6, value: Number(totalGrossKg.toFixed(3)), isNumber: true, style: 'total' }
  );
  for (let col = 7; col <= 12; col++) cells.push({ row: totalRow, col, value: '', style: 'total' });

  return {
    sheetName: 'ONBOARD LIST',
    cells,
    merges: ['C1:L1', 'C2:L2', 'C3:L3', 'C4:L4'],
    colWidths: {
      1: 8,
      2: 20,
      3: 15,
      4: 8,
      5: 8,
      6: 12,
      7: 15,
      8: 18,
      9: 20,
      10: 20,
      11: 42,
      12: 34
    }
  };
}

/**
 * Assembles Standard Cargo Description Block (Part F-3) in 9-section order, skipping blanks
 */
export function assembleCargoDescriptionBlock(
  hbl: HBL,
  cntr: HblContainerItem,
  customOverride?: string,
  shipment?: Shipment,
  chaJobs: any[] = []
): string {
  if (customOverride && customOverride.trim()) return customOverride.trim();

  const lines: string[] = [];
  const pkgQty = cntr.packageCount ?? hbl.packageCountAndType?.split(' ')[0] ?? '';
  const pkgType = cleanPackagesText(cntr.packageDescription || hbl.packageCountAndType?.replace(/^\d+\s*/, '') || 'PACKAGES');
  if (pkgQty) {
    lines.push(`TOTAL : ${pkgQty} ${pkgType}`);
  }

  const grossKg = Number(cntr.grossWeightKg || hbl.grossWeightKg || 0);
  // Net weight is only what the HBL / container records say: it is never worked out from gross
  // (B3: a figure that is exactly 98% or 92% of the gross was worked out by an older form, so it is treated as not entered)
  const netKg = enteredNetWeight(grossKg, cntr.netWeightKg || hbl.netWeightKg || 0);
  const goods = String(hbl.cargoDescription || '').split('\n')[0].trim();
  if (netKg > 0) lines.push(`${(netKg / 1000).toFixed(3)} MT OF ${goods}`);
  else if (goods) lines.push(goods);

  const firstBatch = hbl.batches?.[0];
  if (firstBatch?.packingSpec) {
    lines.push(`PACKING: ${firstBatch.packingSpec}`);
  }
  if (firstBatch?.batchNo || firstBatch?.mfgDate || firstBatch?.expiryDate) {
    const parts: string[] = [];
    if (firstBatch.batchNo) parts.push(`BATCH NO.: ${firstBatch.batchNo}`);
    if (firstBatch.mfgDate) parts.push(`PACKING DATE: ${firstBatch.mfgDate}`);
    if (firstBatch.expiryDate) parts.push(`EXPIRY DATE: ${firstBatch.expiryDate}`);
    lines.push(parts.join('  '));
  }

  // B4: the HS codes come from the HBL, its cargo lines / containers, then the job (the same reading the checks use)
  const hsJoined = resolveHblHsCodes(hbl, shipment).join(', ');
  if (hsJoined) {
    lines.push(`HS CODE: ${hsJoined}`);
  }

  if (hbl.commercialInvoices && hbl.commercialInvoices.length > 0) {
    for (const inv of hbl.commercialInvoices) {
      if (inv.invoiceNo) {
        const poSeg = inv.poNo ? `   PO: ${inv.poNo}${inv.poDate ? ` DATE: ${inv.poDate}` : ''}` : '';
        lines.push(`INVOICE NO: ${inv.invoiceNo} DATED ${inv.invoiceDate || ''}${poSeg}`);
      }
    }
  }

  // Fix 9 C6: the Shipping Bill from the one shared reader (CHA record, then the job, then the B/L); other SBs typed on the B/L follow
  const sbFacts = shippingBillOf(shipment, chaJobs, hbl);
  const sbSeen = new Set<string>();
  const sbList = [
    ...(sbFacts.sbNo ? [{ sbNo: sbFacts.sbNo, sbDate: sbFacts.sbDate }] : []),
    ...(hbl.shippingBills || []).filter(sb => sb.sbNo),
  ];
  for (const sb of sbList) {
    const k = String(sb.sbNo).trim().toUpperCase();
    if (sbSeen.has(k)) continue;
    sbSeen.add(k);
    lines.push(`SHIPPING BILL NO : ${sb.sbNo} DATE : ${sb.sbDate ? manifestLeoText(sb.sbDate) || sb.sbDate : ''}`);
  }

  lines.push(`${netKg > 0 ? `NET WT: ${netKg} KGS    ` : ''}GROSS WT: ${grossKg} KGS`);

  const iecMatch = (hbl.shipperAddress || '').match(/IEC\s*:?\s*([A-Z0-9]{10})/i);
  if (iecMatch) {
    lines.push(`IEC: ${iecMatch[1].toUpperCase()}`);
  }

  return lines.join('\n');
}

/**
 * The nine sections of the cargo description block, and which of them this container's block really has.
 * The block text skips a section that has no data; this tells the screen which sections are missing.
 */
export const CARGO_BLOCK_SECTIONS = [
  'Total packages', 'Net weight of goods', 'Packing', 'Batch / dates', 'HS code', 'Invoice', 'Shipping bill', 'Net & gross weight', 'IEC',
] as const;

export function cargoBlockSectionStatus(hbl: HBL, cntr: HblContainerItem, shipment?: Shipment, chaJobs: any[] = []): { present: string[]; missing: string[] } {
  const net = enteredNetWeight(cntr.grossWeightKg || hbl.grossWeightKg || 0, cntr.netWeightKg || hbl.netWeightKg || 0);
  const first = hbl.batches?.[0];
  const has: boolean[] = [
    Boolean(cntr.packageCount ?? String(hbl.packageCountAndType || '').split(' ')[0]),
    net > 0,
    Boolean(first?.packingSpec),
    Boolean(first?.batchNo || first?.mfgDate || first?.expiryDate),
    resolveHblHsCodes(hbl, shipment).length > 0,
    Boolean(hbl.commercialInvoices?.some(i => i.invoiceNo)),
    shippingBillOf(shipment, chaJobs, hbl).hasSb,
    net > 0 && Number(cntr.grossWeightKg || hbl.grossWeightKg || 0) > 0,
    Boolean((hbl.shipperAddress || '').match(/IEC\s*:?\s*([A-Z0-9]{10})/i)),
  ];
  return {
    present: CARGO_BLOCK_SECTIONS.filter((_, i) => has[i]) as unknown as string[],
    missing: CARGO_BLOCK_SECTIONS.filter((_, i) => !has[i]) as unknown as string[],
  };
}

export interface CargoManifestRow {
  blNumber: string;
  vslVoy: string;
  polLocode: string;
  podName: string;
  fpodName: string;
  containerNo: string;
  containerSize: string;
  sealNumber: string;
  packageCountAndType: string;
  /** Fix 9 D9: a count is known but no package kind was entered */
  packageKindMissing?: boolean;
  grossWeightKg: number;
  hsCode: string;
  cargoDescriptionBlock: string;
  usesOfProduct: string;
  usedInIndustry: string;
  shipperBlock: string;
  consigneeBlock: string;
  notifyBlock: string;
  /** Hazardous cargo details, read from the DG booking (blank for general cargo) */
  unNumber: string;
  imdgClass: string;
  packingGroup: string;
  /** R8: proper shipping name of the dangerous goods (blank for general cargo) */
  properShippingName: string;
  /** E5: Shipping Bill number and LEO date, from the B/L, the job or the customs record (blank when not entered) */
  sbNumber: string;
  leoDate: string;
}

/** DD-MMM-YYYY for a real LEO date; blank when only a stage word ("LEO", "Loaded") is known */
export function manifestLeoText(v?: string): string {
  const d = parseManifestDate(String(v || ''));
  return d ? formatDocDate(d) : '';
}

export function buildCargoManifestRows(
  sailing: Sailing,
  hbls: HBL[],
  overrides: Record<string, string> = {},
  dgItems: Array<{ hblNumber?: string; shipmentId?: string; imdgClass?: string; unNumber?: string; packingGroup?: string; containerNumber?: string; containerType?: string; grossWeightKg?: number; properShippingName?: string; vesselName?: string; voyageNo?: string }> = [],
  parties: Party[] = [],
  extra: { shipments?: Shipment[]; mbls?: MBL[]; chaJobs?: any[] } = {}
): CargoManifestRow[] {
  const rows: CargoManifestRow[] = [];
  const seenContainers = new Set<string>();
  const sorted = [...hbls].sort((a, b) => a.hblNumber.localeCompare(b.hblNumber));
  const coveredDg = new Set<string>();

  for (const hbl of sorted) {
    const cntrs = [...getHblContainersNormalized(hbl)].sort((a, b) => a.containerNumber.localeCompare(b.containerNumber));
    // Every DG booking of this HBL (not only the first one)
    const dgMatches = dgItems.filter(
      d => (d.hblNumber && d.hblNumber === hbl.hblNumber) || (d.shipmentId && d.shipmentId === hbl.shipmentId)
    );
    for (const d of dgMatches) coveredDg.add(`${d.hblNumber || ''}::${d.unNumber || ''}`);
    const hblJob = (extra.shipments || []).find(sh => sh.id === hbl.shipmentId);
    const hsText = resolveHblHsCodes(hbl, hblJob).join(', ');
    const customs = resolveHblCustoms(hbl, hblJob, extra.chaJobs || []);
    const dgTag = dgMatches
      .map(d => `\n[HAZMAT: IMDG Class ${d.imdgClass || ''} · ${d.unNumber || ''}${d.packingGroup ? ` · PG ${d.packingGroup}` : ''}${d.properShippingName ? ` · ${d.properShippingName}` : ''}]`)
      .join('');

    for (const c of cntrs) {
      const overrideKey = `${hbl.hblNumber}::${c.containerNumber}`;
      const spec = equipmentSpecOrBlank(c.containerType || c.isoSizeType);
      const baseDesc = assembleCargoDescriptionBlock(hbl, c, overrides[overrideKey], hblJob, extra.chaJobs || []);
      if (c.containerNumber) seenContainers.add(c.containerNumber.toUpperCase());
      rows.push({
        blNumber: hbl.hblNumber,
        vslVoy: `${sailing.vesselName.toUpperCase()} -${sailing.voyageNo.toUpperCase()}`,
        // E5: POL and POD print the same way: name and code
        polLocode: manifestPolDisplay(getPortDisplayName(hbl.portOfLoading || sailing.polName, hbl.polCode || sailing.polCode), getPortDisplayName(hbl.portOfDischarge, hbl.podCode || sailing.podCode)),
        podName: getPortDisplayName(hbl.portOfDischarge, hbl.podCode || sailing.podCode).toUpperCase(),
        fpodName: (hbl.fpodName || hbl.placeOfDelivery || hbl.portOfDischarge).toUpperCase(),
        containerNo: c.containerNumber,
        containerSize: spec.tradeShorthand,
        sealNumber: c.sealNumber || '',
        // Fix 9 D9: the package kind is printed; with none entered it reads "<n> Packages" and the row warns
        packageCountAndType: manifestPackages(c.packageCount, c.packageDescription, hbl.packageCountAndType, hblJob?.packageType).text,
        packageKindMissing: manifestPackages(c.packageCount, c.packageDescription, hbl.packageCountAndType, hblJob?.packageType).kindMissing,
        grossWeightKg: Number(c.grossWeightKg || hbl.grossWeightKg || 0),
        hsCode: hsText,
        cargoDescriptionBlock: baseDesc + (overrides[overrideKey] ? '' : dgTag),
        sbNumber: customs.sbNo,
        leoDate: customs.leoDate,
        usesOfProduct: String(hbl.usesOfProduct || (c as any).usesOfProduct || hblJob?.usesOfProduct || '').trim(),
        usedInIndustry: [hbl.usedInIndustry, hblJob?.usedInIndustry].map(v => String(v || '').trim()).find(v => v && v !== '-') || '',
        shipperBlock: [hbl.shipperName, sanitizeShipperForAgent(hbl.shipperAddress)].filter(Boolean).join('\n').trim(),
        consigneeBlock: resolveConsigneeBlock(hbl, parties),
        notifyBlock: hbl.notifyPartyText.trim(),
        unNumber: dgMatches.map(d => d.unNumber || '').filter(Boolean).join(', '),
        imdgClass: dgMatches.map(d => d.imdgClass || '').filter(Boolean).join(', '),
        packingGroup: dgMatches.map(d => d.packingGroup || '').filter(Boolean).join(', '),
        properShippingName: dgMatches.map(d => d.properShippingName || '').filter(Boolean).join(', '),
      });
    }
  }

  // Emit standalone DG booking lines for this voyage (DG3: ensure UN3077/UN1263/UN1230 never omitted)
  const voyageDgs = getVoyageActiveDgItems(sailing, hbls, { dgShipments: dgItems as any, shipments: extra.shipments });
  for (const dg of voyageDgs) {
    const k = `${dg.hblNumber || ''}::${dg.unNumber || ''}`;
    if (coveredDg.has(k)) continue;
    if (dg.containerNumber) seenContainers.add(dg.containerNumber.toUpperCase());
    const spec = equipmentSpecOrBlank(dg.containerType);
    rows.push({
      blNumber: dg.hblNumber || dg.shipmentId || dg.unNumber,
      vslVoy: `${sailing.vesselName.toUpperCase()} -${sailing.voyageNo.toUpperCase()}`,
      polLocode: manifestPolDisplay(getPortDisplayName(sailing.polName, sailing.polCode), getPortDisplayName(sailing.podName, sailing.podCode)),
      podName: getPortDisplayName(sailing.podName, sailing.podCode).toUpperCase(),
      fpodName: getPortDisplayName(sailing.podName, sailing.podCode).toUpperCase(),
      containerNo: (dg.containerNumber || '').toUpperCase(),
      containerSize: spec.tradeShorthand,
      sealNumber: '',
      packageCountAndType: dg.packageType || '',
      packageKindMissing: false,
      grossWeightKg: Number(dg.grossWeightKg || 0),
      hsCode: '',
      cargoDescriptionBlock: `[HAZMAT: IMDG Class ${dg.imdgClass} · ${dg.unNumber}${dg.packingGroup ? ` · PG ${dg.packingGroup}` : ''}]\n${dg.properShippingName}`,
      sbNumber: '',
      leoDate: '',
      usesOfProduct: '',
      usedInIndustry: '',
      shipperBlock: '',
      consigneeBlock: '',
      notifyBlock: '',
      unNumber: dg.unNumber || '',
      imdgClass: dg.imdgClass || '',
      packingGroup: dg.packingGroup || '',
      properShippingName: dg.properShippingName || '',
    });
  }

  // Containers booked on this voyage's MBL that no HBL line carries yet — list them so none is left out
  const sVsl = sailing.vesselName.toUpperCase();
  const sVoy = sailing.voyageNo.toUpperCase();
  for (const mbl of extra.mbls || []) {
    const vv = (mbl.vesselVoyage || '').toUpperCase();
    if (!vv.includes(sVsl) || !vv.includes(sVoy)) continue;
    for (const raw of mbl.containerNumbers || []) {
      const cNo = raw.trim().toUpperCase();
      if (!cNo || seenContainers.has(cNo)) continue;
      seenContainers.add(cNo);
      rows.push({
        blNumber: mbl.mblNumber,
        vslVoy: `${sVsl} -${sVoy}`,
        polLocode: manifestPolDisplay(getPortDisplayName(sailing.polName, sailing.polCode), getPortDisplayName(mbl.pod || sailing.podName, sailing.podCode)),
        podName: getPortDisplayName(mbl.pod || sailing.podName, sailing.podCode).toUpperCase(),
        fpodName: (mbl.pod || sailing.podName || '').toUpperCase(),
        containerNo: cNo,
        containerSize: '',
        sealNumber: '',
        packageCountAndType: '',
        packageKindMissing: false,
        grossWeightKg: 0,
        hsCode: '',
        cargoDescriptionBlock: 'ON MBL - NO HBL LINE YET',
        sbNumber: '',
        leoDate: '',
        usesOfProduct: '',
        usedInIndustry: '',
        shipperBlock: mbl.shipperName || mbl.carrierName || '',
        consigneeBlock: '',
        notifyBlock: '',
        unNumber: '',
        imdgClass: '',
        packingGroup: '',
        properShippingName: '',
      });
    }
  }

  return rows;
}

/** Fix 9 D12: HBLs that go into the EGM CSV of the sailing pack with no port of loading (no INMUN is filled in). */
export function sailingPackPolWarnings(sailing: Pick<Sailing, 'polCode'>, hbls: Array<Pick<HBL, 'hblNumber' | 'polCode'>>): string[] {
  if (String(sailing.polCode || '').trim()) return [];
  const missing = hbls.filter(h => !String(h.polCode || '').trim()).map(h => h.hblNumber);
  return missing.length > 0 ? [`POL not set for ${missing.join(', ')} (left blank in the EGM file)`] : [];
}

export function validateCargoManifestExport(
  sailing: Sailing,
  hbls: HBL[],
  options?: {
    requireVgm?: boolean;
    requireCustomsClearance?: boolean;
    overrides?: Record<string, string>;
    state?: Partial<VoyageReadinessState>;
  }
): ValidationResult {
  const base = checkVoyage(
    sailing,
    {
      hbls,
      ...options?.state,
    },
    {
      requireVgm: options?.requireVgm,
      requireCustomsClearance: options?.requireCustomsClearance,
      requireSeal: true,
      requireCleanGoods: true,
      overrides: options?.overrides,
    }
  );
  const errors = [...base.errors];
  // B1 / B2: a missing "Uses of Product" and a missing VGM are warnings; the download stays enabled
  const warnings = [...base.warnings];
  const rows = buildCargoManifestRows(sailing, hbls, options?.overrides, options?.state?.dgShipments, options?.state?.parties, { shipments: options?.state?.shipments, mbls: options?.state?.mbls, chaJobs: (options?.state as any)?.chaJobs });
  for (const r of rows) {
    if (!r.usesOfProduct && r.blNumber && hbls.some(h => h.hblNumber === r.blNumber)) {
      warnings.push(`B/L ${r.blNumber} / ${r.containerNo}: Missing Uses of Product.`);
    }
    if (r.packageKindMissing) warnings.push(`B/L ${r.blNumber} / ${r.containerNo}: Package kind not set (printed as "Packages").`);
  }
  return { isValid: errors.length === 0, errors, warnings };
}

/**
 * Produces Standard CARGO MANIFEST XlsxSheetSpec (Part F-1 & F-2, CM1 complete columns)
 */
export function buildCargoManifestXlsxSpec(
  sailing: Sailing,
  hbls: HBL[],
  overrides: Record<string, string> = {},
  dgItems: Array<{ hblNumber?: string; shipmentId?: string; imdgClass?: string; unNumber?: string }> = [],
  parties: Party[] = [],
  extra: { shipments?: Shipment[]; mbls?: MBL[]; chaJobs?: any[] } = {}
): XlsxSheetSpec {
  const rows = buildCargoManifestRows(sailing, hbls, overrides, dgItems as any, parties, extra);
  const cells: XlsxCell[] = [
    { row: 2, col: 6, value: 'CARGO MANIFEST', style: 'title' },
    { row: 4, col: 2, value: 'Vessel / Voyage', style: 'bold' },
    { row: 4, col: 3, value: `${sailing.vesselName.toUpperCase()} - ${sailing.voyageNo.toUpperCase()}`, style: 'bold' },
    { row: 4, col: 5, value: 'Port of Loading', style: 'bold' },
    { row: 4, col: 6, value: (sailing.polName || sailing.polCode || '').toUpperCase(), style: 'bold' },
    { row: 4, col: 8, value: sailing.atd ? 'Sailed' : 'ETD', style: 'bold' },
    { row: 4, col: 9, value: formatDateStandard(sailing.atd || sailing.etd), style: 'bold' },
    { row: 5, col: 2, value: 'Slot Operator', style: 'bold' },
    { row: 5, col: 3, value: manifestSlotOperator(sailing).toUpperCase(), style: 'bold' }
  ];

  const headers = [
    'VSL/VOY',
    'B/L No',
    'POL',
    'POD',
    'FPOD',
    'Container No',
    'Size',
    'Seal No',
    'Packages',
    'Gross Wt (KG)',
    'HS Code',
    'Cargo Description',
    'Uses Of Product',
    'Used in which industry',
    'Shipper Name & Address',
    'Consignee Name & Address',
    'Notify Party Name & Address',
    'UN Number',
    'IMDG Class',
    'Packing Group',
    'Proper Shipping Name',
    'Shipping Bill No',
    'LEO Date'
  ];
  headers.forEach((h, i) => cells.push({ row: 6, col: 2 + i, value: h, style: 'header' }));

  rows.forEach((r, idx) => {
    const rowIdx = 7 + idx;
    cells.push(
      { row: rowIdx, col: 2, value: r.vslVoy, style: 'default' },
      { row: rowIdx, col: 3, value: r.blNumber, style: 'default' },
      { row: rowIdx, col: 4, value: r.polLocode, style: 'default' },
      { row: rowIdx, col: 5, value: r.podName, style: 'default' },
      { row: rowIdx, col: 6, value: r.fpodName, style: 'default' },
      { row: rowIdx, col: 7, value: r.containerNo, style: 'default' },
      { row: rowIdx, col: 8, value: r.containerSize, style: 'default' },
      { row: rowIdx, col: 9, value: r.sealNumber, style: 'default' },
      { row: rowIdx, col: 10, value: r.packageCountAndType, style: 'default' },
      { row: rowIdx, col: 11, value: r.grossWeightKg > 0 ? r.grossWeightKg : '', isNumber: r.grossWeightKg > 0, style: 'default' },
      { row: rowIdx, col: 12, value: r.hsCode, style: 'default' },
      { row: rowIdx, col: 13, value: r.cargoDescriptionBlock, style: 'wrap' },
      { row: rowIdx, col: 14, value: r.usesOfProduct, style: 'default' },
      { row: rowIdx, col: 15, value: r.usedInIndustry, style: 'default' },
      { row: rowIdx, col: 16, value: r.shipperBlock, style: 'wrap' },
      { row: rowIdx, col: 17, value: r.consigneeBlock, style: 'wrap' },
      { row: rowIdx, col: 18, value: r.notifyBlock, style: 'wrap' },
      { row: rowIdx, col: 19, value: r.unNumber, style: 'default' },
      { row: rowIdx, col: 20, value: r.imdgClass, style: 'default' },
      { row: rowIdx, col: 21, value: r.packingGroup, style: 'default' },
      { row: rowIdx, col: 22, value: r.properShippingName, style: 'default' },
      { row: rowIdx, col: 23, value: r.sbNumber, style: 'default' },
      { row: rowIdx, col: 24, value: manifestLeoText(r.leoDate), style: 'default' }
    );
  });

  // Totals row: containers and gross weight
  const totalRowIdx = 7 + rows.length;
  const boxes = new Set(rows.map(r => r.containerNo).filter(Boolean)).size;
  cells.push(
    { row: totalRowIdx, col: 2, value: 'TOTAL', style: 'total' },
    { row: totalRowIdx, col: 3, value: `${boxes} CONTAINER${boxes === 1 ? '' : 'S'}`, style: 'total' },
    { row: totalRowIdx, col: 11, value: Number(rows.reduce((t, r) => t + (Number(r.grossWeightKg) || 0), 0).toFixed(3)), isNumber: true, style: 'total' }
  );

  return {
    sheetName: 'CARGO MANIFEST',
    cells,
    merges: ['F2:M3'],
    colWidths: {
      2: 20,
      3: 20,
      4: 10,
      5: 18,
      6: 20,
      7: 16,
      8: 8,
      9: 12,
      10: 18,
      11: 14,
      12: 14,
      13: 48,
      14: 18,
      15: 20,
      16: 38,
      17: 38,
      18: 38,
      19: 12,
      20: 12,
      21: 12,
      22: 32,
      23: 16,
      24: 14
    }
  };
}

/**
 * Part C: One-Click "Generate Sailing Pack" ZIP generator (TDR + Cargo Manifest + EGM ICEGATE + HBL Summary Pack)
 */
export function buildSailingPackZip(
  sailing: Sailing,
  hbls: HBL[],
  firmLegalName: string,
  options?: {
    dgItems?: Array<{ hblNumber?: string; shipmentId?: string; imdgClass?: string; unNumber?: string }>;
    parties?: Party[];
    shipments?: Shipment[];
    mbls?: MBL[];
    salesQuotations?: Array<{ bookingCreatedId?: string; freeDaysPod?: number }>;
    chaJobs?: any[];
  }
): Blob {
  const safeName = `${sailing.vesselName}_${sailing.voyageNo}`.replace(/[^A-Z0-9_-]/gi, '_');
  const tdrBytes = buildXlsxBytes(buildTdrXlsxSpec(sailing, hbls, firmLegalName, { sanitizeForAgent: true, dgItems: options?.dgItems, shipments: options?.shipments, salesQuotations: options?.salesQuotations }));
  const manifestBytes = buildXlsxBytes(buildCargoManifestXlsxSpec(sailing, hbls, {}, options?.dgItems, options?.parties, { shipments: options?.shipments, mbls: options?.mbls, chaJobs: options?.chaJobs }));

  const egmCsv = [
    'HBL_NO,MBL_NO,POL,POD,FPOD,SB_NO,SB_DATE,LEO_DATE,GROSS_KG,CONTAINERS',
    ...hbls.map(h => {
      // Fix 9 C6: the same Shipping Bill reader as the manifest and the EGM
      const sbF = shippingBillOf((options?.shipments || []).find(s => s.id === h.shipmentId), options?.chaJobs || [], h);
      const sb = { sbNo: sbF.sbNo, sbDate: sbF.sbDate, leoDate: manifestLeoText(sbF.leoDate) };
      const cntrs = getHblContainersNormalized(h).map(c => c.containerNumber).join(';');
      // Fix 9 D12: the HBL's POL, else the sailing's; blank (and listed in the pre-alert warnings) when neither has one
      return `"${h.hblNumber}","${h.mblNumber}","${h.polCode || sailing.polCode || ''}","${h.podCode || ''}","${h.fpodCode || ''}","${sb?.sbNo || ''}","${sb?.sbDate || ''}","${sb?.leoDate || ''}",${h.grossWeightKg},"${cntrs}"`;
    })
  ].join('\n');

  const preAlertTxt = [
    `PRE-ALERT SAILING PACK — ${firmLegalName.toUpperCase()}`,
    `Vessel / Voyage : ${sailing.vesselName} - ${sailing.voyageNo}`,
    `Slot Operator   : ${sailing.slotOperatorName}`,
    `POL -> POD      : ${sailing.polName} (${sailing.polCode}) -> ${sailing.podName} (${sailing.podCode})`,
    `ETD / ATD / ETA : ${sailing.etd} / ${sailing.atd || sailing.etd} / ${sailing.eta}`,
    `HBLs Included   : ${hbls.length}`,
    ...sailingPackPolWarnings(sailing, hbls).map(w => `WARNING         : ${w}`),
    '',
    ...hbls.map((h, i) => `${i + 1}. ${h.hblNumber} | ${h.shipperName} | ${h.containers?.length || 1} Box | ${h.grossWeightKg} KG | ${resolveHblFreeDaysClause(h) || 'FREE DAYS PENDING'}`)
  ].join('\n');

  const enc = new TextEncoder();
  const entries: ZipEntry[] = [
    { name: `TDR_${safeName}.xlsx`, data: tdrBytes },
    { name: `CARGO_MANIFEST_${safeName}.xlsx`, data: manifestBytes },
    { name: `EGM_FILING_${safeName}.csv`, data: enc.encode(egmCsv) },
    { name: `PRE_ALERT_SUMMARY_${safeName}.txt`, data: enc.encode(preAlertTxt) }
  ];

  return buildZipBlob(entries, 'application/zip');
}
