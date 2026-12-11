import { HBL, HblContainerItem, Sailing } from '../types';
import { getEquipmentSpec } from './equipmentMaster';
import { validateISO6346 } from './validators';
import { XlsxCell, XlsxSheetSpec, buildXlsxBytes, buildZipBlob, ZipEntry } from './xlsxExporter';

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
}

export function getHblContainersNormalized(hbl: HBL): HblContainerItem[] {
  if (hbl.containers && hbl.containers.length > 0) {
    return hbl.containers;
  }
  // Parse fallback single container if array absent
  const firstMatch = (hbl.containerAndSeals || '').match(/\b([A-Z]{4}[0-9]{7})\b/);
  const cntrNo = firstMatch ? firstMatch[1] : '';
  return cntrNo
    ? [
        {
          containerNumber: cntrNo,
          containerType: "40'HC",
          sealNumber: 'SEAL',
          grossWeightKg: hbl.grossWeightKg || 0,
          netWeightKg: hbl.netWeightKg || 0
        }
      ]
    : [];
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
  options?: { requireVgm?: boolean; requireCustomsClearance?: boolean }
): ValidationResult {
  const errors: string[] = [];
  if (hbls.length === 0) {
    errors.push(`Sailing ${sailing.vesselName} - ${sailing.voyageNo} has 0 linked HBLs.`);
  }

  for (const hbl of hbls) {
    const cntrs = getHblContainersNormalized(hbl);
    if (cntrs.length === 0) {
      errors.push(`B/L ${hbl.hblNumber}: No containers attached (TDR requires >= 1 container).`);
    }
    if (!hbl.fpodName && !hbl.placeOfDelivery) {
      errors.push(`B/L ${hbl.hblNumber}: Missing Final Port of Delivery (FPOD).`);
    }
    const hasFreeDays = Boolean(hbl.freeDaysText && hbl.freeDaysText.trim()) || (hbl.freeDaysQty !== undefined && hbl.freeDaysQty !== null);
    if (!hasFreeDays) {
      errors.push(`B/L ${hbl.hblNumber}: Missing destination free days clause.`);
    }
    if (!hbl.hsCodes || hbl.hsCodes.length === 0) {
      errors.push(`B/L ${hbl.hblNumber}: Missing HS Code.`);
    }
    if (!hbl.cargoDescription || !hbl.cargoDescription.trim()) {
      errors.push(`B/L ${hbl.hblNumber}: Missing Cargo Description.`);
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

    if (options?.requireCustomsClearance) {
      const sb = hbl.shippingBills?.[0];
      if (!sb?.sbNo || !sb.sbNo.trim()) {
        errors.push(`B/L ${hbl.hblNumber}: Missing Export Shipping Bill number.`);
      }
      if (!sb?.leoDate || !sb.leoDate.trim()) {
        errors.push(`B/L ${hbl.hblNumber}: Let Export Order (LEO) date missing.`);
      }
    }

    for (const c of cntrs) {
      const iso = validateISO6346(c.containerNumber);
      if (!iso.isValid) {
        errors.push(`B/L ${hbl.hblNumber} / ${c.containerNumber || 'EMPTY'}: ${iso.message}`);
      }
      if (!c.grossWeightKg || c.grossWeightKg <= 0) {
        errors.push(`B/L ${hbl.hblNumber} / ${c.containerNumber}: Zero or missing gross weight.`);
      }
      if (options?.requireVgm && (!c.vgmKg || c.vgmKg <= 0)) {
        errors.push(`B/L ${hbl.hblNumber} / ${c.containerNumber}: SOLAS VGM weight not declared (VGM1).`);
      }
    }
  }

  return { isValid: errors.length === 0, errors };
}

/**
 * Builds TDR rows sorted by B/L No then Container No (1 row per container, Part D-2, TDR2, DG3)
 */
export function buildTdrRows(
  sailing: Sailing,
  hbls: HBL[],
  options?: { sanitizeForAgent?: boolean; dgItems?: Array<{ hblNumber?: string; shipmentId?: string; imdgClass?: string; unNumber?: string }> }
): { rows: TdrRow[]; totalTeu: number; totalGrossKg: number } {
  const rawRows: Omit<TdrRow, 'srNo'>[] = [];
  const sanitize = options?.sanitizeForAgent !== false;

  for (const hbl of hbls) {
    const cntrs = getHblContainersNormalized(hbl);
    const matchingDg = (options?.dgItems || []).find(
      d => (d.hblNumber && d.hblNumber === hbl.hblNumber) || (d.shipmentId && d.shipmentId === hbl.shipmentId)
    );
    const isHaz = hbl.commodityClass === 'HAZARDOUS' || Boolean(matchingDg);
    const dcLabel = matchingDg
      ? `IMDG ${matchingDg.imdgClass || ''} / ${matchingDg.unNumber || ''}`.trim()
      : isHaz
      ? 'IMDG'
      : '-';

    for (const c of cntrs) {
      const spec = getEquipmentSpec(c.containerType || c.isoSizeType || "40'HC");
      const addrClean = sanitize ? sanitizeShipperForAgent(hbl.shipperAddress) : hbl.shipperAddress;
      const shipperBlock = [hbl.shipperName, addrClean].filter(Boolean).join('\n').trim();
      const freeText =
        hbl.freeDaysText ||
        `${String(hbl.freeDaysQty ?? 14).padStart(2, '0')} DAYS FREE DETENTION AT DESTINATION`;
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
  options?: { sanitizeForAgent?: boolean; dgItems?: Array<{ hblNumber?: string; shipmentId?: string; imdgClass?: string; unNumber?: string }> }
): XlsxSheetSpec {
  const { rows, totalTeu, totalGrossKg } = buildTdrRows(sailing, hbls, options);
  const cells: XlsxCell[] = [
    { row: 1, col: 1, value: 'AGENT:', style: 'bold' },
    { row: 1, col: 3, value: firmLegalName.toUpperCase(), style: 'bold' },
    { row: 2, col: 1, value: 'VSL/VOY :', style: 'bold' },
    { row: 2, col: 3, value: `${sailing.vesselName.toUpperCase()} -${sailing.voyageNo.toUpperCase()}`, style: 'bold' },
    { row: 3, col: 1, value: 'SAILED', style: 'bold' },
    { row: 3, col: 3, value: sailing.atd || sailing.etd, style: 'bold' },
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
      { row: rowIdx, col: 6, value: r.grossWeightKg, isNumber: true, style: 'default' },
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
    merges: ['C1:L1', 'C2:L2', 'C3:L3'],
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
  customOverride?: string
): string {
  if (customOverride && customOverride.trim()) return customOverride.trim();

  const lines: string[] = [];
  const pkgQty = cntr.packageCount ?? hbl.packageCountAndType?.split(' ')[0] ?? '';
  const pkgType = cntr.packageDescription || hbl.packageCountAndType?.replace(/^\d+\s*/, '') || 'PACKAGES';
  if (pkgQty) {
    lines.push(`TOTAL : ${pkgQty} ${pkgType}`);
  }

  const grossKg = Number(cntr.grossWeightKg || hbl.grossWeightKg || 0);
  const netKg = Number(cntr.netWeightKg || hbl.netWeightKg || Math.round(grossKg * 0.96));
  const mt = (netKg / 1000).toFixed(3);
  lines.push(`${mt} MT OF ${hbl.cargoDescription.split('\n')[0]}`);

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

  const hsJoined = (hbl.hsCodes && hbl.hsCodes.length > 0) ? hbl.hsCodes.join(', ') : '';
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

  if (hbl.shippingBills && hbl.shippingBills.length > 0) {
    for (const sb of hbl.shippingBills) {
      if (sb.sbNo) {
        lines.push(`SHIPPING BILL NO : ${sb.sbNo} DATE : ${sb.sbDate || ''}`);
      }
    }
  }

  lines.push(`NET WT: ${netKg} KGS    GROSS WT: ${grossKg} KGS`);

  const iecMatch = (hbl.shipperAddress || '').match(/IEC\s*:?\s*([A-Z0-9]{10})/i);
  if (iecMatch) {
    lines.push(`IEC: ${iecMatch[1].toUpperCase()}`);
  }

  return lines.join('\n');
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
  grossWeightKg: number;
  hsCode: string;
  cargoDescriptionBlock: string;
  usesOfProduct: string;
  usedInIndustry: string;
  shipperBlock: string;
  consigneeBlock: string;
  notifyBlock: string;
}

export function buildCargoManifestRows(
  sailing: Sailing,
  hbls: HBL[],
  overrides: Record<string, string> = {},
  dgItems: Array<{ hblNumber?: string; shipmentId?: string; imdgClass?: string; unNumber?: string }> = []
): CargoManifestRow[] {
  const rows: CargoManifestRow[] = [];
  const sorted = [...hbls].sort((a, b) => a.hblNumber.localeCompare(b.hblNumber));

  for (const hbl of sorted) {
    const cntrs = [...getHblContainersNormalized(hbl)].sort((a, b) => a.containerNumber.localeCompare(b.containerNumber));
    const dgMatch = dgItems.find(
      d => (d.hblNumber && d.hblNumber === hbl.hblNumber) || (d.shipmentId && d.shipmentId === hbl.shipmentId)
    );
    const dgTag = dgMatch ? `\n[HAZMAT: IMDG Class ${dgMatch.imdgClass || ''} · ${dgMatch.unNumber || ''}]` : '';

    for (const c of cntrs) {
      const overrideKey = `${hbl.hblNumber}::${c.containerNumber}`;
      const spec = getEquipmentSpec(c.containerType || c.isoSizeType || "40'HC");
      const baseDesc = assembleCargoDescriptionBlock(hbl, c, overrides[overrideKey]);
      rows.push({
        blNumber: hbl.hblNumber,
        vslVoy: `${sailing.vesselName.toUpperCase()} -${sailing.voyageNo.toUpperCase()}`,
        polLocode: (hbl.polCode || sailing.polCode || 'INMUN').toUpperCase(),
        podName: hbl.portOfDischarge.toUpperCase(),
        fpodName: (hbl.fpodName || hbl.placeOfDelivery || hbl.portOfDischarge).toUpperCase(),
        containerNo: c.containerNumber,
        containerSize: spec.tradeShorthand,
        sealNumber: c.sealNumber || '—',
        packageCountAndType: c.packageCount ? `${c.packageCount} ${c.packageDescription || 'PKGS'}` : (hbl.packageCountAndType || '—'),
        grossWeightKg: Number(c.grossWeightKg || hbl.grossWeightKg || 0),
        hsCode: (hbl.hsCodes && hbl.hsCodes.length > 0 ? hbl.hsCodes.join(', ') : ''),
        cargoDescriptionBlock: baseDesc + (overrides[overrideKey] ? '' : dgTag),
        usesOfProduct: hbl.usesOfProduct || 'COMMERCIAL USE',
        usedInIndustry: hbl.usedInIndustry || '-',
        shipperBlock: [hbl.shipperName, sanitizeShipperForAgent(hbl.shipperAddress)].filter(Boolean).join('\n').trim(),
        consigneeBlock: hbl.consigneeText.trim(),
        notifyBlock: hbl.notifyPartyText.trim()
      });
    }
  }
  return rows;
}

export function validateCargoManifestExport(sailing: Sailing, hbls: HBL[]): ValidationResult {
  const base = validateTdrExport(sailing, hbls);
  const errors = [...base.errors];
  const rows = buildCargoManifestRows(sailing, hbls);
  for (const r of rows) {
    if (!r.usesOfProduct) errors.push(`${r.blNumber} / ${r.containerNo}: Missing Uses of Product.`);
  }
  return { isValid: errors.length === 0, errors };
}

/**
 * Produces Standard CARGO MANIFEST XlsxSheetSpec (Part F-1 & F-2, CM1 complete columns)
 */
export function buildCargoManifestXlsxSpec(
  sailing: Sailing,
  hbls: HBL[],
  overrides: Record<string, string> = {}
): XlsxSheetSpec {
  const rows = buildCargoManifestRows(sailing, hbls, overrides);
  const cells: XlsxCell[] = [
    { row: 2, col: 6, value: 'CARGO MANIFEST', style: 'title' },
    { row: 5, col: 2, value: 'Slot Operator', style: 'bold' },
    { row: 5, col: 3, value: (sailing.slotOperatorName || 'DIRECT CARRIER').toUpperCase(), style: 'bold' }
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
    'Notify Party Name & Address'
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
      { row: rowIdx, col: 11, value: r.grossWeightKg, isNumber: true, style: 'default' },
      { row: rowIdx, col: 12, value: r.hsCode, style: 'default' },
      { row: rowIdx, col: 13, value: r.cargoDescriptionBlock, style: 'wrap' },
      { row: rowIdx, col: 14, value: r.usesOfProduct, style: 'default' },
      { row: rowIdx, col: 15, value: r.usedInIndustry, style: 'default' },
      { row: rowIdx, col: 16, value: r.shipperBlock, style: 'wrap' },
      { row: rowIdx, col: 17, value: r.consigneeBlock, style: 'wrap' },
      { row: rowIdx, col: 18, value: r.notifyBlock, style: 'wrap' }
    );
  });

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
      18: 38
    }
  };
}

/**
 * Part C: One-Click "Generate Sailing Pack" ZIP generator (TDR + Cargo Manifest + EGM ICEGATE + HBL Summary Pack)
 */
export function buildSailingPackZip(
  sailing: Sailing,
  hbls: HBL[],
  firmLegalName: string
): Blob {
  const safeName = `${sailing.vesselName}_${sailing.voyageNo}`.replace(/[^A-Z0-9_-]/gi, '_');
  const tdrBytes = buildXlsxBytes(buildTdrXlsxSpec(sailing, hbls, firmLegalName));
  const manifestBytes = buildXlsxBytes(buildCargoManifestXlsxSpec(sailing, hbls));

  const egmCsv = [
    'HBL_NO,MBL_NO,POL,POD,FPOD,SB_NO,SB_DATE,LEO_DATE,GROSS_KG,CONTAINERS',
    ...hbls.map(h => {
      const sb = h.shippingBills?.[0];
      const cntrs = getHblContainersNormalized(h).map(c => c.containerNumber).join(';');
      return `"${h.hblNumber}","${h.mblNumber}","${h.polCode || 'INMUN'}","${h.podCode || ''}","${h.fpodCode || ''}","${sb?.sbNo || ''}","${sb?.sbDate || ''}","${sb?.leoDate || ''}",${h.grossWeightKg},"${cntrs}"`;
    })
  ].join('\n');

  const preAlertTxt = [
    `PRE-ALERT SAILING PACK — ${firmLegalName.toUpperCase()}`,
    `Vessel / Voyage : ${sailing.vesselName} - ${sailing.voyageNo}`,
    `Slot Operator   : ${sailing.slotOperatorName}`,
    `POL -> POD      : ${sailing.polName} (${sailing.polCode}) -> ${sailing.podName} (${sailing.podCode})`,
    `ETD / ATD / ETA : ${sailing.etd} / ${sailing.atd || sailing.etd} / ${sailing.eta}`,
    `HBLs Included   : ${hbls.length}`,
    '',
    ...hbls.map((h, i) => `${i + 1}. ${h.hblNumber} | ${h.shipperName} | ${h.containers?.length || 1} Box | ${h.grossWeightKg} KG | ${h.freeDaysText || '14 Days Free'}`)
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
