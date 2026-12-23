import { dgdNumberFor } from './dgdNumber';
import {
  DGD_CONTAINER_PACKING_CERT_TEXT,
  DGD_SHIPPER_DECLARATION_TEXT,
  formatFlashPointForDgd,
  formatProperShippingNameForDgd,
  validateDgdVgmMatch,
} from './dgMaster';
import { vgmKgForContainer } from './printFacts';
import { validateContainerNo } from './iso6346';
import { getEquipmentSpec } from '../utils/equipmentMaster';
import { getPortDisplayName } from '../utils/portUtils';
import { formatDateStandard, getSystemDate } from '../utils/systemClock';
import type { DangerousGoodsItem } from '../types/v4Types';

export interface DgdCargoRow {
  unNumber: string;
  properShippingName: string;
  classSub: string;
  packingGroup: string;
  flashPoint: string;
  marinePollutant: 'Yes' | 'No';
  lqEq: 'LQ' | 'EQ' | 'No';
  packagesText: string;
  packageCount: number;
  grossKg: number;
  netKg: number;
  emsNumber: string;
  /** Fix 9 C7: printed under Box 7 for each line (only what was entered). */
  segregationGroup?: string;
  controlTemperature?: string;
  emergencyTemperature?: string;
}

export interface DgdPrintModel {
  isBlankTemplate: boolean;
  isDraft: boolean;
  /** Settings > Firm Identity & Branding */
  companyName: string;
  companyAddressGstin: string;
  logoUrl: string;
  /** Top metadata bar */
  documentNo: string;
  dateStr: string;
  /** Boxes 1-6 */
  shipperText: string;
  consigneeText: string;
  bookingOrBlNo: string;
  vesselAndVoyage: string;
  portOfLoading: string;
  portOfDischarge: string;
  /** Box 7: 5 rows per page */
  pages: DgdCargoRow[][];
  totalPackages: number;
  totalGrossKg: number;
  totalNetKg: number;
  /** Fix 9 C7: one line per DG line with its segregation group / control and emergency temperatures, when entered. */
  lineDetails: string[];
  /** Boxes 8-12 */
  containerNo: string;
  containerCheckValid: boolean;
  sealNo: string;
  sizeType: string;
  tareKg: number | null;
  grossInclTareKg: number | null;
  containerVgmKg: number | null;
  vgmMismatch: boolean;
  vgmMismatchMessage: string;
  /** Box 13 */
  emergencyContact: string;
  /** Boxes 14-15 */
  declarantBlock: string;
  declarantPlaceDate: string;
  packerBlock: string;
  packerPlaceDate: string;
  shipperDeclarationText: string;
  packingCertificateText: string;
}

const clean = (v: unknown): string => String(v ?? '').trim();

function isoSizeTypeLabel(rawType?: string): string {
  const t = clean(rawType);
  if (!t) return '';
  const spec = getEquipmentSpec(t);
  if (spec) return `${spec.isoCode} (${spec.type})`;
  return t;
}

function parsePackageCount(item: Partial<DangerousGoodsItem>): number {
  const explicit = Number(item.packageCount || 0);
  if (explicit > 0) return explicit;
  const m = String(item.packageType || '').trim().match(/^([\d,]+)/);
  if (!m) return 0;
  const parsed = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function paginateDgdRows(rows: DgdCargoRow[], rowsPerPage = 5): DgdCargoRow[][] {
  if (rows.length === 0) return [[]];
  const pages: DgdCargoRow[][] = [];
  for (let i = 0; i < rows.length; i += rowsPerPage) {
    pages.push(rows.slice(i, i + rowsPerPage));
  }
  return pages;
}

export function buildBlankDgdModel(params: {
  firmDetails?: Record<string, any> | null;
  logoUrl?: string;
  nextDocNo?: string;
}): DgdPrintModel {
  const firm = params.firmDetails || {};
  const companyName = clean(firm.legalName || firm.tradeName);
  const addrParts = [
    clean(firm.registeredAddress),
    clean(firm.gstin) ? `GSTIN: ${clean(firm.gstin)}` : '',
  ].filter(Boolean);

  return {
    isBlankTemplate: true,
    isDraft: true,
    companyName,
    companyAddressGstin: addrParts.join(' · '),
    logoUrl: clean(params.logoUrl),
    documentNo: clean(params.nextDocNo),
    dateStr: '',
    shipperText: '',
    consigneeText: '',
    bookingOrBlNo: '',
    vesselAndVoyage: '',
    portOfLoading: '',
    portOfDischarge: '',
    pages: [[]],
    totalPackages: 0,
    totalGrossKg: 0,
    totalNetKg: 0,
    lineDetails: [],
    containerNo: '',
    containerCheckValid: true,
    sealNo: '',
    sizeType: '',
    tareKg: null,
    grossInclTareKg: null,
    containerVgmKg: null,
    vgmMismatch: false,
    vgmMismatchMessage: '',
    emergencyContact: '',
    declarantBlock: '',
    declarantPlaceDate: '',
    packerBlock: '',
    packerPlaceDate: '',
    shipperDeclarationText: DGD_SHIPPER_DECLARATION_TEXT,
    packingCertificateText: DGD_CONTAINER_PACKING_CERT_TEXT,
  };
}

/** Fix 9 C7: "UN1230: segregation group 1 - Acids · control temp +20 °C · emergency temp +25 °C" (only what was entered). */
export function dgdLineDetails(rows: DgdCargoRow[]): string[] {
  return rows
    .map(r => {
      const parts = [
        r.segregationGroup ? `segregation group ${r.segregationGroup}` : '',
        r.controlTemperature ? `control temp ${r.controlTemperature}` : '',
        r.emergencyTemperature ? `emergency temp ${r.emergencyTemperature}` : '',
      ].filter(Boolean);
      return parts.length ? `${r.unNumber}: ${parts.join(' · ')}` : '';
    })
    .filter(Boolean);
}

export function buildDgdPrintModel(params: {
  item: Record<string, any>;
  dgShipments?: any[];
  shipments?: any[];
  hbls?: any[];
  mbls?: any[];
  managedContainers?: any[];
  parties?: any[];
  vgmDeclarations?: any[];
  firmDetails?: Record<string, any> | null;
  logoUrl?: string;
  docPrefix?: string;
}): DgdPrintModel {
  const {
    item,
    dgShipments = [],
    shipments = [],
    hbls = [],
    mbls = [],
    managedContainers = [],
    parties = [],
    vgmDeclarations = [],
    firmDetails = {},
    logoUrl = '',
    docPrefix = '',
  } = params;

  const linkedHbl = hbls.find(
    h =>
      (item.hblNumber && String(h.hblNumber).toUpperCase() === clean(item.hblNumber).toUpperCase()) ||
      (item.shipmentId && h.shipmentId === item.shipmentId)
  );
  const linkedShip = shipments.find(
    s =>
      s.id === (item.shipmentId || linkedHbl?.shipmentId) ||
      (item.hblNumber && s.hblNo === item.hblNumber)
  );
  const linkedMbl = mbls.find(
    m => m.mblNumber === (linkedHbl?.mblNumber || linkedShip?.mblNo)
  );
  const shipperParty = parties.find(
    p =>
      p.id === linkedShip?.shipperId ||
      String(p.name || '').toUpperCase() === clean(item.shipperName || linkedHbl?.shipperName || linkedShip?.shipperName).toUpperCase()
  );
  const consigneeParty = parties.find(
    p =>
      p.id === linkedShip?.consigneeId ||
      String(p.name || '').toUpperCase() === clean(item.consigneeName || linkedShip?.consigneeName).toUpperCase()
  );

  const allCntrs = [...(linkedHbl?.containers || []), ...(linkedShip?.containers || [])];
  const matchedCntr =
    (item.containerNumber
      ? allCntrs.find(c => String(c.containerNumber || '').toUpperCase() === clean(item.containerNumber).toUpperCase())
      : undefined) || allCntrs[0];
  const containerNo = clean(item.containerNumber || matchedCntr?.containerNumber).toUpperCase();
  const managedMatch = containerNo
    ? managedContainers.find(mc => String(mc.containerNumber || '').toUpperCase() === containerNo)
    : undefined;
  const rawCntrType = clean(
    item.containerType ||
    (matchedCntr as any)?.containerType ||
    (matchedCntr as any)?.equipmentType ||
    (matchedCntr as any)?.size ||
    managedMatch?.equipmentType
  );
  const sealNo = clean(item.sealNumber || (matchedCntr as any)?.sealNumber || managedMatch?.sealNumber);

  // Gather all DG lines sharing this HBL + Container (or just this single item)
  const matchingSiblings = dgShipments.filter(d => {
    if (d.id === item.id) return true;
    const sameHbl = clean(d.hblNumber).toUpperCase() === clean(item.hblNumber).toUpperCase() && clean(item.hblNumber) !== '';
    const sameBox = clean(d.containerNumber).toUpperCase() === containerNo && containerNo !== '';
    return sameHbl && (sameBox || !clean(d.containerNumber));
  });
  const lineItems = matchingSiblings.length > 0 ? matchingSiblings : [item];

  const cargoRows: DgdCargoRow[] = lineItems.map(line => {
    const classBase = clean(line.imdgClass);
    const subRisk = clean(line.subsidiaryRisk);
    const classSub = subRisk && !classBase.includes(`(${subRisk})`) ? `${classBase} (${subRisk})` : classBase;
    const mp = Boolean(line.marinePollutant);
    const lqRaw = clean(line.lqEq).toUpperCase();
    const lqEq: 'LQ' | 'EQ' | 'No' = lqRaw === 'LQ' ? 'LQ' : lqRaw === 'EQ' ? 'EQ' : 'No';
    return {
      unNumber: clean(line.unNumber).toUpperCase(),
      properShippingName: formatProperShippingNameForDgd(line.properShippingName, line.technicalName, mp),
      classSub,
      packingGroup: clean(line.packingGroup) || '—',
      flashPoint: formatFlashPointForDgd(line.flashPoint, line.imdgClass, line.subsidiaryRisk),
      marinePollutant: mp ? 'Yes' : 'No',
      lqEq,
      packagesText: clean(line.packageType),
      packageCount: parsePackageCount(line),
      grossKg: Number(line.grossWeightKg || 0),
      netKg: Number(line.netQuantityKg || 0),
      emsNumber: clean(line.emsNumber).toUpperCase(),
      segregationGroup: clean(line.segregationGroup) && clean(line.segregationGroup) !== 'None' ? clean(line.segregationGroup) : '',
      controlTemperature: clean(line.controlTemperature),
      emergencyTemperature: clean(line.emergencyTemperature),
    };
  });
  const lineDetails = dgdLineDetails(cargoRows);

  const totalPackages = cargoRows.reduce((s, r) => s + r.packageCount, 0);
  const totalDgGrossKg = cargoRows.reduce((s, r) => s + r.grossKg, 0);
  const totalNetKg = cargoRows.reduce((s, r) => s + r.netKg, 0);

  // VGM & Tare resolution (Field Guide Fix 2: Box 12 = Tare + ALL cargo in the box)
  const vgmDecl = vgmDeclarations.find(
    v =>
      clean(v.containerNumber).toUpperCase() === containerNo &&
      (!linkedShip?.id || !v.shipmentId || v.shipmentId === linkedShip.id)
  );
  const spec = getEquipmentSpec(rawCntrType);
  const resolvedTareKg =
    Number(item.tareKg || 0) ||
    Number(vgmDecl?.tareWeightKg || 0) ||
    Number(matchedCntr?.tareKg || 0) ||
    (spec?.tareKg || 0);

  // If the container on HBL/Shipment carries total cargo weight (DG + non-DG), use the greater of HBL/container cargo vs DG total
  const containerCargoKg = Number((matchedCntr as any)?.grossWeightKg || (matchedCntr as any)?.cargoWeightKg || 0);
  const allCargoInBoxKg = containerCargoKg > totalDgGrossKg ? containerCargoKg : totalDgGrossKg;
  const containerVgmKg = vgmKgForContainer(vgmDeclarations, containerNo, linkedShip?.id || item.shipmentId);
  const vgmCheck = validateDgdVgmMatch({
    tareKg: resolvedTareKg,
    allCargoKg: allCargoInBoxKg,
    containerVgmKg,
  });

  // Shipper & Consignee blocks
  const shipperName = clean(item.shipperName || linkedHbl?.shipperName || linkedShip?.shipperName || shipperParty?.name);
  const shipperAddr = clean(item.shipperAddress || linkedHbl?.shipperAddress || linkedShip?.shipperAddress || shipperParty?.address);
  const shipperPhone = clean(shipperParty?.phone || (shipperParty as any)?.mobile || '');
  const shipperText = [shipperName, shipperAddr, shipperPhone ? `Tel: ${shipperPhone}` : ''].filter(Boolean).join('\n');

  const consigneeName = clean(item.consigneeName || linkedShip?.consigneeName || linkedHbl?.consigneeText?.split('\n')[0] || consigneeParty?.name);
  const consigneeAddr = clean(item.consigneeAddress || linkedShip?.consigneeAddress || linkedHbl?.consigneeText || consigneeParty?.address);
  const consigneeText = [
    consigneeName,
    consigneeAddr && consigneeAddr !== consigneeName ? consigneeAddr : '',
  ].filter(Boolean).join('\n');

  const mblVslParts = clean(linkedMbl?.vesselVoyage).split('/').map(s => s.trim());
  const vessel = clean(item.vesselName || linkedHbl?.oceanVessel || linkedShip?.vesselName || mblVslParts[0]);
  const voyage = clean(item.voyageNumber || item.voyageNo || linkedHbl?.voyageNo || linkedShip?.voyageNumber || mblVslParts[1]);
  const vesselAndVoyage = [vessel, voyage].filter(Boolean).join(' / ');

  const pol = clean(item.pol) || (linkedHbl ? getPortDisplayName(linkedHbl.portOfLoading, linkedHbl.polCode) : linkedShip ? getPortDisplayName(linkedShip.polName, linkedShip.polCode) : '');
  const pod = clean(item.pod) || (linkedHbl ? getPortDisplayName(linkedHbl.portOfDischarge, linkedHbl.podCode) : linkedShip ? getPortDisplayName(linkedShip.podName, linkedShip.podCode) : '');

  const firm = firmDetails || {};
  const companyName = clean(firm.legalName || firm.tradeName);
  const addrParts = [
    clean(firm.registeredAddress),
    clean(firm.gstin) ? `GSTIN: ${clean(firm.gstin)}` : '',
  ].filter(Boolean);

  const isoCheck = containerNo ? validateContainerNo(containerNo) : { valid: true };
  const dateStr = clean(item.declarationDate)
    ? formatDateStandard(item.declarationDate)
    : formatDateStandard(getSystemDate());

  return {
    isBlankTemplate: false,
    isDraft: !firm.manifestFormatsApproved,
    companyName,
    companyAddressGstin: addrParts.join(' · '),
    logoUrl: clean(logoUrl),
    documentNo: dgdNumberFor(item, dgShipments, docPrefix),
    dateStr,
    shipperText,
    consigneeText,
    bookingOrBlNo: clean(item.hblNumber || linkedHbl?.hblNumber || linkedMbl?.mblNumber || linkedShip?.jobNumber),
    vesselAndVoyage,
    portOfLoading: pol,
    portOfDischarge: pod,
    pages: paginateDgdRows(cargoRows, 5),
    totalPackages,
    totalGrossKg: totalDgGrossKg,
    totalNetKg,
    lineDetails,
    containerNo,
    containerCheckValid: Boolean(isoCheck.valid),
    sealNo,
    sizeType: isoSizeTypeLabel(rawCntrType),
    tareKg: resolvedTareKg > 0 ? resolvedTareKg : null,
    grossInclTareKg: vgmCheck.grossInclTareKg > 0 ? vgmCheck.grossInclTareKg : null,
    containerVgmKg: vgmCheck.containerVgmKg,
    vgmMismatch: vgmCheck.mismatch,
    vgmMismatchMessage: vgmCheck.message,
    emergencyContact: clean(item.emergencyContact),
    declarantBlock: clean(item.declarantName),
    declarantPlaceDate: clean(item.declarantPlaceDate),
    packerBlock: clean(item.packerName),
    packerPlaceDate: clean(item.packerPlaceDate),
    shipperDeclarationText: DGD_SHIPPER_DECLARATION_TEXT,
    packingCertificateText: DGD_CONTAINER_PACKING_CERT_TEXT,
  };
}
