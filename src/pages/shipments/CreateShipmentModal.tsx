import { firmPlaceOfIssue } from '../../lib/siToHbl';
import { chargeCategoryOf, chargePayer } from '../../lib/chargePayer';
import { askYesNo } from '../../lib/questionDialog';
import { realLineCode } from '../../lib/mblCarriers';
import { cutoffText } from '../../lib/cutoffBoard';
import { PACKAGE_KINDS, PACKAGE_KIND_OTHER, canonicalPackageKind, formatPackages, kindSelectState } from '../../lib/packageKind';
import { personDisplayName } from '../../lib/userAdmin';
import { IMDG_CLASS_OPTIONS, suggestDgForHs } from '../../lib/dgMaster';
import React, { useEffect, useMemo, useState } from 'react';
import { PLAIN_TEXT_INPUT_PROPS } from '../../utils/plainTextInput';
import { formatCarrierLabel } from '../../lib/carrierLabel';
import { resolveJobPrefix } from '../../lib/manifestDocs';
import { useApp } from '../../context/AppContext';
import { Modal } from '../../components/common/Modal';
import { Shipment, ContainerItem, ChargeItem, Incoterm, HBL, type SpecialRateRequest } from '../../types';
import { SalesQuotation } from '../../types/v4Types';
import { hydrateQuoteChargeLines } from '../../utils/quotationHelpers';
import { CHARGE_BASES, basisText, lineAmount, normalizeBasis, quantityForBasis, type ChargeBasis, type ChargeJobFacts } from '../../lib/chargeBasis';
import { PortSelect } from '../../components/common/PortSelect';
import { DateTimeField } from '../../components/common/DateTimeField';
import { HsCodeInput } from '../../components/common/HsCodeInput';
import { checkHsCode, getLoadedHs, loadHsList, onHsLoaded } from '../../lib/fullLists';
import { isNotifyCandidate } from '../../lib/partyPickers';
import { companyHomePort, findPort, getAllPorts, portLabel, type PortEntry } from '../../lib/portList';
import { validateISO6346, validateHSCode, validateVGM } from '../../utils/validators';
import { bookingContainerCheck, isBlankContainer } from '../../lib/containerRequired';
import { sailingsForJob } from '../../lib/importWizard';
import { priceLinesFor, priceContextOfJob, fillableLines, fillEmptyLines, fillText, lineForHead, toBookingLine, type PriceLine } from '../../lib/priceFinder';
import { bookingFromRateRequest, applyApprovedRates } from '../../lib/rateRequest';
import { creditPosition } from '../../lib/creditHold';
import {
  findActiveContainerConflicts,
  validateContainerLoadCapacity,
  checkCarrierVesselMatch,
  getContainerCapacitySpec,
} from '../../lib/iso6346';
import { Ship, Check, AlertCircle, Plus, Trash2, ArrowRight, ArrowLeft, ShieldAlert, ShieldCheck, Layers } from 'lucide-react';
import { EQUIPMENT_MASTER, getEquipmentSpec } from '../../utils/equipmentMaster';
import { addDays, addDaysFormatted, formatDateStandard, formatSystemTimestamp, getSystemDate, getSystemDateISO, parseStandardDate } from '../../utils/systemClock';
import { getPortDisplayName } from '../../utils/portUtils';
import { daysBetween, getToday, validateCutoffsBeforeEtd } from '../../lib/time';
import { canViewFinancialMetrics, can, permissionButtonProps } from '../../utils/rbac';
import { UNSET_FX_RATES } from '../../utils/quotationHelpers';
import { companyRateFor } from '../../lib/companyFx';
import { noRateMessage } from '../../lib/exchangeRates';
import { isNewTenantWorkspace, demoSample } from '../../lib/tenantWorkspace';
import { UsdRateNeeded } from '../../components/common/UsdRateNeeded';
import { AiReadButton, type AcceptedRead } from '../../components/common/AiReadButton';
import { takeRead } from '../../lib/readHandoff';
import { QuickTradePartyModal } from '../rates-quotes/QuickTradePartyModal';
import { lastJobOfParty, repeatAuditText, repeatJobDraft, type RepeatDraft } from '../../lib/repeatJob';
import { defaultsFor, fillEmpty, filledNote } from '../../lib/partyDefaults';
import { FilledNote } from '../../components/common/FilledNote';
import { DuplicateNote } from '../../components/common/DuplicateNote';

interface CreateShipmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialQuote?: SalesQuotation | null;
  /** Fix 15b E1: a job to repeat (repeatJob.repeatJobDraft); the person checks it and presses Save */
  repeatFrom?: RepeatDraft | null;
  /** Fix 16 2.4: an approved rate request the booking is made from (parties, lane, boxes, cargo; its rates price first) */
  fromRateRequest?: SpecialRateRequest | null;
}

export const CreateShipmentModal: React.FC<CreateShipmentModalProps> = ({ isOpen, onClose, initialQuote, repeatFrom, fromRateRequest }) => {
  const { addShipment, addHBL, shipments, mbls, managedContainers, updateSalesQuotation, parties, currentUser, showToast, addParty, addAuditLog, createApprovalRequest, setActiveView, setViewParam, firmDetails, ensureNumberingPrefix, getCompanyPrefix, customPorts, numberingConfig, sailings, invoices, openingBalances, chargeMaster, exchangeRates, addAiRead, addDocument, tariffRates, customerRates, srrs, salesQuotations, quoteLaneTemplates, linkJobToRateRequest } = useApp();
  const portFor = (code: string): PortEntry | null => findPort(code, getAllPorts(customPorts));
  const homePort = companyHomePort(firmDetails as any, getAllPorts(customPorts));

  const [step, setStep] = useState(1);
  // B27: load the full HS 2022 list so the HS warning can check against it, and re-render when it arrives.
  const [, setHsTick] = useState(0);
  useEffect(() => { if (!getLoadedHs()) void loadHsList(); return onHsLoaded(() => setHsTick(t => t + 1)); }, []);
  const [stepError, setStepError] = useState<string | null>(null);

  // Step 1: Basic Info
  const [jobType, setJobType] = useState<'Export' | 'Import' | 'Cross-trade'>('Export');
  const [mode, setMode] = useState<'Ocean' | 'Air'>('Ocean');
  const [serviceType, setServiceType] = useState<'FCL' | 'LCL' | 'Breakbulk'>('FCL');
  const [incoterm, setIncoterm] = useState<Incoterm>('CIF');
  const [referenceNo, setReferenceNo] = useState('');
  const [bookingNo, setBookingNo] = useState('');

  // Step 2: Parties & Slot Operator / Credit Check
  const isSelfFirmParty = (p: any) =>
    Boolean(p?.isSelf || (firmDetails?.gstin && p?.gstin && p.gstin.trim().toUpperCase() === firmDetails.gstin.trim().toUpperCase()));
  const shippers = parties.filter(p => !p.deleted_at && !isSelfFirmParty(p) && p.type === 'Shipper');
  const consignees = parties.filter(p => !p.deleted_at && !isSelfFirmParty(p) && p.type === 'Consignee');
  const carriers = parties.filter(p => !p.deleted_at && !isSelfFirmParty(p) && p.type === 'Carrier');
  const slotOperators = parties.filter(p => !p.deleted_at && !isSelfFirmParty(p) && (p.type === 'Slot Operator' || p.type === 'Carrier'));
  const coloaders = parties.filter(p => !p.deleted_at && !isSelfFirmParty(p) && (p.type === 'Co-Loader' || p.type === 'Overseas Agent'));

  // "+ New party" inside the party pickers: which picker asked for it (null = closed)
  const NEW_PARTY_VALUE = '__new_party__';
  const [newPartyFor, setNewPartyFor] = useState<null | 'Shipper' | 'Consignee' | 'Carrier' | 'Notify'>(null);
  const [selectedShipperId, setSelectedShipperId] = useState('');
  const [selectedConsigneeId, setSelectedConsigneeId] = useState('');
  const [notifyPartyMode, setNotifyPartyMode] = useState<'SAME_AS_CONSIGNEE' | string>('SAME_AS_CONSIGNEE');
  const [selectedCarrierId, setSelectedCarrierId] = useState(''); // B25: no carrier preselected — the user picks one
  const [slotOperatorName, setSlotOperatorName] = useState('');
  const [coloadFromName, setColoadFromName] = useState('');
  const [creditResolution, setCreditResolution] = useState<'NONE' | 'ADVANCE' | 'OVERRIDE'>('NONE');

  // Step 3: Route (B-2 POD vs FPOD Split)
  const [placeOfReceipt, setPlaceOfReceipt] = useState('');
  const [polCode, setPolCode] = useState(demoSample('INMUN', ''));
  const [podCode, setPodCode] = useState(demoSample('DEHAM', ''));
  const [fpodCode, setFpodCode] = useState(demoSample('DEHAM', ''));
  const [placeOfDelivery, setPlaceOfDelivery] = useState('');

  // Step 4: Cargo & Containers
  const [cargoDesc, setCargoDesc] = useState('');
  const [hsCode, setHsCode] = useState('');
  const [packagesCount, setPackagesCount] = useState(0);
  // E1: no default kind: the person chooses it (Drums, Bags, ... or Other with typed text)
  const [packageKindSel, setPackageKindSel] = useState('');
  const [packageKindOther, setPackageKindOther] = useState('');
  const packageType = packageKindSel === PACKAGE_KIND_OTHER ? packageKindOther.trim() : packageKindSel;
  const setPackageType = (raw: string) => {
    const st = kindSelectState(raw);
    setPackageKindSel(st.select);
    setPackageKindOther(st.other);
  };
  const [grossWeight, setGrossWeight] = useState(0);
  const [volumeCbm, setVolumeCbm] = useState(0);
  const [isHazardous, setIsHazardous] = useState(false);
  const [unNumber, setUnNumber] = useState('');
  const [dgClass, setDgClass] = useState('');
  const [packingGroup, setPackingGroup] = useState<'I' | 'II' | 'III'>('II');
  const [flashPoint, setFlashPoint] = useState('');
  const [dgApprovalNo, setDgApprovalNo] = useState('');
  const [dgApprovalValidTill, setDgApprovalValidTill] = useState('');

  // Multi-Container List (L8) — Starts blank on fresh booking (G6)
  interface BookingContainerDraft {
    id: string;
    containerNumber: string;
    equipmentType: string;
    sealNumber: string;
  }
  const [containersList, setContainersList] = useState<BookingContainerDraft[]>([
    { id: 'c-draft-1', containerNumber: '', equipmentType: "40'HC", sealNumber: '' },
  ]);

  // Fix 16 2.4 / 2.5: the approved rate request behind this booking (made from it, or the quote's own); the price finder
  // uses its rates first and the job stores its id. A request not (yet) approved is not linked.
  const linkedRateRequest = (() => {
    const id = fromRateRequest?.id || (initialQuote as any)?.rateRequestId || '';
    const r = id ? (srrs.find(x => x.id === id) || (fromRateRequest?.id === id ? fromRateRequest : undefined)) : undefined;
    return r && (r.status === 'Approved' || r.status === 'Utilised') ? r : undefined;
  })();
  const linkedRateRequestId = linkedRateRequest?.id || '';

  // Sync primary values for validation & Step 7 summary
  const containerNumber = containersList[0]?.containerNumber || '';
  const equipmentType = containersList[0]?.equipmentType || "40'HC";

  // Pre-fill all 7 Wizard Steps when launched from Won Quotation "+ Convert to Booking"
  useEffect(() => {
    if (!isOpen || !initialQuote) return;
    const extractLocode = (label: string, fallback: string) => {
      const m = label.match(/\(([A-Z]{5})\)/);
      return m ? m[1] : fallback;
    };
    const resolvedShipper = parties.find(
      p => !p.deleted_at && !p.isSelf && (p.id === initialQuote.customerId || p.name.toLowerCase() === initialQuote.customerName.toLowerCase())
    );
    const resolvedConsignee = parties.find(
      p => !p.deleted_at && !p.isSelf && (p.id === initialQuote.consigneeId || (initialQuote.consigneeName && p.name.toLowerCase() === initialQuote.consigneeName.toLowerCase()))
    );
    setStep(resolvedShipper && resolvedConsignee ? 7 : 2);
    setStepError(null);
    setJobType('Export');
    setMode(initialQuote.serviceType === 'Air' ? 'Air' : 'Ocean');
    setServiceType(initialQuote.serviceType === 'LCL' ? 'LCL' : 'FCL');
    setIncoterm((initialQuote.incoterm as Incoterm) || 'CIF');
    setReferenceNo(initialQuote.quoteNumber);
    setBookingNo(`BKG-${initialQuote.quoteNumber.split('/').pop() || 'QUOTE'}`);

    const matchedShipper = parties.find(
      p => p.id === initialQuote.customerId || p.name.toLowerCase() === initialQuote.customerName.toLowerCase()
    );
    if (matchedShipper) setSelectedShipperId(matchedShipper.id);

    const matchedConsignee = parties.find(
      p => p.id === initialQuote.consigneeId || (initialQuote.consigneeName && p.name.toLowerCase() === initialQuote.consigneeName.toLowerCase())
    );
    if (matchedConsignee) setSelectedConsigneeId(matchedConsignee.id);
    setNotifyPartyMode('SAME_AS_CONSIGNEE');

    if (initialQuote.selectedCarrier) {
      const matchedCarrier = carriers.find(c =>
        c.name.toLowerCase().includes(initialQuote.selectedCarrier!.toLowerCase())
      );
      if (matchedCarrier) setSelectedCarrierId(matchedCarrier.id);
    }

    setPlaceOfReceipt(initialQuote.placeOfReceipt || '');
    const resolvedPol = initialQuote.polCode || extractLocode(initialQuote.pol, '');
    const resolvedPod = initialQuote.podCode || extractLocode(initialQuote.pod, '');
    const resolvedFpod = initialQuote.fpodCode || extractLocode(initialQuote.fpod || initialQuote.pod, resolvedPod);
    setPolCode(resolvedPol);
    setPodCode(resolvedPod);
    setFpodCode(resolvedFpod);
    const fpodObj = SEARCHABLE_PORTS_REF(resolvedFpod) || initialQuote.fpod || initialQuote.pod || '';
    setPlaceOfDelivery(fpodObj);

    setCargoDesc(initialQuote.commodity || (isNewTenantWorkspace() ? '' : 'Vitrified Ceramic Floor Tiles'));
    if (initialQuote.hsCode) setHsCode(initialQuote.hsCode);
    if (initialQuote.cargoWeightKg) setGrossWeight(initialQuote.cargoWeightKg);
    if (initialQuote.volumeCbm) setVolumeCbm(initialQuote.volumeCbm);
    if (initialQuote.packagesText) {
      const numMatch = initialQuote.packagesText.match(/^[\d,]+/);
      if (numMatch) {
        const parsedPkg = Number(numMatch[0].replace(/,/g, ''));
        if (parsedPkg > 0) setPackagesCount(parsedPkg);
        const rest = initialQuote.packagesText.slice(numMatch[0].length).trim();
        if (rest) setPackageType(rest);
      }
    }

    setIsHazardous(Boolean(initialQuote.isHazardous));
    if (initialQuote.unNumber) setUnNumber(initialQuote.unNumber);
    if (initialQuote.dgClass) setDgClass(initialQuote.dgClass);
    if (initialQuote.packingGroup) setPackingGroup(initialQuote.packingGroup);
    if (initialQuote.flashPoint) setFlashPoint(initialQuote.flashPoint);

    const eqDrafts: BookingContainerDraft[] = [];
    const sourceRows = initialQuote.equipmentRows && initialQuote.equipmentRows.length > 0
      ? initialQuote.equipmentRows
      : [{ id: 'eq-def', containerType: initialQuote.containerType || "40'HC", qty: Math.max(1, initialQuote.containerCount || 1) }];
    const primaryTypeSpec = getContainerCapacitySpec(sourceRows[0]?.containerType || "40'HC");
    const minByWeight = initialQuote.cargoWeightKg ? Math.ceil(initialQuote.cargoWeightKg / primaryTypeSpec.maxPayloadKg) : 1;
    const minByCbm = initialQuote.volumeCbm ? Math.ceil(initialQuote.volumeCbm / primaryTypeSpec.maxCbm) : 1;
    const requiredMinUnits = Math.max(1, minByWeight, minByCbm);
    let poolIdx = 0;
    for (const row of sourceRows) {
      const baseQty = Math.max(1, row.qty || 1);
      const count = sourceRows.length === 1 ? Math.max(baseQty, requiredMinUnits) : baseQty;
      for (let i = 0; i < count; i++) {
        eqDrafts.push({
          id: `c-q-${poolIdx}`,
          containerNumber: '',
          equipmentType: row.containerType,
          sealNumber: '',
        });
        poolIdx++;
      }
    }
    if (eqDrafts.length > 0) setContainersList(eqDrafts);

    if (initialQuote.vesselName) setVesselName(initialQuote.vesselName);
    if (initialQuote.voyageNo) setVoyageNumber(initialQuote.voyageNo);
    if (initialQuote.etd) setEtd(initialQuote.etd);
    if (initialQuote.eta) setEta(initialQuote.eta);

    const qLines = hydrateQuoteChargeLines(initialQuote);
    const fx = initialQuote.fxRates || UNSET_FX_RATES;
    setChargeLines(
      applyApprovedRates(qLines.map((ql, idx): BookingChargeLine => {
        const isUsd = ql.currency === 'USD';
        const sellAmt = isUsd ? ql.amount : Math.round(ql.amount * (fx[ql.currency] || 1));
        const buyAmtRaw = (Number(ql.buyRate) || 0) * (Number(ql.qty) || 1);
        const buyAmt = isUsd ? buyAmtRaw : Math.round(buyAmtRaw * (fx[ql.currency] || 1));
        const categoryMap: Record<string, ChargeItem['category']> = {
          OFT: 'Ocean Freight',
          BAF: 'Ocean Freight',
          CAF: 'Ocean Freight',
          ISPS: 'Ocean Freight',
          LSS: 'Ocean Freight',
          'THC-O': 'THC',
          'THC-D': 'THC',
          DOC: 'Documentation',
          VGM: 'VGM',
          SEAL: 'CFS',
          TRP: 'Transport',
        };
        // Fix 9 C17: the quote's basis and quantity come across; the rates are in the line's currency (non-USD converted to INR)
        const qQty = Number(ql.qty) || 1;
        const toLineCcy = (v: number) => (isUsd ? v : Math.round(v * (fx[ql.currency] || 1) * 100) / 100);
        return {
          id: `qchg-${idx}`,
          chargeCode: ql.code,
          chargeName: ql.description,
          category: categoryMap[ql.code] || 'Misc',
          currency: isUsd ? 'USD' : 'INR',
          sellAmount: sellAmt,
          buyCostAmount: buyAmt,
          paymentTerm: ql.paymentTerm || 'Prepaid',
          basis: normalizeBasis(ql.basis),
          quantity: qQty,
          sellRate: toLineCcy(Number(ql.rate) || 0),
          buyRate: toLineCcy(Number(ql.buyRate) || 0),
        };
      }), linkedRateRequest, sourceRows[0]?.containerType)
    );
  }, [isOpen, initialQuote?.id]);

  // Fix 16 2.4: "Make booking" on an approved rate request: parties, lane, boxes and cargo from the request (the person
  // checks them); the charges are filled at step 6 from the request's rates (price finder level a)
  useEffect(() => {
    if (!isOpen || !fromRateRequest || initialQuote) return;
    const b = bookingFromRateRequest(fromRateRequest);
    setJobType(b.direction);
    setServiceType(b.serviceType);
    if (b.shipperId) setSelectedShipperId(b.shipperId);
    if (b.consigneeId) setSelectedConsigneeId(b.consigneeId);
    if (b.shippingLine) {
      const c = carriers.find(x => x.name.toLowerCase() === b.shippingLine.toLowerCase()) || carriers.find(x => x.name.toLowerCase().includes(b.shippingLine.toLowerCase()));
      if (c) setSelectedCarrierId(c.id);
    }
    if (b.pol) setPolCode(b.pol);
    if (b.pod) setPodCode(b.pod);
    if (b.fpod) { setFpodCode(b.fpod); setPlaceOfDelivery(SEARCHABLE_PORTS_REF(b.fpod) || ''); }
    if (b.commodity) setCargoDesc(b.commodity);
    if (b.hsCode) setHsCode(b.hsCode);
    setIsHazardous(b.hazardous);
    const eq = b.containers.flatMap((g, gi) => Array.from({ length: g.count }, (_, i) => ({ id: `c-rr-${gi}-${i}`, containerNumber: '', equipmentType: g.type, sealNumber: '' })));
    if (eq.length) setContainersList(eq);
    setStep(2);
    setStepError(null);
  }, [isOpen, fromRateRequest?.id]);

  function SEARCHABLE_PORTS_REF(code: string): string {
    const found = portFor(code);
    return found ? `${found.name}, ${found.country}` : '';
  }

  // Step 5: Vessel & Cutoffs (Dynamic System Dates)
  const sysNow = getSystemDate();
  // A brand-new company starts with a blank vessel, blank dates and blank charges.
  // Only the demo company keeps the sample vessel / dates / charges.
  const isNewCompany = isNewTenantWorkspace();
  const jobPrefix = resolveJobPrefix(numberingConfig, !isNewCompany, firmDetails?.tradeName || firmDetails?.legalName);
  const [vesselName, setVesselName] = useState(isNewCompany ? '' : 'MSC JADE');
  const [voyageNumber, setVoyageNumber] = useState(isNewCompany ? '' : '437W');
  const [etd, setEtdValue] = useState(() => (isNewCompany ? '' : addDaysFormatted(sysNow, 5)));
  // An import's ETD is the date the vessel left the overseas origin port (usually already past).
  // It is never pre-filled with today; it stays blank until the user (or the quote) gives it.
  const [etdTouched, setEtdTouched] = useState(false);
  const setEtd = (value: string) => { setEtdTouched(true); setEtdValue(value); };
  const [eta, setEta] = useState(() => (isNewCompany ? '' : addDaysFormatted(sysNow, 26)));
  const [cyCutoff, setCyCutoff] = useState(() => (isNewCompany ? '' : `${addDaysFormatted(sysNow, 3)} 18:00`));
  const [siCutoff, setSiCutoff] = useState(() => (isNewCompany ? '' : `${addDaysFormatted(sysNow, 2)} 12:00`));
  const [vgmCutoff, setVgmCutoff] = useState(() => (isNewCompany ? '' : `${addDaysFormatted(sysNow, 3)} 10:00`));
  const [docCutoff, setDocCutoff] = useState(() => (isNewCompany ? '' : `${addDaysFormatted(sysNow, 2)} 17:00`));
  useEffect(() => {
    if (etdTouched) return;
    if (jobType === 'Import') setEtdValue('');
    else if (!isNewCompany) setEtdValue(addDaysFormatted(getSystemDate(), 5));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobType]);

  // Fix 13 A4: the line's booking, read and accepted by the person, fills the form. Nothing is saved until Save.
  const [bookingRead, setBookingRead] = useState<AcceptedRead | null>(null);
  const [bookingNotes, setBookingNotes] = useState<string[]>([]);
  const applyBookingRead = (read: AcceptedRead) => {
    const { isoToJobDate } = read.lib;
    const p = read.lib.bookingReadToShipmentPrefill(read.fields, { parties, ports: getAllPorts(customPorts) });
    if (p.bookingNo) setBookingNo(p.bookingNo);
    if (p.carrierId) setSelectedCarrierId(p.carrierId);
    if (p.vesselName) setVesselName(p.vesselName);
    if (p.voyageNumber) setVoyageNumber(p.voyageNumber);
    if (p.placeOfReceipt) setPlaceOfReceipt(p.placeOfReceipt);
    if (p.polCode) setPolCode(p.polCode);
    if (p.podCode) setPodCode(p.podCode);
    const finalPort = p.fpodCode || p.podCode;
    if (finalPort) { setFpodCode(finalPort); setPlaceOfDelivery(SEARCHABLE_PORTS_REF(finalPort)); }
    if (p.etd) setEtd(isoToJobDate(p.etd));
    // the demo company's sample dates never stay next to a real booking's dates
    setEta(prev => (p.eta ? isoToJobDate(p.eta) : isNewCompany ? prev : ''));
    const cut = (v: string | undefined, set: React.Dispatch<React.SetStateAction<string>>) => set(prev => (v ? isoToJobDate(v) : isNewCompany ? prev : ''));
    cut(p.siCutoff, setSiCutoff); cut(p.vgmCutoff, setVgmCutoff); cut(p.cyCutoff, setCyCutoff); cut(p.siCutoff, setDocCutoff);
    if (p.cargoDescription) setCargoDesc(p.cargoDescription);
    if (p.equipment.length) {
      setContainersList(p.equipment.flatMap((e, i) => Array.from({ length: e.count }, (_, k) => ({ id: `c-bkg-${i}-${k}`, containerNumber: '', equipmentType: getEquipmentSpec(e.type).type, sealNumber: '' }))));
    }
    setBookingRead(read);
    setBookingNotes(p.notes);
    setStepError(null);
    showToast('success', `${read.acceptedCount} field${read.acceptedCount === 1 ? '' : 's'} filled from the line's booking`, read.leftCount + p.notes.length > 0 ? `${read.leftCount + p.notes.length} to check by hand.` : 'Choose the shipper and consignee, then save.');
  };
  // a booking read in the Document Vault and sent here
  useEffect(() => { const r = isOpen ? takeRead('booking_confirmation') : null; if (r) applyBookingRead(r); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [isOpen]);

  // Fix 15b E1: repeat a job. Parties, route, cargo, HS, package kind, box types and charges come across; the booking
  // no, vessel, dates, cut-offs, boxes, seals and weights stay empty. Nothing is saved until the person presses Save.
  const [repeated, setRepeated] = useState<RepeatDraft | null>(null);
  // offered only on a fresh booking (not from a quote, a line's booking or a repeat already)
  const shipperLastJob = useMemo(
    () => (repeated || initialQuote || bookingRead || !selectedShipperId ? null : lastJobOfParty(selectedShipperId, shipments as any[])),
    [repeated, initialQuote, bookingRead, selectedShipperId, shipments]);
  const applyRepeat = (d: RepeatDraft) => {
    setJobType(d.jobType); setMode(d.mode); setServiceType(d.serviceType);
    if (d.incoterm) setIncoterm(d.incoterm as Incoterm);
    setReferenceNo(''); setBookingNo('');
    if (d.shipperId && parties.some(p => p.id === d.shipperId && !p.deleted_at)) setSelectedShipperId(d.shipperId);
    if (d.consigneeId && parties.some(p => p.id === d.consigneeId && !p.deleted_at)) setSelectedConsigneeId(d.consigneeId);
    const notify = d.notifyPartyName ? parties.find(p => !p.deleted_at && p.name.trim().toLowerCase() === d.notifyPartyName.toLowerCase()) : undefined;
    setNotifyPartyMode(notify ? notify.id : 'SAME_AS_CONSIGNEE');
    if (d.carrierId && parties.some(p => p.id === d.carrierId && !p.deleted_at)) setSelectedCarrierId(d.carrierId);
    setSlotOperatorName(d.slotOperatorName); setColoadFromName(d.coloadFromPartyName);
    setPlaceOfReceipt(d.placeOfReceipt); setPolCode(d.polCode); setPodCode(d.podCode); setFpodCode(d.fpodCode || d.podCode); setPlaceOfDelivery(d.placeOfDelivery);
    setCargoDesc(d.cargoDescription); setHsCode(d.hsCode); setPackageType(d.packageType); setPackagesCount(0);
    setGrossWeight(0); setVolumeCbm(0);
    setIsHazardous(d.isHazardous); setUnNumber(d.unNumber); setDgClass(d.dgClass);
    setVesselName(''); setVoyageNumber(''); setEtdValue(''); setEta('');
    setCyCutoff(''); setSiCutoff(''); setVgmCutoff(''); setDocCutoff('');
    const boxes = d.equipment.flatMap((e, i) => Array.from({ length: Math.max(1, e.count) }, (_, k) => ({ id: `c-rep-${i}-${k}`, containerNumber: '', equipmentType: e.type, sealNumber: '' })));
    if (boxes.length) setContainersList(boxes);
    if (d.charges.length) {
      setChargeLines(d.charges.map((c, i): BookingChargeLine => ({
        id: `rchg-${i}`, chargeCode: c.code, chargeName: c.name,
        category: chargeCategoryOf(c.code, c.name, c.category as ChargeItem['category']),
        currency: c.currency, paymentTerm: c.paymentTerm, basis: normalizeBasis(c.basis), quantity: c.quantity,
        sellRate: c.sellRate, buyRate: c.buyRate,
        sellAmount: lineAmount(c.quantity, c.sellRate), buyCostAmount: lineAmount(c.quantity, c.buyRate),
      })));
    }
    setRepeated(d);
    setStepError(null);
  };
  useEffect(() => { if (isOpen && repeatFrom) applyRepeat(repeatFrom); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [isOpen, repeatFrom?.fromJobId]);

  // Fix 15b E2: picking the billed party (shipper on an export, consignee on an import) fills only EMPTY fields from
  // its usual details; "Undo" puts back each field the person has not changed since.
  const [partyFill, setPartyFill] = useState<{ text: string; undo: () => void } | null>(null);
  const fillFromParty = (partyId: string) => {
    if (repeated || initialQuote || !partyId) return;
    const d = defaultsFor(partyId, { shipments: shipments as any[], parties: parties as any[] });
    if (!d) return;
    const v = (k: keyof typeof d.values) => d.values[k]?.value || '';
    const isImport = jobType === 'Import';
    const counter = v('counterPartyId');
    const counterOk = counter && parties.some(p => p.id === counter && !p.deleted_at && p.type === (isImport ? 'Shipper' : 'Consignee'));
    const f = fillEmpty(
      { counter: isImport ? selectedShipperId : selectedConsigneeId, polCode, podCode, fpodCode, cargoDesc, hsCode },
      { counter: counterOk ? counter : '', polCode: v('polCode'), podCode: v('podCode'), fpodCode: v('fpodCode') || v('podCode'), cargoDesc: v('commodity'), hsCode: v('hsCode') },
    );
    const setters: Record<string, React.Dispatch<React.SetStateAction<string>>> = {
      counter: isImport ? setSelectedShipperId : setSelectedConsigneeId, polCode: setPolCode, podCode: setPodCode, fpodCode: setFpodCode, cargoDesc: setCargoDesc, hsCode: setHsCode,
    };
    const undos: Array<() => void> = [];
    for (const [k, val] of Object.entries(f.patch) as Array<[string, string]>) {
      const set = setters[k]; const before = (f.before as Record<string, string>)[k] ?? '';
      set(val); undos.push(() => set(prev => (prev === val ? before : prev)));
    }
    // the box type, only while the list is still the untouched single empty row
    const box = v('equipmentType');
    if (box && containersList.length === 1 && !containersList[0].containerNumber && !containersList[0].sealNumber && containersList[0].id === 'c-draft-1' && containersList[0].equipmentType !== box) {
      const old = containersList[0].equipmentType;
      setContainersList(prev => prev.map(c => (c.id === 'c-draft-1' ? { ...c, equipmentType: box } : c)));
      undos.push(() => setContainersList(prev => prev.map(c => (c.id === 'c-draft-1' && c.equipmentType === box ? { ...c, equipmentType: old } : c))));
    }
    if (!undos.length) return;
    setPartyFill({ text: filledNote(d.partyName), undo: () => { undos.forEach(u => u()); setPartyFill(null); } });
  };

  // Step 6: Dynamic Multi-Line Charges (L3)
  interface BookingChargeLine {
    id: string;
    chargeCode: string;
    chargeName: string;
    category: ChargeItem['category'];
    currency: 'USD' | 'INR';
    sellAmount: number;
    buyCostAmount: number;
    paymentTerm: 'Prepaid' | 'Collect';
    // Fix 9 C17: basis, quantity and unit rates; sellAmount / buyCostAmount stay the line totals (= quantity x rate)
    basis?: ChargeBasis;
    quantity?: number;
    sellRate?: number;
    buyRate?: number;
    /** Fix 16 1.5: where the price came from (tariff / customer rate / rate request / last jobs) */
    priceSource?: ChargeItem['priceSource'];
  }

  // A5/D1: the job's USD→INR rate is the company Exchange Rates rate (0 when none — the save is then blocked), never 84.25.
  const FX_USD_INR = companyRateFor('USD', invoices, exchangeRates).rate;
  // Fix 9 C17: the quantity of a basis fills from this booking (boxes, HBL, CBM, weight) and stays editable
  const bookingFacts = (): ChargeJobFacts => ({ boxes: containersList.map(c => c.equipmentType), hblCount: 1, cbm: Number(volumeCbm) || 0, weightKg: Number(grossWeight) || 0 });
  const withQty = (c: BookingChargeLine, qty: number): BookingChargeLine => ({
    ...c,
    quantity: qty,
    sellAmount: lineAmount(qty, c.sellRate ?? c.sellAmount),
    buyCostAmount: lineAmount(qty, c.buyRate ?? c.buyCostAmount),
    sellRate: c.sellRate ?? c.sellAmount,
    buyRate: c.buyRate ?? c.buyCostAmount,
  });
  const setLineBasis = (idx: number, basis: ChargeBasis) =>
    setChargeLines(prev => prev.map((c, i) => (i === idx ? { ...withQty(c, quantityForBasis(basis, bookingFacts())), basis } : c)));
  const setLineQty = (idx: number, qty: number) =>
    setChargeLines(prev => prev.map((c, i) => (i === idx ? withQty(c, Math.max(0, qty)) : c)));
  const setLineRate = (idx: number, side: 'sell' | 'buy', rate: number) =>
    setChargeLines(prev => prev.map((c, i) => {
      if (i !== idx) return c;
      const q = c.quantity ?? 1;
      return side === 'sell' ? { ...c, sellRate: rate, sellAmount: lineAmount(q, rate) } : { ...c, buyRate: rate, buyCostAmount: lineAmount(q, rate) };
    }));
  // A code that matches a Charge Master entry with a default basis starts on that basis (only while the line has none).
  // Fix 16 1.5: a line with no price yet takes the head's price from the one finder (never over a typed price).
  const setLineCode = (idx: number, code: string) =>
    setChargeLines(prev => prev.map((c, i) => {
      if (i !== idx) return c;
      const cm = (chargeMaster || []).find(m => m.code.toUpperCase() === code.trim().toUpperCase());
      const next = { ...c, chargeCode: code };
      if (cm && !(Number(c.sellAmount) || Number(c.buyCostAmount))) {
        const l = lineForHead(cm.code, bookingPriceContext(), priceState());
        const priced = l && l.rate !== null ? bookingLineOf(l, idx) : null;
        if (priced) return { ...priced, id: c.id, chargeCode: code, chargeName: c.chargeName || priced.chargeName, paymentTerm: c.paymentTerm };
      }
      return cm?.defaultBasis && !c.basis ? { ...withQty(next, quantityForBasis(cm.defaultBasis, bookingFacts())), basis: cm.defaultBasis } : next;
    }));
  // Fix 16 1.5: every company starts with one empty line (the old sample lines carried made-up prices). Prices fill
  // from the one price finder: "Fill from tariff", or once by itself when the person reaches this step with no charge.
  const emptyChargeLine = (): BookingChargeLine => ({ id: `bchg-${Date.now()}`, chargeCode: '', chargeName: '', category: 'Ocean Freight', currency: 'USD', sellAmount: 0, buyCostAmount: 0, paymentTerm: 'Prepaid' });
  const [chargeLines, setChargeLines] = useState<BookingChargeLine[]>(() => [emptyChargeLine()]);
  const [tariffFill, setTariffFill] = useState<{ text: string; undo: () => void } | null>(null);
  const lineIsBlank = (l: BookingChargeLine) => !String(l.chargeCode || '').trim() && !String(l.chargeName || '').trim() && !(Number(l.sellAmount) || Number(l.buyCostAmount));
  // the booking's own facts, read the same way as a saved job's (one reader: priceContextOfJob)
  const bookingPriceContext = () => priceContextOfJob({
    direction: jobType === 'Import' ? 'IMPORT' : 'EXPORT', jobType, polCode, podCode, fpodCode, cargoMode: serviceType,
    shippingLine: parties.find(p => p.id === selectedCarrierId)?.name || '', shipperId: selectedShipperId, consigneeId: selectedConsigneeId,
    containers: containersList.map(c => ({ equipmentType: c.equipmentType })), isHazardous, isTempControlled: containersList.some(c => c.equipmentType.includes('RF')),
    volumeCbm, grossWeight, etd, eta, rateRequestId: linkedRateRequestId || undefined,
  }, 1, getSystemDateISO(), { withBuy: true });
  const priceState = () => ({ tariffRates, customerRates, chargeMaster, srrs: srrs as any[], shipments: shipments as any[], quotes: salesQuotations as any[], templates: quoteLaneTemplates as any[], today: getSystemDateISO() });
  // a booking line keeps USD or INR (the job's two currencies today); another currency is turned into INR at the
  // company's own rate and says so; with no rate the line is left out and the person is told
  const bookingLineOf = (l: PriceLine, i: number): BookingChargeLine | null => {
    const b = toBookingLine(l, `bfill-${Date.now()}-${i}`);
    const base: BookingChargeLine = { ...b, currency: 'USD', category: b.category, basis: b.basis, quantity: b.quantity };
    if (b.currency === 'USD' || b.currency === 'INR') return { ...base, currency: b.currency };
    const fx = companyRateFor(b.currency, invoices, exchangeRates).rate;
    if (!(fx > 0)) return null;
    const c = (v?: number) => Math.round((Number(v) || 0) * fx * 100) / 100;
    return { ...base, currency: 'INR', chargeName: `${b.chargeName} (${b.currency} ${b.sellRate ?? ''} at ${fx})`, sellAmount: c(b.sellAmount), buyCostAmount: c(b.buyCostAmount), sellRate: c(b.sellRate), buyRate: c(b.buyRate) };
  };
  const fillFromTariff = (quiet = false) => {
    const ctx = bookingPriceContext();
    const lines = fillableLines(priceLinesFor(ctx, priceState()));
    const made = lines.map(bookingLineOf);
    const usable = made.filter((x): x is BookingChargeLine => Boolean(x));
    const skipped = lines.filter((_, i) => !made[i]).map(l => l.currency);
    if (!usable.length) {
      if (!quiet) showToast('info', lines.length ? 'No exchange rate for this currency' : 'No tariff price for this lane', lines.length ? `Set the ${[...new Set(skipped)].join(', ')} rate in Settings > Exchange Rates.` : 'Add rows in Commercial > Tariff, or pick a charge and type the price.');
      return;
    }
    const before = chargeLines;
    const kept = before.filter(l => !lineIsBlank(l));
    const res = fillEmptyLines(kept, usable, x => x.chargeCode);
    if (!res.added) { if (!quiet) showToast('info', 'Nothing to add', 'Every priced charge is already on the booking.'); return; }
    setChargeLines(res.lines);
    setTariffFill({ text: `${fillText(ctx, lines)}${skipped.length ? ` (${skipped.length} left out: no ${[...new Set(skipped)].join(', ')} rate)` : ''}`, undo: () => { setChargeLines(before); setTariffFill(null); } });
  };
  // once, when the person first reaches the charges step and every line is still empty
  const [autoFilled, setAutoFilled] = useState(false);
  useEffect(() => {
    if (step !== 6 || autoFilled) return;
    setAutoFilled(true);
    if (chargeLines.every(lineIsBlank)) fillFromTariff(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // Step 7: Options
  const [createHblDraft, setCreateHblDraft] = useState(true);

  // Validation & Equipment Spec across all added containers
  const eqSpec = getEquipmentSpec(equipmentType);
  // Round 11c fix 4 (H1): the container is usually not known at booking. A blank row is fine; a typed number must pass ISO 6346.
  const containerChecks = containersList.map(c => (isBlankContainer(c.containerNumber)
    ? { ...bookingContainerCheck(c.containerNumber), checkDigit: undefined as number | undefined }
    : { ...validateISO6346(c.containerNumber), blank: false }));
  const containerCheck = containerChecks[0] || validateISO6346(containerNumber);
  const allContainersValid = containerChecks.every(chk => chk.isValid);
  const hsCheck = validateHSCode(hsCode);
  const totalTareKg = containersList.reduce((sum, c) => sum + getEquipmentSpec(c.equipmentType).tareKg, 0);
  const tareWeight = totalTareKg || eqSpec.tareKg;
  const vgmWeight = grossWeight + tareWeight;
  const vgmCheck = validateVGM(vgmWeight, tareWeight);

  // Live financial aggregation across dynamic charge lines
  const totalRevenueINR = chargeLines.reduce(
    (sum, line) => sum + Math.round(line.currency === 'USD' ? line.sellAmount * FX_USD_INR : line.sellAmount),
    0
  );
  const totalCostINR = chargeLines.reduce(
    (sum, line) => sum + Math.round(line.currency === 'USD' ? line.buyCostAmount * FX_USD_INR : line.buyCostAmount),
    0
  );
  const marginINR = totalRevenueINR - totalCostINR;
  const marginPercent = totalRevenueINR > 0 ? Math.round((marginINR / totalRevenueINR) * 1000) / 10 : 0;

  // Credit Limit Check Calculation (A-14)
  // R2: an import job is credit-checked on the consignee (the Indian party that pays), an export on the shipper.
  // No fallback to "the first shipper", and an empty credit limit means "no limit": a warning, never a block.
  const creditParty = jobType === 'Import'
    ? consignees.find(c => c.id === selectedConsigneeId)
    : shippers.find(s => s.id === selectedShipperId);
  const activeShipper = creditParty;
  const creditLimitSet = Number(activeShipper?.creditLimitINR) > 0;
  const shipperLimit = creditLimitSet ? Number(activeShipper?.creditLimitINR) : 0;
  const bookingEstINR = totalRevenueINR;
  // G1: what the party owes comes from its real open invoices (the stored figure on the party is never updated)
  const creditPos = creditPosition(activeShipper, invoices, bookingEstINR, undefined, openingBalances);
  const shipperOutstanding = creditPos.outstanding;
  const availableCredit = creditPos.available;
  const isCreditBreached = creditPos.overLimit;

  const handleSave = async () => {
    // Nothing can be finished with a required step empty: run every step's checks first.
    const failingBeforeSave = firstFailingStep(7);
    if (failingBeforeSave) {
      setStep(failingBeforeSave.step);
      reportProblem(failingBeforeSave.problem);
      return;
    }

    // A4: the first document a new company creates asks once for the company's short prefix (job numbers use it too)
    if (!(await ensureNumberingPrefix())) return;
    // Fix 11 B6: the job number (and the draft HBL number) come from the server when the booking is saved, after
    // every check below passed (never counted in the browser, never reused).

    const shipper = parties.find(p => p.id === selectedShipperId);
    const consignee = parties.find(p => p.id === selectedConsigneeId);
    // B25: no carrier is assumed — it must be the one the user picked (the check below blocks saving when none).
    const carrier = parties.find(p => p.id === selectedCarrierId);
    if (!shipper || !consignee) {
      setStepError('Select both Shipper and Consignee in Step 2 before creating a booking.');
      showToast('error', 'Missing Trade Parties', 'Please select Shipper and Consignee.');
      return;
    }

    if (!carrier) {
      setStepError('Select the Shipping Line (Carrier) in Step 2 before creating a booking.');
      showToast('error', 'Missing Shipping Line', 'Please select a Shipping Line.');
      return;
    }

    // A5: a job carrying USD charges needs a company USD rate to price them — no silent 84.25.
    if (chargeLines.some(l => l.currency === 'USD' && (Number(l.sellAmount) || Number(l.buyCostAmount))) && !(FX_USD_INR > 0)) {
      setStepError(noRateMessage('USD'));
      showToast('error', 'USD Rate Not Set', noRateMessage('USD'));
      return;
    }

    // Q2 & AL3: Parse ETD/ETA and block past ETD or inverted schedule dates
    const etdDateObj = parseStandardDate(etd);
    // Fix 16 (found in passing): an empty ETA is not "today" (parseStandardDate('') gives today, which refused every
    // booking with a future ETD and no ETA yet). Compare only when an ETA is typed.
    const etaDateObj = eta.trim() ? parseStandardDate(eta) : new Date(NaN);
    if (jobType !== 'Import' && !isNaN(etdDateObj.getTime()) && daysBetween(getToday(), etdDateObj) < 0) {
      setStepError(`ETD (${etd}) cannot be in the past. Update ETD to today or a future sailing date.`);
      showToast('error', 'Future ETD Required', `ETD (${etd}) is in the past.`);
      return;
    }
    if (!isNaN(etdDateObj.getTime()) && !isNaN(etaDateObj.getTime()) && daysBetween(etdDateObj, etaDateObj) < 0) {
      setStepError(`ETA (${eta}) cannot be earlier than ETD (${etd}). Fix voyage schedule dates.`);
      showToast('error', 'Invalid Job Dates (AL3)', `ETA (${eta}) is earlier than ETD (${etd}).`);
      return;
    }
    if (jobType === 'Export' && !isNaN(etdDateObj.getTime())) {
      const cutoffViolations = validateCutoffsBeforeEtd(etd, { cyCutoff, siCutoff, vgmCutoff, docCutoff });
      if (cutoffViolations.length > 0) {
        setStepError(cutoffViolations[0]);
        showToast('error', 'Cutoff After ETD Blocked', cutoffViolations[0]);
        return;
      }
    }

    // S2 / BRD2: Block saving if any container sits on another active open job or open MBL
    for (const cDraft of containersList) {
      const cleanNo = cDraft.containerNumber.trim().toUpperCase();
      if (!cleanNo) continue;
      const iso = validateISO6346(cleanNo);
      if (!iso.isValid) {
        setStepError(`${cleanNo}: ${iso.message}`);
        showToast('error', 'Invalid Container Number', iso.message);
        return;
      }
      const dupCheck = findActiveContainerConflicts(cleanNo, undefined, shipments, mbls, managedContainers as any[]);
      if (dupCheck.hasConflict) {
        setStepError(dupCheck.message);
        showToast('error', 'Duplicate Active Container', dupCheck.message);
        return;
      }
    }
    // H1: Block saving if gross weight or CBM exceeds total container capacity
    const capCheck = validateContainerLoadCapacity(
      containersList[0]?.equipmentType || "40'HC",
      containersList.length,
      grossWeight,
      volumeCbm
    );
    if (!capCheck.valid) {
      setStepError(capCheck.error || 'Cargo exceeds container weight/CBM limit.');
      showToast('error', 'Container Over-Capacity', capCheck.error || 'Exceeds container capacity.');
      return;
    }

    // The ports come from the shared list; step 3 will not continue until all three are chosen, and a port is
    // never replaced by a default one (no silent Mundra / Hamburg).
    const unknownPort = (code: string): PortEntry => ({ id: code, code, name: code, country: '', countryCode: '', region: '', kind: 'Seaport' });
    const pol = portFor(polCode) || unknownPort(polCode);
    const pod = portFor(podCode) || unknownPort(podCode);
    const fpod = portFor(fpodCode) || pod;

    if (pod.code !== fpod.code && (pod.country || '').toLowerCase() !== (fpod.country || '').toLowerCase()) {
      const confirmSplit = await askYesNo({
        title: 'Two different countries',
        message: `The discharge port is ${pod.name} (${pod.country}) and the final port is ${fpod.name} (${fpod.country}).\n\nIs this route right, with a feeder or transhipment in between?`,
        confirmLabel: 'Yes, the route is right', cancelLabel: 'Go back and check',
      });
      if (!confirmSplit) {
        setStep(3);
        setStepError(`Verify FPOD (${fpod.name}, ${fpod.country}) matches POD country (${pod.country}) or intentional transhipment.`);
        return;
      }
    }

    // W1: Resolve overseas destination agent from Party Master matching FPOD country/city instead of hardcoding Hamburg
    const matchedAgent = parties.find(
      p => !p.deleted_at && (p.type === 'Overseas Agent' || p.type === 'Shipping Agent') &&
        ((p.country || '').toLowerCase() === (fpod.country || '').toLowerCase() ||
          (p.city || '').toLowerCase() === (fpod.name || '').toLowerCase())
    );
    // E6: no destination agent is invented. With no matching agent in Party Master the job's agent stays empty (the job page warns).
    const resolvedAgentId = matchedAgent?.id || '';
    const resolvedAgentName = matchedAgent?.name || '';

    const perUnitCargoWeight = Math.round(grossWeight / Math.max(1, containersList.length));
    const mappedContainers: ContainerItem[] = containersList.map((cDraft, idx) => {
      const unitSpec = getEquipmentSpec(cDraft.equipmentType);
      return {
        id: `cntr-${Date.now()}-${idx}`,
        containerNumber: cDraft.containerNumber.trim().toUpperCase(),
        equipmentType: unitSpec.type,
        sealNumber: cDraft.sealNumber || '',
        tareWeight: unitSpec.tareKg,
        cargoWeight: perUnitCargoWeight,
        grossWeight: perUnitCargoWeight,
        vgmWeight: 0, // G5: Leave blank until VGM is recorded
        vgmMethod: 'Pending',
        vgmCertifier: '',
        vgmDate: '',
        currentLocation: pol.name + ' (Booked)',
        status: 'Booking Created',
        // Fix 9 E10: free days come from the quote; the built-in example tariff is never copied onto a box
        freeTimeDays: initialQuote?.freeDaysPod ?? 0,
        freeTimeExpiry: '',
        demurragePerDay: 0,
      };
    });

    const selectedNotify = notifyPartyMode !== 'SAME_AS_CONSIGNEE'
      ? parties.find(p => p.id === notifyPartyMode)
      : undefined;

    const newShipment: Shipment = {
      id: '',
      ...(linkedRateRequestId ? { rateRequestId: linkedRateRequestId } : {}),
      // R6: the customer's reference and the carrier's booking number are only what was typed (never made up)
      referenceNo: referenceNo || '',
      bookingNo: bookingNo || '',
      mblNo: '',
      hblNo: undefined,
      jobType,
      mode,
      serviceType,
      incoterm,
      status: 'booked',
      statusLabel: isCreditBreached && creditResolution === 'NONE' ? 'Credit Hold' : jobType === 'Import' ? 'Booked' : 'Booked (Awaiting CFS)',
      createdDate: formatDateStandard(getSystemDate()),
      // Fix 9 E1: the person's name, not a role label
      assignedTo: personDisplayName(currentUser.name, currentUser.email),
      shipperId: shipper.id,
      shipperName: shipper.name,
      shipperAddress: shipper.address,
      shipperGstin: shipper.gstin || '',
      consigneeId: consignee.id,
      consigneeName: consignee.name,
      consigneeAddress: consignee.address,
      consigneeCountry: consignee.country,
      notifyPartyName: selectedNotify ? selectedNotify.name : 'SAME AS CONSIGNEE',
      notifyPartyAddress: selectedNotify ? selectedNotify.address : consignee.address,
      agentId: resolvedAgentId,
      agentName: resolvedAgentName,
      slotOperatorName: slotOperatorName || undefined,
      coloadFromPartyName: coloadFromName || undefined,
      creditCheckStatus: !isCreditBreached ? 'Approved' : creditResolution === 'OVERRIDE' ? 'Override Approved' : creditResolution === 'ADVANCE' ? 'Advance Required' : 'Credit Hold',
      creditApprovedBy: creditResolution === 'OVERRIDE' ? currentUser.name : undefined,
      placeOfReceipt,
      polCode: pol.code,
      polName: pol.country ? `${pol.name}, ${pol.country}` : pol.name,
      ...(jobType === 'Import' ? { originPortCode: pol.code, originPortName: pol.country ? `${pol.name}, ${pol.country}` : pol.name } : {}),
      podCode: pod.code,
      podName: pod.country ? `${pod.name}, ${pod.country}` : pod.name,
      fpodCode: fpod.code,
      fpodName: fpod.country ? `${fpod.name}, ${fpod.country}` : fpod.name,
      placeOfDelivery,
      carrierId: carrier.id,
      carrierName: carrier.name,
      carrierScac: realLineCode(carrier.name, carrier.code), // Fix 14 X5: only a real line code, never the party code
      vesselName,
      voyageNumber,
      etd,
      eta,
      // Fix 14 X5: counted from the two dates, never a fixed 30
      transitDays: isNaN(etdDateObj.getTime()) || isNaN(etaDateObj.getTime()) ? 0 : Math.max(0, daysBetween(etdDateObj, etaDateObj)),
      // Fix 14 S8: the job keeps the USD rate it was booked at, so its profit does not move when the company rate changes
      ...(FX_USD_INR > 0 ? { roe: FX_USD_INR, roeDate: formatDateStandard(getSystemDate()) } : {}),
      // H7: an import has no export cutoffs
      cyCutoff: jobType === 'Import' ? '' : cyCutoff,
      siCutoff: jobType === 'Import' ? '' : siCutoff,
      vgmCutoff: jobType === 'Import' ? '' : vgmCutoff,
      docCutoff: jobType === 'Import' ? '' : docCutoff,
      cargoDescription: cargoDesc,
      hsCode,
      packagesCount,
      packageType,
      grossWeight,
      netWeight: 0, // net weight is entered later; never worked out as a share of gross
      volumeCbm,
      marksAndNumbers: '', // marks come only from what the user types; never an internal code
      isHazardous,
      unNumber: isHazardous ? unNumber : undefined,
      dgApprovalNo: isHazardous ? (dgApprovalNo.trim() || undefined) : undefined,
      dgApprovalValidTill: isHazardous ? (dgApprovalValidTill.trim() || undefined) : undefined,
      dgClass: isHazardous ? `${dgClass} · PG ${packingGroup} · FP ${flashPoint}` : undefined,
      commodityClass: isHazardous ? 'HAZARDOUS' : 'GENERAL',
      isTempControlled: containersList.some(c => c.equipmentType.includes('RF')),
      containers: mappedContainers,
      // B4: the destination free days promised in the quote are kept on the job (the TDR and the arrival notice read them)
      ...(Number(initialQuote?.freeDaysPod) > 0 ? { freeDaysQty: Number(initialQuote?.freeDaysPod), freeDaysType: 'DETENTION_AT_DESTINATION' as const } : {}),
      charges: chargeLines.map((line, idx): ChargeItem => ({
        id: `chg-${Date.now()}-${idx}`,
        chargeCode: line.chargeCode || 'BAS',
        chargeName: line.chargeName || 'Freight Charge',
        category: chargeCategoryOf(line.chargeCode, line.chargeName, line.category), // Fix 14 T3
        currency: line.currency,
        amount: Number(line.sellAmount) || 0,
        rate: line.currency === 'USD' ? FX_USD_INR : 1,
        amountInINR: Math.round(line.currency === 'USD' ? line.sellAmount * FX_USD_INR : line.sellAmount),
        billedTo: chargePayer(jobType, line),
        paymentTerm: line.paymentTerm,
        status: 'pending',
        basis: line.basis || 'Per shipment',
        quantity: line.quantity ?? 1,
        unitRate: line.sellRate ?? Number(line.sellAmount) ?? 0,
        ...(line.priceSource ? { priceSource: line.priceSource } : {}), // Fix 16 1.5
      })),
      totalRevenueINR,
      totalCostINR,
      marginINR,
      marginPercent,
      events: [
        {
          id: 'ev-init',
          timestamp: formatSystemTimestamp(),
          title: 'Booking Confirmed with Carrier',
          // Round 11c fix 2 (Part 3.7): read the company's own office address instead of a fixed city.
          location: firmPlaceOfIssue(firmDetails) || 'Head Office',
          description: `Booking confirmed with ${carrier.name} on ${vesselName} ${voyageNumber}`,
          category: 'booking',
          source: 'MANUAL',
          user: currentUser.name
        }
      ],
      isPinned: true,
      // Fix 13 A4: depot, terminal, customs cut-off and free days written on the line's booking
      ...(bookingRead ? bookingRead.lib.prefillToJobFields(bookingRead.lib.bookingReadToShipmentPrefill(bookingRead.fields, { parties, ports: getAllPorts(customPorts) })) : {}),
    };

    const savedJob = await addShipment(newShipment, { silent: Boolean(initialQuote) });
    if (!savedJob) return;
    const newId = savedJob.id;
    if (linkedRateRequestId) linkJobToRateRequest(linkedRateRequestId, newId); // Fix 16 2.4
    if (repeated) addAuditLog('Repeated job', 'Shipment', newId, repeatAuditText(String((savedJob as any).jobNumber || newId), repeated.fromJobLabel));
    if (bookingRead) {
      const vaultDoc = bookingRead.lib.readFileToVault(bookingRead, newId, currentUser.name, formatSystemTimestamp());
      if (vaultDoc) addDocument(vaultDoc);
      addAiRead(bookingRead.lib.buildReadRecord('booking_confirmation', bookingRead.fields, { method: bookingRead.method, source: bookingRead.source, shipmentId: newId, ...(vaultDoc ? { documentId: vaultDoc.id } : {}) }));
    }
    // G3: on an import the origin agent is the overseas one, so no "destination agent" warning
    if (!resolvedAgentName && jobType !== 'Import') {
      showToast('warning', 'Destination Agent Not Set', 'No overseas agent was chosen for this job, so none will print. Add one in Party Master before issuing the HBL.');
    }
    if (createHblDraft) {
      await addHBL({
        id: '',
        hblNumber: '',
        shipmentId: newId,
        mblNumber: '',
        shipperName: shipper.name,
        shipperAddress: shipper.address,
        consigneeText: consignee.name,
        notifyPartyText: selectedNotify ? `${selectedNotify.name}\n${selectedNotify.address}` : 'SAME AS CONSIGNEE',
        deliveryContact: `${resolvedAgentName}`,
        preCarriageBy: placeOfReceipt || '',
        placeOfReceipt: placeOfReceipt || pol.name,
        oceanVessel: vesselName,
        voyageNo: voyageNumber,
        polCode: pol.code,
        portOfLoading: getPortDisplayName(pol.name, pol.code),
        podCode: pod.code,
        portOfDischarge: getPortDisplayName(pod.name, pod.code),
        fpodCode: fpod.code,
        fpodName: `${fpod.name}, ${fpod.country}`,
        placeOfDelivery: `${fpod.name}, ${fpod.country}`,
        marksAndNumbers: '', // marks come only from what the user types; never an internal code
        containerAndSeals: mappedContainers.filter(c => c.containerNumber).map(c => `${c.containerNumber}${c.sealNumber ? ` / Seal: ${c.sealNumber}` : ''}`).join('\n'),
        packageCountAndType: formatPackages(packagesCount, packageType),
        cargoDescription: cargoDesc,
        // Fix 11 D9: the HBL carries the cargo class and HS codes of the booking (the DG readiness check reads them)
        commodityClass: isHazardous ? 'HAZARDOUS' : 'GENERAL',
        hsCodes: hsCode.trim() ? [hsCode.trim()] : undefined,
        grossWeightKg: grossWeight,
        netWeightKg: 0,
        measurementCbm: volumeCbm,
        freightPayableAt: pol.name,
        freightTerm: chargeLines.some(l => l.paymentTerm === 'Collect') ? 'Collect' : 'Prepaid',
        freightCharges: chargeLines.map(cl => ({
          description: cl.chargeName,
          basis: 'Per Shipment',
          rate: String(cl.sellAmount),
          currency: cl.currency,
          amount: cl.sellAmount,
          prepaidOrCollect: cl.paymentTerm,
        })),
        totalFreightUSD: Math.round(chargeLines.filter(l => l.currency === 'USD').reduce((s, l) => s + l.sellAmount, 0)),
        numberOfOriginals: 3,
        placeOfIssue: firmPlaceOfIssue(firmDetails),
        dateOfIssue: formatDateStandard(getSystemDate()),
        status: 'Draft',
        shippersLoadCountSeal: true,
        saidToContain: true,
        carrierName: firmDetails.legalName,
        signatoryName: '',
        containers: mappedContainers.map(c => ({
          containerNumber: c.containerNumber,
          containerType: c.equipmentType,
          sealNumber: c.sealNumber,
          packageCount: String(Math.round(packagesCount / Math.max(1, mappedContainers.length))),
          packageDescription: (canonicalPackageKind(packageType) || 'Packages').toUpperCase(),
          grossWeightKg: c.cargoWeight,
          netWeightKg: 0,
          volumeCbm: Math.round((volumeCbm / Math.max(1, mappedContainers.length)) * 10) / 10,
        })),
      } as HBL, { polCode: pol.code, fpodCode: fpod.code, silent: true });
    }
    if (initialQuote) {
      updateSalesQuotation(initialQuote.id, { bookingCreatedId: newId });
      showToast('success', 'Quote Converted to Booking!', `Created ocean job ${newId} from ${initialQuote.quoteNumber}.`);
      setActiveView('shipments');
      setViewParam(newId);
    }
    onClose();
  };

  // One shared set of checks for every step. Used by "Continue", by the step tabs at the
  // top, and again by "Confirm & Save Booking" so nothing can be skipped.
  type StepProblem = { title: string; msg: string; toast: string };
  const checkStep = (n: number): StepProblem | null => {
    if (n === 2) {
      if (!selectedShipperId || !selectedConsigneeId) {
        return { title: 'Missing Trade Parties', msg: 'Please select both Shipper and Consignee before continuing.', toast: 'Select Shipper and Consignee.' };
      }
      // B25: a carrier must be chosen explicitly — no silent fall-back to the first carrier in the list.
      if (!parties.find(p => p.id === selectedCarrierId)) {
        return { title: 'Missing Shipping Line', msg: 'Please select the Shipping Line (Carrier) before continuing.', toast: 'Select a Shipping Line.' };
      }
      const cParty = consignees.find(c => c.id === selectedConsigneeId);
      if (cParty && /to\s*order/i.test(cParty.name) && notifyPartyMode === 'SAME_AS_CONSIGNEE') {
        return { title: 'Notify Party Required', msg: 'Notify Party is mandatory when Consignee is To-Order. Please pick a dedicated Notify Party.', toast: 'To-Order shipments require an explicit Notify Party.' };
      }
      if (isCreditBreached && creditResolution === 'NONE') {
        return {
          title: 'Booking Credit Hold',
          msg: `Credit Hold: ${activeShipper?.name} is over credit limit (Available: ₹${availableCredit.toLocaleString('en-IN')}). Approve Credit Override or require 100% Advance Payment before continuing.`,
          toast: 'Shipper exceeds credit limit. Override or Advance term required.'
        };
      }
    }
    if (n === 3) {
      if (!polCode || !podCode || !fpodCode) {
        return { title: 'Route Required', msg: jobType === 'Import' ? 'Select the Origin Port (port of loading), the Port of Discharge and the Final Destination before continuing.' : 'Select the Port of Loading, Port of Discharge and Final Destination before continuing.', toast: jobType === 'Import' ? 'Select Origin Port, POD and Final Destination.' : 'Select POL, POD and Final Destination.' };
      }
      if (polCode === podCode) {
        return { title: 'Same Port Twice', msg: `The port of loading and the port of discharge are the same (${polCode}). ${jobType === 'Import' ? 'An import loads at an overseas origin port.' : 'Choose a different discharge port.'}`, toast: 'Loading and discharge ports must differ.' };
      }
      if (jobType === 'Import' && portFor(polCode)?.countryCode === 'IN') {
        return { title: 'Origin Port Is In India', msg: 'An import loads abroad. Choose the overseas origin port (port of loading).', toast: 'Origin port must be outside India for an import.' };
      }
    }
    if (n === 4) {
      if (!cargoDesc.trim()) {
        return { title: 'Missing Cargo Description', msg: 'Cargo description is required.', toast: 'Enter cargo description.' };
      }
      if (!allContainersValid) {
        const firstInvalid = containerChecks.find(c => !c.isValid);
        const m = firstInvalid?.message || 'Wrong container check digit (must pass ISO 6346 validation).';
        return { title: 'Validation Blocked', msg: m, toast: m };
      }
      for (const cDraft of containersList) {
        const cleanNo = cDraft.containerNumber.trim().toUpperCase();
        const dupCheck = findActiveContainerConflicts(cleanNo, undefined, shipments, mbls, managedContainers as any[]);
        if (dupCheck.hasConflict) {
          return { title: 'Duplicate Active Container', msg: dupCheck.message, toast: dupCheck.message };
        }
      }
      if (!packageType) {
        return { title: 'Package Kind Required', msg: 'Choose the package kind (Drums, Bags, Cartons ...) next to Packages Count.', toast: 'Choose the package kind.' };
      }
      if (!(grossWeight > 0)) {
        return { title: 'Cargo Weight Required', msg: 'Enter the cargo gross weight (more than 0 kg) before continuing.', toast: 'Cargo gross weight is required.' };
      }
      const capCheck = validateContainerLoadCapacity(
        containersList[0]?.equipmentType || "40'HC",
        containersList.length,
        grossWeight,
        volumeCbm
      );
      if (!capCheck.valid) {
        const m = capCheck.error || 'Container load exceeds equipment capacity.';
        return { title: 'Over Container Capacity', msg: m, toast: m };
      }
      if (!hsCheck.isValid) {
        return { title: 'Validation Blocked', msg: hsCheck.message || 'HS code must be 8 digits', toast: 'HS code must be 8 digits (ITC-HS format)' };
      }
      if (isHazardous && !dgClass.trim()) {
        return { title: 'IMDG Class Required', msg: 'Dangerous Goods is ticked. Select the IMDG class before continuing.', toast: 'Select the IMDG class.' };
      }
      if (!vgmCheck.isValid) {
        const m = vgmCheck.message || 'VGM weight must be greater than container tare weight';
        return { title: 'Validation Blocked', msg: m, toast: m };
      }
    }
    if (n === 5) {
      if (!vesselName.trim() || !voyageNumber.trim()) {
        return { title: 'Vessel Required', msg: 'Enter the vessel name and voyage number before continuing.', toast: 'Vessel and voyage are required.' };
      }
      if (!etd.trim()) {
        return { title: 'ETD Required', msg: jobType === 'Import' ? 'Enter the ETD (the date the vessel left the origin port) before continuing.' : 'Enter the ETD (sailing date) before continuing.', toast: 'Enter the sailing date.' };
      }
      const etdParsed = parseStandardDate(etd);
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      if (jobType !== 'Import' && !isNaN(etdParsed.getTime()) && etdParsed.getTime() < todayStart.getTime()) {
        return { title: 'Past ETD Blocked', msg: `ETD (${etd}) cannot be in the past. Select today or a future sailing date.`, toast: 'Select a current or future sailing ETD.' };
      }
    }
    if (n === 6) {
      const usable = chargeLines.filter(l => (l.chargeCode || l.chargeName || '').trim() && (l.sellAmount > 0 || l.buyCostAmount > 0));
      if (usable.length === 0) {
        return { title: 'Charges Required', msg: 'Add at least one charge line with a charge name and an amount before continuing.', toast: 'Add at least one charge line.' };
      }
    }
    return null;
  };

  // Checks every step from 2 up to (but not including) `upTo`. Returns the first failing step.
  const firstFailingStep = (upTo: number): { step: number; problem: StepProblem } | null => {
    for (let n = 2; n < upTo; n++) {
      const problem = checkStep(n);
      if (problem) return { step: n, problem };
    }
    return null;
  };

  const reportProblem = (problem: StepProblem) => {
    setStepError(problem.msg);
    showToast('error', problem.title, problem.toast);
  };

  // Clicking a step tab: going back is always fine. Going forward is only allowed if every step in between is complete.
  const goToStep = (target: number) => {
    if (target <= step) {
      setStepError(null);
      setStep(target);
      return;
    }
    const failing = firstFailingStep(target);
    if (failing) {
      setStep(failing.step);
      reportProblem(failing.problem);
      return;
    }
    setStepError(null);
    setStep(target);
  };

  const handleNextStep = () => {
    const problem = checkStep(step);
    if (problem) {
      reportProblem(problem);
      return;
    }
    setStepError(null);
    setStep(step + 1);
  };

  // G2: "Mundra (INMUN)", never the code twice
  const reviewPort = (code: string) => {
    const hit = findPort(code);
    return hit ? portLabel(hit) : String(code || '—');
  };

  // G1: Escape / X / click-outside asks before throwing away a booking that has been typed into
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const bookingHasInput = Boolean(
    referenceNo.trim() || bookingNo.trim() || selectedShipperId || selectedConsigneeId || slotOperatorName.trim() || coloadFromName.trim() ||
    cargoDesc.trim() || hsCode.trim() || packagesCount > 0 || packageKindSel || grossWeight > 0 || volumeCbm > 0 ||
    containersList.some(c => c.containerNumber.trim() || c.sealNumber.trim())
  );
  const requestClose = () => {
    if (confirmDiscard) { setConfirmDiscard(false); return; } // a second Escape means Keep editing
    if (bookingHasInput) setConfirmDiscard(true);
    else onClose();
  };

  // Live status for the Step 7 checklist: ok / failed / pending (nothing typed yet)
  const readiness = (() => {
    const hasContainers = containersList.some(c => c.containerNumber.trim());
    const iso: 'ok' | 'bad' | 'pending' = !hasContainers ? 'pending' : allContainersValid ? 'ok' : 'bad';
    const hs: 'ok' | 'bad' | 'pending' = !hsCode.trim() ? 'pending' : hsCheck.isValid ? 'ok' : 'bad';
    const vgm: 'ok' | 'bad' | 'pending' = !(grossWeight > 0) ? 'pending' : vgmCheck.isValid ? 'ok' : 'bad';
    return { iso, hs, vgm };
  })();

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={requestClose}
        title="Create New Shipment Booking"
        subtitle="Seven short steps. Container numbers are checked as you type."
        maxWidth="4xl"
      >
      {/* Fix 15b E1: what a repeat filled and what it left for the person */}
      {repeated && (
        <div data-repeat-note className="p-3 mb-4 bg-[#16263F] border border-[#26395A] rounded-lg text-[#F4EFE6] text-xs">
          Repeating <strong>{repeated.fromJobLabel}</strong>: parties, route, cargo, boxes and charges are copied. The booking no, vessel, dates, container and seal numbers and weights are empty: fill them, then Save.
        </div>
      )}
      {/* Inline Step Error Banner */}
      {stepError && (
        <div className="p-3 mb-4 bg-rose-950/80 border border-rose-500 rounded-lg text-rose-200 text-xs flex items-center justify-between gap-2 shadow-lg animate-in fade-in duration-150">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
            <span className="font-semibold">{stepError}</span>
          </div>
          <button
            type="button"
            onClick={() => setStepError(null)}
            className="text-xs text-rose-300 hover:text-[#F4EFE6] underline font-semibold"
          >
            Dismiss
          </button>
        </div>
      )}
      {/* Fix 13 A4: start from the line's booking */}
      {!initialQuote && (
        <div className="mb-4 p-3 rounded-lg border border-[#26395A] bg-[#16263F]/60 space-y-1.5" data-booking-read>
          <AiReadButton docKind="booking_confirmation" label="Start from the line's booking PDF" module="bookings" onAccepted={applyBookingRead} />
          {bookingRead && <p className="text-[11px] text-emerald-300">{bookingRead.acceptedCount} fields filled from {bookingRead.source}. Check each step, then save.</p>}
          {bookingNotes.map(n => <p key={n} className="text-[11px] text-amber-300">{n}</p>)}
        </div>
      )}
      {/* Wizard Steps Stepper */}
      <div className="flex items-center justify-between pb-4 border-b border-[#1C2D4A] mb-5 overflow-x-auto text-xs">
        {[
          { s: 1, label: 'Basic' },
          { s: 2, label: 'Parties' },
          { s: 3, label: 'Route' },
          { s: 4, label: 'Cargo' },
          { s: 5, label: 'Vessel' },
          { s: 6, label: 'Charges' },
          { s: 7, label: 'Review' }
        ].map(st => (
          <div
            key={st.s}
            onClick={() => goToStep(st.s)}
            className={`flex items-center gap-1.5 cursor-pointer px-2 py-1 rounded transition-colors ${
              step === st.s
                ? 'bg-[#E88B2A]/20 text-[#E88B2A] font-bold border border-[#E88B2A]/30'
                : step > st.s
                ? 'text-emerald-400 font-medium'
                : 'text-[#6E6A64]'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] ${
                step === st.s
                  ? 'bg-[#E88B2A] text-[#0A1628]'
                  : step > st.s
                  ? 'bg-emerald-950 text-emerald-400 border border-emerald-700'
                  : 'bg-[#16263F] text-[#A8A299]'
              }`}
            >
              {step > st.s ? <Check className="w-3 h-3 stroke-[3]" /> : st.s}
            </span>
            <span>{st.label}</span>
          </div>
        ))}
      </div>

      {/* Step Contents */}
      <div className="min-h-[320px] text-xs">
        {/* STEP 1: Basic Info */}
        {step === 1 && (
          <div className="space-y-4">
            <h4 className="font-semibold text-sm text-[#F4EFE6]">Step 1 — Shipment Type & Service</h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[#A8A299] mb-1 font-medium">Job Type</label>
                <select
                  value={jobType}
                  onChange={e => {
                    const next = e.target.value as 'Export' | 'Import' | 'Cross-trade';
                    setJobType(next);
                    // An import loads abroad and discharges in India (the company's own port); an export is the other way round.
                    const polPort = portFor(polCode);
                    const podPort = portFor(podCode);
                    if (next === 'Import') {
                      if (!polPort || polPort.countryCode === 'IN') setPolCode('');
                      if (!podPort || podPort.countryCode !== 'IN') {
                        const home = homePort?.code || '';
                        setPodCode(home);
                        setFpodCode(home);
                        if (homePort) setPlaceOfDelivery(`${homePort.name}, ${homePort.country}`);
                      }
                    } else if (next === 'Export') {
                      if (polPort && polPort.countryCode !== 'IN') setPolCode(homePort?.code || '');
                    }
                  }}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] focus:border-[#E88B2A]"
                >
                  <option value="Export">Export</option>
                  <option value="Import">Import</option>
                  <option value="Cross-trade">Cross-trade</option>
                </select>
              </div>

              <div>
                <label className="block text-[#A8A299] mb-1 font-medium">Mode</label>
                <select
                  value={mode}
                  onChange={e => setMode(e.target.value as any)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] focus:border-[#E88B2A]"
                >
                  <option value="Ocean">Ocean Freight</option>
                  <option value="Air">Air Freight</option>
                </select>
              </div>

              <div>
                <label className="block text-[#A8A299] mb-1 font-medium">Service Type</label>
                <select
                  value={serviceType}
                  onChange={e => setServiceType(e.target.value as any)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] focus:border-[#E88B2A]"
                >
                  <option value="FCL">FCL (Full Container)</option>
                  <option value="LCL">LCL (Consolidation)</option>
                  <option value="Breakbulk">Breakbulk</option>
                </select>
              </div>

              <div>
                <label className="block text-[#A8A299] mb-1 font-medium">Incoterm</label>
                <select
                  value={incoterm}
                  onChange={e => setIncoterm(e.target.value as Incoterm)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] focus:border-[#E88B2A]"
                >
                  <option value="EXW">EXW — Ex Works</option>
                  <option value="FCA">FCA — Free Carrier</option>
                  <option value="CPT">CPT — Carriage Paid To</option>
                  <option value="CIP">CIP — Carriage and Insurance Paid To</option>
                  <option value="DAP">DAP — Delivered at Place</option>
                  <option value="DPU">DPU — Delivered at Place Unloaded</option>
                  <option value="DDP">DDP — Delivered Duty Paid</option>
                  <option value="FAS">FAS — Free Alongside Ship</option>
                  <option value="FOB">FOB — Free On Board</option>
                  <option value="CFR">CFR — Cost and Freight</option>
                  <option value="CIF">CIF — Cost, Insurance and Freight</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div>
                <label className="block text-[#A8A299] mb-1 font-medium">Customer PO / Ref Number</label>
                <input
                  type="text"
                  value={referenceNo}
                  onChange={e => setReferenceNo(e.target.value)}
                  placeholder="e.g. PO-78921"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] focus:border-[#E88B2A]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-medium">Carrier Booking Ref (Optional)</label>
                <input
                  type="text"
                  value={bookingNo}
                  onChange={e => setBookingNo(e.target.value)}
                  placeholder="e.g. MSCBKG-9901"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] focus:border-[#E88B2A]"
                />
                <DuplicateNote field="booking" value={bookingNo} />
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: Parties */}
        {step === 2 && (
          <div className="space-y-4">
            <h4 className="font-semibold text-sm text-[#F4EFE6]">Step 2 — Trade Parties</h4>
            {partyFill && <FilledNote text={partyFill.text} onUndo={partyFill.undo} onClose={() => setPartyFill(null)} />}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-[#A8A299] mb-1 font-medium">{jobType === 'Import' ? 'Shipper (Overseas Exporter)' : 'Shipper (Indian Exporter)'}</label>
                <select
                  value={selectedShipperId}
                  onChange={e => {
                    if (e.target.value === NEW_PARTY_VALUE) { setNewPartyFor('Shipper'); return; }
                    setSelectedShipperId(e.target.value);
                    setCreditResolution('NONE');
                    setStepError(null);
                    if (jobType !== 'Import') fillFromParty(e.target.value);
                  }}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] focus:border-[#E88B2A]"
                >
                  {!selectedShipperId && <option value="">Select shipper…</option>}
                  {shippers.map(s => (
                    <option key={s.id} value={s.id}>{s.name}{s.city ? ` (${s.city})` : ''}</option>
                  ))}
                  <option value={NEW_PARTY_VALUE}>+ New party…</option>
                </select>
                <p className="text-[10px] text-[#6E6A64] mt-1">{jobType === 'Import' ? 'The seller abroad; the address goes to the HBL' : 'GSTIN and address come from the Party Master'}</p>
                {shipperLastJob && (
                  <p data-repeat-offer className="text-[11px] text-[#A8A299] mt-1.5">
                    This shipper's last job was {String(shipperLastJob.jobNumber || shipperLastJob.id)}{shipperLastJob.podName ? ` to ${String(shipperLastJob.podName).split(',')[0]}` : ''}.{' '}
                    <button type="button" className="text-[#E88B2A] font-semibold underline underline-offset-2 min-h-[24px]"
                      onClick={() => applyRepeat(repeatJobDraft(shipperLastJob, { rateFor: c => companyRateFor(c, invoices, exchangeRates).rate }))}>Repeat it</button>
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[#A8A299] mb-1 font-medium">{jobType === 'Import' ? 'Consignee (Indian Importer — billed)' : 'Consignee (Buyer)'}</label>
                <select
                  value={selectedConsigneeId}
                  onChange={e => {
                    if (e.target.value === NEW_PARTY_VALUE) { setNewPartyFor('Consignee'); return; }
                    setSelectedConsigneeId(e.target.value);
                    if (jobType === 'Import') fillFromParty(e.target.value);
                  }}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] focus:border-[#E88B2A]"
                >
                  {!selectedConsigneeId && <option value="">Select consignee…</option>}
                  {consignees.map(c => (
                    <option key={c.id} value={c.id}>{c.name}{c.country ? ` (${c.country})` : ''}</option>
                  ))}
                  <option value={NEW_PARTY_VALUE}>+ New party…</option>
                </select>
                <p className="text-[10px] text-[#6E6A64] mt-1">{jobType === 'Import' ? 'The importer in India; GSTIN, IEC and address come from the Party Master' : 'The buyer abroad; the address goes to the HBL'}</p>
              </div>

              <div>
                <label className="block text-[#A8A299] mb-1 font-medium">Shipping Line (Carrier)</label>
                <select
                  value={selectedCarrierId}
                  onChange={e => {
                    if (e.target.value === NEW_PARTY_VALUE) { setNewPartyFor('Carrier'); return; }
                    setSelectedCarrierId(e.target.value);
                  }}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] focus:border-[#E88B2A]"
                >
                  {!selectedCarrierId && <option value="">Select shipping line…</option>}
                  {carriers.map(cr => (
                    <option key={cr.id} value={cr.id}>{formatCarrierLabel(cr.name, cr.code)}</option>
                  ))}
                  <option value={NEW_PARTY_VALUE}>+ New party…</option>
                </select>
                <p className="text-[10px] text-[#6E6A64] mt-1">Liner contract & SCAC identifier</p>
              </div>
            </div>

            {/* Optional Notify Party (L9) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[#A8A299] mb-1 font-medium">Notify Party (Optional)</label>
                <select
                  value={notifyPartyMode}
                  onChange={e => {
                    if (e.target.value === NEW_PARTY_VALUE) { setNewPartyFor('Notify'); return; }
                    setNotifyPartyMode(e.target.value);
                  }}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                >
                  <option value="SAME_AS_CONSIGNEE">Same as Consignee</option>
                  {parties.filter(p => !p.deleted_at && !isSelfFirmParty(p) && isNotifyCandidate(p)).map(p => (
                    <option key={p.id} value={p.id}>{p.name} ({p.type})</option>
                  ))}
                  <option value={NEW_PARTY_VALUE}>+ New party…</option>
                </select>
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-medium">Slot Operator</label>
                <select
                  value={slotOperatorName}
                  onChange={e => setSlotOperatorName(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                >
                  <option value="">Direct Carrier Allocation</option>
                  {slotOperators.map(so => (
                    <option key={so.id} value={so.name}>{so.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-medium">Co-Loader Partner (Optional)</label>
                <select
                  value={coloadFromName}
                  onChange={e => setColoadFromName(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                >
                  <option value="">None (Direct NVOCC Slot)</option>
                  {coloaders.map(cl => (
                    <option key={cl.id} value={cl.name}>{cl.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Shipper Credit Limit & Interactive Credit Hold Gate (A-14 / T-25) */}
            {activeShipper && (
              <div className={`p-3.5 rounded-xl border space-y-2.5 ${
                isCreditBreached && creditResolution === 'NONE'
                  ? 'bg-rose-950/50 border-rose-700'
                  : creditResolution !== 'NONE'
                  ? 'bg-amber-950/30 border-amber-700'
                  : 'bg-[#16263F] border-[#26395A]'
              }`}>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-xs text-[#F4EFE6] flex items-center gap-2">
                      <span>{jobType === 'Import' ? 'Consignee' : 'Shipper'} Credit check:</span>
                      <span className={`px-2 py-0.5 rounded text-[10px] uppercase font-bold ${
                        !isCreditBreached
                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                          : creditResolution === 'OVERRIDE'
                          ? 'bg-amber-950 text-amber-300 border border-amber-700'
                          : creditResolution === 'ADVANCE'
                          ? 'bg-sky-950 text-sky-300 border border-sky-700'
                          : 'bg-rose-900 text-rose-200 border border-rose-700'
                      }`}>
                        {!creditLimitSet
                          ? 'No credit limit set'
                          : !isCreditBreached
                          ? 'Credit Approved (Safe)'
                          : creditResolution === 'OVERRIDE'
                          ? `Credit Override by ${currentUser.name}`
                          : creditResolution === 'ADVANCE'
                          ? 'Approved with 100% Advance'
                          : 'HOLD — Credit Limit Exceeded'}
                      </span>
                    </span>
                    {!creditLimitSet && (
                      <p className="text-[11px] text-amber-300 mt-1">
                        No credit limit is set for {activeShipper.name}. The booking is not blocked. Set a limit in Party Master to enable the credit check.
                      </p>
                    )}
                    {creditPos.overdueCount > 0 && (
                      <p className="text-[11px] text-amber-300 mt-1" data-credit-overdue-warning>
                        {activeShipper.name} has {creditPos.overdueCount} overdue invoice{creditPos.overdueCount === 1 ? '' : 's'} (up to {creditPos.overdueDays} days late). The booking is not blocked for this.
                      </p>
                    )}
                    {creditLimitSet && <p className="text-[11px] text-[#A8A299] mt-1">
                      Limit: <strong className="text-[#F4EFE6] font-mono">₹{shipperLimit.toLocaleString('en-IN')}</strong> • Outstanding: <strong className="text-amber-400 font-mono">₹{shipperOutstanding.toLocaleString('en-IN')}</strong> • Headroom: <strong className={`font-mono ${availableCredit < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>₹{availableCredit.toLocaleString('en-IN')}</strong> • Est. Booking: <strong className="text-[#F4EFE6] font-mono">₹{bookingEstINR.toLocaleString('en-IN')}</strong>
                    </p>}
                  </div>
                </div>

                {isCreditBreached && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-rose-800/40">
                    <button
                      type="button"
                      onClick={() => {
                        setCreditResolution('ADVANCE');
                        setStepError(null);
                        showToast('info', 'Advance Term Selected', 'Booking unlocked on 100% Advance Payment basis.');
                      }}
                      className={`px-2.5 py-1 rounded text-[11px] font-bold border ${creditResolution === 'ADVANCE' ? 'bg-sky-600 text-white border-sky-400' : 'bg-[#0F1D33] text-sky-300 border-sky-700'}`}
                    >
                      Approve with 100% Advance
                    </button>
                      <button
                        type="button"
                        onClick={() => {
                          // The approver for a credit exception is Super Admin or Finance (Settings > Approval Chains)
                          // Fix 11 G2: from can(user, 'credit.release') (custom roles ticked for it too), never a role name
                          if (!can(currentUser, 'credit.release')) {
                            showToast('error', 'Approval needed', 'Only a Super Admin or Finance user can grant a credit override. Ask one of them, or use 100% advance.');
                            addAuditLog('Blocked Credit Override', 'Shipments', activeShipper.id, `${currentUser.name} (${currentUser.role}) tried to override the credit hold for ${activeShipper.name}. Blocked.`);
                            return;
                          }
                          setCreditResolution('OVERRIDE');
                          setStepError(null);
                          addAuditLog('Booking Credit Override', 'Shipments', activeShipper.id, `Credit override approved by ${currentUser.name} for ${activeShipper.name}`);
                          showToast('warning', 'Owner Credit Override Granted', `Authorized by ${currentUser.name} and logged to Audit Trail.`);
                        }}
                        {...permissionButtonProps(currentUser, 'credit.release')}
                        className={`px-2.5 py-1 rounded text-[11px] font-bold border disabled:opacity-50 disabled:cursor-not-allowed ${creditResolution === 'OVERRIDE' ? 'bg-amber-500 text-slate-950 border-amber-400' : 'bg-[#0F1D33] text-amber-300 border-amber-700'}`}
                      >
                        Grant Credit Override ({currentUser.name})
                      </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* STEP 3: Route (B-2 POD vs FPOD Split) */}
        {step === 3 && (
          <div className="space-y-4">
            <h4 className="font-semibold text-sm text-[#F4EFE6]">Step 3 — Route</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[#A8A299] mb-1 font-medium">Place of Receipt</label>
                <input
                  type="text"
                  value={placeOfReceipt}
                  onChange={e => setPlaceOfReceipt(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] focus:border-[#E88B2A]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-medium">
                  {jobType === 'Import' ? 'Origin Port (Port of Loading, overseas)' : 'Port of Loading (POL)'}
                </label>
                <PortSelect
                  value={polCode}
                  onChange={p => setPolCode(p.code || p.id)}
                  onClear={() => setPolCode('')}
                  kinds={['Seaport']}
                  countries={jobType === 'Export' ? ['IN'] : undefined}
                  placeholder={jobType === 'Import' ? 'Where the cargo loads (e.g. Colombo)…' : 'Search port by name or code…'}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] focus:border-[#E88B2A]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-medium">
                  {jobType === 'Import' ? 'Port of Discharge (India)' : 'Port of Discharge (POD)'}
                </label>
                <PortSelect
                  value={podCode}
                  onChange={p => {
                    const wasSame = fpodCode === podCode || !fpodCode;
                    setPodCode(p.code || p.id);
                    if (wasSame) { setFpodCode(p.code || p.id); setPlaceOfDelivery(`${p.name}, ${p.country}`); }
                  }}
                  onClear={() => setPodCode('')}
                  kinds={['Seaport']}
                  countries={jobType === 'Import' ? ['IN'] : undefined}
                  placeholder="Search port by name or code…"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] focus:border-[#E88B2A]"
                />
              </div>
              <div>
                <label className="block text-emerald-400 font-semibold mb-1">Final Port of Delivery (FPOD)</label>
                <PortSelect
                  value={fpodCode}
                  onChange={p => {
                    setFpodCode(p.code || p.id);
                    setPlaceOfDelivery(`${p.name}, ${p.country}`);
                  }}
                  onClear={() => setFpodCode('')}
                  placeholder="Search port, ICD or CFS…"
                  className="w-full bg-[#16263F] border border-emerald-700/60 rounded-lg p-2 text-[#F4EFE6] focus:border-[#E88B2A]"
                />
              </div>
              {podCode !== fpodCode && (
                <div className="sm:col-span-2 p-2.5 rounded-lg bg-amber-950/60 border border-amber-500/50 text-amber-200 text-[11px] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>
                    <strong>POD differs from FPOD ({podCode} → {fpodCode}):</strong> Unusual routing or transhipment detected — verify inland/feeder on-carriage and matching FPOD destination agent.
                  </span>
                </div>
              )}
              <div className="sm:col-span-2">
                <label className="block text-[#A8A299] mb-1 font-medium">Place of Delivery (Final Destination / ICD / CFS)</label>
                <input
                  type="text"
                  value={placeOfDelivery}
                  onChange={e => setPlaceOfDelivery(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] focus:border-[#E88B2A]"
                />
              </div>
            </div>
          </div>
        )}

        {/* STEP 4: Cargo & ISO 6346 Validation */}
        {step === 4 && (
          <div className="space-y-4">
            <h4 className="font-semibold text-sm text-[#F4EFE6]">Step 4 — Cargo, Weights & ISO 6346 Container</h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[#A8A299] mb-1 font-medium">Cargo Description</label>
                <input
                  type="text"
                  value={cargoDesc}
                  onChange={e => setCargoDesc(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] focus:border-[#E88B2A]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-medium">HS Code (8-digit, ITC-HS)</label>
                <HsCodeInput
                  value={hsCode}
                  onChange={code => setHsCode(code)}
                  placeholder="Type the 8-digit HS code or words"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono focus:border-[#E88B2A]"
                />
              </div>
            </div>

            {/* Multi-Container Details & ISO 6346 Live Checker (L8) */}
            <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#E88B2A]">
                  Containers &amp; ISO 6346 Check ({containersList.length} Unit{containersList.length > 1 ? 's' : ''})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setContainersList(prev => [
                      ...prev,
                      { id: `c-draft-${Date.now()}`, containerNumber: '', equipmentType: prev[0]?.equipmentType || "40'HC", sealNumber: '' },
                    ])
                  }
                  className="px-2.5 py-1 rounded bg-[#0F1D33] hover:bg-[#1E3860] border border-[#E88B2A]/40 text-[10px] font-bold text-[#E88B2A] flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" /> Add Container
                </button>
              </div>

              <div className="space-y-2.5 max-h-[200px] overflow-y-auto pr-1">
                {containersList.map((cDraft, idx) => {
                  const rowCheck = containerChecks[idx] || validateISO6346(cDraft.containerNumber);
                  return (
                    <div key={cDraft.id} className="p-2.5 rounded-lg bg-[#0F1D33] border border-[#26395A] space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                        <div className="sm:col-span-4">
                          <label className="block text-[#A8A299] mb-1 text-[10px] font-medium">Equipment #{idx + 1}</label>
                          <select
                            value={cDraft.equipmentType}
                            onChange={e => {
                              const val = e.target.value;
                              setContainersList(prev => prev.map((row, rIdx) => rIdx === idx ? { ...row, equipmentType: val } : row));
                              if (idx === 0) {
                                const spec = getEquipmentSpec(val);
                                if (spec.nominalCbm > 0) setVolumeCbm(spec.nominalCbm);
                              }
                            }}
                            className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-1.5 text-[#F4EFE6] text-xs"
                          >
                            {/* Fix 11 I2: the equipment list comes from the equipment master (the same list as the HBL and VGM) */}
                            {EQUIPMENT_MASTER.map(eq => (
                              <option key={eq.isoCode} value={eq.type}>{eq.type} ({eq.display})</option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-5">
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[#A8A299] text-[10px] font-medium">Container # (ISO 6346)</label>
                            {/* Fix 9 D13: no scan button (there is no real scanner); the container number is typed */}
                          </div>
                          <input
                            type="text"
                            value={cDraft.containerNumber}
                            onChange={e => {
                              const val = e.target.value.toUpperCase();
                              setContainersList(prev => prev.map((row, rIdx) => rIdx === idx ? { ...row, containerNumber: val } : row));
                              setStepError(null);
                            }}
                            placeholder="e.g. MSKU2345619"
                            className={`w-full bg-[#16263F] border rounded-lg p-1.5 text-[#F4EFE6] font-mono text-xs ${
                              rowCheck.blank ? 'border-[#26395A]' : rowCheck.isValid ? 'border-emerald-500/80' : 'border-rose-500'
                            }`}
                          />
                          <DuplicateNote field="container" value={cDraft.containerNumber} />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[#A8A299] mb-1 text-[10px] font-medium">Seal #</label>
                          <input
                            {...PLAIN_TEXT_INPUT_PROPS}
                            value={cDraft.sealNumber}
                            name="sealNumber"
                            onChange={e => setContainersList(prev => prev.map((row, rIdx) => rIdx === idx ? { ...row, sealNumber: e.target.value } : row))}
                            className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-1.5 text-[#F4EFE6] font-mono text-xs"
                          />
                        </div>

                        <div className="sm:col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => setContainersList(prev => prev.filter((_, rIdx) => rIdx !== idx))}
                            disabled={containersList.length <= 1}
                            className="p-1.5 rounded bg-[#16263F] text-[#A8A299] hover:text-rose-400 disabled:opacity-30"
                            title="Remove container"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[10px]">
                        {rowCheck.blank ? (
                          <span className="text-[#A8A299] flex items-center gap-1" data-container-optional>
                            Optional at booking. Add it before gate-in, VGM or issuing the HBL.
                          </span>
                        ) : rowCheck.isValid ? (
                          <span className="text-emerald-400 flex items-center gap-1 font-semibold">
                            <Check className="w-3 h-3" /> Valid ISO 6346 (Check digit: {rowCheck.checkDigit})
                          </span>
                        ) : (
                          <span className="text-rose-400 flex items-center gap-1 font-semibold">
                            <ShieldAlert className="w-3 h-3" /> {rowCheck.message}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                <div>
                  <label className="block text-[#A8A299] mb-1 font-medium">Total cargo gross (kg)</label>
                  <input
                    type="number"
                    value={grossWeight}
                    onChange={e => setGrossWeight(Number(e.target.value))}
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#A8A299] mb-1 font-medium">Total Volume (CBM)</label>
                  <input
                    type="number"
                    value={volumeCbm}
                    onChange={e => setVolumeCbm(Number(e.target.value))}
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#A8A299] mb-1 font-medium">Packages Count</label>
                  <input
                    type="number"
                    value={packagesCount}
                    onChange={e => setPackagesCount(Number(e.target.value))}
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                  />
                </div>
                <div data-package-kind>
                  <label className="block text-[#A8A299] mb-1 font-medium">Package kind *</label>
                  <select
                    value={packageKindSel}
                    onChange={e => setPackageKindSel(e.target.value)}
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                  >
                    <option value="">Select kind…</option>
                    {PACKAGE_KINDS.map(k => <option key={k} value={k}>{k}</option>)}
                    <option value={PACKAGE_KIND_OTHER}>{PACKAGE_KIND_OTHER}</option>
                  </select>
                  {packageKindSel === PACKAGE_KIND_OTHER && (
                    <input
                      type="text"
                      value={packageKindOther}
                      placeholder="Type the package kind"
                      onChange={e => setPackageKindOther(e.target.value)}
                      className="mt-1 w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                    />
                  )}
                </div>
              </div>
              {(() => {
                const cap = validateContainerLoadCapacity(equipmentType, containersList.length, grossWeight, volumeCbm);
                if (!cap.valid) {
                  return (
                    <div className="p-2 rounded bg-rose-950/60 border border-rose-600/60 text-rose-200 text-[11px] font-semibold">
                      {cap.error}
                    </div>
                  );
                }
                if (cap.warning) {
                  return (
                    <div className="p-2 rounded bg-amber-950/60 border border-amber-500/50 text-amber-200 text-[11px]">
                      {cap.warning}
                    </div>
                  );
                }
                return null;
              })()}
              {(() => {
                // B27: the HS warning reads the full HS 2022 list (hs6.json) via checkHsCode, not the tiny built-in master.
                const hs = checkHsCode(hsCode, getLoadedHs());
                if (hs.state === 'unknown') {
                  return (
                    <div className="p-2 rounded bg-amber-950/60 border border-amber-500/50 text-amber-200 text-[11px]" data-hs-warning>
                      Warning: HS {hsCode} is not in the HS list — check the ITC-HS code before filing.
                    </div>
                  );
                }
                if (hs.state !== 'ok' || !hs.description || !cargoDesc.trim()) return null;
                const words = cargoDesc.toLowerCase().split(/\W+/).filter(w => w.length > 3);
                const hsWords = hs.description.toLowerCase();
                const hasOverlap = words.some(w => hsWords.includes(w)) || hs.description.toLowerCase().split(/\W+/).some(w => w.length > 3 && cargoDesc.toLowerCase().includes(w));
                if (!hasOverlap) {
                  return (
                    <div className="p-2 rounded bg-amber-950/60 border border-amber-500/50 text-amber-200 text-[11px]" data-hs-warning>
                      Warning: Commodity "{cargoDesc}" may not match HS {hsCode} ({hs.description}). Verify the ITC-HS code before filing.
                    </div>
                  );
                }
                return null;
              })()}

              {/* DG / IMDG Classification Toggle & Fields (L10) */}
              <div className="pt-2 border-t border-[#26395A] space-y-2.5">
                {!isHazardous && suggestDgForHs(hsCode) && (
                  <div className="p-2 rounded bg-amber-950/60 border border-amber-500/50 text-amber-200 text-[11px] flex items-center justify-between gap-2" data-dg-suggestion>
                    <span>{suggestDgForHs(hsCode)} Tick "Dangerous Goods" below if this cargo is classified.</span>
                    <button type="button" onClick={() => setIsHazardous(true)} className="px-2 py-1 rounded bg-amber-500 text-slate-950 font-bold text-[10px] shrink-0">Mark as DG</button>
                  </div>
                )}
                <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-[#F4EFE6]">
                  <input
                    type="checkbox"
                    checked={isHazardous}
                    onChange={e => setIsHazardous(e.target.checked)}
                    className="rounded bg-[#0F1D33] border-[#26395A] text-rose-500 focus:ring-rose-500"
                  />
                  <span>Dangerous Goods (IMDG Hazardous Cargo)</span>
                </label>

                {isHazardous && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-2.5 rounded-lg bg-rose-950/30 border border-rose-800/60 text-xs">
                    <div>
                      <label className="block text-rose-200 mb-1 text-[10px] font-semibold">IMDG Class</label>
                      <select
                        value={dgClass}
                        onChange={e => setDgClass(e.target.value)}
                        className="w-full bg-[#0F1D33] border border-rose-800/60 rounded p-1.5 text-[#F4EFE6] text-xs"
                      >
                        <option value="">Select IMDG class…</option>
                        {IMDG_CLASS_OPTIONS.map(o => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-rose-200 mb-1 text-[10px] font-semibold">Packing Group (PG)</label>
                      <select
                        value={packingGroup}
                        onChange={e => setPackingGroup(e.target.value as 'I' | 'II' | 'III')}
                        className="w-full bg-[#0F1D33] border border-rose-800/60 rounded p-1.5 text-[#F4EFE6] font-mono text-xs"
                      >
                        <option value="I">PG I (High Danger)</option>
                        <option value="II">PG II (Medium)</option>
                        <option value="III">PG III (Minor)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-rose-200 mb-1 text-[10px] font-semibold">UN Number</label>
                      <input
                        type="text"
                        value={unNumber}
                        onChange={e => setUnNumber(e.target.value.toUpperCase())}
                        placeholder="UN 1823"
                        className="w-full bg-[#0F1D33] border border-rose-800/60 rounded p-1.5 text-[#F4EFE6] font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-rose-200 mb-1 text-[10px] font-semibold">Flash Point (°C)</label>
                      <input
                        type="text"
                        value={flashPoint}
                        onChange={e => setFlashPoint(e.target.value)}
                        placeholder="e.g. 23°C"
                        className="w-full bg-[#0F1D33] border border-rose-800/60 rounded p-1.5 text-[#F4EFE6] font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-rose-200 mb-1 text-[10px] font-semibold">DG Approval No.</label>
                      <input
                        type="text"
                        value={dgApprovalNo}
                        onChange={e => setDgApprovalNo(e.target.value.toUpperCase())}
                        placeholder="Carrier DG approval"
                        className="w-full bg-[#0F1D33] border border-rose-800/60 rounded p-1.5 text-[#F4EFE6] font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-rose-200 mb-1 text-[10px] font-semibold">Approval Valid Till</label>
                      <input
                        type="text"
                        value={dgApprovalValidTill}
                        onChange={e => setDgApprovalValidTill(e.target.value)}
                        placeholder="DD-MM-YYYY"
                        className="w-full bg-[#0F1D33] border border-rose-800/60 rounded p-1.5 text-[#F4EFE6] font-mono text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* STEP 5: Carrier & Vessel */}
        {step === 5 && (
          <div className="space-y-4">
            <h4 className="font-semibold text-sm text-[#F4EFE6]">Step 5 — Vessel, Voyage &amp; Cutoffs</h4>
            {/* R21: pick a sailing that already exists in the Sailing Hub; the fields below can still be typed */}
            <div>
              <label className="block text-[#A8A299] mb-1 font-medium">Pick from Sailing Hub (optional)</label>
              <select
                value=""
                onChange={e => {
                  const sl = (sailings || []).find(x => x.id === e.target.value);
                  if (!sl) return;
                  setVesselName(sl.vesselName || '');
                  setVoyageNumber(sl.voyageNo || '');
                  if (sl.etd) setEtd(formatDateStandard(sl.etd));
                  if (sl.eta) setEta(formatDateStandard(sl.eta));
                  // H7: export cutoffs belong to an export only
                  if (jobType !== 'Import') {
                    if (sl.cyCutoff) setCyCutoff(sl.cyCutoff);
                    if (sl.vgmCutoff) setVgmCutoff(sl.vgmCutoff);
                    if (sl.docCutoff) setDocCutoff(sl.docCutoff);
                  }
                }}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
              >
                <option value="">{sailingsForJob(sailings, jobType).length === 0 ? (jobType === 'Import' ? 'No inbound (import) sailings in the Sailing Hub yet: type the vessel below' : 'No sailings in the Sailing Hub yet: type the vessel below') : 'Select a sailing…'}</option>
                {sailingsForJob(sailings, jobType).map(sl => (
                  <option key={sl.id} value={sl.id}>
                    {sl.vesselName} / {sl.voyageNo} · {[sl.polName || sl.polCode, sl.podName || sl.podCode].filter(Boolean).join(' → ')}{sl.etd ? ` · ETD ${formatDateStandard(sl.etd)}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[#A8A299] mb-1 font-medium">Vessel Name</label>
                <input
                  type="text"
                  value={vesselName}
                  onChange={e => setVesselName(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-medium">Voyage Number</label>
                <input
                  type="text"
                  value={voyageNumber}
                  onChange={e => setVoyageNumber(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-medium">ETD at {polCode || 'POL'}</label>
                <DateTimeField
                  value={etd}
                  onChange={v => setEtd(v)}
                  ariaLabel="ETD"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-medium">ETA at {podCode || 'POD'}</label>
                <DateTimeField
                  value={eta}
                  onChange={v => setEta(v)}
                  ariaLabel="ETA"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
            </div>
            {(() => {
              const chosenCarrier = carriers.find(cr => cr.id === selectedCarrierId);
              const cvCheck = checkCarrierVesselMatch(chosenCarrier?.code, vesselName, '', chosenCarrier?.name);
              if (cvCheck.ok) return null;
              return (
                <div className="p-2.5 rounded-lg bg-amber-950/60 border border-amber-500/50 text-amber-200 text-[11px] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>{cvCheck.warnings.join(' | ')}</span>
                </div>
              );
            })()}

            {jobType !== 'Import' && (
            <div className="p-3.5 bg-[#16263F] rounded-xl border border-[#26395A] space-y-3" data-export-cutoffs>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#E88B2A]">
                  Cut-offs from the line and the terminal
                </span>
                <span className="text-[10px] text-[#A8A299]">Pick date and time</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#A8A299] mb-1 text-[11px] font-medium">CY Gate-In Cutoff</label>
                  <DateTimeField
                    withTime
                    value={cyCutoff}
                    onChange={v => setCyCutoff(v)}
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[#A8A299] mb-1 text-[11px] font-medium">SI Filing Cutoff</label>
                  <DateTimeField
                    withTime
                    value={siCutoff}
                    onChange={v => setSiCutoff(v)}
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[#A8A299] mb-1 text-[11px] font-medium">SOLAS VGM Cutoff</label>
                  <DateTimeField
                    withTime
                    value={vgmCutoff}
                    onChange={v => setVgmCutoff(v)}
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[#A8A299] mb-1 text-[11px] font-medium">Documentation Cutoff</label>
                  <DateTimeField
                    withTime
                    value={docCutoff}
                    onChange={v => setDocCutoff(v)}
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono text-xs"
                  />
                </div>
              </div>
            </div>
            )}
          </div>
        )}

        {/* STEP 6: Dynamic Multi-Line Charges */}
        {step === 6 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-semibold text-sm text-[#F4EFE6]">Step 6 — Charges</h4>
              <div className="flex flex-wrap items-center gap-1.5">
                {/* Fix 16 1.5: the one price finder (the three presets with made-up prices are gone) */}
                <button
                  type="button"
                  data-fill-from-tariff
                  onClick={() => fillFromTariff()}
                  className="px-2 py-1 rounded bg-[#E88B2A] text-[#0A1628] border border-[#E88B2A] text-[10px] font-bold flex items-center gap-1"
                >
                  <Layers className="w-3 h-3" /> Fill from tariff
                </button>
              </div>
            </div>

            {tariffFill && <FilledNote text={tariffFill.text} onUndo={tariffFill.undo} onClose={() => setTariffFill(null)} />}

            {!(FX_USD_INR > 0) && chargeLines.some(l => l.currency === 'USD') && <UsdRateNeeded />}

            <div className="space-y-2 max-h-[270px] overflow-y-auto pr-1">
              {chargeLines.map((line, idx) => (
                <div key={line.id} className="p-2.5 bg-[#16263F] rounded-lg border border-[#26395A] grid grid-cols-12 gap-2 items-center text-[11px]">
                  <input
                    type="text"
                    value={line.chargeCode}
                    onChange={e => setLineCode(idx, e.target.value.toUpperCase())}
                    placeholder="Code"
                    className="col-span-2 bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#E88B2A] font-mono font-bold"
                  />
                  <input
                    type="text"
                    value={line.chargeName}
                    onChange={e => setChargeLines(prev => prev.map((c, i) => i === idx ? { ...c, chargeName: e.target.value } : c))}
                    placeholder="Charge description"
                    className="col-span-4 bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]"
                  />
                  <select
                    value={line.currency}
                    onChange={e => setChargeLines(prev => prev.map((c, i) => i === idx ? { ...c, currency: e.target.value as 'USD' | 'INR' } : c))}
                    className="col-span-1 bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6] font-mono"
                  >
                    <option value="USD">USD</option>
                    <option value="INR">INR</option>
                  </select>
                  <input
                    type="number"
                    value={line.sellRate ?? line.sellAmount}
                    onChange={e => setLineRate(idx, 'sell', Number(e.target.value))}
                    title="Sell / Customer Rate (per unit of the basis)"
                    placeholder="Sell" aria-label="Sell"
                    data-charge-sell-rate={idx}
                    className="col-span-2 bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-emerald-300 font-mono text-right"
                  />
                  <input
                    type="number"
                    value={line.buyRate ?? line.buyCostAmount}
                    onChange={e => setLineRate(idx, 'buy', Number(e.target.value))}
                    title="Buy / Vendor Cost (per unit of the basis)"
                    placeholder="Buy" aria-label="Buy"
                    className="col-span-2 bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-amber-300 font-mono text-right"
                  />
                  <button
                    type="button"
                    onClick={() => setChargeLines(prev => prev.filter((_, i) => i !== idx))}
                    disabled={chargeLines.length <= 1}
                    className="col-span-1 flex justify-center text-[#A8A299] hover:text-rose-400 disabled:opacity-30"
                    title="Remove charge line"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  {/* Fix 9 C17: basis and quantity; amount = quantity x rate */}
                  <div className="col-span-12 flex flex-wrap items-center gap-2 text-[10.5px]" data-charge-basis-row={idx}>
                    <select
                      value={line.basis || 'Per shipment'}
                      onChange={e => setLineBasis(idx, e.target.value as ChargeBasis)}
                      data-charge-basis={idx}
                      className="bg-[#0F1D33] border border-[#26395A] rounded p-1 text-[#F4EFE6]"
                    >
                      {CHARGE_BASES.map(b => <option key={b} value={b}>{b}</option>)}
                    </select>
                    <label className="flex items-center gap-1 text-[#A8A299]">
                      Qty
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={line.quantity ?? 1}
                        onChange={e => setLineQty(idx, Number(e.target.value))}
                        data-charge-qty={idx}
                        className="w-20 bg-[#0F1D33] border border-[#26395A] rounded p-1 text-[#F4EFE6] font-mono text-right"
                      />
                    </label>
                    <span className="font-mono text-[#A8A299]" data-charge-amount={idx}>
                      {basisText(line.basis || 'Per shipment', line.quantity ?? 1, line.currency, line.sellRate ?? line.sellAmount)} = <strong className="text-emerald-300">{line.currency} {Number(line.sellAmount || 0).toLocaleString('en-IN')}</strong>
                      {' '}· cost {line.currency} {Number(line.buyCostAmount || 0).toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() =>
                  setChargeLines(prev => [
                    ...prev,
                    {
                      id: `bchg-${Date.now()}`,
                      // R27: a new line starts empty. The person types the name and amounts.
                      chargeCode: '',
                      chargeName: '',
                      category: 'Misc',
                      currency: 'INR',
                      sellAmount: 0,
                      buyCostAmount: 0,
                      paymentTerm: 'Prepaid',
                    },
                  ])
                }
                className="px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3860] border border-[#26395A] text-xs font-semibold text-[#E88B2A] flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add Charge Line
              </button>

              {canViewFinancialMetrics(currentUser.role) && (
                <div className="p-2.5 bg-[#16263F] rounded-lg border border-[#26395A] text-xs flex flex-wrap items-center gap-3 font-mono">
                  <span className="text-[#A8A299] font-sans">Sell: <strong className="text-[#F4EFE6]">₹{totalRevenueINR.toLocaleString('en-IN')}</strong></span>
                  <span className="text-[#A8A299] font-sans">Buy: <strong className="text-amber-300">₹{totalCostINR.toLocaleString('en-IN')}</strong></span>
                  <span className="text-[#A8A299] font-sans">
                    Net Margin:{' '}
                    <strong className={marginINR >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      ₹{marginINR.toLocaleString('en-IN')} ({marginPercent}%)
                    </strong>
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* STEP 7: Full Deal Review & Confirm */}
        {step === 7 && (
          <div className="space-y-3">
            <h4 className="font-semibold text-sm text-[#F4EFE6]">Step 7 — Full Deal Review &amp; Booking Confirmation</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A] space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#E88B2A] block">Parties &amp; Credit Standing</span>
                <div className="flex justify-between"><span className="text-[#A8A299]">Shipper:</span><strong className="text-[#F4EFE6]">{selectedShipperId ? (shippers.find(x => x.id === selectedShipperId)?.name || parties.find(x => x.id === selectedShipperId)?.name || '—') : '—'}</strong></div>
                <div className="flex justify-between"><span className="text-[#A8A299]">Consignee:</span><strong className="text-[#F4EFE6]">{consignees.find(c => c.id === selectedConsigneeId)?.name || '—'}</strong></div>
                <div className="flex justify-between"><span className="text-[#A8A299]">Carrier:</span><strong className="text-[#F4EFE6]">{carriers.find(c => c.id === selectedCarrierId)?.name || '—'}</strong></div>
                <div className="flex justify-between"><span className="text-[#A8A299]">Credit Gate:</span>
                  <strong className={!selectedShipperId ? 'text-amber-300' : isCreditBreached && creditResolution === 'NONE' ? 'text-rose-400' : 'text-emerald-400'}>
                    {!activeShipper ? `Pending — select the ${jobType === 'Import' ? 'consignee' : 'shipper'} (Step 2)` : !creditLimitSet ? 'No credit limit set — not blocked' : !isCreditBreached ? `Approved (Avail ₹${availableCredit.toLocaleString('en-IN')})` : creditResolution === 'OVERRIDE' ? 'Override Approved' : creditResolution === 'ADVANCE' ? '100% Advance Term' : 'Credit Hold'}
                  </strong>
                </div>
              </div>

              <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A] space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#E88B2A] block">Routing &amp; Vessel Cutoffs</span>
                <div className="flex justify-between"><span className="text-[#A8A299]">POL → POD:</span><strong className="text-sky-300">{reviewPort(polCode)} → {reviewPort(podCode)}</strong></div>
                <div className="flex justify-between"><span className="text-[#A8A299]">Final Destination (FPOD):</span><strong className="text-emerald-400">{reviewPort(fpodCode)}{fpodCode !== podCode ? ' (Transhipment)' : ''}</strong></div>
                <div className="flex justify-between"><span className="text-[#A8A299]">Vessel / Voy:</span><strong className="text-[#F4EFE6] font-mono">{vesselName} / {voyageNumber}</strong></div>
                {jobType !== 'Import' && (
                  <>
                    <div className="flex justify-between"><span className="text-[#A8A299]">CY / VGM Cutoff:</span><strong className="text-amber-300 font-mono">{cutoffText(cyCutoff)} · {cutoffText(vgmCutoff)}</strong></div>
                    <div className="flex justify-between"><span className="text-[#A8A299]">SI / Doc Cutoff:</span><strong className="text-[#F4EFE6] font-mono">{cutoffText(siCutoff)} · {cutoffText(docCutoff)}</strong></div>
                  </>
                )}
              </div>

              <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A] space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#E88B2A] block">Equipment &amp; Cargo Summary</span>
                <div className="flex justify-between"><span className="text-[#A8A299]">Containers ({containersList.length}):</span><strong className="text-[#F4EFE6] font-mono">{containersList.map(c => c.containerNumber).filter(Boolean).join(', ') || 'Not entered yet'}</strong></div>
                <div className="flex justify-between"><span className="text-[#A8A299]">{jobType === 'Import' ? 'Cargo:' : 'Cargo / expected VGM:'}</span><strong className="text-[#F4EFE6]">{grossWeight.toLocaleString('en-IN')} KG{jobType === 'Import' ? '' : ` · about ${vgmWeight.toLocaleString('en-IN')} KG`}</strong></div>
                {canViewFinancialMetrics(currentUser.role) && (
                  <>
                    <div className="flex justify-between"><span className="text-[#A8A299]">Charges ({chargeLines.length} lines):</span><strong className="text-[#F4EFE6] font-mono">₹{totalRevenueINR.toLocaleString('en-IN')}</strong></div>
                    <div className="flex justify-between"><span className="text-[#A8A299]">Est. Gross Margin:</span><strong className="text-emerald-400 font-mono">₹{marginINR.toLocaleString('en-IN')} ({marginPercent}%)</strong></div>
                  </>
                )}
              </div>

              <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A] space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#E88B2A] block">Pre-Booking Readiness Checklist</span>
                {([
                  { key: 'iso', state: readiness.iso, ok: 'ISO 6346 Check Digit Verified', bad: 'ISO 6346 Check Digit FAILED — fix container number (Step 4)', pending: 'ISO 6346 Check Digit — pending (no container number yet)' },
                  { key: 'hs', state: readiness.hs, ok: `8-Digit ITC-HS (${hsCode}) Verified`, bad: `8-Digit ITC-HS (${hsCode}) FAILED — must be exactly 8 digits (Step 4)`, pending: '8-Digit ITC-HS — pending (no HS code yet)' },
                  { key: 'vgm', state: readiness.vgm, ok: 'Expected VGM (cargo plus empty box) is possible for this box', bad: 'SOLAS VGM FAILED — VGM must be above container tare (Step 4)', pending: 'SOLAS VGM — pending (no cargo weight yet)' }
                ] as const).filter(item => !(jobType === 'Import' && item.key === 'vgm')).map(item => (
                  <div
                    key={item.key}
                    className={`flex items-center gap-1.5 ${item.state === 'ok' ? 'text-emerald-300' : item.state === 'bad' ? 'text-rose-400' : 'text-amber-300'}`}
                  >
                    {item.state === 'ok' ? <ShieldCheck className="w-3.5 h-3.5" /> : item.state === 'bad' ? <ShieldAlert className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                    {item[item.state]}
                  </div>
                ))}
                <label className="flex items-center gap-2 cursor-pointer text-[#F4EFE6] pt-1 border-t border-[#1C2D4A]">
                  <input
                    type="checkbox"
                    checked={createHblDraft}
                    onChange={e => setCreateHblDraft(e.target.checked)}
                    className="rounded bg-[#0F1D33] border-[#26395A] text-[#E88B2A] focus:ring-[#E88B2A]"
                  />
                  <span>Auto-generate linked House Bill of Lading (HBL) draft</span>
                </label>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Footer Navigation */}
      <div className="pt-4 border-t border-[#1C2D4A] flex items-center justify-between mt-4">
        {step > 1 ? (
          <button
            onClick={() => setStep(step - 1)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#16263F] text-[#F4EFE6] hover:bg-[#1D3251] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back
          </button>
        ) : (
          <div></div>
        )}

        {step < 7 ? (
          <button
            type="button"
            onClick={handleNextStep}
            className="flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#E88B2A] hover:bg-[#d67b1c] text-[#0A1628] transition-all"
          >
            Continue <ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            onClick={handleSave}
            className="flex items-center gap-1.5 px-5 py-2 text-xs font-bold rounded-lg bg-emerald-500 hover:bg-emerald-600 text-slate-950 transition-all shadow-md shadow-emerald-500/20"
          >
            Confirm & Save Booking
          </button>
        )}
      </div>
    </Modal>

    {isOpen && confirmDiscard && (
      <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Discard this booking?">
        <div className="w-full max-w-sm rounded-xl border border-[#26395A] bg-[#0F1D33] p-5 space-y-3 shadow-2xl">
          <h4 className="font-bold text-sm text-[#F4EFE6]">Discard this booking?</h4>
          <p className="text-xs text-[#A8A299]">What you typed so far will be lost.</p>
          <div className="flex justify-end gap-2">
            <button type="button" autoFocus onClick={() => setConfirmDiscard(false)} className="px-3.5 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d67b1c] text-[#0A1628] text-xs font-bold">Keep editing</button>
            <button type="button" onClick={() => { setConfirmDiscard(false); onClose(); }} className="px-3.5 py-1.5 rounded-lg bg-rose-900/70 hover:bg-rose-800 text-rose-100 text-xs font-bold border border-rose-700">Discard</button>
          </div>
        </div>
      </div>
    )}

    <QuickTradePartyModal
      key={newPartyFor || 'closed'}
      isOpen={newPartyFor !== null}
      onClose={() => setNewPartyFor(null)}
      defaultType={newPartyFor === 'Carrier' ? 'Carrier' : newPartyFor === 'Shipper' ? 'Shipper' : 'Consignee'}
      defaultCountry={newPartyFor === 'Carrier' ? '' : (newPartyFor === 'Shipper') === (jobType !== 'Import') ? 'India' : ''}
      addParty={addParty}
      onPartyCreated={created => {
        // The party is saved in the user's own company (same Add Party function as Party Master), then picked here.
        if (newPartyFor === 'Notify') setNotifyPartyMode(created.id);
        else if (created.type === 'Shipper') { setSelectedShipperId(created.id); setCreditResolution('NONE'); }
        else if (created.type === 'Carrier') setSelectedCarrierId(created.id);
        else setSelectedConsigneeId(created.id);
        setStepError(null);
      }}
    />
  </>
  );
};
