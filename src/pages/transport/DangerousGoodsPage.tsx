import { EmptyRow } from '../../components/common/EmptyList';
import React, { useState } from 'react';
import { dgFormProblems, dgPackageText, type PackingGroup } from '../../lib/dgForm';
import { demoSample } from '../../lib/tenantWorkspace';
import { canEditModule } from '../../utils/rbac';
import { useApp } from '../../context/AppContext';
import { DangerousGoodsItem, UnReferenceItem } from '../../types/v4Types';
import { UN_CATALOG, parseTypedUnNumber } from '../../data/unCatalog';
import {
  checkDgSegregation,
  checkContainerSegregation,
  DG_REFERENCE_NOTE,
  IMDG_SEGREGATION_GROUPS,
  needsControlTemperature,
  getDgSubstanceSpec,
  resolveDgFlashPoint,
  resolveDgHandlingNote,
  validateDgdRequiredFields,
} from '../../lib/dgMaster';
import { getPortDisplayName } from '../../utils/portUtils';
import { CONTAINER_TYPES, validateContainerLoadCapacity, validateContainerNo } from '../../lib/iso6346';
import { formatLocalDateTimeISO } from '../../lib/time';
import { resolveDocPrefix } from '../../lib/manifestDocs';
import { isNewTenantWorkspace } from '../../lib/tenantWorkspace';
import { getEquipmentSpec } from '../../utils/equipmentMaster';
import { firmImage } from '../../services/brandingService';
import { buildBlankDgdModel, buildDgdPrintModel } from '../../lib/dgdModel';
import { downloadDgdFormatPdf } from '../../lib/dgdPdf';
import { isFlashPointRequired, isPackingGroupExempt } from '../../lib/dgForm';
import {
  Flame,
  Search,
  Filter,
  CheckCircle2,
  AlertTriangle,
  Download,
  FileText,
  ShieldCheck,
  ShieldAlert,
  Plus,
  RefreshCw,
  X,
  ChevronRight
} from 'lucide-react';

/** Fix 9 C7: a reference group ("18 - Alkalis (Incompatible with Acids)") as one of the IMDG 3.1.4 select values. */
const segGroupLabel = (g?: string): string => {
  const n = String(g || '').trim().match(/^(\d{1,2})\s*-/);
  if (!n) return '';
  return IMDG_SEGREGATION_GROUPS.find(x => x.startsWith(`${n[1]} -`)) || '';
};

export const DangerousGoodsPage: React.FC = () => {
  const {
    dgShipments,
    addDgShipment,
    updateDgShipment,
    hbls,
    shipments,
    mbls,
    managedContainers,
    parties,
    firmDetails,
    currentUser,
    numberingConfig,
    vgmDeclarations,
    createApprovalRequest,
    approvalRequests,
    addAuditLog,
    showToast,
    setActivePrintDoc
  } = useApp();
  const docPrefixForDgd = resolveDocPrefix(numberingConfig as any, !isNewTenantWorkspace());

  const [activeTab, setActiveTab] = useState<'shipments' | 'un_lookup' | 'segregation' | 'dgd_builder'>('shipments');
  const [searchQuery, setSearchQuery] = useState('');
  const [unSearch, setUnSearch] = useState('');
  const [selectedDg, setSelectedDg] = useState<DangerousGoodsItem | null>(null);
  const [approvalTarget, setApprovalTarget] = useState<DangerousGoodsItem | null>(null);
  const [approvalRefInput, setApprovalRefInput] = useState('');

  // Segregation checker inputs
  const [itemA, setItemA] = useState(demoSample('UN1789', '')); // sample: Hydrochloric Acid (demo company only)
  const [itemB, setItemB] = useState(demoSample('UN1824', '')); // sample: Sodium Hydroxide (demo company only)
  const [segregationResult, setSegregationResult] = useState<string | null>(null);
  const [segregationSeverity, setSegregationSeverity] = useState<'INCOMPATIBLE' | 'CAUTION' | 'COMPATIBLE' | ''>('');
  // Fix 9 C7: check every DG line of one container together
  const [segBox, setSegBox] = useState('');
  const [boxResults, setBoxResults] = useState<ReturnType<typeof checkContainerSegregation> | null>(null);

  // DGD Builder form
  const [selectedHblNo, setSelectedHblNo] = useState('');
  const [unNumber, setUnNumber] = useState(demoSample('UN1230', ''));
  const [properShippingName, setProperShippingName] = useState(demoSample('METHANOL', ''));
  const [imdgClass, setImdgClass] = useState(demoSample('3', ''));
  // Fix 9 (A5): the subsidiary risk is its own field (prefilled from the UN list when found, always editable)
  const [subsidiaryRisk, setSubsidiaryRisk] = useState(demoSample('6.1', ''));
  // Round 11c (C12): no packing group preselected; EmS and the package count / type are their own fields
  const [packingGroup, setPackingGroup] = useState<'I' | 'II' | 'III' | ''>('');
  const [emsNumber, setEmsNumber] = useState('');
  const [packageCount, setPackageCount] = useState('');
  const [packageKind, setPackageKind] = useState('');
  const [flashPoint, setFlashPoint] = useState(demoSample('11°C c.c.', ''));
  const [hblNumber, setHblNumber] = useState('');
  const [containerNumber, setContainerNumber] = useState('');
  const [containerType, setContainerType] = useState("20'GP");
  const [tareKg, setTareKg] = useState<number>(() => getEquipmentSpec("20'GP")?.tareKg || 2200);
  const [technicalName, setTechnicalName] = useState('');
  const [marinePollutant, setMarinePollutant] = useState<boolean>(false);
  const [lqEq, setLqEq] = useState<'No' | 'LQ' | 'EQ'>('No');
  const [netQuantityKg, setNetQuantityKg] = useState(demoSample(18000, 0));
  const [grossWeightInputKg, setGrossWeightInputKg] = useState(demoSample(19500, 0));
  const [emergencyContact, setEmergencyContact] = useState(demoSample('Chemtrec / Dr. K. Mehta (+91 98250 99911)', ''));
  // Fix 9 C7: the rest of the DGD fields; the declaration names / place and date are typed, never filled
  const [segGroup, setSegGroup] = useState('');
  const [controlTemp, setControlTemp] = useState('');
  const [emergencyTemp, setEmergencyTemp] = useState('');
  const [declarantName, setDeclarantName] = useState('');
  const [declarantPlaceDate, setDeclarantPlaceDate] = useState('');
  const [packerName, setPackerName] = useState('');
  const [packerPlaceDate, setPackerPlaceDate] = useState('');
  const [isDownloadingPdfId, setIsDownloadingPdfId] = useState<string | null>(null);
  const effectiveLogoUrl = firmImage(firmDetails as any, 'logo'); // Fix 11 B10: one rule for company images

  const resolveDgdContext = (item: DangerousGoodsItem) => {
    const linkedHbl = hbls.find(
      h => h.hblNumber.toUpperCase() === (item.hblNumber || '').toUpperCase() || (item.shipmentId && h.shipmentId === item.shipmentId)
    );
    const linkedShip = shipments.find(
      s => s.id === (item.shipmentId || linkedHbl?.shipmentId) || (item.hblNumber && s.hblNo === item.hblNumber)
    );
    const linkedMbl = mbls.find(
      m => m.mblNumber === (linkedHbl?.mblNumber || linkedShip?.mblNo)
    );
    const shipperParty = parties.find(
      p => p.id === linkedShip?.shipperId || p.name.toUpperCase() === (linkedHbl?.shipperName || linkedShip?.shipperName || '').toUpperCase()
    );
    const consigneeParty = parties.find(
      p => p.id === linkedShip?.consigneeId || p.name.toUpperCase() === (linkedShip?.consigneeName || '').toUpperCase()
    );
    const allCntrs = [...(linkedHbl?.containers || []), ...(linkedShip?.containers || [])];
    const matchedCntr = (item.containerNumber
      ? allCntrs.find(c => c.containerNumber.toUpperCase() === item.containerNumber!.toUpperCase())
      : undefined) || allCntrs[0];
    const resolvedCntrNo = item.containerNumber || matchedCntr?.containerNumber || '';
    const managedMatch = resolvedCntrNo
      ? managedContainers.find(mc => mc.containerNumber.toUpperCase() === resolvedCntrNo.toUpperCase())
      : undefined;
    const resolvedCntrType = item.containerType || (matchedCntr as any)?.containerType || (matchedCntr as any)?.equipmentType || managedMatch?.equipmentType || '';
    const resolvedSeal = (matchedCntr as any)?.sealNumber || managedMatch?.sealNumber || '';
    const resolvedCarrier =
      linkedMbl?.carrierName ||
      linkedShip?.carrierName ||
      linkedHbl?.carrierName ||
      '';
    const mblVslParts = (linkedMbl?.vesselVoyage || '').split('/').map(s => s.trim());
    return {
      ...item,
      shipperName: linkedHbl?.shipperName || linkedShip?.shipperName || shipperParty?.name || '',
      shipperAddress: linkedHbl?.shipperAddress || linkedShip?.shipperAddress || shipperParty?.address || '',
      consigneeName: linkedShip?.consigneeName || linkedHbl?.consigneeText?.split('\n')[0] || consigneeParty?.name || '',
      consigneeAddress: linkedShip?.consigneeAddress || linkedHbl?.consigneeText || consigneeParty?.address || '',
      carrierName: resolvedCarrier,
      pol: linkedHbl ? getPortDisplayName(linkedHbl.portOfLoading, linkedHbl.polCode) : linkedShip ? getPortDisplayName(linkedShip.polName, linkedShip.polCode) : '',
      pod: linkedHbl ? getPortDisplayName(linkedHbl.portOfDischarge, linkedHbl.podCode) : linkedShip ? getPortDisplayName(linkedShip.podName, linkedShip.podCode) : '',
      // Fix 11 D14 / H5: the job's live vessel / voyage first (a rolled job is on its new voyage); the copy taken on
      // the DG record only when the job has none
      vesselName: linkedShip?.vesselName || linkedHbl?.oceanVessel || mblVslParts[0] || item.vesselName || '',
      voyageNumber: linkedShip?.voyageNumber || linkedHbl?.voyageNo || mblVslParts[1] || item.voyageNo || '',
      containerNumber: resolvedCntrNo,
      containerType: resolvedCntrType,
      sealNumber: resolvedSeal,
      flashPoint: resolveDgFlashPoint(item.unNumber, item.flashPoint, item.imdgClass),
    };
  };

  const handleSelectUnItem = (item: UnReferenceItem) => {
    const spec = getDgSubstanceSpec(item.unNumber);
    setUnNumber(item.unNumber);
    setProperShippingName(spec?.properShippingName || item.properShippingName);
    setImdgClass(spec ? spec.imdgClass : item.imdgClass);
    setSubsidiaryRisk(spec?.subsidiaryRisk || '');
    setPackingGroup(spec ? spec.packingGroup : item.packingGroup);
    setSegGroup(segGroupLabel(spec?.segregationGroup || item.segregationGroup));
    setEmsNumber(spec?.ems || '');
    setMarinePollutant(Boolean(spec?.marinePollutant ?? item.marinePollutant));
    setFlashPoint(resolveDgFlashPoint(item.unNumber, spec?.flashPoint, item.imdgClass));
    setActiveTab('dgd_builder');
    showToast('info', 'UN Substance Selected', `Pre-filled ${item.unNumber} (${item.properShippingName}) with flash point ${resolveDgFlashPoint(item.unNumber, spec?.flashPoint, item.imdgClass)}.`);
  };

  /** Fix 9 C7: the DG lines that share one container (each line keeps its own fields). */
  const dgBoxes = (() => {
    const map = new Map<string, DangerousGoodsItem[]>();
    for (const d of dgShipments) {
      // the same container the DGD prints (typed on the line, else the linked HBL / job box)
      const box = String(d.containerNumber || resolveDgdContext(d).containerNumber || '').trim().toUpperCase();
      if (!box) continue;
      map.set(box, [...(map.get(box) || []), d]);
    }
    return map;
  })();
  const linesInThisBox = containerNumber.trim() ? (dgBoxes.get(containerNumber.trim().toUpperCase()) || []) : [];

  const startLineForBox = (item: DangerousGoodsItem) => {
    setSelectedHblNo(item.hblNumber);
    setHblNumber(item.hblNumber);
    const ctx = resolveDgdContext(item);
    setContainerNumber(ctx.containerNumber || '');
    if (ctx.containerType) setContainerType(ctx.containerType);
    if (item.tareKg) setTareKg(item.tareKg);
    setUnNumber('');
    setProperShippingName('');
    setTechnicalName('');
    setImdgClass('');
    setSubsidiaryRisk('');
    setPackingGroup('');
    setFlashPoint('');
    setEmsNumber('');
    setSegGroup('');
    setControlTemp('');
    setEmergencyTemp('');
    setPackageCount('');
    setPackageKind('');
    setNetQuantityKg(0);
    setGrossWeightInputKg(0);
    setEmergencyContact(item.emergencyContact || '');
    setDeclarantName(item.declarantName || '');
    setDeclarantPlaceDate(item.declarantPlaceDate || '');
    setPackerName(item.packerName || '');
    setPackerPlaceDate(item.packerPlaceDate || '');
    setActiveTab('dgd_builder');
  };

  const handleRunBoxSegregation = () => {
    const lines = dgBoxes.get(segBox) || [];
    setBoxResults(lines.length < 2 ? [] : checkContainerSegregation(lines));
  };

  const handleRunSegregation = () => {
    if (!itemA || !itemB) {
      setSegregationSeverity('');
      setSegregationResult('Choose both UN numbers first.');
      return;
    }
    const typedA = parseTypedUnNumber(itemA) || itemA;
    const typedB = parseTypedUnNumber(itemB) || itemB;
    const res = checkDgSegregation(typedA, typedB);
    setSegregationSeverity(res.severity);
    setSegregationResult(res.message);
  };

  const handleCreateDgd = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUn = unNumber.trim().toUpperCase();
    if (!/^UN\d{4}$/.test(cleanUn)) {
      showToast('error', 'Invalid UN Number', 'UN Number must be in UNxxxx format (e.g., UN3077).');
      return;
    }
    if (containerNumber.trim()) {
      const iso = validateContainerNo(containerNumber);
      if (!iso.valid) {
        showToast('error', 'Invalid Container Number (ISO 6346)', iso.message);
        return;
      }
      const cap = validateContainerLoadCapacity(containerType, 1, Number(grossWeightInputKg));
      if (!cap.valid) {
        showToast('error', 'Equipment Weight Exceeded', cap.error || 'Cargo weight exceeds container max payload.');
        return;
      }
    }
    const missingFields = dgFormProblems({
      unNumber: cleanUn, properShippingName, imdgClass, subsidiaryRisk, packingGroup, flashPoint, netQuantityKg: Number(netQuantityKg), grossWeightKg: Number(grossWeightInputKg),
      emsNumber, packageCount, packageKind, emergencyContact,
    });
    if (missingFields.length > 0) {
      showToast('error', 'DGD Blocked: please fill', missingFields.join(', '));
      return;
    }
    if (Number(netQuantityKg) > Number(grossWeightInputKg)) {
      showToast('error', 'Invalid Weights', 'Net hazardous quantity cannot exceed total gross mass.');
      return;
    }
    const spec = getDgSubstanceSpec(cleanUn);
    const linkedHbl = hbls.find(h => h.hblNumber.toUpperCase() === hblNumber.trim().toUpperCase());
    const linkedShip = shipments.find(s => s.id === linkedHbl?.shipmentId || (hblNumber.trim() && s.hblNo === hblNumber.trim()));
    if (!linkedHbl && !linkedShip) {
      showToast('error', 'DGD Blocked — Link Job / HBL First', 'Link a valid HBL or Shipment before generating a Dangerous Goods Declaration.');
      return;
    }
    const previewDraft = resolveDgdContext({
      id: 'preview',
      shipmentId: linkedShip?.id || linkedHbl?.shipmentId || '',
      hblNumber: linkedHbl?.hblNumber || hblNumber.trim(),
      containerNumber: containerNumber.trim().toUpperCase() || undefined,
      containerType,
      tareKg: tareKg > 0 ? tareKg : undefined,
      unNumber: cleanUn,
      properShippingName: properShippingName.trim(),
      technicalName: technicalName.trim() || undefined,
      imdgClass: imdgClass.trim(),
      subsidiaryRisk: subsidiaryRisk.trim() || undefined,
      packingGroup: packingGroup as PackingGroup | '',
      flashPoint,
      marinePollutant,
      lqEq,
      segregationGroup: spec?.segregationGroup || 'None',
      emsNumber: emsNumber.trim(),
      status: 'DGD Submitted',
      netQuantityKg: Number(netQuantityKg),
      grossWeightKg: Number(grossWeightInputKg),
      packageType: dgPackageText(packageCount, packageKind),
      packageCount: Number(String(packageCount).replace(/,/g, '')),
      emergencyContact,
      consigneeNotice: ''
    });
    const missingDgd = validateDgdRequiredFields(previewDraft);
    if (missingDgd.length > 0) {
      showToast('error', 'DGD Blocked — Missing Shipment Particulars', `Missing on linked job/HBL/MBL: ${missingDgd.join(', ')}`);
      return;
    }
    const newDg: DangerousGoodsItem = {
      // Fix 11 B6: the DGD number comes from the server when it is saved, and stays on the record
      id: '',
      declarationNumber: '',
      shipmentId: linkedShip?.id || linkedHbl?.shipmentId || '',
      hblNumber: linkedHbl?.hblNumber || hblNumber.trim(),
      containerNumber: containerNumber.trim().toUpperCase() || undefined,
      containerType,
      tareKg: tareKg > 0 ? tareKg : undefined,
      unNumber: cleanUn,
      properShippingName: properShippingName.trim(),
      technicalName: technicalName.trim() || undefined,
      imdgClass: imdgClass.trim(),
      subsidiaryRisk: subsidiaryRisk.trim() || undefined,
      packingGroup: packingGroup as PackingGroup | '',
      flashPoint: resolveDgFlashPoint(cleanUn, flashPoint, imdgClass),
      marinePollutant,
      lqEq,
      segregationGroup: segGroup || 'None',
      emsNumber: emsNumber.trim().toUpperCase(),
      status: 'DGD Submitted',
      netQuantityKg: Number(netQuantityKg),
      grossWeightKg: Number(grossWeightInputKg),
      packageType: dgPackageText(packageCount, packageKind),
      packageCount: Number(String(packageCount).replace(/,/g, '')),
      emergencyContact,
      consigneeNotice: resolveDgHandlingNote(cleanUn, imdgClass, marinePollutant),
      ...(needsControlTemperature(imdgClass) && controlTemp.trim() ? { controlTemperature: controlTemp.trim() } : {}),
      ...(needsControlTemperature(imdgClass) && emergencyTemp.trim() ? { emergencyTemperature: emergencyTemp.trim() } : {}),
      ...(declarantName.trim() ? { declarantName: declarantName.trim() } : {}),
      ...(declarantPlaceDate.trim() ? { declarantPlaceDate: declarantPlaceDate.trim() } : {}),
      ...(packerName.trim() ? { packerName: packerName.trim() } : {}),
      ...(packerPlaceDate.trim() ? { packerPlaceDate: packerPlaceDate.trim() } : {}),
    };
    const savedDg = await addDgShipment(newDg);
    if (!savedDg) return;
    setSegGroup('');
    setControlTemp('');
    setEmergencyTemp('');
    addAuditLog('CREATED_DGD', 'Dangerous Goods', newDg.hblNumber || newDg.unNumber, `Lodged DGD for ${cleanUn} (${imdgClass}) under IMDG Amdt ${firmDetails?.imdgAmendment || '42-24'}`);
    setActiveTab('shipments');
  };

  const handleDownloadDgdPdf = async (item: DangerousGoodsItem) => {
    const ctx = resolveDgdContext(item);
    const missingDgd = validateDgdRequiredFields(ctx);
    if (missingDgd.length > 0) {
      showToast('error', 'Cannot Download DGD PDF', `Complete linked Job/HBL/MBL fields first: ${missingDgd.join(', ')}`);
      return;
    }
    const model = buildDgdPrintModel({
      item: ctx,
      dgShipments,
      shipments,
      hbls,
      mbls,
      managedContainers,
      parties,
      vgmDeclarations,
      firmDetails,
      logoUrl: effectiveLogoUrl,
      docPrefix: docPrefixForDgd,
    });
    if (model.vgmMismatch) {
      showToast('error', 'DGD Blocked — VGM Mismatch (Box 12)', model.vgmMismatchMessage);
      return;
    }
    setIsDownloadingPdfId(item.id);
    try {
      const saved = await downloadDgdFormatPdf(model);
      showToast('success', 'DGD Format PDF Downloaded', `${saved} saved in IMO IMDG 5.4 layout.`);
    } catch (err) {
      console.error('DGD PDF download failed:', err);
      showToast('error', 'PDF Generation Failed', 'Opening print view fallback.');
      setActivePrintDoc({ type: 'DGD', data: ctx });
    } finally {
      setIsDownloadingPdfId(null);
    }
  };

  const handleDownloadBlankFormatPdf = async () => {
    setIsDownloadingPdfId('blank-format');
    try {
      const model = buildBlankDgdModel({
        firmDetails,
        logoUrl: effectiveLogoUrl,
      });
      const saved = await downloadDgdFormatPdf(model, 'IMDG_DGD_Declaration_Format.pdf');
      showToast('success', 'Format Sample PDF Downloaded', `${saved} saved.`);
    } catch (err) {
      console.error('Blank DGD PDF download failed:', err);
      showToast('error', 'Download Failed', 'Could not generate blank DGD PDF.');
    } finally {
      setIsDownloadingPdfId(null);
    }
  };

  const filteredDgShipments = dgShipments.filter(d =>
    d.unNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
    d.properShippingName.toLowerCase().includes(searchQuery.toLowerCase()) ||
    d.hblNumber.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredUnDatabase = UN_CATALOG.filter(u =>
    u.unNumber.toLowerCase().includes(unSearch.toLowerCase()) ||
    u.properShippingName.toLowerCase().includes(unSearch.toLowerCase()) ||
    u.imdgClass.includes(unSearch)
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 sm:p-5 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-rose-500/20 text-rose-400">
              <Flame className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-xl font-display font-black text-[#F4EFE6] tracking-tight">
                Dangerous Goods (IMDG) Management
              </h1>
              <p className="text-xs text-[#A8A299]">
                Shipper's declaration (DGD), IMDG segregation check and the line's approval
              </p>
              <p className="text-[11px] text-amber-300 mt-0.5" data-dg-reference-note>{DG_REFERENCE_NOTE}</p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadBlankFormatPdf}
            disabled={isDownloadingPdfId === 'blank-format'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors shadow-sm disabled:opacity-50"
            title="Download blank IMDG Code 5.4 DGD format PDF"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isDownloadingPdfId === 'blank-format' ? 'Generating...' : 'Download Format PDF'}</span>
          </button>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#16263F] rounded-lg">
            <button
              onClick={() => setActiveTab('shipments')}
              className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors ${
                activeTab === 'shipments' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
              }`}
            >
              DG Shipments
            </button>
            <button
              onClick={() => setActiveTab('un_lookup')}
              className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors ${
                activeTab === 'un_lookup' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
              }`}
            >
              UN Database
            </button>
            <button
              onClick={() => setActiveTab('segregation')}
              className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors ${
                activeTab === 'segregation' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
              }`}
            >
              Segregation table
            </button>
            <button
              onClick={() => setActiveTab('dgd_builder')}
              className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors ${
                activeTab === 'dgd_builder' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
              }`}
            >
              + Create DGD
            </button>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Active DG Consignments</span>
            <span className="p-1.5 rounded-lg bg-rose-950/60 text-rose-400">
              <Flame className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-rose-400 font-mono">{dgShipments.length}</span>
          <span className="text-[11px] text-[#A8A299] block mt-1">Hazardous bookings</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Carrier Approved</span>
            <span className="p-1.5 rounded-lg bg-emerald-950/60 text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-emerald-400 font-mono">
            {dgShipments.filter(d => d.status === 'Carrier Approved').length}
          </span>
          <span className="text-[11px] text-emerald-300/80 block mt-1">Ready for vessel loading</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Pending Carrier Approval</span>
            <span className="p-1.5 rounded-lg bg-amber-950/60 text-amber-400">
              <AlertTriangle className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-amber-400 font-mono">
            {dgShipments.filter(d => d.status === 'DGD Submitted').length}
          </span>
          <span className="text-[11px] text-amber-300/80 block mt-1">Awaiting line approval reference</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">UN Database</span>
            <span className="p-1.5 rounded-lg bg-sky-950/60 text-sky-400">
              <FileText className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-sky-400 font-mono">{UN_CATALOG.length} UN Numbers</span>
          <span className="text-[11px] text-[#A8A299] block mt-1">IMDG Code Amendment {firmDetails?.imdgAmendment || '42-24'} • any other UN number can be typed in the DGD Builder</span>
        </div>
      </div>

      {/* Screen 1: DG Shipments List */}
      {activeTab === 'shipments' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm space-y-4">
          <div className="p-3 border-b border-[#1C2D4A] flex justify-between items-center">
            <span className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider">
              Dangerous Goods Manifest Tracking
            </span>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#A8A299]" />
              <input
                type="text"
                placeholder="Search UN number, HBL..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full sm:w-64 pl-9 pr-3 py-1.5 text-xs bg-[#16263F] border border-[#26395A] rounded-lg text-[#F4EFE6] placeholder-[#6E6A64]"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0A1628] text-[#A8A299] border-b border-[#1C2D4A] font-semibold text-[11px]">
                <tr>
                  <th className="p-3.5">UN Number</th>
                  <th className="p-3.5">Proper Shipping Name</th>
                  <th className="p-3.5">Class / PG</th>
                  <th className="p-3.5">Flash Point</th>
                  <th className="p-3.5">House B/L No</th>
                  <th className="p-3.5 text-center">Status</th>
                  <th className="p-3.5">Carrier Approval Ref</th>
                  <th className="p-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A] text-[#F4EFE6]">
                <EmptyRow show={filteredDgShipments.length === 0} colSpan={8} total={dgShipments.length} none="No dangerous goods declarations yet." />
                {filteredDgShipments.map(item => (
                  <tr key={item.id} className="hover:bg-[#16263F]/50 transition-colors">
                    <td className="p-3.5 font-mono">
                      <span className="font-bold text-rose-400 bg-rose-950 px-2 py-0.5 rounded border border-rose-800">
                        {item.unNumber}
                      </span>
                    </td>

                    <td className="p-3.5 font-semibold text-[#F4EFE6]">
                      {item.properShippingName}
                    </td>

                    <td className="p-3.5 font-mono">
                      <span className="font-bold">{item.imdgClass}</span> / PG {item.packingGroup}
                    </td>

                    <td className="p-3.5 font-mono text-zinc-300">
                      {resolveDgFlashPoint(item.unNumber, item.flashPoint, item.imdgClass)}
                    </td>

                    <td className="p-3.5 font-mono text-[#E88B2A] font-bold">
                      {item.hblNumber}
                    </td>

                    <td className="p-3.5 text-center">
                      <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                        item.status === 'Carrier Approved'
                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                          : 'bg-amber-950 text-amber-300 border border-amber-800'
                      }`}>
                        {item.status}
                      </span>
                    </td>

                    <td className="p-3.5 font-mono text-[11px]">
                      {item.carrierApprovalRef ? (
                        <div>
                          <span className="text-emerald-400 font-bold block">{item.carrierApprovalRef}</span>
                          {(item.approvedBy || item.approvedAt) && (
                            <span className="text-[10px] text-[#A8A299] font-sans block">
                              By {item.approvedBy || 'Authorized Officer'}{item.approvedAt ? ` • ${item.approvedAt}` : ''}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-[#6E6A64]">Pending line auth</span>
                      )}
                    </td>

                    <td className="p-3.5 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        onClick={() => {
                          const dgApproved = approvalRequests.some(
                            a => a.entityType === 'DG_RELEASE' && a.status === 'Approved' && (a.entityId === item.id || a.entityReference === item.hblNumber)
                          );
                          if (!item.carrierApprovalRef && !dgApproved) {
                            const alreadyPending = approvalRequests.some(
                              a => a.entityType === 'DG_RELEASE' && a.status === 'Pending' && (a.entityId === item.id || a.entityReference === item.hblNumber)
                            );
                            if (!alreadyPending) {
                              createApprovalRequest({
                                ruleId: 'rule-05',
                                ruleTitle: 'DG Hazmat Cargo Release Approval',
                                entityType: 'DG_RELEASE',
                                entityId: item.id,
                                entityReference: item.hblNumber || item.unNumber,
                                requestedBy: `${currentUser.name} (${currentUser.role})`,
                                requiredRole: 'operations',
                                amountOrPercent: item.grossWeightKg || 0,
                                reason: `DG cargo ${item.unNumber} (${item.imdgClass}) requires carrier line approval reference or authorized release before vessel loading.`,
                              });
                            }
                            showToast(
                              'error',
                              'Loading Gate Blocked! Approval Requested',
                              `Carrier approval missing for ${item.unNumber}. Logged DG_RELEASE approval request — blocked until approved.`
                            );
                          } else {
                            showToast(
                              'success',
                              'Carrier Approval Verified',
                              `${item.carrierApprovalRef ? `Ref: ${item.carrierApprovalRef}` : 'DG_RELEASE approved'}. Container authorized for vessel loading.`
                            );
                          }
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg transition-colors shadow-sm ${
                          item.carrierApprovalRef
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-700 hover:bg-emerald-900'
                            : 'bg-rose-950 text-rose-300 border border-rose-700 hover:bg-rose-900'
                        }`}
                        title="Test Carrier Approval Gate before vessel loading"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>{item.carrierApprovalRef ? 'Gate Passed' : 'Test Gate'}</span>
                      </button>

                      {!item.carrierApprovalRef && (
                        <button
                          onClick={() => {
                            // Fix 11 G2: edit rights on Dangerous Goods (was a role-name check that locked custom roles out)
                            if (!canEditModule(currentUser.role, 'dangerous_goods')) {
                              showToast('error', 'Not allowed', 'Your role cannot record a DG carrier approval.');
                              return;
                            }
                            setApprovalTarget(item);
                            setApprovalRefInput('');
                          }}
                          disabled={!canEditModule(currentUser.role, 'dangerous_goods')}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-sky-400 border border-[#26395A] disabled:opacity-40 disabled:cursor-not-allowed"
                          title={canEditModule(currentUser.role, 'dangerous_goods') ? 'Record shipping line DG approval reference' : 'Your role cannot record a DG carrier approval'}
                        >
                          + Record Line Approval
                        </button>
                      )}

                      <button
                        onClick={() => handleDownloadDgdPdf(item)}
                        disabled={isDownloadingPdfId === item.id}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors shadow-sm disabled:opacity-50"
                        title="Download official IMO IMDG 5.4 Dangerous Goods Declaration PDF"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{isDownloadingPdfId === item.id ? 'PDF...' : 'Download PDF'}</span>
                      </button>

                      <button
                        onClick={() => {
                          const ctx = resolveDgdContext(item);
                          const missingDgd = validateDgdRequiredFields(ctx);
                          if (missingDgd.length > 0) {
                            showToast('error', 'Cannot Generate DGD (DG2)', `Link job/HBL/MBL and complete: ${missingDgd.join(', ')}`);
                            return;
                          }
                          setActivePrintDoc({ type: 'DGD', data: ctx });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-colors shadow-sm"
                        title="Preview and print official IMO Dangerous Goods Declaration"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Print DGD</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => startLineForBox(item)}
                        disabled={!resolveDgdContext(item).containerNumber}
                        title={resolveDgdContext(item).containerNumber ? `Add another DG line to container ${resolveDgdContext(item).containerNumber}` : 'This DG line has no container number'}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] disabled:opacity-40 disabled:cursor-not-allowed"
                        data-dg-add-line
                      >
                        + DG line in this box
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Screen 2: UN Database Lookup */}
      {activeTab === 'un_lookup' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0F1D33] border border-[#26395A] rounded-xl p-3">
            <span className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider">
              Searchable IMDG Code UN Substance Catalog
            </span>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#A8A299]" />
              <input
                type="text"
                placeholder="Search UN number (e.g. UN1230), chemical..."
                value={unSearch}
                onChange={e => setUnSearch(e.target.value)}
                className="w-full sm:w-72 pl-9 pr-3 py-1.5 text-xs bg-[#16263F] border border-[#26395A] rounded-lg text-[#F4EFE6] placeholder-[#6E6A64]"
              />
            </div>
          </div>

          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0A1628] text-[#A8A299] border-b border-[#1C2D4A] font-semibold text-[11px]">
                  <tr>
                    <th className="p-3.5">UN Number</th>
                    <th className="p-3.5">Proper Shipping Name</th>
                    <th className="p-3.5">IMDG Class</th>
                    <th className="p-3.5">Packing Group</th>
                    <th className="p-3.5">Segregation Group</th>
                    <th className="p-3.5">EmS Number</th>
                    <th className="p-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1C2D4A] text-[#F4EFE6]">
                  {filteredUnDatabase.map(item => (
                    <tr key={item.unNumber} className="hover:bg-[#16263F]/50 transition-colors">
                      <td className="p-3.5 font-mono font-bold text-rose-400">
                        {item.unNumber}
                      </td>
                      <td className="p-3.5 font-semibold text-[#F4EFE6]">
                        {item.properShippingName}
                      </td>
                      <td className="p-3.5 font-mono">
                        {item.imdgClass} {item.subsidiaryRisk ? `(${item.subsidiaryRisk})` : ''}
                      </td>
                      <td className="p-3.5 font-mono font-bold text-amber-300">
                        PG {item.packingGroup}
                      </td>
                      <td className="p-3.5 text-[#A8A299]">
                        {item.segregationGroup}
                      </td>
                      <td className="p-3.5 font-mono text-xs text-sky-400">
                        {item.ems}
                      </td>
                      <td className="p-3.5 text-right">
                        <button
                          onClick={() => handleSelectUnItem(item)}
                          className="px-2.5 py-1 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs"
                        >
                          Use in DGD &rarr;
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredUnDatabase.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-4 text-center text-[#A8A299]">
                        {parseTypedUnNumber(unSearch) ? (
                          <span>
                            {parseTypedUnNumber(unSearch)} is not in this list.{' '}
                            <button
                              type="button"
                              onClick={() => {
                                setUnNumber(parseTypedUnNumber(unSearch) || '');
                                setActiveTab('dgd_builder');
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs ml-1"
                            >
                              Enter {parseTypedUnNumber(unSearch)} in the DGD Builder &rarr;
                            </button>
                            <span className="block text-[11px] mt-1">Type its proper shipping name, class and packing group yourself.</span>
                          </span>
                        ) : (
                          <span>No UN number matches. Any UN number can be typed straight into the DGD Builder with its class and packing group.</span>
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Screen 3: LCL Segregation table Checker */}
      {activeTab === 'segregation' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-6 max-w-2xl mx-auto space-y-4">
          <div className="border-b border-[#1C2D4A] pb-3">
            <h2 className="text-base font-bold text-[#F4EFE6] flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-400" />
              <span>IMDG LCL Consolidation Cargo Segregation Checker</span>
            </h2>
            <p className="text-xs text-[#A8A299]">
              Validate chemical compatibility before stuffing multiple hazardous LCL bookings into a shared container.
            </p>
          </div>

          <div className="rounded-xl border border-[#26395A] bg-[#0A1628] p-3 space-y-2 text-xs" data-dg-box-check>
            <label className="text-[#A8A299] block">Check all DG lines in one container:</label>
            <div className="flex flex-wrap gap-2">
              <select value={segBox} onChange={e => { setSegBox(e.target.value); setBoxResults(null); }} className="flex-1 min-w-[180px] bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6] font-mono" data-dg-box-select>
                <option value="">{dgBoxes.size ? 'Pick a container…' : 'No DG lines with a container yet'}</option>
                {Array.from(dgBoxes.entries()).map(([box, lines]) => (
                  <option key={box} value={box}>{box} · {lines.length} DG line{lines.length === 1 ? '' : 's'} ({lines.map(l => l.unNumber).join(', ')})</option>
                ))}
              </select>
              <button type="button" onClick={handleRunBoxSegregation} disabled={!segBox} className="px-4 py-2 rounded-xl bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs disabled:opacity-40" data-dg-box-run>
                Check this container
              </button>
            </div>
            {boxResults && (
              boxResults.length === 0 ? (
                <p className="text-[#A8A299]">This container has one DG line; there is nothing to compare.</p>
              ) : (
                <ul className="space-y-1.5" data-dg-box-results>
                  {boxResults.map((r, i) => (
                    <li key={i} className={`p-2.5 rounded-lg border ${r.severity === 'INCOMPATIBLE' ? 'bg-rose-950/60 border-rose-800 text-rose-200' : r.severity === 'CAUTION' ? 'bg-amber-950/60 border-amber-800 text-amber-200' : 'bg-[#16263F] border-[#26395A] text-[#F4EFE6]'}`}>
                      <span className="font-mono font-bold">{r.a} + {r.b}:</span> {r.message}
                    </li>
                  ))}
                </ul>
              )
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="text-[#A8A299] block mb-1">Cargo Item A (UN Number):</label>
                <input
                  list="dg-seg-un-list"
                  value={itemA}
                  onChange={e => setItemA(e.target.value.toUpperCase())}
                  placeholder="Type or pick a UN number, e.g. UN1263"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6] font-mono"
                />
              </div>

              <div>
                <label className="text-[#A8A299] block mb-1">Cargo Item B (UN Number):</label>
                <input
                  list="dg-seg-un-list"
                  value={itemB}
                  onChange={e => setItemB(e.target.value.toUpperCase())}
                  placeholder="Type or pick a UN number, e.g. UN1830"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6] font-mono"
                />
                <datalist id="dg-seg-un-list">
                  {UN_CATALOG.map(u => (
                    <option key={u.unNumber} value={u.unNumber}>{u.properShippingName} (Class {u.imdgClass})</option>
                  ))}
                </datalist>
              </div>
          </div>

          <button
            onClick={handleRunSegregation}
            className="w-full py-2.5 rounded-xl bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs"
          >
            Run IMDG Table 7.2.4 Segregation Check
          </button>

          {segregationResult && (
            <div className={`p-4 rounded-xl border text-xs leading-relaxed ${
              segregationSeverity === 'INCOMPATIBLE'
                ? 'bg-rose-950/60 border-rose-800 text-rose-200'
                : segregationSeverity === 'CAUTION' || !segregationSeverity
                ? 'bg-amber-950/60 border-amber-800 text-amber-200'
                : 'bg-emerald-950/60 border-emerald-800 text-emerald-200'
            }`}>
              <div className="flex items-center gap-2 font-bold mb-1">
                {segregationSeverity !== 'COMPATIBLE' ? <ShieldAlert className="w-4 h-4 text-rose-400" /> : <ShieldCheck className="w-4 h-4 text-emerald-400" />}
                <span>Assessment Outcome</span>
              </div>
              <p>{segregationResult}</p>
            </div>
          )}
        </div>
      )}

      {/* Screen 4: DGD Generator */}
      {activeTab === 'dgd_builder' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-6 max-w-2xl mx-auto space-y-4">
          <div className="border-b border-[#1C2D4A] pb-3">
            <h2 className="text-base font-bold text-[#F4EFE6] flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#E88B2A]" />
              <span>Shipper's Declaration for Dangerous Goods (DGD Generator)</span>
            </h2>
            <p className="text-xs text-[#A8A299]">
              Follows the layout of the IMO dangerous goods declaration form
            </p>
          </div>

          <form onSubmit={handleCreateDgd} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[#A8A299] block mb-1">Link Existing House B/L:</label>
                <select
                  value={selectedHblNo}
                  onChange={e => {
                    const hNo = e.target.value;
                    setSelectedHblNo(hNo);
                    setHblNumber(hNo);
                    const matched = hbls.find(h => h.hblNumber === hNo);
                    if (matched?.containers?.[0]) {
                      const cType = matched.containers[0].containerType || "20'GP";
                      setContainerNumber(matched.containers[0].containerNumber || '');
                      setContainerType(cType);
                      const specTare = getEquipmentSpec(cType)?.tareKg;
                      if (specTare) setTareKg(specTare);
                    }
                    if (matched?.netWeightKg) setNetQuantityKg(matched.netWeightKg);
                    if (matched?.grossWeightKg) setGrossWeightInputKg(matched.grossWeightKg);
                  }}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                >
                  <option value="">-- Optional: Pick Booking HBL --</option>
                  {/* Round 11c fix 2 (Part 1.7): DG declarations are an export flow; list only HBLs linked to export jobs. */}
                  {hbls.filter(h => {
                    const linkedJob = shipments.find(s => s.id === h.shipmentId || s.hblNo === h.hblNumber);
                    return !linkedJob || linkedJob.jobType !== 'Import';
                  }).map(h => (
                    <option key={h.id} value={h.hblNumber}>
                      {h.hblNumber} — {h.shipperName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Associated House B/L *</label>
                <input
                  type="text"
                  required
                  value={hblNumber}
                  onChange={e => setHblNumber(e.target.value)}
                  placeholder="House B/L number"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[#A8A299] block mb-1">UN Number *</label>
                <input
                  type="text"
                  required
                  value={unNumber}
                  list="dg-un-numbers"
                  placeholder="UN#### (any UN number)"
                  onChange={e => {
                    const val = e.target.value.toUpperCase();
                    setUnNumber(val);
                    const spec = getDgSubstanceSpec(val);
                    if (spec) {
                      setProperShippingName(spec.properShippingName);
                      setImdgClass(spec.imdgClass);
                      setSubsidiaryRisk(spec.subsidiaryRisk || '');
                      setPackingGroup(spec.packingGroup);
                      setSegGroup(segGroupLabel(spec.segregationGroup));
                      setEmsNumber(spec.ems || '');
                      setMarinePollutant(Boolean(spec.marinePollutant));
                      setFlashPoint(spec.flashPoint);
                    }
                  }}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono text-rose-400 font-bold"
                />
                <datalist id="dg-un-numbers">
                  {UN_CATALOG.map(u => (
                    <option key={u.unNumber} value={u.unNumber}>{u.properShippingName}</option>
                  ))}
                </datalist>
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Container # (ISO 6346)</label>
                <input
                  type="text"
                  value={containerNumber}
                  onChange={e => setContainerNumber(e.target.value.toUpperCase())}
                  placeholder="e.g., TGHU4512070"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Equipment Type</label>
                <select
                  value={containerType}
                  onChange={e => {
                    const nextType = e.target.value;
                    setContainerType(nextType);
                    const nextSpec = getEquipmentSpec(nextType);
                    if (nextSpec?.tareKg) setTareKg(nextSpec.tareKg);
                  }}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                >
                  {CONTAINER_TYPES.map(ct => (
                    <option key={ct.code} value={ct.code}>{ct.code} (Max payload {ct.maxPayloadKg.toLocaleString()} KG)</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[#A8A299] block mb-1">Proper Shipping Name (PSN) *</label>
                <input
                  type="text"
                  required
                  value={properShippingName}
                  onChange={e => setProperShippingName(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-bold"
                />
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Technical Name (for N.O.S., optional)</label>
                <input
                  type="text"
                  value={technicalName}
                  onChange={e => setTechnicalName(e.target.value)}
                  placeholder="Printed in brackets on Box 7"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="text-[#A8A299] block mb-1">IMDG Class:</label>
                <input
                  type="text"
                  required
                  value={imdgClass}
                  onChange={e => setImdgClass(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Subsidiary risk (optional)</label>
                <input
                  type="text"
                  value={subsidiaryRisk}
                  data-dg-subsidiary-risk
                  onChange={e => setSubsidiaryRisk(e.target.value)}
                  placeholder="e.g. 8 or 6.1"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">
                  Packing Group {!isPackingGroupExempt(imdgClass) ? '*' : '(Optional for Class 2/7)'}
                </label>
                <select
                  value={packingGroup}
                  required={!isPackingGroupExempt(imdgClass)}
                  data-dg-packing-group
                  onChange={e => setPackingGroup(e.target.value as any)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                >
                  <option value="">— Select packing group —</option>
                  <option value="I">PG I (Great Danger)</option>
                  <option value="II">PG II (Medium Danger)</option>
                  <option value="III">PG III (Minor Danger)</option>
                </select>
                {(() => {
                  const ref = getDgSubstanceSpec(unNumber) || UN_CATALOG.find(u => u.unNumber === unNumber.trim().toUpperCase());
                  return ref?.packingGroupNote ? <p className="text-[10px] text-amber-300 mt-1" data-dg-pg-note>{ref.unNumber}: {ref.packingGroupNote}. Pick it.</p> : null;
                })()}
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">
                  Flash Point (°C c.c.) {isFlashPointRequired(imdgClass, subsidiaryRisk) ? '*' : ''}
                </label>
                <input
                  type="text"
                  required={isFlashPointRequired(imdgClass)}
                  value={flashPoint}
                  onChange={e => setFlashPoint(e.target.value)}
                  placeholder={isFlashPointRequired(imdgClass) ? 'e.g. 23' : 'Optional unless Class 3'}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[#A8A299] block mb-1">Segregation group (IMDG 3.1.4)</label>
                <select value={segGroup} onChange={e => setSegGroup(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" data-dg-seg-group>
                  <option value="">None / not listed</option>
                  {IMDG_SEGREGATION_GROUPS.map(g => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              {needsControlTemperature(imdgClass) && (
                <>
                  <div>
                    <label className="text-[#A8A299] block mb-1">Control temperature (°C)</label>
                    <input type="text" value={controlTemp} onChange={e => setControlTemp(e.target.value)} placeholder="For 4.1 self-reactive / 5.2" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono" data-dg-control-temp />
                  </div>
                  <div>
                    <label className="text-[#A8A299] block mb-1">Emergency temperature (°C)</label>
                    <input type="text" value={emergencyTemp} onChange={e => setEmergencyTemp(e.target.value)} placeholder="For 4.1 self-reactive / 5.2" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono" data-dg-emergency-temp />
                  </div>
                </>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-[#A8A299] block mb-1">Net Cargo Qty (KG) *</label>
                <input
                  type="number"
                  required
                  value={netQuantityKg || ''}
                  onChange={e => setNetQuantityKg(Number(e.target.value))}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Gross Mass (KG) *</label>
                <input
                  type="number"
                  required
                  value={grossWeightInputKg || ''}
                  onChange={e => setGrossWeightInputKg(Number(e.target.value))}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">24-Hour Emergency Response Phone:</label>
                <input
                  type="text"
                  required
                  value={emergencyContact}
                  onChange={e => setEmergencyContact(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
            </div>

            <div data-dg-ems-packages className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[#A8A299] block mb-1">EmS (Emergency Schedule) *</label>
                <input
                  type="text"
                  required
                  value={emsNumber}
                  onChange={e => setEmsNumber(e.target.value)}
                  placeholder="e.g. F-E, S-D"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Package Count *</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={packageCount}
                  onChange={e => setPackageCount(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Package Type *</label>
                <input
                  type="text"
                  required
                  value={packageKind}
                  onChange={e => setPackageKind(e.target.value)}
                  placeholder="e.g. Steel drums 220L"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[#A8A299] block mb-1">Marine Pollutant *</label>
                <select
                  value={marinePollutant ? 'Yes' : 'No'}
                  onChange={e => setMarinePollutant(e.target.value === 'Yes')}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                >
                  <option value="No">No</option>
                  <option value="Yes">Yes (MARINE POLLUTANT)</option>
                </select>
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">LQ / EQ *</label>
                <select
                  value={lqEq}
                  onChange={e => setLqEq(e.target.value as 'No' | 'LQ' | 'EQ')}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                >
                  <option value="No">No</option>
                  <option value="LQ">LQ (Limited Quantity)</option>
                  <option value="EQ">EQ (Excepted Quantity)</option>
                </select>
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Container Tare (KG) *</label>
                <input
                  type="number"
                  min={1}
                  value={tareKg || ''}
                  onChange={e => setTareKg(Number(e.target.value))}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-dg-declarations>
              <div>
                <label className="text-[#A8A299] block mb-1">Shipper's declaration: name / status of declarant</label>
                <input type="text" value={declarantName} onChange={e => setDeclarantName(e.target.value)} placeholder="Name of the person signing" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" />
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Shipper's declaration: place and date</label>
                <input type="text" value={declarantPlaceDate} onChange={e => setDeclarantPlaceDate(e.target.value)} placeholder="e.g. Gandhidham, 23-Dec-2026" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" />
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Container packing certificate: name of packer</label>
                <input type="text" value={packerName} onChange={e => setPackerName(e.target.value)} placeholder="Name of the person who packed the box" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" />
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Container packing certificate: place and date</label>
                <input type="text" value={packerPlaceDate} onChange={e => setPackerPlaceDate(e.target.value)} placeholder="e.g. Morbi, 22-Dec-2026" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" />
              </div>
            </div>

            {linesInThisBox.length > 0 && (
              <div className="rounded-lg border border-sky-800 bg-sky-950/40 px-3 py-2 text-[11px] text-sky-200" data-dg-box-lines>
                Container {containerNumber.trim().toUpperCase()} already has {linesInThisBox.length} DG line{linesInThisBox.length === 1 ? '' : 's'} ({linesInThisBox.map(l => l.unNumber).join(', ')}). This one is saved as line {linesInThisBox.length + 1} and printed on the same DGD.
              </div>
            )}

            <div className="rounded-lg bg-[#0A1628] border border-[#26395A] px-3 py-2 text-[11px] text-[#A8A299] flex flex-wrap items-center justify-between gap-2">
              <span>Air Transport Limits: <strong className="text-[#F4EFE6]">Not applicable - sea transport</strong></span>
              <span>
                Box 12 Gross incl. Tare:{' '}
                <strong className="text-emerald-400 font-mono">
                  {(Number(tareKg || 0) + Number(grossWeightInputKg || 0)).toLocaleString('en-IN')} KG
                </strong>
              </span>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#1C2D4A]">
              <button
                type="button"
                onClick={() => setActiveTab('shipments')}
                className="px-4 py-2 rounded-xl bg-[#16263F] text-xs font-semibold text-[#A8A299]"
              >
                Cancel
              </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs"
                >
                  Generate DGD &amp; Submit to Carrier
                </button>
              </div>
            </form>
          </div>
        )}

      {/* Carrier DG Approval Reference Modal (DG1) */}
      {approvalTarget && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl text-xs">
            <div className="flex justify-between items-center pb-2 border-b border-[#1C2D4A]">
              <h3 className="font-bold text-sm text-[#F4EFE6]">Record Carrier Hazmat Approval</h3>
              <button type="button" onClick={() => setApprovalTarget(null)} className="text-[#A8A299] hover:text-[#F4EFE6]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[#A8A299]">
              HBL: <strong className="text-[#E88B2A] font-mono">{approvalTarget.hblNumber}</strong> • {approvalTarget.unNumber} ({approvalTarget.properShippingName})
            </p>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Unique Carrier Approval Reference *</label>
              <input
                type="text"
                value={approvalRefInput}
                onChange={e => setApprovalRefInput(e.target.value.toUpperCase())}
                placeholder="e.g. MSC-DG-2026-88412"
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 font-mono font-bold text-[#F4EFE6]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#1C2D4A]">
              <button
                type="button"
                onClick={() => setApprovalTarget(null)}
                className="px-3 py-1.5 rounded bg-[#16263F] text-[#A8A299]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const refClean = approvalRefInput.trim().toUpperCase();
                  if (!refClean) {
                    showToast('error', 'Approval Ref Required', 'Enter the exact written approval reference from the ocean carrier.');
                    return;
                  }
                  const duplicate = dgShipments.some(
                    d => d.id !== approvalTarget.id && (d.carrierApprovalRef || '').toUpperCase() === refClean
                  );
                  if (duplicate) {
                    showToast('error', 'Duplicate Approval Ref', `Reference ${refClean} is already assigned to another DG shipment.`);
                    return;
                  }
                  const nowIso = formatLocalDateTimeISO().replace('T', ' ');
                  updateDgShipment(approvalTarget.id, {
                    carrierApprovalRef: refClean,
                    status: 'Carrier Approved',
                    approvedBy: currentUser.name,
                    approvedAt: nowIso
                  });
                  addAuditLog(
                    'Recorded DG Carrier Approval',
                    'Dangerous Goods',
                    approvalTarget.hblNumber,
                    `Carrier Ref ${refClean} approved by ${currentUser.name} (${currentUser.role}) at ${nowIso}`
                  );
                  showToast('success', 'Carrier Approval Recorded', `Ref ${refClean} approved by ${currentUser.name} and persisted.`);
                  setApprovalTarget(null);
                }}
                className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold"
              >
                Save Line Approval
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
