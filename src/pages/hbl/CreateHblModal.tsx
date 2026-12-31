import { DuplicateNote } from '../../components/common/DuplicateNote';
import { firmPlaceOfIssue } from '../../lib/siToHbl';
import { askYesNo } from '../../lib/questionDialog';
import { usePermission } from '../../utils/usePermission';
import { canonicalPackageKind } from '../../lib/packageKind';
import { enteredNetWeight, printable } from '../../lib/printFacts';
import { resolveUsesOfProduct } from '../../lib/usesOfProduct';
import { getLoadedHs, loadHsList, onHsLoaded } from '../../lib/fullLists';
import { hblIssueProblem, hblStepProblem, resolveHblStepJump } from '../../lib/hblStepChecks';
import React, { useEffect, useState } from 'react';
import { demoSample, isNewTenantWorkspace } from '../../lib/tenantWorkspace';
import { PLAIN_TEXT_INPUT_PROPS } from '../../utils/plainTextInput';
import { useApp } from '../../context/AppContext';
import { Modal } from '../../components/common/Modal';
import {
  HBL,
  HblContainerItem,
  HblShippingBill,
  HblCommercialInvoice,
  HblBatchSpec,
  FreeDaysType
} from '../../types';
import {
  FileText,
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  Printer,
  Plus,
  Trash2,
  AlertCircle,
  Check
} from 'lucide-react';
import { EQUIPMENT_MASTER, getEquipmentSpec, generateIndustryHblNumber } from '../../utils/equipmentMaster';
import { getPortDisplayName, sanitizePortText } from '../../utils/portUtils';
import { validateISO6346 } from '../../utils/validators';
import { containerNeededMessage } from '../../lib/containerRequired';
import { formatDateStandard, getSystemDate } from '../../utils/systemClock';
import { findExistingHbls, duplicateHblWarning } from '../../lib/hblDuplicate';

interface CreateHblModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CreateHblModal: React.FC<CreateHblModalProps> = ({ isOpen, onClose }) => {
  const {
    addHBL,
    hbls,
    shipments,
    parties,
    currentUser,
    firmDetails,
    numberingConfig,
    previewDocNumber,
    ensureNumberingPrefix,
    addAuditLog,
    setActivePrintDoc,
    showToast
  } = useApp();
  const perm = usePermission();

  const [step, setStep] = useState(1);
  const [creationMode, setCreationMode] = useState<'shipment' | 'custom'>('shipment');
  // Round 11c (C2): a new HBL opens EMPTY - no first job is pre-selected, no last record's data is carried over.
  const [selectedShipmentId, setSelectedShipmentId] = useState('');
  const [confirmSecondHbl, setConfirmSecondHbl] = useState(false);

  const shipment = shipments.find(s => s.id === selectedShipmentId);
  const slotOperators = parties.filter(p => !p.deleted_at && !p.isSelf && (p.type === 'Slot Operator' || p.type === 'Carrier'));
  const coloaders = parties.filter(p => !p.deleted_at && !p.isSelf && (p.type === 'Co-Loader' || p.type === 'Overseas Agent'));

  // Step 1: Routing (B-2 POD vs FPOD), Parties & Slot Operator / Co-Loader (B-8)
  const [parentMblNumber, setParentMblNumber] = useState(shipment?.mblNo || '');
  const [placeOfIssue, setPlaceOfIssue] = useState(() => {
    const place = firmPlaceOfIssue(firmDetails);
    return place ? `${place}, India` : demoSample('Gandhidham, Gujarat, India', '');
  });

  const [shipperName, setShipperName] = useState(shipment?.shipperName || ''); // Fix 11 I2: no sample shipper prefilled
  const [shipperAddress, setShipperAddress] = useState(shipment?.shipperAddress || demoSample('Plot 48, GIDC Phase II, Morbi, Gujarat 363641, India', ''));
  const [consigneeText, setConsigneeText] = useState(
    shipment ? `${demoSample('TO ORDER OF DEUTSCHE BANK AG', shipment.consigneeName)}\n${shipment.consigneeAddress}` : demoSample('TO ORDER OF DEUTSCHE BANK AG\nHamburg, Germany', '')
  );
  const [notifyParty, setNotifyParty] = useState(
    shipment ? `${shipment.consigneeName}\n${shipment.consigneeAddress}` : demoSample('SAME AS CONSIGNEE', '')
  );

  const [vesselName, setVesselName] = useState(shipment?.vesselName || demoSample('MSC JADE', ''));
  const [voyageNumber, setVoyageNumber] = useState(shipment?.voyageNumber || demoSample('437W', ''));
  const [placeOfReceipt, setPlaceOfReceipt] = useState(shipment?.placeOfReceipt || demoSample('Morbi, Gujarat, India', ''));
  const [polCode, setPolCode] = useState(shipment?.polCode || demoSample('INMUN', ''));
  const [polName, setPolName] = useState(getPortDisplayName(shipment?.polName, shipment?.polCode || demoSample('INMUN', '')));
  const [podCode, setPodCode] = useState(shipment?.podCode || demoSample('DEHAM', ''));
  const [podName, setPodName] = useState(getPortDisplayName(shipment?.podName, shipment?.podCode || demoSample('DEHAM', '')));
  const [fpodCode, setFpodCode] = useState(shipment?.fpodCode || shipment?.podCode || demoSample('DEHAM', ''));
  const [fpodName, setFpodName] = useState(sanitizePortText(shipment?.fpodName || shipment?.placeOfDelivery || shipment?.podName || ''));
  const [placeOfDelivery, setPlaceOfDelivery] = useState(sanitizePortText(shipment?.placeOfDelivery || shipment?.fpodName || ''));

  const [slotOperatorName, setSlotOperatorName] = useState(shipment?.slotOperatorName || slotOperators[0]?.name || demoSample('Diamond Maritime FZC', ''));
  const [coloadFromName, setColoadFromName] = useState(shipment?.coloadFromPartyName || '');
  const destAgents = parties.filter(p => !p.deleted_at && !p.isSelf && (p.type === 'Overseas Agent' || p.type === 'Shipping Agent'));
  const [selectedDestAgentId, setSelectedDestAgentId] = useState<string>(shipment?.agentId || '');

  // Industry B/L Numbering Preview (B-7)
  // A company with no numbering prefix yet gets an empty number box; it is asked for the prefix when it saves.
  const hasHblPrefix = Boolean((numberingConfig.hblPrefix || '').trim());
  // Round 11c fix 2 (Part 2.3): the HBL number is built only after a POD is chosen (the industry format needs it).
  // A blank POD leaves the number empty; it fills in once the POD is set.
  // Fix 11 B6: a hint only (the next number if nobody else issues first); the server gives the real number on save
  const [hblNumber, setHblNumber] = useState(() => {
    if (!hasHblPrefix) return '';
    const effectivePod = shipment?.fpodCode || shipment?.podCode || '';
    if (!effectivePod) return '';
    return previewDocNumber('HBL', null, { polCode: shipment?.polCode || '', fpodCode: effectivePod });
  });

  // Step 2: Multi-Container Array (B-1)
  const [hblContainers, setHblContainers] = useState<HblContainerItem[]>(() => {
    if (shipment?.containers && shipment.containers.length > 0) {
      return shipment.containers.map((c, idx) => {
        const spec = getEquipmentSpec(c.equipmentType);
        const gross = c.grossWeight || demoSample(24800, 0);
        return {
          id: `cntr-row-${idx}`,
          containerNumber: c.containerNumber || demoSample('MSKU2345671', ''),
          isoSizeType: spec.isoCode,
          containerType: spec.type,
          sealNumber: c.sealNumber || demoSample('KL789412', ''),
          tareKg: spec.tareKg,
          packageCount: Math.round((shipment.packagesCount || demoSample(450, 0)) / shipment.containers.length),
          packageDescription: (canonicalPackageKind(shipment.packageType) || 'Packages').toUpperCase(),
          grossWeightKg: gross,
          // Net weight is shown only when it was entered; never worked out as a share of gross or of the box size
          netWeightKg: enteredNetWeight(shipment.grossWeight, shipment.netWeight) > 0 ? Math.round(enteredNetWeight(shipment.grossWeight, shipment.netWeight) / shipment.containers.length) : 0,
          volumeCbm: Number(shipment.volumeCbm) > 0 ? Number((Number(shipment.volumeCbm) / shipment.containers.length).toFixed(1)) : demoSample(58.4, 0),
          vgmKg: 0,
          vgmMethod: 'Method 1'
        };
      });
    }
    if (isNewTenantWorkspace()) {
      // A new company starts with one empty container row (no sample box, weights or seal)
      return [
        {
          id: 'cntr-row-0', containerNumber: '', isoSizeType: '45G1', containerType: "40'HC", sealNumber: '',
          tareKg: 3950, packageCount: 0, packageDescription: '', grossWeightKg: 0, netWeightKg: 0, volumeCbm: 0,
          vgmKg: 3950, vgmMethod: 'Method 1'
        }
      ];
    }
    return [
      {
        id: 'cntr-row-0',
        containerNumber: 'MSKU2345671',
        isoSizeType: '45G1',
        containerType: "40'HC",
        sealNumber: 'KL789412',
        tareKg: 3950,
        packageCount: 450,
        packageDescription: 'WOODEN CRATES',
        grossWeightKg: 24800,
        netWeightKg: 23800,
        volumeCbm: 64.5,
        vgmKg: 28750,
        vgmMethod: 'Method 1'
      }
    ];
  });

  // Cargo & Structured Facts (B-4 & B-9)
  const [cargoDescription, setCargoDescription] = useState(shipment?.cargoDescription || demoSample('POLISHED PORCELAIN CERAMIC TILES', ''));
  // Round 11c (C2): warn when the job, or the same shipper + goods, already has an HBL
  const existingForJob = findExistingHbls(hbls, { shipmentId: creationMode === 'shipment' ? selectedShipmentId : '', shipperName, cargoDescription });
  const [hsCodesInput, setHsCodesInput] = useState(shipment?.hsCodes?.join(', ') || shipment?.hsCode || demoSample('69089090', ''));
  // B1: "Uses of Product" is prefilled from the HS code description when empty, and stays editable
  const [usesOfProduct, setUsesOfProduct] = useState(
    shipment?.usesOfProduct || resolveUsesOfProduct('', shipment?.hsCodes || shipment?.hsCode).toUpperCase() || demoSample('COMMERCIAL USE', '')
  );
  // Fix 11 I2: the description comes from the full HS list (loaded on demand), not a built-in sample list
  const [hsTick, setHsTick] = useState(0);
  useEffect(() => { if (!getLoadedHs()) void loadHsList(); return onHsLoaded(() => setHsTick(t => t + 1)); }, []);
  useEffect(() => {
    if (usesOfProduct.trim()) return;
    const fromHs = resolveUsesOfProduct('', hsCodesInput);
    if (fromHs) setUsesOfProduct(fromHs.toUpperCase());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hsCodesInput, hsTick]);
  const [usedInIndustry, setUsedInIndustry] = useState(shipment?.usedInIndustry || '-');
  const [commodityClass, setCommodityClass] = useState<'GENERAL' | 'HAZARDOUS'>(
    shipment?.isHazardous ? 'HAZARDOUS' : (shipment?.commodityClass || 'GENERAL')
  );
  const [marksAndNumbers, setMarksAndNumbers] = useState(shipment?.marksAndNumbers || demoSample('KC / HAM / 2026\nMUNDRA-EXP\nAS PER INVOICE', ''));

  const [shippingBills, setShippingBills] = useState<HblShippingBill[]>(
    shipment?.shippingBills && shipment.shippingBills.length > 0
      ? shipment.shippingBills
      : [{ sbNo: shipment?.shippingBillNo || '', sbDate: shipment?.shippingBillDate || formatDateStandard(getSystemDate()), leoDate: shipment?.leoDate || '', scheme: 'RoDTEP' }]
  );

  const [commercialInvoices, setCommercialInvoices] = useState<HblCommercialInvoice[]>(
    shipment?.commercialInvoices && shipment.commercialInvoices.length > 0
      ? shipment.commercialInvoices
      : [{ invoiceNo: demoSample('EXP/26-27/101', ''), invoiceDate: formatDateStandard(getSystemDate()), poNo: shipment?.referenceNo || demoSample('PO-9289', ''), poDate: '' }]
  );

  const [batchSpec, setBatchSpec] = useState<HblBatchSpec>({ batchNo: '', mfgDate: '', expiryDate: '', packingSpec: '' });

  // Free Days Structured (B-5) & Freight synced from Shipment (H2)
  const deriveShipmentFreightUSD = (shp?: typeof shipment) => {
    if (!shp?.charges?.length) return 0;
    // A5: the job's own saved rate; 0 when none (INR charges are not back-converted rather than using a silent 84.25).
    const fx = Number(shp.roe || shp.exchangeRate) || 0;
    return Math.round(
      shp.charges.filter(c => !c.isCost).reduce((sum, c) => {
        const amt = c.sellRate ?? c.amount ?? 0;
        const ccy = c.sellCurrency ?? c.currency;
        return sum + (ccy === 'USD' ? amt : (fx > 0 ? amt / fx : 0));
      }, 0)
    );
  };
  const [freeDaysQty, setFreeDaysQty] = useState<number>(shipment?.freeDaysQty ?? demoSample(14, 0));
  const [freeDaysType, setFreeDaysType] = useState<FreeDaysType>(shipment?.freeDaysType || 'DETENTION_AT_DESTINATION');
  const [freightTerm, setFreightTerm] = useState<'Prepaid' | 'Collect'>('Prepaid');
  const [freightAmountUSD, setFreightAmountUSD] = useState<number>(() => deriveShipmentFreightUSD(shipment));

  const generatedFreeDaysText = `${String(freeDaysQty).padStart(2, '0')} DAYS FREE ${
    freeDaysType === 'LINE_DETENTION_AT_DESTINATION'
      ? 'LINE DETENTION AT DESTINATION'
      : freeDaysType === 'COMBINED_DEM_DET'
      ? 'COMBINED DEMURRAGE & DETENTION'
      : 'DETENTION AT DESTINATION'
  }`;

  // Sync when shipment selection changes
  const handleShipmentSelect = (sId: string) => {
    setSelectedShipmentId(sId);
    const selected = shipments.find(s => s.id === sId);
    if (selected) {
      setShipperName(selected.shipperName);
      setShipperAddress(selected.shipperAddress);
      setConsigneeText(`${selected.consigneeName}\n${selected.consigneeAddress}`);
      setNotifyParty('SAME AS CONSIGNEE');
      setVesselName(selected.vesselName);
      setVoyageNumber(selected.voyageNumber);
      setPlaceOfReceipt(selected.placeOfReceipt);
      setPolCode(selected.polCode || demoSample('INMUN', ''));
      setPolName(getPortDisplayName(selected.polName, selected.polCode || demoSample('INMUN', '')));
      setPodCode(selected.podCode || demoSample('DEHAM', ''));
      setPodName(getPortDisplayName(selected.podName, selected.podCode || demoSample('DEHAM', '')));
      setFpodCode(selected.fpodCode || selected.podCode || demoSample('DEHAM', ''));
      setFpodName(sanitizePortText(selected.fpodName || selected.placeOfDelivery || selected.podName));
      setPlaceOfDelivery(sanitizePortText(selected.placeOfDelivery || selected.fpodName || selected.podName));
      setParentMblNumber(selected.mblNo || '');
      setCargoDescription(selected.cargoDescription || demoSample('GENERAL MERCHANDISE', ''));
      setHsCodesInput(selected.hsCodes?.join(', ') || selected.hsCode || demoSample('69089090', ''));
      setUsesOfProduct(selected.usesOfProduct || resolveUsesOfProduct('', selected.hsCodes || selected.hsCode).toUpperCase());
      setMarksAndNumbers(selected.marksAndNumbers || demoSample('AS PER INVOICE', ''));
      setFreightAmountUSD(deriveShipmentFreightUSD(selected));
      setFreeDaysQty(selected.freeDaysQty ?? demoSample(14, 0));
      setFreeDaysType(selected.freeDaysType || 'DETENTION_AT_DESTINATION');
      // Round 11c fix 2 (Part 2.3): build the HBL number only after a POD is chosen.
      setHblNumber((() => {
        if (!hasHblPrefix) return '';
        const effectivePod = selected.fpodCode || selected.podCode || '';
        if (!effectivePod) return '';
        return previewDocNumber('HBL', null, { polCode: selected.polCode || '', fpodCode: effectivePod });
      })());

      if (selected.containers && selected.containers.length > 0) {
        setHblContainers(
          selected.containers.map((c, idx) => {
            const spec = getEquipmentSpec(c.equipmentType);
            const gross = c.grossWeight || demoSample(24000, 0);
            return {
              id: `cntr-row-${idx}-${Date.now()}`,
              containerNumber: c.containerNumber,
              isoSizeType: spec.isoCode,
              containerType: spec.type,
              sealNumber: c.sealNumber,
              tareKg: spec.tareKg,
              packageCount: Math.round((selected.packagesCount || demoSample(450, 0)) / selected.containers.length),
              packageDescription: (canonicalPackageKind(selected.packageType) || 'Packages').toUpperCase(),
              grossWeightKg: gross,
              netWeightKg: enteredNetWeight(selected.grossWeight, selected.netWeight) > 0 ? Math.round(enteredNetWeight(selected.grossWeight, selected.netWeight) / selected.containers.length) : 0,
              volumeCbm: Number((selected.volumeCbm / selected.containers.length).toFixed(1)) || demoSample(50, 0),
              vgmKg: 0,
              vgmMethod: 'Method 1'
            };
          })
        );
      }
    }
  };

  const addContainerRow = () => {
    const spec = getEquipmentSpec("40'HC");
    setHblContainers(prev => [
      ...prev,
      {
        id: `cntr-row-${Date.now()}`,
        containerNumber: '',
        isoSizeType: spec.isoCode,
        containerType: spec.type,
        sealNumber: '',
        tareKg: spec.tareKg,
        packageCount: 0,
        packageDescription: 'CARTONS',
        grossWeightKg: 0,
        netWeightKg: 0,
        volumeCbm: 0,
        vgmKg: spec.tareKg,
        vgmMethod: 'Method 1'
      }
    ]);
  };

  const getDefaultCbmForType = (containerType?: string): number => {
    const upper = (containerType || '').toUpperCase();
    if (upper.includes('45')) return 86.0;
    if (upper.includes('40') && upper.includes('HC')) return 68.0;
    if (upper.includes('40')) return 67.0;
    return 33.0;
  };

  const updateContainerRow = (idx: number, patch: Partial<HblContainerItem>) => {
    setHblContainers(prev =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const merged = { ...row, ...patch };
        if (patch.containerType) {
          const spec = getEquipmentSpec(patch.containerType);
          merged.isoSizeType = spec.isoCode;
          merged.tareKg = spec.tareKg;
          if (!merged.volumeCbm || merged.volumeCbm <= 0) {
            merged.volumeCbm = getDefaultCbmForType(patch.containerType);
          }
        }
        const gross = Number(merged.grossWeightKg) || 0;
        const tare = Number(merged.tareKg) || getEquipmentSpec(merged.containerType).tareKg;
        merged.vgmKg = 0; // the VGM comes from the VGM record, never worked out here
        return merged;
      })
    );
  };

  const removeContainerRow = (idx: number) => {
    if (hblContainers.length <= 1) return;
    setHblContainers(prev => prev.filter((_, i) => i !== idx));
  };

  // Validate all ISO 6346 container numbers
  // H1: a blank number is allowed on a DRAFT; a typed number must still pass; the final issue needs every number.
  const invalidContainers = hblContainers.filter(c => c.containerNumber.trim() && !validateISO6346(c.containerNumber).isValid);
  const blankContainers = hblContainers.filter(c => !c.containerNumber.trim());

  // Totals aggregated across all containers (B-1)
  const totalPackages = hblContainers.reduce((s, c) => s + (Number(c.packageCount) || 0), 0);
  const totalGrossKg = hblContainers.reduce((s, c) => s + (Number(c.grossWeightKg) || 0), 0);
  const totalNetKg = hblContainers.reduce((s, c) => s + (Number(c.netWeightKg) || 0), 0);
  const totalCbm = Number(hblContainers.reduce((s, c) => s + (Number(c.volumeCbm) || 0), 0).toFixed(2));

  // ── Required-field checks shared by "Continue", the step tabs and the Issue buttons (src/lib/hblStepChecks.ts) ──
  const chosenDestAgentForCheck = destAgents.find(a => a.id === selectedDestAgentId);
  const hblFacts = {
    shipperName,
    consigneeText,
    polCode,
    podCode,
    fpodCode,
    vesselName,
    voyageNumber,
    containerCount: hblContainers.length,
    invalidContainerNumbers: invalidContainers.map(c => c.containerNumber),
    blankContainerCount: blankContainers.length,
    totalCbm,
    cargoDescription,
    hasDestinationAgent: Boolean(chosenDestAgentForCheck || printable(shipment?.agentName)),
    placeOfDelivery: sanitizePortText(placeOfDelivery) || sanitizePortText(fpodName) || sanitizePortText(podName) || '',
  };
  const stepProblem = (n: number) => hblStepProblem(n, hblFacts);
  const currentIssueProblem = hblIssueProblem(hblFacts);
  const [stepNotice, setStepNotice] = useState<string | null>(null);

  // Clicking a step name: going back is always fine; going forward needs every step in between to pass.
  const goToHblStep = (target: number) => {
    const jump = resolveHblStepJump(step, target, stepProblem);
    setStep(jump.step);
    setStepNotice(jump.problem);
    if (jump.problem) showToast('error', 'Complete this step first', jump.problem);
  };

  const handleIssue = async (shouldPrint = false, asDraft = false) => {
    if (!asDraft && !perm.can('hbl.issueFinal')) { showToast('error', 'Not allowed for your role', `Issue HBL final: ${perm.why('hbl.issueFinal')}.`); return; }
    if (creationMode === 'shipment' && !shipment) {
      showToast('error', 'Select the Booking', 'Choose the parent booking this HBL belongs to, or switch to a direct HBL.');
      return;
    }
    if (existingForJob.length > 0 && !confirmSecondHbl) {
      showToast('warning', 'Second HBL for the same job', `${duplicateHblWarning(existingForJob, selectedShipmentId)} Tick the confirmation to continue.`);
      return;
    }
    if (invalidContainers.length > 0) {
      showToast('error', 'ISO 6346 Checksum Error', `Invalid container number(s): ${invalidContainers.map(c => c.containerNumber).join(', ')}`);
      return;
    }
    if (!asDraft && blankContainers.length > 0) {
      showToast('error', 'Container Number Needed', containerNeededMessage('HBL issue', blankContainers.length));
      return;
    }

    if (hblContainers.length > 0 && totalCbm <= 0) {
      showToast('error', 'Invalid Volume (CBM)', 'Measurement (CBM) cannot be 0 when containers are attached. Enter valid CBM (e.g. 33 CBM per 20GP or 67 CBM per 40GP).');
      return;
    }

    // H3: Net weight <= gross weight per container + capacity check (H1)
    for (const c of hblContainers) {
      if ((Number(c.netWeightKg) || 0) > (Number(c.grossWeightKg) || 0)) {
        showToast(
          'error',
          'Net Weight Exceeds Gross Weight',
          `${c.containerNumber || c.containerType}: Net Wt (${c.netWeightKg} KG) cannot exceed Gross Wt (${c.grossWeightKg} KG).`
        );
        return;
      }
      const spec = getEquipmentSpec(c.containerType);
      if (spec.maxPayloadKg > 0 && (Number(c.grossWeightKg) || 0) > spec.maxPayloadKg) {
        showToast(
          'error',
          'Container Max Payload Exceeded',
          `${c.containerNumber || c.containerType}: ${(Number(c.grossWeightKg) || 0).toLocaleString()} KG exceeds ${spec.type} max payload (${spec.maxPayloadKg.toLocaleString()} KG).`
        );
        return;
      }
      if (spec.nominalCbm > 0 && (Number(c.volumeCbm) || 0) > spec.nominalCbm) {
        showToast(
          'error',
          'Container Volume Capacity Exceeded',
          `${c.containerNumber || c.containerType}: ${c.volumeCbm} CBM exceeds ${spec.type} capacity (${spec.nominalCbm} CBM).`
        );
        return;
      }
    }

    const chosenDestAgent = destAgents.find(a => a.id === selectedDestAgentId);
    if (!asDraft && !chosenDestAgent && !printable(shipment?.agentName)) {
      showToast('error', 'Destination Agent Required', 'Select a Delivery / Destination Agent from Party Master before issuing an Original HBL.');
      return;
    }

    const sanitizedPol = getPortDisplayName(polName, polCode);
    const sanitizedPod = getPortDisplayName(podName, podCode);
    const sanitizedFpod = sanitizePortText(fpodName);
    const resolvedDeliveryPlace = sanitizePortText(placeOfDelivery) || sanitizedFpod || sanitizedPod;
    if (!resolvedDeliveryPlace || resolvedDeliveryPlace === '—') {
      showToast('error', 'Place of Delivery Required', 'Specify Final Port / Place of Delivery before saving the House B/L.');
      return;
    }
    const podCountryPrefix = podCode.trim().toUpperCase().slice(0, 2);
    const fpodCountryPrefix = fpodCode.trim().toUpperCase().slice(0, 2);
    if (podCountryPrefix && fpodCountryPrefix && podCountryPrefix !== fpodCountryPrefix) {
      const okCross = await askYesNo({
        title: 'Two different countries',
        message: `The discharge port (${podCode}) and the final port (${fpodCode}) are in different countries.\n\nIs this route right, with transhipment or on-carriage in between?`,
        confirmLabel: 'Yes, the route is right', cancelLabel: 'Go back and check',
      });
      if (!okCross) return;
    }

    // New company with no numbering prefix yet: ask for it now
    if (!hblNumber.trim() && !(await ensureNumberingPrefix())) return;

    // H8: issuing final with no MBL linked yet is only a warning (the MBL can be linked later)
    if (!asDraft && !parentMblNumber.trim()) {
      showToast('warning', 'No MBL Linked Yet', 'This HBL is issued without a parent MBL. Link the MBL when the carrier gives it.');
    }

    // Fix 11 B6: the number shown is only a hint: when it was not changed by hand the server gives the number when
    // the HBL is saved (after every check passed). A number typed by hand is kept and checked for re-use.
    const hintNo = previewDocNumber('HBL', null, { polCode, fpodCode });
    const typedHblNo = hblNumber.trim() && hblNumber.trim() !== hintNo ? hblNumber.trim() : '';

    const hsList = hsCodesInput.split(',').map(s => s.trim()).filter(Boolean);
    const carrierUpper = (firmDetails?.legalName || firmDetails?.tradeName || '').toUpperCase();
    const deliveryAgentText = chosenDestAgent
      ? `${chosenDestAgent.name.toUpperCase()} (DESTINATION AGENT)\n${(chosenDestAgent.address || '').toUpperCase()}${chosenDestAgent.email ? `\nEMAIL: ${chosenDestAgent.email.toUpperCase()}` : ''}${chosenDestAgent.phone ? `\nTEL: ${chosenDestAgent.phone}` : ''}`
      : undefined;

    const newHbl: HBL = {
      id: '',
      hblNumber: typedHblNo,
      shipmentId: creationMode === 'shipment' ? (shipment?.id || 'SHIP-DIRECT') : `DIRECT-${Date.now().toString().slice(-6)}`,
      mblNumber: parentMblNumber,
      shipperName: shipperName.toUpperCase(),
      shipperAddress,
      consigneeText: consigneeText.trim(),
      notifyPartyText: notifyParty.trim(),
      deliveryContact: deliveryAgentText,
      preCarriageBy: shipment?.preCarriageBy || '',
      placeOfReceipt,
      oceanVessel: vesselName.toUpperCase(),
      voyageNo: voyageNumber.toUpperCase(),
      polCode: polCode.toUpperCase(),
      portOfLoading: sanitizedPol,
      podCode: podCode.toUpperCase(),
      portOfDischarge: sanitizedPod,
      fpodCode: fpodCode.toUpperCase(),
      fpodName: sanitizedFpod || resolvedDeliveryPlace,
      placeOfDelivery: resolvedDeliveryPlace,
      marksAndNumbers: marksAndNumbers.trim(),
      containerAndSeals: hblContainers
        .map(c => `${c.containerNumber} (${c.containerType}) / Seal: ${c.sealNumber}`)
        .join('\n'),
      packageCountAndType: `${totalPackages} ${hblContainers[0]?.packageDescription || 'PACKAGES'}`,
      cargoDescription: cargoDescription.toUpperCase(),
      grossWeightKg: totalGrossKg,
      netWeightKg: totalNetKg,
      measurementCbm: totalCbm,
      containers: hblContainers,
      hsCodes: hsList,
      commercialInvoices: commercialInvoices.filter(ci => ci.invoiceNo.trim()),
      shippingBills: shippingBills.filter(sb => sb.sbNo.trim()),
      batches: batchSpec.batchNo ? [batchSpec] : [],
      usesOfProduct: usesOfProduct.trim() || resolveUsesOfProduct('', hsList).toUpperCase(),
      usedInIndustry,
      commodityClass,
      freeDaysQty,
      freeDaysType,
      freeDaysText: generatedFreeDaysText,
      slotOperatorName: slotOperatorName || undefined,
      coloadFromPartyName: coloadFromName || undefined,
      freightPayableAt: freightTerm === 'Prepaid' ? `Origin (${placeOfIssue})` : fpodName,
      freightTerm,
      freightCharges: shipment?.charges?.length
        ? shipment.charges.filter(c => !c.isCost && (c.sellRate ?? c.amount ?? 0) > 0).map(c => ({
            description: c.chargeName,
            basis: c.unit || 'Per Job',
            rate: String(c.sellRate ?? c.amount ?? 0),
            currency: c.sellCurrency ?? c.currency ?? 'USD',
            amount: Number(c.sellRate ?? c.amount ?? 0),
            prepaidOrCollect: freightTerm
          }))
        : [
            {
              description: `Ocean Freight (${hblContainers.length} Box)`,
              basis: 'Per Container',
              rate: freightAmountUSD.toFixed(2),
              currency: 'USD',
              amount: freightAmountUSD,
              prepaidOrCollect: freightTerm
            }
          ],
      totalFreightUSD: Number(freightAmountUSD) || 0,
      numberOfOriginals: 3,
      placeOfIssue,
      dateOfIssue: formatDateStandard(getSystemDate()),
      status: asDraft ? 'Draft' : 'Issued',
      shippersLoadCountSeal: true,
      saidToContain: true,
      carrierName: carrierUpper,
      asAgentsCarrier: carrierUpper ? `${carrierUpper} as Carrier` : '',
      signatoryName: asDraft ? '' : currentUser.name
    };

    const saved = await addHBL(newHbl, { polCode, fpodCode, silent: true });
    if (!saved) return;
    const finalHblNo = saved.hblNumber;
    if (shipment) {
      const diffs: string[] = [];
      if (shipperName.toUpperCase() !== shipment.shipperName.toUpperCase()) diffs.push(`shipper: ${shipment.shipperName} -> ${shipperName}`);
      if (vesselName.toUpperCase() !== shipment.vesselName.toUpperCase()) diffs.push(`vessel: ${shipment.vesselName} -> ${vesselName}`);
      if (grossWeightKgChange(totalGrossKg, shipment.grossWeight)) diffs.push(`grossKg: ${shipment.grossWeight} -> ${totalGrossKg}`);
      addAuditLog('Saved HBL', 'HBL', finalHblNo, `Linked to ${shipment.id} (${newHbl.status})${diffs.length ? ` · Diffs: ${diffs.join('; ')}` : ''}`);
    }
    showToast('success', asDraft ? 'Draft HBL Saved' : 'HBL Created & Issued', `${newHbl.status} HBL ${finalHblNo} (${hblContainers.length} containers).`);
    onClose();

    if (shouldPrint) {
      setActivePrintDoc({ type: 'HBL', data: saved });
    }
  };
  const grossWeightKgChange = (a: number, b: number) => Math.abs(a - (b || 0)) > 1;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Issue House Bill of Lading (HBL)"
      subtitle="Multi-container B-1 architecture, POD/FPOD split routing, multi-SB customs facts & SOLAS VGM"
      maxWidth="4xl"
    >
      <div className="space-y-4 text-xs">
        {/* Step indicator */}
        <div className="flex items-center gap-2 pb-3 border-b border-[#1C2D4A] overflow-x-auto">
          {[
            { s: 1, label: '1. Parties & Multi-Port Routing (POD/FPOD)' },
            { s: 2, label: `2. Containers (${hblContainers.length}) & Structured Cargo` },
            { s: 3, label: '3. Free Days, Freight & Issue' }
          ].map(item => (
            <button
              key={item.s}
              type="button"
              onClick={() => goToHblStep(item.s)}
              className={`px-3 py-1.5 rounded-full font-bold whitespace-nowrap transition-colors ${
                step === item.s
                  ? 'bg-[#E88B2A] text-[#0A1628]'
                  : step > item.s
                  ? 'bg-emerald-950 text-emerald-400 border border-emerald-800'
                  : 'bg-[#16263F] text-[#A8A299]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* STEP 1: Parties & Routing */}
        {step === 1 && (
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-[#16263F] rounded-lg border border-[#26395A]">
              <div className="flex items-center gap-2">
                <span className="text-[#A8A299] font-semibold">Creation Mode:</span>
                <button
                  type="button"
                  onClick={() => setCreationMode('shipment')}
                  className={`px-2.5 py-1 rounded font-bold ${creationMode === 'shipment' ? 'bg-[#E88B2A] text-[#0A1628]' : 'bg-[#0F1D33] text-[#A8A299]'}`}
                >
                  Link Booking
                </button>
                <button
                  type="button"
                  onClick={() => setCreationMode('custom')}
                  className={`px-2.5 py-1 rounded font-bold ${creationMode === 'custom' ? 'bg-[#E88B2A] text-[#0A1628]' : 'bg-[#0F1D33] text-[#A8A299]'}`}
                >
                  Direct Entry
                </button>
              </div>
              <div className="flex items-center gap-2 font-mono">
                <span className="text-[10px] text-[#A8A299]">B/L Number:</span>
                <input
                  type="text"
                  value={hblNumber}
                  placeholder="Prefix asked on save"
                  onChange={e => setHblNumber(e.target.value.toUpperCase())}
                  className="bg-[#0F1D33] border border-[#E88B2A]/60 rounded px-2.5 py-1 text-[#E88B2A] font-bold w-48"
                />
              </div>
              <DuplicateNote field="hbl" value={hblNumber} excludeId={selectedShipmentId} />
            </div>

            {creationMode === 'shipment' && (
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Parent Shipment Booking</label>
                <select
                  value={selectedShipmentId}
                  onChange={e => handleShipmentSelect(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-medium"
                >
                  <option value="">— Select the parent booking —</option>
                  {shipments.filter(s => !(s as any).deleted_at).map(s => (
                    <option key={s.id} value={s.id}>
                      {s.id} — {s.shipperName} → {s.podName} ({s.containers.length} box)
                    </option>
                  ))}
                </select>
              </div>
            )}

            {existingForJob.length > 0 && (
              <div className="p-2.5 rounded-lg bg-amber-950/60 border border-amber-600/60 text-amber-200 text-[11px] space-y-1.5" data-hbl-duplicate-warning>
                <div className="font-semibold">{duplicateHblWarning(existingForJob, selectedShipmentId)}</div>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={confirmSecondHbl} onChange={e => setConfirmSecondHbl(e.target.checked)} className="accent-[#E88B2A]" />
                  <span>Yes, this is a separate HBL (split shipment / second consignee).</span>
                </label>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Shipper / Exporter *</label>
                <input
                  type="text"
                  value={shipperName}
                  onChange={e => setShipperName(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-semibold uppercase mb-1.5"
                />
                <textarea
                  value={shipperAddress}
                  onChange={e => setShipperAddress(e.target.value)}
                  rows={2}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Consignee (or TO ORDER) *</label>
                <textarea
                  value={consigneeText}
                  onChange={e => setConsigneeText(e.target.value)}
                  rows={4}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-semibold"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Notify Party (Independent)</label>
                <textarea
                  value={notifyParty}
                  onChange={e => setNotifyParty(e.target.value)}
                  rows={4}
                  placeholder="SAME AS CONSIGNEE or independent company"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
            </div>

            {/* B-2 POD vs FPOD Split Routing */}
            <div className="bg-[#16263F] p-3 rounded-lg border border-[#26395A] space-y-2.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#E88B2A] block">
                Vessel, Slot Operator & Transhipment Port Routing
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[#A8A299] mb-1">Ocean Vessel</label>
                  <input type="text" value={vesselName} onChange={e => setVesselName(e.target.value)} className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6] font-bold" />
                </div>
                <div>
                  <label className="block text-[#A8A299] mb-1">Voyage</label>
                  <input type="text" value={voyageNumber} onChange={e => setVoyageNumber(e.target.value)} className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6] font-mono" />
                </div>
                <div>
                  <label className="block text-[#A8A299] mb-1">Parent MBL No</label>
                  <input type="text" value={parentMblNumber} onChange={e => setParentMblNumber(e.target.value)} className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6] font-mono" />
                </div>
                <div>
                  <label className="block text-[#A8A299] mb-1">Slot Operator</label>
                  <select value={slotOperatorName} onChange={e => setSlotOperatorName(e.target.value)} className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]">
                    <option value="">Direct Carrier</option>
                    {slotOperators.map(so => <option key={so.id} value={so.name}>{so.name}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[#A8A299] mb-1">Place of Receipt</label>
                  <input type="text" value={placeOfReceipt} onChange={e => setPlaceOfReceipt(e.target.value)} className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]" />
                </div>
                <div>
                  <label className="block text-[#A8A299] mb-1">POL (LOCODE + Name)</label>
                  <div className="flex gap-1">
                    <input type="text" value={polCode} onChange={e => setPolCode(e.target.value.toUpperCase())} className="w-16 bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#E88B2A] font-mono uppercase" maxLength={5} />
                    <input type="text" value={polName} onChange={e => setPolName(e.target.value)} className="flex-1 bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]" />
                  </div>
                </div>
                <div>
                  <label className="block text-[#A8A299] mb-1">POD (Transhipment Port)</label>
                  <div className="flex gap-1">
                    <input type="text" value={podCode} onChange={e => setPodCode(e.target.value.toUpperCase())} className="w-16 bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-sky-400 font-mono uppercase" maxLength={5} />
                    <input type="text" value={podName} onChange={e => setPodName(e.target.value)} className="flex-1 bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]" />
                  </div>
                </div>
                <div>
                  <label className="block text-emerald-400 font-semibold mb-1">FPOD (Final Port)</label>
                  <div className="flex gap-1">
                    <input type="text" value={fpodCode} onChange={e => setFpodCode(e.target.value.toUpperCase())} className="w-16 bg-[#0F1D33] border border-emerald-700/60 rounded p-1.5 text-emerald-400 font-mono uppercase" maxLength={5} />
                    <input type="text" value={fpodName} onChange={e => setFpodName(e.target.value)} className="flex-1 bg-[#0F1D33] border border-emerald-700/60 rounded p-1.5 text-[#F4EFE6]" />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[#A8A299] mb-1">Place of Delivery (Inland/CFS)</label>
                  <input type="text" value={placeOfDelivery} onChange={e => setPlaceOfDelivery(e.target.value)} className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]" />
                </div>
                <div>
                  <label className="block text-[#A8A299] mb-1">Co-Load Party (If Co-Loading Space)</label>
                  <select value={coloadFromName} onChange={e => setColoadFromName(e.target.value)} className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]">
                    <option value="">None (Own Console / FCL)</option>
                    {coloaders.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                  </select>
                </div>
                <div className="col-span-2">
                  {podCode.trim().length >= 2 && fpodCode.trim().length >= 2 && podCode.trim().toUpperCase().slice(0, 2) !== fpodCode.trim().toUpperCase().slice(0, 2) && (
                    <div className="mb-2 p-2 rounded bg-amber-950/60 border border-amber-500/50 text-amber-200 text-[11px] flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>
                        <strong>Cross-Country POD / FPOD Mismatch ({podCode.toUpperCase()} → {fpodCode.toUpperCase()}):</strong> Verify transhipment / on-carriage routing before issuing HBL.
                      </span>
                    </div>
                  )}
                  <label className="block text-emerald-400 font-semibold mb-1">Destination Delivery Agent (Party Master — Required to Issue Original HBL)</label>
                  <select value={selectedDestAgentId} onChange={e => setSelectedDestAgentId(e.target.value)} className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]">
                    <option value="">-- Select Overseas Destination Agent --</option>
                    {destAgents.map(a => <option key={a.id} value={a.id}>{a.name} ({a.city}, {a.country})</option>)}
                  </select>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: Multi-Container (B-1) & Structured Cargo (B-4, B-9) */}
        {step === 2 && (
          <div className="space-y-3.5 max-h-[60vh] overflow-y-auto pr-1">
            {/* Multi-Container Builder (B-1) */}
            <div className="bg-[#16263F] p-3 rounded-lg border border-[#26395A] space-y-2.5">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#E88B2A]">
                    Containers Linked to this B/L (1 HBL → {hblContainers.length} Containers)
                  </span>
                  <p className="text-[10px] text-[#A8A299]">
                    Tare & VGM filled in from the container type. All container numbers must pass ISO 6346.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addContainerRow}
                  className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-[11px]"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Container
                </button>
              </div>

              <div className="space-y-2">
                {hblContainers.map((c, idx) => {
                  const rowBlank = !c.containerNumber.trim();
                  const chk = rowBlank ? { isValid: true } : validateISO6346(c.containerNumber);
                  return (
                    <div key={c.id || idx} className="p-2.5 bg-[#0F1D33] rounded-lg border border-[#26395A] grid grid-cols-2 sm:grid-cols-8 gap-2 items-end">
                      <div className="sm:col-span-2">
                        <label className="text-[10px] text-[#A8A299] flex items-center justify-between mb-0.5">
                          <span>Container No *</span>
                          {rowBlank
                            ? <span className="text-amber-300" data-container-needed-to-issue>Needed to issue final</span>
                            : chk.isValid ? <span className="text-emerald-400 flex items-center gap-0.5"><Check className="w-3 h-3" /> ISO OK</span> : <span className="text-rose-400">Invalid!</span>}
                        </label>
                        <input
                          type="text"
                          value={c.containerNumber}
                          onChange={e => updateContainerRow(idx, { containerNumber: e.target.value.toUpperCase() })}
                          className={`w-full bg-[#16263F] border rounded p-1.5 font-mono font-bold text-[#F4EFE6] ${rowBlank ? 'border-amber-700/60' : chk.isValid ? 'border-emerald-700/60' : 'border-rose-500'}`}
                        />
                      </div>

                      <div>
                        <label className="text-[10px] text-[#A8A299] block mb-0.5">Size / ISO</label>
                        <select
                          value={c.containerType}
                          onChange={e => updateContainerRow(idx, { containerType: e.target.value })}
                          className="w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]"
                        >
                          {EQUIPMENT_MASTER.map(eq => (
                            <option key={eq.isoCode} value={eq.type}>{eq.type} ({eq.isoCode})</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="text-[10px] text-[#A8A299] block mb-0.5">Seal No</label>
                        <input
                          {...PLAIN_TEXT_INPUT_PROPS}
                          value={c.sealNumber}
                            name="sealNumber"
                          onChange={e => updateContainerRow(idx, { sealNumber: e.target.value.toUpperCase() })}
                          className="w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 font-mono text-[#F4EFE6]"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] text-[#A8A299] block mb-0.5">Pkgs</label>
                        <input
                          type="number"
                          value={c.packageCount || 0}
                          onChange={e => updateContainerRow(idx, { packageCount: Number(e.target.value) })}
                          className="w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 font-mono text-[#F4EFE6]"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] text-[#A8A299] block mb-0.5">Cargo gross (kg)</label>
                        <input
                          type="number"
                          value={c.grossWeightKg || 0}
                          onChange={e => updateContainerRow(idx, { grossWeightKg: Number(e.target.value) })}
                          className="w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 font-mono text-[#F4EFE6]"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] text-emerald-400 block mb-0.5">VGM (Tare {c.tareKg})</label>
                        <input
                          type="text"
                          readOnly
                          value={`${(c.vgmKg || 0).toLocaleString()} KG`}
                          className="w-full bg-[#081220] border border-emerald-800/60 rounded p-1.5 font-mono font-bold text-emerald-400"
                        />
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={hblContainers.length <= 1}
                          onClick={() => removeContainerRow(idx)}
                          className="p-1.5 rounded bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-800 disabled:opacity-30"
                          title="Remove container"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {invalidContainers.length > 0 && (
                <div className="p-2 rounded bg-rose-950/70 border border-rose-700 text-rose-200 text-[11px] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>Cannot issue B/L until all container numbers pass ISO 6346 check-digit validation.</span>
                </div>
              )}
            </div>

            {/* Structured Cargo Facts (B-4 & B-9) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[#A8A299] font-semibold mb-1">Description of Goods *</label>
                <input
                  type="text"
                  value={cargoDescription}
                  onChange={e => setCargoDescription(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] uppercase"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">HS Codes (Comma-separated for multi-HS)</label>
                <input
                  type="text"
                  value={hsCodesInput}
                  onChange={e => setHsCodesInput(e.target.value)}
                  placeholder="68159990, 68129990"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
            </div>

            {/* B-9 Manifest Custom Columns */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Uses of Product</label>
                <input
                  type="text"
                  value={usesOfProduct}
                  onChange={e => setUsesOfProduct(e.target.value.toUpperCase())}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Used in Which Industry</label>
                <input
                  type="text"
                  value={usedInIndustry}
                  onChange={e => setUsedInIndustry(e.target.value.toUpperCase())}
                  placeholder="-"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Commodity Class</label>
                <select
                  value={commodityClass}
                  onChange={e => setCommodityClass(e.target.value as any)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                >
                  <option value="GENERAL">GENERAL</option>
                  <option value="HAZARDOUS">HAZARDOUS (IMDG)</option>
                </select>
              </div>
            </div>

            {/* Repeatable Shipping Bills & Commercial Invoices (B-4) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase text-[#E88B2A]">Shipping Bills ({shippingBills.length})</span>
                  <button
                    type="button"
                    onClick={() => setShippingBills(prev => [...prev, { sbNo: '', sbDate: formatDateStandard(getSystemDate()), scheme: 'RoDTEP' }])}
                    className="text-[10px] text-[#E88B2A] hover:underline font-bold"
                  >
                    + Add SB
                  </button>
                </div>
                {shippingBills.map((sb, idx) => (
                  <div key={idx} className="flex gap-1.5 items-center">
                    <input
                      type="text"
                      placeholder="SB No"
                      value={sb.sbNo}
                      onChange={e => setShippingBills(prev => prev.map((r, i) => i === idx ? { ...r, sbNo: e.target.value } : r))}
                      className="flex-1 bg-[#0F1D33] border border-[#26395A] rounded p-1.5 font-mono text-[#F4EFE6]"
                    />
                    <input
                      type="text"
                      placeholder="SB Date"
                      value={sb.sbDate}
                      onChange={e => setShippingBills(prev => prev.map((r, i) => i === idx ? { ...r, sbDate: e.target.value } : r))}
                      className="w-28 bg-[#0F1D33] border border-[#26395A] rounded p-1.5 font-mono text-[#F4EFE6]"
                    />
                    {shippingBills.length > 1 && (
                      <button type="button" onClick={() => setShippingBills(prev => prev.filter((_, i) => i !== idx))} className="text-rose-400 px-1">✕</button>
                    )}
                  </div>
                ))}
                {shippingBills.map((sb, idx) => <DuplicateNote key={`dup-${idx}`} field="sb" value={sb.sbNo} excludeId={selectedShipmentId} />)}
              </div>

              <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase text-sky-400">Commercial Invoices & POs ({commercialInvoices.length})</span>
                  <button
                    type="button"
                    onClick={() => setCommercialInvoices(prev => [...prev, { invoiceNo: '', invoiceDate: formatDateStandard(getSystemDate()), poNo: '' }])}
                    className="text-[10px] text-sky-400 hover:underline font-bold"
                  >
                    + Add Inv
                  </button>
                </div>
                {commercialInvoices.map((ci, idx) => (
                  <div key={idx} className="flex gap-1.5 items-center">
                    <input
                      type="text"
                      placeholder="Invoice No"
                      value={ci.invoiceNo}
                      onChange={e => setCommercialInvoices(prev => prev.map((r, i) => i === idx ? { ...r, invoiceNo: e.target.value } : r))}
                      className="flex-1 bg-[#0F1D33] border border-[#26395A] rounded p-1.5 font-mono text-[#F4EFE6]"
                    />
                    <input
                      type="text"
                      placeholder="PO No"
                      value={ci.poNo || ''}
                      onChange={e => setCommercialInvoices(prev => prev.map((r, i) => i === idx ? { ...r, poNo: e.target.value } : r))}
                      className="w-28 bg-[#0F1D33] border border-[#26395A] rounded p-1.5 font-mono text-[#F4EFE6]"
                    />
                    {commercialInvoices.length > 1 && (
                      <button type="button" onClick={() => setCommercialInvoices(prev => prev.filter((_, i) => i !== idx))} className="text-rose-400 px-1">✕</button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Optional Batch Block (Food/Pharma B-4) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2.5 bg-[#0F1D33] rounded-lg border border-[#1C2D4A]">
              <input
                type="text"
                placeholder="Batch No (Optional)"
                value={batchSpec.batchNo}
                onChange={e => setBatchSpec(prev => ({ ...prev, batchNo: e.target.value }))}
                className="bg-[#16263F] border border-[#26395A] rounded p-1.5 font-mono text-[#F4EFE6]"
              />
              <input
                type="text"
                placeholder="Mfg / Packing Date"
                value={batchSpec.mfgDate || ''}
                onChange={e => setBatchSpec(prev => ({ ...prev, mfgDate: e.target.value }))}
                className="bg-[#16263F] border border-[#26395A] rounded p-1.5 font-mono text-[#F4EFE6]"
              />
              <input
                type="text"
                placeholder="Expiry Date"
                value={batchSpec.expiryDate || ''}
                onChange={e => setBatchSpec(prev => ({ ...prev, expiryDate: e.target.value }))}
                className="bg-[#16263F] border border-[#26395A] rounded p-1.5 font-mono text-[#F4EFE6]"
              />
              <input
                type="text"
                placeholder="Packing Spec (e.g. 20KG BOX)"
                value={batchSpec.packingSpec || ''}
                onChange={e => setBatchSpec(prev => ({ ...prev, packingSpec: e.target.value }))}
                className="bg-[#16263F] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]"
              />
            </div>
          </div>
        )}

        {/* STEP 3: Structured Free Days (B-5), Freight & Issue */}
        {step === 3 && (
          <div className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-[#16263F] p-3 rounded-lg border border-[#26395A]">
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Destination Free Days Qty</label>
                <input
                  type="number"
                  min={0}
                  max={45}
                  value={freeDaysQty}
                  onChange={e => setFreeDaysQty(Number(e.target.value))}
                  className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6] font-mono font-bold"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[#A8A299] font-semibold mb-1">Free Days Clause Type (Rendered on TDR)</label>
                <select
                  value={freeDaysType}
                  onChange={e => setFreeDaysType(e.target.value as FreeDaysType)}
                  className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6] font-semibold"
                >
                  <option value="DETENTION_AT_DESTINATION">DETENTION AT DESTINATION</option>
                  <option value="LINE_DETENTION_AT_DESTINATION">LINE DETENTION AT DESTINATION</option>
                  <option value="COMBINED_DEM_DET">COMBINED DEMURRAGE & DETENTION</option>
                </select>
                <p className="text-[10px] text-emerald-400 font-mono mt-1">TDR Output: "{generatedFreeDaysText}"</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Freight Term</label>
                <select
                  value={freightTerm}
                  onChange={e => setFreightTerm(e.target.value as any)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-semibold"
                >
                  <option value="Prepaid">Freight Prepaid (Origin)</option>
                  <option value="Collect">Freight Collect (POD)</option>
                </select>
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Total Ocean Freight (USD)</label>
                <input
                  type="number"
                  value={freightAmountUSD}
                  onChange={e => setFreightAmountUSD(Number(e.target.value))}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-emerald-400 font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Place of Issue</label>
                <input
                  type="text"
                  value={placeOfIssue}
                  onChange={e => setPlaceOfIssue(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
            </div>

            <div className="p-4 bg-[#16263F] rounded-xl border border-[#26395A] space-y-2.5">
              <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
                <div>
                  <span className="font-mono text-base font-bold text-[#E88B2A]">{hblNumber || 'Number assigned on save'}</span>
                  <span className="text-[10px] text-[#A8A299] block">Parent MBL: {parentMblNumber} • Slot Operator: {slotOperatorName || 'Direct'}</span>
                </div>
                {currentIssueProblem ? (
                  <span className="text-amber-300 font-semibold flex items-center gap-1 text-xs">
                    <AlertCircle className="w-4 h-4" /> Not ready to issue
                  </span>
                ) : (
                  <span className="text-emerald-400 font-semibold flex items-center gap-1 text-xs">
                    <ShieldCheck className="w-4 h-4" /> Ready to Issue 3 Originals
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <span className="text-[10px] font-bold text-[#A8A299] uppercase block">Issuing Carrier</span>
                  <p className="font-bold text-[#F4EFE6]">{firmDetails.legalName}</p>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-[#A8A299] uppercase block">Routing (POL → POD → FPOD)</span>
                  <p className="font-bold text-[#F4EFE6]">{polCode} → {podCode} → <span className="text-emerald-400">{fpodCode}</span></p>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-[#A8A299] uppercase block">Aggregated Cargo</span>
                  <p className="font-mono font-bold text-[#E88B2A]">
                    {hblContainers.length} Boxes • {totalGrossKg.toLocaleString()} KG • {totalCbm} CBM
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {(stepNotice || (step === 3 && currentIssueProblem)) && (
          <div className="p-2.5 rounded-lg bg-rose-950/60 border border-rose-700 text-rose-200 text-xs font-semibold">
            {step === 3 ? currentIssueProblem : stepNotice}
          </div>
        )}

        {/* Footer Navigation */}
        <div className="pt-3 border-t border-[#1C2D4A] flex justify-between items-center">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep(step - 1)}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] font-semibold transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back
            </button>
          ) : <div />}

          {step < 3 ? (
            <button
              type="button"
              disabled={Boolean(stepProblem(step))}
              title={stepProblem(step) || undefined}
              onClick={() => goToHblStep(step + 1)}
              className="flex items-center gap-1 px-4 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold transition-all shadow-md disabled:opacity-40"
            >
              Continue <ArrowRight className="w-3.5 h-3.5 stroke-[3]" />
            </button>
          ) : (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleIssue(false, true)}
                className="px-3.5 py-2 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#A8A299] border border-[#26395A] font-semibold transition-colors"
              >
                Save as Draft
              </button>
              <button
                type="button"
                disabled={Boolean(currentIssueProblem) || !perm.can('hbl.issueFinal')}
                title={perm.why('hbl.issueFinal') || currentIssueProblem || undefined}
                onClick={() => handleIssue(false, false)}
                className="px-4 py-2 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Save as Issued
              </button>
              <button
                type="button"
                disabled={Boolean(currentIssueProblem) || !perm.can('hbl.issueFinal')}
                title={perm.why('hbl.issueFinal') || currentIssueProblem || undefined}
                onClick={() => handleIssue(true, false)}
                className="flex items-center gap-1.5 px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold shadow-md shadow-emerald-600/20 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Printer className="w-4 h-4" />
                Issue & Open Printable PDF
              </button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
