import { jobNumberOf } from '../../lib/jobNumber';
import { chargePayer } from '../../lib/chargePayer';
import { samePartyName } from '../../lib/portalIdentity';
import { mainHblOfJob } from '../../lib/jobHbl';
import { realLineCode } from '../../lib/mblCarriers';
import { cutoffText } from '../../lib/cutoffBoard';
import { JobProfitStrip } from '../../components/common/JobProfitStrip';
import { buildProfitStrip } from '../../lib/jobProfit';
import { onJobTabRequest, takeJobTab, type JobTab } from '../../lib/jobTab';
import { partyWhatsAppNumber } from '../../lib/waNumber';
import { FileUploadField } from '../../components/common/FileUploadField';
import { isLossMargin } from '../../lib/vendorBillChecks';
import { FilePreview } from '../../components/common/FilePreview';
import type { FileRef } from '../../lib/fileStore';
import { appDocumentsForJob, liveDocs, vaultFileOf } from '../../lib/vaultDocs';
import { voyageLeoComplete } from '../../lib/egmVoyages';
import { CargoParticularsEditor } from '../../components/common/CargoParticularsEditor';
import { formatPackages } from '../../lib/packageKind';
import { marginBasis, marginNeedsCheck } from '../../lib/jobMarginView';
import { useDocMatch } from '../../lib/useDocMatch';
import { useNextStepOf, useOpenStep } from '../../lib/useNextSteps';
import { NextStepLine } from '../../components/common/NextStepLine';
import { UndoNotice, useNotYet } from '../../components/common/StatusPrompts';
import { statusSnapshot } from '../../lib/autoStatus';
import type { StatusUndo } from '../../context/AppContext';
import React, { useEffect, useRef, useState } from 'react';
import { useJobTracking } from '../../lib/useJobTracking';
import { statusPillLabel, timelineEventText } from '../../lib/trackingMilestones';
import { JobTrackingMap } from './JobTrackingMap';
import { formatCarrierLabel } from '../../lib/carrierLabel';
import { useApp } from '../../context/AppContext';
import { Shipment, ContainerItem, ChargeItem } from '../../types';
import { StatusPill } from '../../components/common/StatusPill';
import { formatINR, formatUSD, formatWeight, formatCBM, validateISO6346 } from '../../utils/formatters';
import {
  computeInvoiceVsPlannedRevenue,
  computeJobPnl,
  getEffectiveJobRoe,
  getVendorBillBaseINR,
  getVendorBillLineRoe,
  isApprovedVendorBill,
} from '../../lib/jobPnl';
import { companyRateFor } from '../../lib/companyFx';
import { SlotPurchasesPanel } from '../../components/common/SlotPurchasesPanel';
import { noRateMessage } from '../../lib/exchangeRates';
import { makeRateFor, billableInvoicesOfJob } from '../../lib/moneyFacts';
import { printable } from '../../lib/printFacts';
import { parseStandardDate, getSystemDate, getSystemDateISO, formatSystemTimestamp, addDays, formatDateStandard, auditTimeText } from '../../utils/systemClock';
import { canMarkSailed, canMarkArrived } from '../../lib/myTasks';
import { applyJobStatus, jobStatusLabel, AUTO_SAILED_FLAG } from '../../lib/jobStatusMove';
import { statusRank, STATUS_RANK } from '../../lib/jobStatusRank';
import { IMPORT_STATUS_FLOW, importChecklistBadges } from '../../lib/importJobStatus';
import { OverrideReasonDialog } from '../../components/common/OverrideReasonDialog';
import { findJobSailing } from '../../lib/sailingKey';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { computeDnD } from '../../lib/ddTariffs';
import { ddClockLabel, jobBoxClocks, cfsLocationForJob } from '../../lib/containerFleet';
import { jobBoxView } from '../../lib/jobContainerView';
import { JobDdBilling } from '../../components/container-control/DdBillingPanel';
import { CHARGE_BASES, basisText, jobChargeFacts, lineAmount, lineBasisOf, quantityForBasis, normalizeBasis, type ChargeBasis } from '../../lib/chargeBasis';
import { priceLinesFor, priceContextOfJob, fillableLines, fillEmptyLines, fillText, lineForHead, toJobCharge, type PriceLine } from '../../lib/priceFinder';
import { PickList } from '../../components/common/PickList';
import { FilledNote } from '../../components/common/FilledNote';
import { daysBetween, getToday, getVoyageDateFlags, validateCutoffsBeforeEtd } from '../../lib/time';
import { canViewFinancialMetrics, can } from '../../utils/rbac';
import { getPortDisplayName } from '../../utils/portUtils';
import { resolveJobRoute, isImportJob, isSamePort, ORIGIN_MISSING_LABEL } from '../../lib/importRoute';
import { applyContainerEdits, containerAndSealsText, fillHblContainers } from '../../lib/containerNumberEdit';
import { buildRouteChargeDescription } from '../../utils/invoiceUtils';
import {
  ArrowLeft,
  Ship,
  FileText,
  Printer,
  Share2,
  Calendar,
  MapPin,
  Clock,
  ShieldCheck,
  AlertTriangle,
  Plus,
  Trash2,
  Send,
  MessageSquare,
  Edit,
  CheckCircle2,
  ExternalLink,
  DollarSign,
  Download,
  Eye,
  FileCheck,
  RotateCcw,
} from 'lucide-react';
import { WhatsAppPreviewModal } from '../../components/common/WhatsAppPreviewModal';
import { JobDuplicatesLine } from '../../components/common/DuplicateNote';
import { PortSelect } from '../../components/common/PortSelect';
import { Modal } from '../../components/common/Modal';
import type { PortEntry } from '../../lib/portList';
import { cleanCommBody, commGatewayLabel, commStatusLabel } from '../../lib/commHonesty';
import { rrLabel, rateRequestView } from '../../lib/rateRequest'; // Fix 16 2.4
import { setOpenHint as setRateRequestHint } from '../../lib/openHint';

const JobHistoryTab = React.lazy(() => import('./JobHistoryTab'));
const DocumentCheckPanel = React.lazy(() => import('../../components/common/DocumentCheckPanel'));
const BookingUpdatePanel = React.lazy(() => import('../../components/common/BookingUpdatePanel').then(m => ({ default: m.BookingUpdatePanel })));

interface ShipmentDetailProps {
  shipmentId: string;
  onBack: () => void;
}

export const ShipmentDetailPage: React.FC<ShipmentDetailProps> = ({ shipmentId, onBack }) => {
  const {
    shipments,
    chaJobs,
    updateShipment,
    recordJobLeo,
    parties,
    firmDetails,
    hbls,
    updateHBL,
    deliveryOrders,
    igmRecords,
    vgmDeclarations,
    vendorBills,
    invoices,
    documents,
    managedContainers,
    addDocument,
    mbls,
    arrivalNotices,
    dgShipments,
    truckingTrips,
    communications,
    setActivePrintDoc,
    setActiveView,
    setViewParam,
    sendMessage,
    addAuditLog,
    showToast,
    currentUser,
    sailings,
    updateSailing,
    undoStatusChange,
    setJobToRepeat,
    ddTariffs,
    exchangeRates,
    agentTransactions,
    chargeMaster,
    tariffRates,
    customerRates,
    srrs,
    salesQuotations,
    quoteLaneTemplates
  } = useApp();

  const shipment = shipments.find(s => s.id === shipmentId);
  // A2: the status shown follows the recorded events (same rule as the register, tracking list and public tracker)
  const { trackingOf, carrierOf, carrierScacOf } = useJobTracking();
  const shownStatus = shipment ? trackingOf(shipment) : null;

  const [activeTab, setActiveTab] = useState<JobTab>(() => takeJobTab(shipmentId) || 'overview');
  useEffect(() => onJobTabRequest(() => { const t = takeJobTab(shipmentId); if (t) setActiveTab(t); }), [shipmentId]);
  // Fix 13 B3: the document check of this job (the badge and the tab read the same result)
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const { match: docMatch } = useDocMatch();
  const docDiffers = docMatch(shipmentId)?.differs || 0;
  
  // Note state
  const [newNote, setNewNote] = useState('');

  // R22: edit the route (POL / POD / place of delivery) after booking; the change is written to the audit log
  const [routeEdit, setRouteEdit] = useState<null | { pol: PortEntry | null; pod: PortEntry | null; polText: string; podText: string; delivery: string }>(null);
  
  // H1: container numbers are optional at booking; they are entered here when the carrier / depot gives them
  const [cntrEdit, setCntrEdit] = useState<null | Array<{ containerNumber: string; sealNumber: string }>>(null);
  const saveContainerNumbers = () => {
    if (!cntrEdit || !shipment) return;
    for (const row of cntrEdit) {
      const no = row.containerNumber.trim();
      if (!no) continue;
      const iso = validateISO6346(no);
      if (!iso.isValid) { showToast('error', 'Invalid Container Number', `${no}: ${iso.message}`); return; }
    }
    const updatedBoxes = applyContainerEdits(shipment.containers, cntrEdit);
    updateShipment(shipment.id, { containers: updatedBoxes });
    // The job's HBL(s) pick up the numbers where their own fields are still blank (nothing typed on the HBL is overwritten).
    for (const h of hbls.filter(x => x.shipmentId === shipment.id)) {
      const filled = fillHblContainers(h.containers, updatedBoxes);
      if (filled) updateHBL(h.id, { containers: filled, containerAndSeals: containerAndSealsText(filled) });
    }
    addAuditLog('Edited Container Numbers', 'Shipments', shipment.id, `${currentUser?.name || 'User'} entered container numbers on ${jobNumberOf(shipment)}.`);
    showToast('success', 'Container Numbers Saved', 'The job and its HBL now carry the container numbers.');
    setCntrEdit(null);
  };

  // Timeline add state
  const [newEventTitle, setNewEventTitle] = useState('');
  const [newEventDesc, setNewEventDesc] = useState('');
  // D7: Mark arrived — ask for the real date (default today, editable)
  const [arrivedAsk, setArrivedAsk] = useState(false);
  const [arrivalDateInput, setArrivalDateInput] = useState('');
  // Fix 11 D11: Mark sailed asks for the real ATD (never the ETD as the ATD)
  const [sailedAsk, setSailedAsk] = useState(false);
  const [atdInput, setAtdInput] = useState('');
  // Fix 11 C3 / D4: a refused status move: go back (reason) or override the export gates (reason)
  const [statusAsk, setStatusAsk] = useState<null | { kind: 'revert' | 'override'; next: string; issues: string[]; extra?: Partial<Shipment> }>(null);
  
  // Charge add state & ROE (S7: Single job.roe initialized from shipment record)
  const [newChargeDesc, setNewChargeDesc] = useState('');
  const [newChargeAmount, setNewChargeAmount] = useState<number>(0);
  const [newChargeCurrency, setNewChargeCurrency] = useState<'INR' | 'USD'>('USD');
  // Fix 9 C17: basis and quantity of the new charge line
  const [newChargeBasis, setNewChargeBasis] = useState<ChargeBasis>('Per shipment');
  const [newChargeQty, setNewChargeQty] = useState<number>(1);
  const [newChargeCategory, setNewChargeCategory] = useState<any>('Ocean Freight');
  // Fix 16 1.5: the charge head picked from the Charge Master, and where its price came from
  const [newChargeCode, setNewChargeCode] = useState('');
  const [newChargeSource, setNewChargeSource] = useState<{ line: PriceLine; rate: number } | null>(null);
  const [tariffFill, setTariffFill] = useState<{ text: string; undo: () => void } | null>(null);
  const latestCharges = useRef<ChargeItem[]>(shipment?.charges || []);
  latestCharges.current = shipment?.charges || [];
  // A5/D1: a saved job keeps its own rate; otherwise the company Exchange Rates rate (0 when none), never 84.25.
  const [jobRoe, setJobRoe] = useState<number>(() => getEffectiveJobRoe(shipment, companyRateFor('USD', invoices, exchangeRates).rate));
  const [manualSbNo, setManualSbNo] = useState('');
  const [manualLeoDate, setManualLeoDate] = useState(() => getSystemDate().toISOString().slice(0, 10));
  const [docCategoryUpload, setDocCategoryUpload] = useState<'Commercial Invoice' | 'Packing List' | 'Shipping Bill' | 'VGM Certificate' | 'HBL' | 'Customs LEO'>('Commercial Invoice');
  const [previewDocModal, setPreviewDocModal] = useState<{ title: string; fileName: string; fileDataUrl?: string; notes?: string; file?: FileRef } | null>(null);

  // WhatsApp quick trigger
  const [showWhatsAppBox, setShowWhatsAppBox] = useState(false);
  const [waMessage, setWaMessage] = useState('');
  const [leoAlert, setLeoAlert] = useState<string | null>(null);

  // Fix 15b S1: the one next step of this job (and its one button); F1: Mark sailed / arrived use the dialogs above
  const { step: nextStep, loading: nextStepLoading, failed: nextStepFailed, now: nextStepNow } = useNextStepOf(shipment);
  const openNextStep = useOpenStep({ mark_sailed: () => { setAtdInput(''); setSailedAsk(true); }, mark_arrived: () => setArrivedAsk(true) });
  // Fix 15b F1: "Not yet" hides the one-tap Mark sailed / arrived until tomorrow; a mark can be undone for 10 seconds
  const statusNotYet = useNotYet();
  const [jobUndo, setJobUndo] = useState<null | { text: string; u: StatusUndo }>(null);

  // Audit Trail filters (L15 / L26)

  if (!shipment) {
    return (
      <div className="p-8 text-center text-xs">
        <p className="text-rose-400">Shipment not found: {shipmentId}</p>
        <button onClick={onBack} className="mt-3 px-3 py-1.5 rounded bg-[#16263F] text-[#F4EFE6]">
          Return to Shipments
        </button>
      </div>
    );
  }

  const isImport = shipment.jobType === 'Import';
  const linkedHbl = mainHblOfJob(hbls, shipment);
  /** Fix 14 T3: on an import the GSTIN / IEC that matter are the Indian importer's, from the Party Master */
  const importer = parties.find(p => !p.deleted_at && (p.id === (shipment as any).consigneeId || samePartyName(p.name, shipment.consigneeName)));
  const linkedDo = deliveryOrders.find(
    d => d.shipmentId === shipment.id || (shipment.hblNo && d.blNumber === shipment.hblNo) || (shipment.mblNo && d.blNumber === shipment.mblNo)
  );

  const shortPortLabel = (fullName?: string, fallbackCode?: string) => {
    const cleaned = (fullName || '').split('(')[0].split(',')[0].trim();
    return cleaned || fallbackCode || 'Port';
  };
  // G4: on an import the ETD is the overseas port of loading (the job's origin port), not the Indian discharge port
  const polLabel = shipment.jobType === 'Import' && (shipment.originPortName || shipment.originPortCode)
    ? shortPortLabel(shipment.originPortName, shipment.originPortCode)
    : shortPortLabel(shipment.polName, shipment.polCode);
  const podLabel = shortPortLabel(shipment.podName, shipment.podCode);

  const shipmentDocuments = liveDocs(documents).filter(d => d.shipmentId === shipment.id);
  const jobAppDocs = appDocumentsForJob(shipment, { hbls, mbls, deliveryOrders, invoices, arrivalNotices, vgmDeclarations, dgShipments, truckingTrips });
  const shipmentComms = communications.filter(c => c.shipmentId === shipment.id || (shipment.hblNo && c.shipmentId === shipment.hblNo));
  // Fix 11 C8 / F1 / F6: the one P&L, with the company rate function and the job's agent entries
  const unifiedPnl = computeJobPnl(shipment, invoices, vendorBills, makeRateFor(invoices as any[], exchangeRates as any[]), { agentTx: agentTransactions as any[] });
  // Round 11c (C3, E6): the margin says Estimate only when no real invoice / bill is behind it, and flags odd margins
  const jobInvoiceCount = billableInvoicesOfJob(shipment as any, invoices as any[]).length;
  const marginBasisNow = marginBasis(unifiedPnl, jobInvoiceCount);
  const marginCheck = marginNeedsCheck(unifiedPnl);

  // Unified status progress pipeline. Round 11c fix 2 (Part 1.7): imports show the import lifecycle, not the
  // export cutoffs / gate stages.
  // Fix 11 C2: the import steps are the import flow (IGM and BoE are checklist badges, not steps)
  const stages = isImport
    ? IMPORT_STATUS_FLOW.map(f => ({ key: f.status as string, label: f.status === 'sailed' ? 'Sailed from origin' : f.label }))
    : [
        { key: 'booked', label: 'Booked' },
        { key: 'at_cfs', label: 'At CFS' },
        { key: 'at_port', label: 'Port Gate' },
        { key: 'loaded', label: 'Loaded' },
        { key: 'on_vessel', label: 'On Vessel' },
        { key: 'sailed', label: 'Sailed' },
        { key: 'transhipment', label: 'Transhipment' },
        { key: 'discharged', label: 'Discharged' },
        { key: 'delivered', label: 'Delivered' }
      ];

  const activeStatusKey = (() => {
    const k = shownStatus?.status || shipment.status;
    if (isImport && k === 'transhipment') return 'sailed';
    return k;
  })();
  const importBadges = isImport ? importChecklistBadges(shipment, igmRecords as any[]) : null;
  const currentStageIndex = stages.findIndex(st => st.key === activeStatusKey);

  /** Fix 11 C3: save a status through updateShipment (the one rule runs there too); a refusal shows its reason. */
  const commitStatus = (newStatus: string, extra: Partial<Shipment> = {}, opts?: { overrideReason?: string; revertReason?: string }) => {
    const ok = updateShipment(shipment.id, { ...extra, status: newStatus as any, statusLabel: jobStatusLabel(newStatus) }, { ...opts, quiet: true });
    if (ok === false) return false;
    setLeoAlert(null);
    showToast('success', 'Status updated', `${shipment.id} is now ${jobStatusLabel(newStatus)}.`);
    return true;
  };

  const handleStageChange = (newStatus: string, extra: Partial<Shipment> = {}) => {
    const current = shownStatus?.status || shipment.status;
    if (newStatus === current) return;
    // Fix 11 C2: an import is "Arrived" through the Mark-arrived date dialog; DO issued / Delivered only from the DO record
    if (isImport && newStatus === 'discharged' && statusRank(current) < STATUS_RANK.discharged) { setArrivedAsk(true); return; }
    if (isImport && (newStatus === 'destination_cfs' || newStatus === 'delivered') && statusRank(newStatus) > statusRank(current)) {
      showToast('info', 'Set from the Delivery Order', newStatus === 'destination_cfs'
        ? 'Issue the Delivery Order on the DO screen; the job then shows "DO issued".'
        : 'Mark the DO delivered and return every box empty in Container Control; the job then shows "Delivered".');
      return;
    }
    // Fix 11 D11: "Sailed" asks for the real ATD
    if (newStatus === 'sailed' && !extra.atd && statusRank(current) < STATUS_RANK.sailed) { setAtdInput(''); setSailedAsk(true); return; }

    // Impossible Lifecycle Transition Gate (A-20, T-27, AL3): no Discharged / Delivered before the departure
    const today = getToday();
    const depRef = shipment.atd || shipment.etd;
    if ((newStatus === 'discharged' || newStatus === 'delivered') && depRef && daysBetween(today, depRef) > 0) {
      const msg = `Shipment ${shipment.id} has not departed yet (${formatDateStandard(depRef)}). It cannot be marked ${jobStatusLabel(newStatus)} before the vessel departs.`;
      setLeoAlert(msg);
      showToast('error', 'Not yet', msg);
      return;
    }

    const move = applyJobStatus(shipment, newStatus, 'job page', { vgms: vgmDeclarations as any[], currentStatus: current, source: 'user' });
    if (move.ok) { commitStatus(newStatus, extra); return; }
    if (statusRank(newStatus) >= 0 && statusRank(newStatus) < statusRank(current)) {
      setStatusAsk({ kind: 'revert', next: newStatus, extra, issues: [`${shipment.id} is "${jobStatusLabel(current)}". You are moving it back to "${jobStatusLabel(newStatus)}".`] });
      return;
    }
    if (!isImport && move.problems.length > 0 && statusRank(newStatus) >= STATUS_RANK.loaded) {
      setLeoAlert(move.message);
      setStatusAsk({ kind: 'override', next: newStatus, extra, issues: move.problems });
      return;
    }
    showToast('error', 'Status not changed', move.message);
  };

  const handleRecordLeo = (leoDateVal: string, sbNumVal: string) => {
    if (!sbNumVal.trim() || !leoDateVal.trim()) {
      showToast('error', 'Missing Customs Data', 'Enter both 7-digit Shipping Bill number and LEO date.');
      return;
    }
    const leoObj = parseStandardDate(leoDateVal.trim());
    if (shipment.shippingBillDate) {
      const sbObj = parseStandardDate(shipment.shippingBillDate);
      if (!isNaN(leoObj.getTime()) && !isNaN(sbObj.getTime()) && daysBetween(sbObj, leoObj) < 0) {
        showToast('error', 'Invalid LEO Date', `LEO date (${leoDateVal}) cannot be earlier than Shipping Bill date (${shipment.shippingBillDate}).`);
        return;
      }
    }
    if (shipment.atd) {
      const atdObj = parseStandardDate(shipment.atd);
      if (!isNaN(leoObj.getTime()) && !isNaN(atdObj.getTime()) && daysBetween(leoObj, atdObj) < 0) {
        showToast('error', 'Invalid LEO Date', `LEO date (${formatDateStandard(leoDateVal)}) cannot be after vessel ATD (${formatDateStandard(shipment.atd)}).`);
        return;
      }
    }
    // Fix 11 D5: through the CHA record (the one source of SB / LEO); it writes the LEO date and SB on this job.
    // The SB date stays what was recorded (it is never copied from the LEO date).
    if (!recordJobLeo(shipment.id, { leoDate: leoDateVal.trim(), shippingBillNumber: sbNumVal.trim(), shippingBillDate: shipment.shippingBillDate || '' })) return;
    setLeoAlert(null);
    showToast('success', 'LEO Recorded', `Let Export Order (${formatDateStandard(leoDateVal) || leoDateVal}) linked to SB #${sbNumVal.trim()}.`);
  };

  // Fix 9 C9: the job's files go to Storage (B1), never as base64 in the snapshot
  const handleJobFileUploaded = (ref: FileRef) => {
    addDocument({
      id: `doc-job-${Date.now()}`,
      shipmentId: shipment.id,
      title: `${docCategoryUpload} (${shipment.id})`,
      category: docCategoryUpload,
      fileName: ref.fileName,
      fileSize: `${Math.max(1, Math.round(ref.sizeBytes / 1024))} KB`,
      mimeType: ref.mimeType,
      file: ref,
      uploadedAt: formatSystemTimestamp(),
      uploadedBy: currentUser.name,
      status: 'Pending',
    });
  };

  const handleGenerateEgmManifest = () => {
    setActivePrintDoc({
      type: 'MANIFEST',
      data: {
        containerNumber: shipment.containers[0]?.containerNumber || '',
        vessel: `${shipment.vesselName} ${shipment.voyageNumber}`,
        voyage: shipment.voyageNumber,
        portOfLoading: getPortDisplayName(shipment.polName, shipment.polCode),
        portOfDischarge: getPortDisplayName(shipment.podName, shipment.podCode),
        seal: shipment.containers[0]?.sealNumber || '',
        utilization: '100%',
        totalWeight: `${shipment.grossWeight.toLocaleString()} KG`,
        totalCbm: `${shipment.volumeCbm.toFixed(1)} CBM`,
        mblNumber: shipment.mblNo || '',
        egmNumber: shipment.egmNumber || '',
        sailedDate: shipment.atd || shipment.etd || '',
        // E4: the manifest is an ORIGINAL only when every job on this vessel + voyage has its LEO
        isDraft: !voyageLeoComplete(shipment.vesselName, shipment.voyageNumber, shipments, hbls, chaJobs || []),
        hbls: [
          {
            hbl: shipment.hblNo || '',
            shipper: shipment.shipperName,
            cbm: shipment.volumeCbm,
            weight: shipment.grossWeight,
            pkgs: formatPackages(shipment.packagesCount, shipment.packageType) || '—',
            dest: shipment.placeOfDelivery,
            leoDate: shipment.leoDate || '',
            sbNo: shipment.shippingBillNo || ''
          }
        ]
      }
    });
    showToast('success', 'EGM Manifest Generated', `Auto-pulled ${shipment.hblNo || 'the HBL'} onto ${shipment.vesselName} ${shipment.voyageNumber} manifest.`);
  };

  const handleAddEvent = () => {
    if (!newEventTitle.trim()) return;
    const timestamp = formatSystemTimestamp();
    const newEvent = {
      id: 'ev-' + Date.now(),
      timestamp,
      title: newEventTitle,
      location: shipment.polName,
      description: newEventDesc || 'Status updated by operations team.',
      category: 'port' as const,
      source: 'MANUAL' as const,
      user: currentUser.name
    };
    updateShipment(shipment.id, {
      events: [newEvent, ...shipment.events]
    });
    setNewEventTitle('');
    setNewEventDesc('');
    showToast('success', 'Timeline Event Logged', newEventTitle);
  };

  const handleAddCharge = () => {
    // Fix 9 C17: the typed figure is the rate per unit of the basis; amount = quantity x rate
    const lineTotal = lineAmount(newChargeQty, newChargeAmount);
    if (!newChargeDesc.trim() || !newChargeAmount || newChargeAmount <= 0 || lineTotal <= 0) {
      showToast('error', 'Missing Charge Details', 'Enter charge description, a quantity and a positive rate before adding.');
      return;
    }
    const isUSD = newChargeCurrency === 'USD';
    // A5: a USD charge needs a rate — block the add rather than invent 84.25.
    if (isUSD && !(jobRoe > 0)) {
      showToast('error', 'USD Rate Not Set', `${noRateMessage('USD')}, then set the Job ROE.`);
      return;
    }
    const roe = isUSD ? jobRoe : 1;
    const amountInINR = Math.round(lineTotal * roe);
    const newChg: ChargeItem = {
      id: 'chg-' + Date.now(),
      chargeCode: newChargeCode || 'GEN',
      chargeName: newChargeDesc.trim(),
      category: newChargeCategory,
      currency: newChargeCurrency,
      amount: lineTotal,
      rate: roe,
      amountInINR,
      billedTo: chargePayer(shipment.jobType, { chargeName: newChargeDesc, category: newChargeCategory }),
      paymentTerm: 'Prepaid',
      status: 'pending',
      basis: newChargeBasis,
      quantity: newChargeQty,
      unitRate: newChargeAmount,
      // Fix 16 1.5: the price source stays only while the rate is the finder's
      ...(newChargeSource && newChargeSource.rate === newChargeAmount ? { priceSource: { source: newChargeSource.line.source, id: newChargeSource.line.sourceId, label: newChargeSource.line.sourceLabel } } : {}),
    };
    // Fix 11 C8 (found in self-review): revenue and margin are worked out from the charges and invoices, never
    // stored on the job
    updateShipment(shipment.id, {
      charges: [...shipment.charges, newChg],
    });
    setNewChargeDesc('');
    setNewChargeAmount(0);
    setNewChargeBasis('Per shipment');
    setNewChargeQty(1);
    setNewChargeCode('');
    setNewChargeSource(null);
    showToast('success', 'Charge Added', `${newChargeDesc} - ${basisText(newChargeBasis, newChargeQty, newChargeCurrency, newChargeAmount)} = ${newChargeCurrency} ${lineTotal} (@ ROE ${roe})`);
  };

  // Fix 16 1.5: the job's price context (the same reader as the booking wizard, quote, arrival notice and invoice)
  const jobHblCount = hbls.filter(h => h.shipmentId === shipment.id && h.status !== 'Cancelled').length;
  const jobPriceContext = () => priceContextOfJob(shipment, jobHblCount, getSystemDateISO(), { withBuy: canViewFinancialMetrics(currentUser?.role) });
  const jobPriceState = () => ({ tariffRates, customerRates, chargeMaster, srrs: srrs as any[], shipments: shipments.filter(j => j.id !== shipment.id) as any[], quotes: salesQuotations as any[], templates: quoteLaneTemplates as any[], today: getSystemDateISO() });
  const fxOf = (cur: string) => (cur === 'USD' ? jobRoe : companyRateFor(cur, invoices, exchangeRates).rate);
  /** Picking a head fills its name, category, basis, quantity and (if the tariff has one) its price; all editable. */
  const pickChargeHead = (code: string) => {
    setNewChargeCode(code);
    const head = chargeMaster.find(h => h.code === code);
    if (!head) { setNewChargeSource(null); return; }
    setNewChargeDesc(head.name);
    setNewChargeCategory(head.category);
    const l = lineForHead(code, jobPriceContext(), jobPriceState());
    const basis = normalizeBasis(l?.basis || head.defaultBasis);
    setNewChargeBasis(basis);
    setNewChargeQty(l?.quantity ?? quantityForBasis(basis, jobChargeFacts(shipment, jobHblCount)));
    if (l && l.rate !== null) {
      // the job keeps INR or USD; another currency is turned into INR at the company's rate
      const inrRate = l.currency === 'INR' || l.currency === 'USD' ? l.rate : Math.round(l.rate * (fxOf(l.currency) || 0) * 100) / 100;
      const rate = l.minApplied ? Number(l.amount) : inrRate;
      if (l.minApplied) { setNewChargeBasis('Per shipment'); setNewChargeQty(1); }
      setNewChargeCurrency(l.currency === 'USD' ? 'USD' : 'INR');
      setNewChargeAmount(rate);
      setNewChargeSource({ line: l, rate });
    } else {
      setNewChargeCurrency(head.defaultCurrency === 'USD' ? 'USD' : 'INR');
      setNewChargeAmount(0);
      setNewChargeSource(null);
    }
  };
  /** "Fill from tariff": the priced heads the job does not have yet, as pending charges; one Undo. */
  const fillJobFromTariff = () => {
    const ctx = jobPriceContext();
    const lines = fillableLines(priceLinesFor(ctx, jobPriceState()));
    const noRate = lines.filter(l => l.currency !== 'INR' && !(fxOf(l.currency) > 0));
    const usable = lines.filter(l => !noRate.includes(l));
    const before = shipment.charges || [];
    const made = usable.map((l, i) => {
      const c = toJobCharge(l, { id: `chg-${Date.now()}-${i}`, roe: jobRoe, fx: fxOf });
      return { ...c, billedTo: l.isCost ? c.billedTo : chargePayer(shipment.jobType, { chargeName: c.chargeName, category: c.category }) };
    });
    const res = fillEmptyLines(before, made, x => x.chargeCode);
    if (!res.added) {
      showToast('info', lines.length ? 'Nothing to add' : 'No tariff price for this job', noRate.length ? `Set the ${[...new Set(noRate.map(l => l.currency))].join(', ')} rate first.` : lines.length ? 'Every priced charge is already on the job.' : 'Add rows in Commercial > Tariff for this lane, or pick a charge and type the price.');
      return;
    }
    const added = res.lines.slice(before.length);
    updateShipment(shipment.id, { charges: res.lines });
    addAuditLog('Charges from tariff', 'Shipments', shipment.id, `Job charges from tariff for job ${jobNumberOf(shipment)} by ${currentUser?.name || 'User'}: ${added.length} lines (${fillText(ctx, usable)})`);
    setTariffFill({
      text: `${fillText(ctx, usable)}${res.kept ? ` · ${res.kept} already on the job, kept` : ''}${noRate.length ? ` · ${noRate.length} left out (no exchange rate)` : ''}`,
      undo: () => {
        const ids = new Set(added.map(c => c.id));
        const now = latestCharges.current;
        if (now.some(c => ids.has(c.id) && (c.status !== 'pending' || c.invoiceId))) { showToast('warning', 'Cannot undo', 'A charge from this fill is already on an invoice.'); return; }
        updateShipment(shipment.id, { charges: now.filter(c => !ids.has(c.id)) });
        setTariffFill(null);
      },
    });
  };

  /** Fix 13 D2: the company's own booking confirmation: print, PDF, email and WhatsApp in one window */
  const openBookingConfirmation = () => setActivePrintDoc({ type: 'BOOKING_CONFIRMATION', data: { jobId: shipment.id, bookingNo: shipment.bookingNo } });

  const handleSendWhatsApp = () => {
    if (!waMessage.trim()) return;
    sendMessage({
      shipmentId: shipment.id,
      partyName: shipment.shipperName,
      channel: 'WhatsApp',
      direction: 'Outbound',
      recipient: shipment.shipperName,
      body: waMessage,
      status: 'Draft' // Fix 11 I3: opened in WhatsApp for the person to send; never logged as sent by the app
    });
    setShowWhatsAppBox(false);
    setWaMessage('');
  };

  const saveRouteEdit = () => {
    if (!routeEdit) return;
    // Round 11c fix 4 (F6): older jobs may carry only `direction`, not `jobType`; both mean import.
    const imp = isImportJob(shipment);
    const before = imp
      ? `POL ${shipment.originPortName || shipment.originPortCode || '—'} → POD ${shipment.podName || shipment.podCode || '—'} → ${shipment.placeOfDelivery || '—'}`
      : `POL ${shipment.polName || shipment.polCode || '—'} → POD ${shipment.podName || shipment.podCode || '—'} → ${shipment.placeOfDelivery || '—'}`;
    const updates: Partial<Shipment> = {};
    if (routeEdit.pol) {
      const label = `${routeEdit.pol.name}, ${routeEdit.pol.country}`;
      if (imp) Object.assign(updates, { originPortCode: routeEdit.pol.code || routeEdit.pol.id, originPortName: label, polCode: routeEdit.pol.code || routeEdit.pol.id, polName: label });
      else Object.assign(updates, { polCode: routeEdit.pol.code || routeEdit.pol.id, polName: label });
    }
    if (routeEdit.pod) {
      const podLabel = `${routeEdit.pod.name}, ${routeEdit.pod.country}`;
      Object.assign(updates, { podCode: routeEdit.pod.code || routeEdit.pod.id, podName: podLabel });
      // F6: an older job's final port (FPOD) that was just the old POD follows the new POD, so prints do not keep the old port.
      if (!imp && shipment.fpodName && (isSamePort(shipment.fpodName, shipment.podName) || isSamePort(shipment.fpodCode, shipment.podCode))) {
        Object.assign(updates, { fpodCode: routeEdit.pod.code || routeEdit.pod.id, fpodName: podLabel });
      }
    }
    if (routeEdit.delivery.trim() !== (shipment.placeOfDelivery || '')) updates.placeOfDelivery = routeEdit.delivery.trim();
    if (Object.keys(updates).length === 0) { setRouteEdit(null); return; }
    updateShipment(shipment.id, updates);
    const after = `POL ${(updates as any).polName || (updates as any).originPortName || (imp ? shipment.originPortName : shipment.polName) || '—'} → POD ${(updates as any).podName || shipment.podName || '—'} → ${updates.placeOfDelivery ?? shipment.placeOfDelivery ?? '—'}`;
    addAuditLog('Edited Job Route', 'Shipments', shipment.id, `${currentUser?.name || 'User'} changed the route of ${jobNumberOf(shipment)}.`, before, after);
    showToast('success', 'Route Updated', 'The job route was changed and logged in the audit log.');
    setRouteEdit(null);
  };

  return (
    <div className="space-y-4">
      {routeEdit && (
        <Modal isOpen onClose={() => setRouteEdit(null)} title="Edit route" subtitle={jobNumberOf(shipment)} maxWidth="md">
          <div className="space-y-3 text-xs">
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Port of Loading (POL)</label>
              <PortSelect
                value={routeEdit.pol ? (routeEdit.pol.code || routeEdit.pol.id) : routeEdit.polText}
                onChange={p => setRouteEdit(prev => prev ? { ...prev, pol: p } : prev)}
                kinds={['Seaport']}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
              />
            </div>
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Port of Discharge (POD)</label>
              <PortSelect
                value={routeEdit.pod ? (routeEdit.pod.code || routeEdit.pod.id) : routeEdit.podText}
                onChange={p => setRouteEdit(prev => prev ? { ...prev, pod: p } : prev)}
                kinds={['Seaport']}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
              />
            </div>
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Place of Delivery</label>
              <input
                type="text"
                value={routeEdit.delivery}
                onChange={e => setRouteEdit(prev => prev ? { ...prev, delivery: e.target.value } : prev)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#1C2D4A]">
              <button type="button" onClick={() => setRouteEdit(null)} className="px-3 py-1.5 rounded bg-[#16263F] text-[#A8A299]">Cancel</button>
              <button type="button" onClick={saveRouteEdit} className="px-4 py-1.5 rounded bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold">Save route</button>
            </div>
          </div>
        </Modal>
      )}
      {/* Top Header & Breadcrumb */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <button
            onClick={onBack}
            className="flex items-center gap-1.5 text-xs text-[#A8A299] hover:text-[#F4EFE6] transition-colors mb-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Shipments
          </button>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h1 className="text-xl sm:text-2xl font-bold font-mono tracking-tight text-[#E88B2A] whitespace-nowrap">
              {shipment.id}
            </h1>
            <StatusPill status={shownStatus?.status || shipment.status} label={shownStatus ? statusPillLabel(shownStatus) : undefined} size="md" pulse={shipment.status === 'on_vessel' || shipment.status === 'delayed'} />
            {/* Fix 11 D4: the voyage sailed but the job could not move (no LEO / VGM / box number) */}
            {(shipment as any).statusFlag === AUTO_SAILED_FLAG && (
              <span data-status-flag className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30">{AUTO_SAILED_FLAG}</span>
            )}
            {/* Fix 11 C2: IGM and BoE are checklist badges on an import, not steps */}
            {importBadges && (
              <>
                <span data-import-badge="igm" className={`whitespace-nowrap px-2 py-0.5 rounded-full text-[10px] font-bold border ${importBadges.igm ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30' : 'bg-[#16263F] text-[#6E6A64] border-[#26395A]'}`}>IGM {importBadges.igm ? 'filed' : importBadges.igmListed ? 'being prepared' : 'not filed'}</span>
                <span data-import-badge="boe" className={`whitespace-nowrap px-2 py-0.5 rounded-full text-[10px] font-bold border ${importBadges.boe ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30' : 'bg-[#16263F] text-[#6E6A64] border-[#26395A]'}`}>BoE {importBadges.boe ? 'filed' : 'not filed'}</span>
              </>
            )}
            <span className="text-xs text-[#A8A299] hidden sm:inline">
              {shipment.referenceNo ? `Ref: ${shipment.referenceNo}` : ''}
            </span>
          </div>
        </div>

        {/* Quick Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {/* D7: one-click auto status when the voyage dates have passed */}
          {canMarkSailed({ ...shipment, status: (shownStatus?.status || shipment.status) as any }, getSystemDate()) && (
            <button
              data-mark-sailed
              onClick={() => { setAtdInput(''); setSailedAsk(true); }}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-colors"
            >
              Mark sailed?
            </button>
          )}
          {canMarkArrived({ ...shipment, status: (shownStatus?.status || shipment.status) as any }, getSystemDate()) && (
            <button
              data-mark-arrived
              onClick={() => setArrivedAsk(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-sky-700 hover:bg-sky-600 text-white transition-colors"
            >
              Mark arrived?
            </button>
          )}
          {linkedHbl && (
            <button
              onClick={() => setActivePrintDoc({ type: 'HBL', data: linkedHbl })}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] transition-colors"
            >
              <FileText className="w-3.5 h-3.5 text-[#E88B2A]" />
              View HBL ({linkedHbl.hblNumber.split('-').pop()})
            </button>
          )}

          {/* Fix 13 D2 */}
          <button
            data-booking-confirmation
            onClick={openBookingConfirmation}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] transition-colors"
          >
            <FileText className="w-3.5 h-3.5 text-[#E88B2A]" />
            Booking confirmation
          </button>

          {/* Fix 15b E1: a new job with the same parties, route, cargo, boxes and charges (opens the booking wizard) */}
          {!shipment.deleted_at && (
            <button
              data-repeat-job
              onClick={() => setJobToRepeat(shipment.id)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#E88B2A]" />
              Repeat this job
            </button>
          )}

          <button
            onClick={() => {
              setWaMessage(`Dear ${shipment.shipperName}, your shipment ${shipment.id} on vessel ${shipment.vesselName} is currently ${shownStatus?.statusLabel || shipment.statusLabel}.`);
              setShowWhatsAppBox(true);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-400 border border-emerald-800/60 transition-colors"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            WhatsApp Update
          </button>

          <button
            onClick={() => {
              setActiveView('public_tracking');
              setViewParam(shipment.id);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-sky-400 border border-[#26395A] transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Track Link
          </button>
        </div>
      </div>

      {/* Fix 16 2.4: the rate request this job was booked on (by id) */}
      {(() => {
        const rr = shipment.rateRequestId ? srrs.find(x => x.id === shipment.rateRequestId && !x.deletedAt) : undefined;
        const rv = rr ? rateRequestView(rr, getSystemDateISO()) : null;
        return rr && rv ? (
          <p className="text-[11px] text-[#A8A299]" data-job-rate-request={rr.id}>
            Booked on{' '}
            <button type="button" className="font-mono text-[#E88B2A] underline underline-offset-2" onClick={() => { setRateRequestHint('rate_requests', rr.id); setActiveView('rate_requests'); }}>Rate request {rrLabel(rr)}</button>
            {' '}· {rv.tab}{rv.usedText ? ` · ${rv.usedText}` : ''}
          </p>
        ) : null;
      })()}
      {/* Fix 15b S1: one line: the next thing to do on this job, by when, and one button to it */}
      <NextStepLine step={nextStep} now={nextStepNow} loading={nextStepLoading} failed={nextStepFailed} onOpen={openNextStep}
        onNotYet={() => statusNotYet.say('job', shipment.id)} snoozed={statusNotYet.snoozed('job', shipment.id)} />
      {jobUndo && <UndoNotice text={jobUndo.text} onUndo={() => undoStatusChange(jobUndo.u)} onClose={() => setJobUndo(null)} />}
      {/* Fix 15b S3: a number of this job that is also on another live job (a warning only) */}
      <JobDuplicatesLine job={shipment} />

      {/* WhatsApp Preview-Before-Send Modal */}
      <WhatsAppPreviewModal
        isOpen={showWhatsAppBox}
        onClose={() => setShowWhatsAppBox(false)}
        recipientName={shipment.shipperName}
        phoneNumber={
          // Fix 14: the shipper's own number, or blank (it used to fall back to OUR number)
          partyWhatsAppNumber(parties as any[], parties.find(p => p.id === shipment.shipperId)?.name || shipment.shipperName)
        }
        defaultMessage={waMessage}
        shipmentId={shipment.id}
        docTitle={`Shipment Advice — ${shipment.id}`}
      />

      {/* Direction-Specific Customs / Operational Gate Strip */}
      {isImport ? (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-[#A8A299]">Import Customs &amp; DO Gate:</span>
            <span className="px-2 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-800 font-mono font-semibold flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-sky-400" />
              IGM: {importBadges?.igmNumber || (importBadges?.igmListed ? 'Line IGM no. not entered' : 'Not listed yet')}
            </span>
            {(() => {
              // Round 11c fix 2 (Part 1.7): BoE status is "Not entered" until the user types a real number.
              const boe = (shipment as any).boeNumber || (shipment as any).billOfEntryNumber || '';
              const label = boe ? `Duty / BoE: ${boe}` : 'Duty / BoE: Not entered';
              const cls = boe
                ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                : 'bg-[#16263F] text-[#A8A299] border-[#26395A]';
              return (
                <span className={`px-2 py-0.5 rounded border font-mono font-semibold ${cls}`}>
                  {label}
                </span>
              );
            })()}
            <span className={`px-2 py-0.5 rounded border font-mono font-semibold ${
              linkedDo?.status === 'Pending Charges' || (linkedDo && !linkedDo.paymentCleared)
                ? 'bg-amber-950 text-amber-300 border-amber-800'
                : 'bg-emerald-950 text-emerald-300 border-emerald-800'
            }`}>
              DO: {linkedDo ? `${linkedDo.doNumber} (${linkedDo.status})` : 'Pending Release'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setActiveView('import_manifest')}
              className="text-[10px] px-2.5 py-1 rounded bg-[#16263F] hover:bg-[#1D3251] text-sky-300 border border-[#26395A] font-semibold transition-all"
            >
              View IGM Manifest
            </button>
            <button
              onClick={() => {
                if (linkedDo) {
                  setViewParam(linkedDo.id);
                } else {
                  setViewParam(undefined);
                }
                setActiveView('delivery_orders');
              }}
              className="text-[10px] px-2.5 py-1 rounded bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold transition-all shadow-sm flex items-center gap-1"
            >
              <FileCheck className="w-3 h-3" />
              {linkedDo ? `Open DO (${linkedDo.doNumber})` : 'Manage Delivery Order'}
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-[#A8A299]">Export LEO Gate:</span>
            {shipment.leoDate ? (
              <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800 font-mono font-semibold flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                LEO Recorded ({formatDateStandard(shipment.leoDate) || shipment.leoDate}) {shipment.shippingBillNo ? `• SB #${shipment.shippingBillNo}` : ''}
              </span>
            ) : (shipment.status === 'loaded' || shipment.status === 'on_vessel' || shipment.status === 'sailed' || shipment.status === 'transhipment' || shipment.status === 'discharged' || shipment.status === 'delivered') ? (
              <span className="px-2 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-800 font-mono font-semibold flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-sky-400" />
                Sailed · LEO date not entered
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-800 font-mono font-semibold flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                LEO Pending • Enter Customs LEO Below to Load Vessel
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!shipment.leoDate && (
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  type="text"
                  value={manualSbNo}
                  onChange={e => setManualSbNo(e.target.value)}
                  placeholder="7-digit SB #"
                  className="w-28 bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-[11px] font-mono text-[#F4EFE6]"
                />
                <input
                  type="date"
                  value={manualLeoDate}
                  onChange={e => setManualLeoDate(e.target.value)}
                  className="bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-[11px] font-mono text-[#F4EFE6]"
                />
                <button
                  type="button"
                  onClick={() => handleRecordLeo(manualLeoDate, manualSbNo)}
                  className="text-[11px] px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold"
                >
                  Save LEO
                </button>
              </div>
            )}

            <button
              onClick={handleGenerateEgmManifest}
              className="text-[10px] px-2.5 py-1 rounded bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold transition-all shadow-sm flex items-center gap-1"
            >
              <Printer className="w-3 h-3" />
              Build EGM Manifest ({shipment.vesselName})
            </button>
          </div>
        </div>
      )}

      {/* Status Behind Voyage & Cutoff Order Warnings (G1) */}
      {(() => {
        const voyageFlags = getVoyageDateFlags({ ...shipment, status: trackingOf(shipment).status }, sailings) /* Fix 11 C1: shown status */;
        const behind = voyageFlags.behindVoyage;
        const cutoffErrs = validateCutoffsBeforeEtd(shipment.etd, shipment);
        if (!behind && !voyageFlags.arrivalNotUpdated && cutoffErrs.length === 0) return null;
        return (
          <div className="p-3 bg-amber-950/60 border border-amber-500/70 rounded-xl text-amber-200 text-xs space-y-1">
            {behind && (
              <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                <span className="flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  Status behind voyage: Linked vessel {shipment.vesselName} / {shipment.voyageNumber} has departed ({formatDateStandard(shipment.atd || shipment.etd)}), while job is still "{jobStatusLabel(shownStatus?.status || shipment.status)}".
                </span>
                <button
                  type="button"
                  onClick={() => {
                    // Fix 11 D4: through the same checks as every other move; the voyage's real ATD comes with it
                    const sl = findJobSailing(shipment as any, sailings as any[]);
                    const atd = String((sl as any)?.atd || shipment.atd || '').slice(0, 10);
                    handleStageChange('sailed', atd ? { atd } : {});
                  }}
                  className="px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px]"
                >
                  Sync Status → Sailed
                </button>
              </div>
            )}
            {voyageFlags.arrivalNotUpdated && (
              <div className="flex items-center gap-1.5 text-rose-200 font-semibold">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span>Arrival not updated: voyage ETA ({formatDateStandard(shipment.eta)}) has passed but no arrival is recorded on this job.</span>
              </div>
            )}
            {cutoffErrs.map(err => (
              <div key={err} className="flex items-center gap-1.5 text-rose-200">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span>Invalid Cutoff Date: {err}</span>
              </div>
            ))}
          </div>
        );
      })()}

      {/* LEO Gate Alert Banner */}
      {leoAlert && (
        <div className="p-3 bg-rose-950 border border-rose-500 rounded-xl text-rose-200 text-xs flex items-center justify-between gap-3 shadow-lg animate-in fade-in duration-150">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{leoAlert}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {leoAlert.includes('VGM') && (
              <button
                onClick={() => { setActiveView('vgm'); setViewParam(shipment.id); }}
                className="px-2.5 py-1 rounded bg-[#E88B2A] text-[#0A1628] font-bold text-xs"
              >
                Open SOLAS VGM Module
              </button>
            )}
            <button
              onClick={() => setLeoAlert(null)}
              className="text-xs text-rose-300 underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Lifecycle Progress Bar */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 shadow-sm">
        <div className="flex items-center justify-between overflow-x-auto pb-1 gap-2">
          {stages.map((st, idx) => {
            const isCompleted = currentStageIndex >= idx;
            const isCurrent = currentStageIndex === idx;

            return (
              <button
                key={st.key}
                type="button"
                onClick={() => handleStageChange(st.key)}
                className="flex-1 flex flex-col items-center min-w-[70px] relative text-left group cursor-pointer focus:outline-none"
              >
                {idx > 0 && (
                  <div
                    className={`absolute top-3 right-1/2 left-[-50%] h-0.5 z-0 ${
                      isCompleted ? 'bg-[#E88B2A]' : 'bg-[#1C2D4A]'
                    }`}
                  />
                )}
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold z-10 transition-all group-hover:scale-125 ${
                    isCurrent
                      ? 'bg-[#E88B2A] text-[#0A1628] ring-4 ring-[#E88B2A]/20 scale-110'
                      : isCompleted
                      ? 'bg-[#E88B2A] text-[#0A1628]'
                      : 'bg-[#16263F] text-[#6E6A64] border border-[#26395A]'
                  }`}
                >
                  {isCompleted ? <CheckCircle2 className="w-4 h-4 stroke-[2.5]" /> : idx + 1}
                </div>
                <span
                  className={`text-[10px] font-medium mt-1.5 uppercase tracking-wider text-center ${
                    isCurrent ? 'text-[#E88B2A] font-bold' : isCompleted ? 'text-[#F4EFE6]' : 'text-[#6E6A64]'
                  }`}
                >
                  {st.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Fix 14 N2: what this job makes, from the same P&L as the tab it opens */}
      {canViewFinancialMetrics(currentUser.role) && <JobProfitStrip strip={buildProfitStrip(unifiedPnl, jobInvoiceCount)} onOpen={() => { setActiveTab('charges'); requestAnimationFrame(() => tabsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })); }} />}

      {/* 8 Tabs Navigation */}
      <div ref={tabsRef} className="flex items-center gap-1 border-b border-[#1C2D4A] overflow-x-auto text-xs pb-1">
        {[
          { id: 'overview', label: 'Overview' },
          { id: 'containers', label: `Containers (${shipment.containers.length})` },
          { id: 'documents', label: `Documents (${shipmentDocuments.length})` },
          { id: 'timeline', label: `Timeline (${shipment.events.length})` },
          { id: 'charges', label: `Charges & P&L` },
          { id: 'communication', label: 'Communication Hub' },
          { id: 'notes', label: 'Notes & Special Instructions' },
          { id: 'audit', label: 'Audit Trail' },
          { id: 'doccheck', label: 'Document check' }
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`px-3 py-2 rounded-t-lg font-medium whitespace-nowrap transition-colors border-b-2 ${
              activeTab === tab.id
                ? 'border-[#E88B2A] text-[#E88B2A] bg-[#16263F]/50 font-semibold'
                : 'border-transparent text-[#A8A299] hover:text-[#F4EFE6] hover:bg-[#16263F]/30'
            }`}
          >
            {tab.label}
            {tab.id === 'doccheck' && docDiffers > 0 && <span data-doc-tab-badge className="ml-1.5 px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold">{docDiffers}</span>}
          </button>
        ))}
      </div>

      {activeTab === 'doccheck' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4">
          <React.Suspense fallback={<p className="text-xs text-[#A8A299]">Opening the document check…</p>}><DocumentCheckPanel jobId={shipment.id} /></React.Suspense>
        </div>
      )}

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          {/* Parties Block */}
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
            <span className="font-bold text-[#E88B2A] uppercase tracking-wider block text-[11px] pb-1 border-b border-[#1C2D4A]">
              Trade Parties
            </span>
            <div>
              <span className="text-[10px] font-bold text-[#6E6A64] uppercase">Shipper:</span>
              <p className="font-bold text-[#F4EFE6] text-sm">{shipment.shipperName}</p>
              <p className="text-[#A8A299] text-[11px]">{shipment.shipperAddress}</p>
              {!isImport && <p className="font-mono text-[#E88B2A] text-[10px] mt-0.5">GSTIN: {shipment.shipperGstin || '—'}</p>}
            </div>
            <div className="pt-2 border-t border-[#1C2D4A]">
              <span className="text-[10px] font-bold text-[#6E6A64] uppercase">Consignee:</span>
              <p className="font-bold text-[#F4EFE6]">{shipment.consigneeName}</p>
              <p className="text-[#A8A299] text-[11px]">{shipment.consigneeAddress}</p>
              {isImport
                ? <p className="font-mono text-[#E88B2A] text-[10px] mt-0.5">GSTIN: {importer?.gstin || '—'} · IEC: {importer?.iec || '—'}</p>
                : <p className="text-[10px] text-zinc-400">Destination: {shipment.consigneeCountry || '—'}</p>}
            </div>
            <div className="pt-2 border-t border-[#1C2D4A]">
              <span className="text-[10px] font-bold text-[#6E6A64] uppercase">Notify Party:</span>
              <p className="font-semibold text-sky-300">{shipment.notifyPartyName || 'SAME AS CONSIGNEE'}</p>
              {shipment.notifyPartyAddress && <p className="text-[#A8A299] text-[10px]">{shipment.notifyPartyAddress}</p>}
            </div>
            <div className="pt-2 border-t border-[#1C2D4A]">
              <span className="text-[10px] font-bold text-[#6E6A64] uppercase">Overseas Agent:</span>
              {printable(shipment.agentName) ? (
                <p className="font-medium text-[#F4EFE6]">{shipment.agentName}</p>
              ) : (
                <p className="text-[11px] font-semibold text-amber-300" data-agent-missing>{hbls.some(h => h.shipmentId === shipment.id && !['Draft', 'Cancelled'].includes(h.status)) ? 'Not entered' : 'Not entered: add the overseas / destination agent before issuing the HBL.'}</p>
              )}
            </div>
          </div>

          {/* Route Block */}
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
            <span className="font-bold text-[#E88B2A] uppercase tracking-wider text-[11px] pb-1 border-b border-[#1C2D4A] flex items-center justify-between">
              <span>Routing & Port Details</span>
              <button
                type="button"
                onClick={() => {
                  const imp = isImportJob(shipment);
                  setRouteEdit({
                    pol: null,
                    pod: null,
                    polText: imp ? (shipment.originPortCode || shipment.originPortName || '') : (shipment.polCode || shipment.polName || ''),
                    podText: shipment.podCode || shipment.podName || '',
                    delivery: shipment.placeOfDelivery || '',
                  });
                }}
                className="px-2 py-0.5 rounded bg-[#16263F] hover:bg-[#1e3252] border border-[#26395A] text-[#F4EFE6] normal-case font-semibold text-[10px]"
              >
                Edit route
              </button>
            </span>
            <div className="space-y-2">
              <div>
                <span className="text-[10px] text-[#6E6A64] uppercase">Place of Receipt:</span>
                <p className="font-semibold text-[#F4EFE6]">{shipment.placeOfReceipt || '—'}</p>
              </div>
              {(() => {
                const route = resolveJobRoute({
                  ...shipment,
                  mbl: linkedHbl ? { polCode: linkedHbl.polCode, polName: linkedHbl.portOfLoading, podCode: linkedHbl.podCode, podName: linkedHbl.portOfDischarge } : null,
                });
                return (
                  <>
                    <div>
                      <span className="text-[10px] text-[#6E6A64] uppercase">Port of Loading (POL):</span>
                      {route.isImport && route.originMissing ? (
                        <p className="font-bold text-rose-400 text-sm">{ORIGIN_MISSING_LABEL}</p>
                      ) : (
                        <p className="font-bold text-emerald-400 text-sm">{route.polName || '—'}{route.polCode ? ` (${route.polCode})` : ''}</p>
                      )}
                    </div>
                    <div>
                      <span className="text-[10px] text-[#6E6A64] uppercase">Port of Discharge (POD):</span>
                      <p className="font-bold text-sky-400 text-sm">{route.podName || '—'}{route.podCode ? ` (${route.podCode})` : ''}</p>
                    </div>
                  </>
                );
              })()}
              <div>
                <span className="text-[10px] text-[#6E6A64] uppercase">Place of Delivery:</span>
                <p className="font-semibold text-[#F4EFE6]">{shipment.placeOfDelivery}</p>
              </div>
            </div>
          </div>

          {/* Vessel & Deadlines */}
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
            <span className="font-bold text-[#E88B2A] uppercase tracking-wider block text-[11px] pb-1 border-b border-[#1C2D4A]">
              Vessel & Cutoff Schedule
            </span>
            <div className="space-y-2 font-mono">
              <div className="flex justify-between">
                <span className="text-[#A8A299] font-sans">Carrier:</span>
                <span className="font-bold text-[#F4EFE6]">{formatCarrierLabel(carrierOf(shipment) || shipment.carrierName, carrierScacOf(shipment) || realLineCode(shipment.carrierName, shipment.carrierScac))}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#A8A299] font-sans">Vessel / Voy:</span>
                <span className="font-bold text-[#F4EFE6]">{shipment.vesselName} / {shipment.voyageNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#A8A299] font-sans">ETD {polLabel}:</span>
                <span className="text-emerald-400 font-bold">{formatDateStandard(shipment.etd)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#A8A299] font-sans">ETA {podLabel}:</span>
                <span className="text-sky-400 font-bold">{formatDateStandard(shipment.eta)}</span>
              </div>
              {/* Round 11c fix 2 (Part 1.7): export cutoffs do not apply to import jobs. */}
              {!isImport && (
                <div className="pt-2 border-t border-[#1C2D4A] space-y-1 text-[11px]">
                  <div className="flex justify-between text-rose-300">
                    <span className="font-sans">CY Cutoff:</span>
                    <span>{cutoffText(shipment.cyCutoff)}</span>
                  </div>
                  <div className="flex justify-between text-[#A8A299]">
                    <span className="font-sans">SI Cutoff:</span>
                    <span>{cutoffText(shipment.siCutoff)}</span>
                  </div>
                  <div className="flex justify-between text-[#A8A299]">
                    <span className="font-sans">VGM Cutoff:</span>
                    <span>{cutoffText(shipment.vgmCutoff)}</span>
                  </div>
                </div>
              )}
              {/* Fix 13 A4 */}
              <div className="pt-2 border-t border-[#1C2D4A] font-sans"><React.Suspense fallback={null}><BookingUpdatePanel shipment={shipment} onBookingConfirmation={openBookingConfirmation} /></React.Suspense></div>
            </div>
          </div>

          {/* Cargo Details */}
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3 md:col-span-2">
            <span className="font-bold text-[#E88B2A] uppercase tracking-wider block text-[11px] pb-1 border-b border-[#1C2D4A]">
              Cargo Specification & Measurements
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <span className="text-[10px] text-[#6E6A64] uppercase">Packages:</span>
                <p className="font-bold text-[#F4EFE6]">{formatPackages(shipment.packagesCount, shipment.packageType) || '—'}</p>
              </div>
              <div>
                <span className="text-[10px] text-[#6E6A64] uppercase">Cargo gross:</span>
                <p className="font-bold text-[#F4EFE6]">{formatWeight(shipment.grossWeight)}</p>
              </div>
              <div>
                <span className="text-[10px] text-[#6E6A64] uppercase">Volume:</span>
                <p className="font-bold text-[#F4EFE6]">{formatCBM(shipment.volumeCbm)}</p>
              </div>
              <div>
                <span className="text-[10px] text-[#6E6A64] uppercase">ITC-HS Code:</span>
                <p className="font-mono font-bold text-[#E88B2A]">{shipment.hsCode}</p>
              </div>
            </div>
            <div className="pt-2 border-t border-[#1C2D4A]">
              <span className="text-[10px] text-[#6E6A64] uppercase">Full Description:</span>
              <p className="text-[#F4EFE6] mt-0.5 font-medium">{shipment.cargoDescription}</p>
            </div>
            <CargoParticularsEditor shipmentId={shipment.id} />
          </div>

          {/* Financial Snapshot (RB2: hidden from Sales & Operations roles) */}
          {canViewFinancialMetrics(currentUser.role) && (
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
            <span className="font-bold text-[#E88B2A] uppercase tracking-wider block text-[11px] pb-1 border-b border-[#1C2D4A]">
              Profit
            </span>
            <div className="space-y-1.5 font-mono">
              <div className="flex justify-between">
                <span className="text-[#A8A299] font-sans">Sell:</span>
                <span className="text-[#F4EFE6] font-bold">{formatINR(unifiedPnl.totalRevenueINR)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#A8A299] font-sans">Buy:</span>
                <span className="text-zinc-400">{formatINR(unifiedPnl.effectiveCostINR)}</span>
              </div>
              <div className="flex justify-between pt-1 border-t border-[#1C2D4A]">
                <span className="text-[#A8A299] font-sans">Gross Margin:</span>
                {unifiedPnl.awaitingRebill
                  ? <span className="text-amber-300 font-bold">Invoice credited — re-bill needed</span>
                  : <span className={`${unifiedPnl.marginINR >= 0 ? 'text-emerald-400' : 'text-rose-400'} font-bold`}>{formatINR(unifiedPnl.marginINR)} ({unifiedPnl.marginPercent}%){isLossMargin(unifiedPnl.marginINR) ? ' · Loss' : ''}</span>}
              </div>
            </div>
          </div>
          )}
        </div>
      )}

      {/* TAB 2: CONTAINERS & CONTAINER CONTROL INTEGRATION PANEL */}
      {activeTab === 'containers' && (
        <div className="space-y-4 text-xs">
          {/* Container Control Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {/* Widget 1: Live D&D Meter (Single Canonical Source computeDnD -> dd_tariffs) */}
            {(() => {
              // Fix 9 D1: each box has its own clock (the same rows and function as Container Control); the card leads with the box
              // that needs attention first and the total is the sum of the boxes. A job with no box keeps the old job-level clock.
              const jc = jobBoxClocks(shipment, managedContainers, ddTariffs, mbls as any[], hbls as any[], sailings as any[]);
              const GROUP_ORDER = ['Overdue', 'Critical', 'Watch', 'Safe', 'No rate', 'Not started', 'Closed'];
              const lead = [...jc.boxes].sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group))[0];
              const dd = lead ? lead.dd : computeDnD(shipment.id, {
                shipments,
                managedContainers,
                lineOrScac: carrierScacOf(shipment) || carrierOf(shipment) || undefined,
                sailings: sailings as any[],
                companyTariffs: ddTariffs,
              });
              const jobTotalINR = lead ? jc.totalINR : dd.accruedChargesINR;
              return (
                <div className="bg-[#0F1D33] border border-amber-800/40 rounded-xl p-4 bg-gradient-to-br from-[#0F1D33] to-amber-950/20 shadow-sm">
                  <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
                    <span className="font-bold text-xs uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#E88B2A]" />
                      Demurrage &amp; Detention Clock
                    </span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                      dd.status === 'CRITICAL'
                        ? 'bg-rose-950/70 text-rose-300 border-rose-700'
                        : dd.status === 'WATCH'
                        ? 'bg-amber-900/60 text-amber-200 border-amber-700/50'
                        : 'bg-emerald-950/60 text-emerald-300 border-emerald-800'
                    }`}>
                      {dd.freeDays} Days Free
                    </span>
                  </div>
                  <div className="mt-3 flex items-center justify-between">
                    <div>
                      <div className={`text-2xl font-bold font-mono ${
                        dd.isClosed ? 'text-emerald-400' : dd.daysRemaining < 0 ? 'text-rose-400' : 'text-[#F4EFE6]'
                      }`}>
                        {dd.statusText}
                      </div>
                      <p className="text-[11px] text-[#A8A299] mt-0.5">
                        Start: <strong className="text-[#F4EFE6]">{dd.startDateFormatted}</strong> • Expiry: <strong className="text-[#F4EFE6]">{dd.expiryDateFormatted}</strong>
                      </p>
                      {jobTotalINR > 0 && (
                        <p className="text-[11px] font-mono text-rose-400 font-bold mt-0.5" data-job-dd-total>
                          Accrued D&amp;D (all boxes): {formatINR(jobTotalINR)}
                        </p>
                      )}
                    </div>
                    <div className="text-right font-mono">
                      <span className="text-[10px] text-[#A8A299] block font-sans">Current Daily Rate</span>
                      <span className="text-sm font-bold text-rose-300">
                        {formatINR(dd.currentDailyRateINR)} / day
                      </span>
                    </div>
                  </div>

                  {/* Tariff Tier Ladder from dd_tariffs */}
                  <div className="mt-3 pt-2.5 border-t border-[#1C2D4A] grid grid-cols-3 gap-1 text-[10px] text-center font-mono">
                    {dd.slabs.map((slab, idx) => (
                      <div key={slab.label} className="bg-[#16263F] p-1.5 rounded border border-[#26395A]">
                        <span className={`${idx === 0 ? 'text-emerald-400' : idx === 1 ? 'text-amber-400' : 'text-rose-400'} font-bold block`}>
                          {slab.label}
                        </span>
                        <span className="text-[#A8A299]">
                          {slab.rateINRPerDay === 0 ? 'FREE' : `₹${slab.rateINRPerDay.toLocaleString('en-IN')}/d`}
                        </span>
                      </div>
                    ))}
                  </div>
                  {/* Fix 9 D1: every box's own clock, then the job total = sum of the boxes */}
                  {jc.boxes.length > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-[#1C2D4A] space-y-1 text-[10.5px] font-mono" data-job-dd-boxes>
                      {jc.boxes.map(b => (
                        <div key={b.row.id} className="flex flex-wrap justify-between gap-2" data-job-dd-box={b.row.containerNumber || b.row.id}>
                          <span className="text-[#F4EFE6] font-bold">{b.row.containerNumber || 'Box not numbered'}</span>
                          <span className="text-[#A8A299]">
                            {ddClockLabel(b.dd, b.row.direction)} · {b.dd.clockStarted ? `${b.dd.startDateFormatted} · ${b.dd.daysUsed}d used of ${b.dd.freeDays}d free` : b.dd.statusText}
                            {b.group === 'Closed' ? ' · Closed' : b.group === 'No rate' ? ' · No rate' : ''}
                          </span>
                          <span className={b.dd.accruedChargesINR > 0 ? 'text-rose-400 font-bold' : 'text-[#A8A299]'}>{formatINR(b.dd.accruedChargesINR)}</span>
                        </div>
                      ))}
                      <div className="flex justify-between pt-1 border-t border-[#1C2D4A] font-bold">
                        <span className="text-[#A8A299] font-sans">Job total ({jc.boxes.length} box{jc.boxes.length === 1 ? '' : 'es'})</span>
                        <span className="text-[#F4EFE6]">{formatINR(jc.totalINR)}</span>
                      </div>
                    </div>
                  )}
                  {/* Fix 9 C15: per box, D&D left to bill and "Create D&D invoice" */}
                  <JobDdBilling jobId={shipment.id} />
                </div>
              );
            })()}

            {/* Widget 2: CFS Gate-In & Terminal Status (derived strictly from shipment.status) */}
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 shadow-sm">
              <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
                <span className="font-bold text-xs uppercase tracking-wider text-[#F4EFE6] flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-sky-400" />
                  CFS Gate-In &amp; Terminal Logistics
                </span>
                {(() => {
                  const st = shipment.status;
                  const hasGateIn = Boolean(shipment.cfsGateInDate && String(shipment.cfsGateInDate).trim());
                  let badgeLabel = 'Pending Gate-In';
                  let badgeClass = 'bg-[#16263F] text-[#A8A299] border-[#26395A]';
                  if (st === 'delivered') {
                    badgeLabel = 'Delivered';
                    badgeClass = 'bg-emerald-950 text-emerald-400 border-emerald-800';
                  } else if (st === 'discharged' || st === 'destination_cfs') {
                    badgeLabel = 'Discharged at POD';
                    badgeClass = 'bg-sky-950 text-sky-300 border-sky-800';
                  } else if (st === 'sailed' || st === 'on_vessel' || st === 'loaded' || st === 'transhipment') {
                    badgeLabel = 'Sailed / In Transit';
                    badgeClass = 'bg-sky-950 text-sky-400 border-sky-800';
                  } else if (hasGateIn) {
                    badgeLabel = 'Gate-In Recorded';
                    badgeClass = 'bg-emerald-950 text-emerald-400 border-emerald-800';
                  } else if (st === 'customs_cleared') {
                    badgeLabel = 'Customs Cleared (Gate-In Pending)';
                    badgeClass = 'bg-amber-950 text-amber-300 border-amber-800';
                  }
                  return (
                    <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold border ${badgeClass}`}>
                      {badgeLabel}
                    </span>
                  );
                })()}
              </div>
              <div className="mt-3 space-y-2">
                <div className="flex justify-between">
                  <span className="text-[#A8A299]">Designated CFS:</span>
                  {/* B13: the CFS is on the destination side (POD / place of delivery), never the overseas POL. */}
                  <span className="font-semibold text-[#F4EFE6]">{shipment.cfsName || cfsLocationForJob(shipment) || '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#A8A299]">Gate-In Timestamp:</span>
                  <span className="font-mono text-[#F4EFE6]">{shipment.cfsGateInDate || '— (Not Recorded)'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#A8A299]">Interchange (EIR) #:</span>
                  <span className="font-mono text-[#E88B2A]">{shipment.eirNumber || '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#A8A299]">Terminal Berth:</span>
                  <span className="text-[#F4EFE6]">{shipment.terminalBerth || '—'}</span>
                </div>
              </div>
            </div>

            {/* Widget 3: Security Deposit & Empty Return */}
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 shadow-sm">
              <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
                <span className="font-bold text-xs uppercase tracking-wider text-[#F4EFE6] flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Deposit &amp; Empty Return Control
                </span>
                <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-sky-950 text-sky-300 border border-sky-800">
                  {shipment.depositRef ? 'Recorded' : 'Not Required / Pending'}
                </span>
              </div>
              <div className="mt-3 space-y-2">
                <div className="flex justify-between">
                  <span className="text-[#A8A299]">Security Deposit:</span>
                  <span className="font-mono font-bold text-[#F4EFE6]">
                    {shipment.depositAmountINR ? `${formatINR(shipment.depositAmountINR)} / Box` : '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#A8A299]">Deposit Ref:</span>
                  <span className="text-[#F4EFE6] font-semibold">
                    {shipment.depositRef || '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#A8A299]">Designated Empty Yard:</span>
                  <span className="text-[#F4EFE6]">{shipment.emptyReturnYard || '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#A8A299]">Return Cutoff Date:</span>
                  <span className="font-mono text-amber-300">{shipment.emptyReturnCutoff || '—'}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Detailed Containers Table */}
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
              <span className="font-bold text-sm text-[#F4EFE6]">
                Assigned Containers Inventory & ISO 6346 Validation
              </span>
              <span className="text-[#A8A299] flex items-center gap-2">
                {shipment.containers.length} Container Tracked
                <button
                  type="button"
                  onClick={() => setCntrEdit(shipment.containers.map(c => ({ containerNumber: c.containerNumber || '', sealNumber: c.sealNumber || '' })))}
                  className="px-2 py-0.5 rounded bg-[#16263F] hover:bg-[#1e3252] border border-[#26395A] text-[#F4EFE6] font-semibold text-[10px]"
                  data-container-edit-btn
                >
                  {shipment.containers.some(c => !(c.containerNumber || '').trim()) ? 'Enter container numbers' : 'Edit container numbers'}
                </button>
              </span>
            </div>
            {shipment.containers.some(c => !(c.containerNumber || '').trim()) && (
              <p className="text-[11px] text-amber-300" data-container-missing-note>
                Container number not entered yet. It is needed before gate-in, the VGM and issuing the HBL.
              </p>
            )}
            {cntrEdit && (
              <div className="rounded-lg border border-[#26395A] bg-[#16263F] p-3 space-y-2" data-container-edit>
                {cntrEdit.map((row, i) => (
                  <div key={i} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={row.containerNumber}
                      placeholder={`Container ${i + 1} number (e.g. MSKU2345619)`}
                      onChange={e => setCntrEdit(prev => prev ? prev.map((r, ri) => ri === i ? { ...r, containerNumber: e.target.value.toUpperCase() } : r) : prev)}
                      className="bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6] font-mono"
                    />
                    <input
                      type="text"
                      value={row.sealNumber}
                      placeholder="Seal number (optional)"
                      onChange={e => setCntrEdit(prev => prev ? prev.map((r, ri) => ri === i ? { ...r, sealNumber: e.target.value.toUpperCase() } : r) : prev)}
                      className="bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6] font-mono"
                    />
                  </div>
                ))}
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setCntrEdit(null)} className="px-3 py-1 rounded bg-[#0F1D33] text-[#A8A299]">Cancel</button>
                  <button type="button" onClick={saveContainerNumbers} className="px-3 py-1 rounded bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold">Save</button>
                </div>
              </div>
            )}

            <div className="border border-[#26395A] rounded-lg overflow-x-auto">
              <table className="w-full text-left min-w-[700px]">
                <thead className="bg-[#16263F] text-[#A8A299] border-b border-[#26395A] font-semibold">
                  <tr>
                    <th className="p-3">Container Number</th>
                    <th className="p-3">Type</th>
                    <th className="p-3">Seal No</th>
                    <th className="p-3">VGM Weight</th>
                    <th className="p-3">Current Location</th>
                    <th className="p-3">Stage / EIR</th>
                    <th className="p-3">Free Time Expiry</th>
                    <th className="p-3 text-right">Demurrage / Day</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1C2D4A]">
                  {(() => {
                    // Fix 9 D3 / D15: stage, location, EIR and D&D from the container record (the Container Control row); VGM from the declaration
                    const jcTab = jobBoxClocks(shipment, managedContainers, ddTariffs, mbls as any[], hbls as any[], sailings as any[]);
                    const rowOf = (no: string) => jcTab.boxes.find(b => no && String(b.row.containerNumber || '').replace(/\s+/g, '').toUpperCase() === no.replace(/\s+/g, '').toUpperCase());
                    return shipment.containers.map(c => {
                    const check = validateISO6346(c.containerNumber);
                    const fleetBox = rowOf(c.containerNumber);
                    const view = jobBoxView(c, fleetBox?.row, vgmDeclarations as any[], shipment.id, shipment.jobType === 'Import');
                    const rowDd = fleetBox ? fleetBox.dd : computeDnD(shipment.id, {
                      shipments,
                      managedContainers,
                      equipmentType: c.equipmentType,
                      containerNumber: c.containerNumber,
                      lineOrScac: carrierScacOf(shipment) || carrierOf(shipment) || undefined,
                      sailings: sailings as any[],
                      companyTariffs: ddTariffs,
                    });
                    return (
                      <tr key={c.id} className="hover:bg-[#16263F]/40 font-mono">
                        <td className="p-3 font-bold text-[#E88B2A]">
                          {c.containerNumber || '—'}
                          {!(c.containerNumber || '').trim() ? (
                            <span className="block text-[9px] text-amber-400 font-sans font-normal">Not entered yet</span>
                          ) : check.isValid ? (
                            <span className="block text-[9px] text-emerald-400 font-sans font-normal">ISO 6346 Verified Checksum</span>
                          ) : (
                            <span className="block text-[9px] text-amber-400 font-sans font-normal">{check.message}</span>
                          )}
                        </td>
                        <td className="p-3 font-sans font-medium text-[#F4EFE6]">{c.equipmentType}</td>
                        <td className="p-3 text-slate-300">{c.sealNumber}</td>
                        <td className="p-3 text-emerald-400 font-bold" data-job-box-vgm={c.containerNumber}>
                          {view.vgmKg !== null ? `${view.vgmKg.toLocaleString('en-IN')} KG` : 'Pending'}
                          <span className="block text-[9px] text-[#A8A299] font-sans font-normal">{view.vgmMethod}</span>
                        </td>
                        <td className="p-3 font-sans text-slate-300">{view.location}</td>
                        <td className="p-3 font-sans text-slate-300" data-job-box-stage={c.containerNumber}>
                          {view.stage}
                          <span className="block text-[9px] text-[#A8A299] font-mono">{view.eirText}</span>
                        </td>
                        <td className="p-3 font-sans text-rose-300">{rowDd.expiryDateFormatted} ({rowDd.freeDays}d)</td>
                        <td className="p-3 text-right font-bold text-slate-200">{formatINR(rowDd.currentDailyRateINR)}</td>
                      </tr>
                    );
                  });
                  })()}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: DOCUMENTS (Real File Picker, Preview & Download — S8) */}
      {activeTab === 'documents' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-4 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-[#1C2D4A]">
            <span className="font-bold text-sm text-[#F4EFE6]">
              Shipment Document Vault ({shipmentDocuments.length})
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={docCategoryUpload}
                onChange={e => setDocCategoryUpload(e.target.value as any)}
                className="bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1 text-[11px] text-[#F4EFE6]"
              >
                <option value="Commercial Invoice">Commercial Invoice</option>
                <option value="Packing List">Packing List</option>
                <option value="Shipping Bill">Shipping Bill</option>
                <option value="VGM Certificate">VGM Certificate</option>
                <option value="HBL">HBL</option>
                <option value="Customs LEO">Customs LEO</option>
              </select>
              <FileUploadField module="vault" recordId={shipment.id} label="+ Upload File" onUploaded={ref => handleJobFileUploaded(ref)} />
            </div>
          </div>

          {shipmentDocuments.length === 0 ? (
            <p className="text-center text-[#A8A299] py-6">No files uploaded for {shipment.id} yet. Upload Commercial Invoice, Packing List, SB or LEO above.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {shipmentDocuments.map(doc => (
                <div key={doc.id} className="p-3 rounded-lg bg-[#16263F] border border-[#26395A] flex flex-col justify-between space-y-2">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-[#E88B2A] uppercase">{doc.category}</span>
                      <span className="text-[10px] text-[#6E6A64]">{doc.fileSize}</span>
                    </div>
                    <h4 className="font-semibold text-sm text-[#F4EFE6] mt-1">{doc.title}</h4>
                    <p className="font-mono text-[10px] text-zinc-400 mt-0.5 truncate">{doc.fileName}</p>
                  </div>
                  <div className="pt-2 border-t border-[#1C2D4A] flex items-center justify-between gap-2">
                    <span className="text-[10px] text-amber-300 font-mono">{doc.status}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setPreviewDocModal({ title: doc.title, fileName: doc.fileName, fileDataUrl: doc.fileDataUrl, file: vaultFileOf(doc) || undefined })}
                        className="p-1.5 rounded bg-[#0F1D33] text-[#A8A299] hover:text-[#F4EFE6]"
                        title="Preview Document"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      {doc.fileDataUrl && (
                        <a
                          href={doc.fileDataUrl}
                          download={doc.fileName}
                          className="p-1.5 rounded bg-[#0F1D33] text-emerald-400 hover:text-emerald-300"
                          title="Download File"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Fix 9 C9: documents the app can print for this job (rendered on demand, nothing extra stored) */}
          <div className="pt-3 border-t border-[#1C2D4A] space-y-2" data-job-app-docs>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase block">App documents</span>
            {jobAppDocs.length === 0 ? (
              <p className="text-[11px] text-[#6E6A64]">No printable document for this job yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {jobAppDocs.map((a, i) => (
                  <button key={i} type="button" onClick={() => setActivePrintDoc(a.print as any)} className="px-2.5 py-1 rounded-lg bg-[#16263F] border border-[#26395A] text-[#F4EFE6] text-[11px]" data-job-app-doc={a.kind}>
                    Open {a.label} <span className="font-mono text-[#E88B2A]">{a.number}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {previewDocModal && (
            <div className="p-4 rounded-xl bg-[#0A1628] border border-[#26395A] space-y-2">
              <div className="flex justify-between items-center">
                <strong className="text-[#E88B2A]">{previewDocModal.title} ({previewDocModal.fileName})</strong>
                <button type="button" onClick={() => setPreviewDocModal(null)} className="text-xs text-[#A8A299] underline">Close</button>
              </div>
              {previewDocModal.file ? (
                <FilePreview file={previewDocModal.file} height={288} />
              ) : previewDocModal.fileDataUrl ? (
                <iframe src={previewDocModal.fileDataUrl} title={previewDocModal.fileName} className="w-full h-72 rounded bg-white" />
              ) : (
                <p className="text-[#A8A299] text-[11px]">Metadata record stored; upload the PDF/image file using "+ Upload File" to preview binary contents inline.</p>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: TIMELINE */}
      {activeTab === 'timeline' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-4 text-xs">
          <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
            <span className="font-bold text-sm text-[#F4EFE6]">
              Milestone Timeline & Port Gate Events
            </span>
            <span className="text-[#A8A299]">{shipment.events.length} Historical Events</span>
          </div>

          {/* Fix 10 D6: lane map + last known position (typed; no API) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <JobTrackingMap job={shipment as any} providerConnected={false} />
            <div className="p-3 rounded-lg bg-[#16263F] border border-[#26395A] space-y-2" data-lkp-editor>
              <span className="text-[10px] font-bold text-[#A8A299] uppercase block">Last known position (type what you know)</span>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-[10px] text-[#A8A299]">Port code
                  <input type="text" data-lkp-port value={shipment.lastKnownPosition?.portCode || ''} onChange={e => updateShipment(shipment.id, { lastKnownPosition: { ...shipment.lastKnownPosition, portCode: e.target.value.toUpperCase(), portName: e.target.value ? shipment.lastKnownPosition?.portName : undefined } } as any)} placeholder="e.g. LKCMB" className="mt-1 w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6] font-mono" />
                </label>
                <label className="block text-[10px] text-[#A8A299]">Port name
                  <input type="text" data-lkp-portname value={shipment.lastKnownPosition?.portName || ''} onChange={e => updateShipment(shipment.id, { lastKnownPosition: { ...shipment.lastKnownPosition, portName: e.target.value } } as any)} placeholder="e.g. Colombo" className="mt-1 w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]" />
                </label>
                <label className="block text-[10px] text-[#A8A299]">Latitude
                  <input type="number" data-lkp-lat value={typeof shipment.lastKnownPosition?.lat === 'number' ? shipment.lastKnownPosition.lat : ''} onChange={e => updateShipment(shipment.id, { lastKnownPosition: { ...shipment.lastKnownPosition, lat: e.target.value === '' ? undefined : Number(e.target.value) } } as any)} placeholder="e.g. 6.95" className="mt-1 w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6] font-mono" />
                </label>
                <label className="block text-[10px] text-[#A8A299]">Longitude
                  <input type="number" data-lkp-lng value={typeof shipment.lastKnownPosition?.lng === 'number' ? shipment.lastKnownPosition.lng : ''} onChange={e => updateShipment(shipment.id, { lastKnownPosition: { ...shipment.lastKnownPosition, lng: e.target.value === '' ? undefined : Number(e.target.value) } } as any)} placeholder="e.g. 79.84" className="mt-1 w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6] font-mono" />
                </label>
                <label className="block text-[10px] text-[#A8A299]">As of (date)
                  <input type="date" data-lkp-asof value={shipment.lastKnownPosition?.asOf || ''} onChange={e => updateShipment(shipment.id, { lastKnownPosition: { ...shipment.lastKnownPosition, asOf: e.target.value } } as any)} className="mt-1 w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]" />
                </label>
                <label className="block text-[10px] text-[#A8A299]">Note
                  <input type="text" data-lkp-note value={shipment.lastKnownPosition?.note || ''} onChange={e => updateShipment(shipment.id, { lastKnownPosition: { ...shipment.lastKnownPosition, note: e.target.value } } as any)} placeholder="e.g. off Colombo, awaiting berth" className="mt-1 w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]" />
                </label>
              </div>
              <p className="text-[10px] text-[#6E6A64]">Type a port (code or name) or a lat/long. The position is the one you type here; no live tracking service is connected.</p>
            </div>
          </div>

          {/* Quick Add Event */}
          <div className="p-3 rounded-lg bg-[#16263F] border border-[#26395A] flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={newEventTitle}
              onChange={e => setNewEventTitle(e.target.value)}
              placeholder="Milestone title (e.g. Cleared Customs, Discharged at Terminal...)"
              className="flex-1 bg-[#0F1D33] border border-[#26395A] rounded-lg px-3 py-1.5 text-[#F4EFE6] focus:outline-none"
            />
            <input
              type="text"
              value={newEventDesc}
              onChange={e => setNewEventDesc(e.target.value)}
              placeholder="Description details..."
              className="flex-1 bg-[#0F1D33] border border-[#26395A] rounded-lg px-3 py-1.5 text-[#F4EFE6] focus:outline-none"
            />
            <button
              onClick={handleAddEvent}
              className="px-4 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold transition-all shrink-0"
            >
              + Log Event
            </button>
          </div>

          {/* Timeline List */}
          <div className="relative border-l-2 border-[#1C2D4A] ml-3 space-y-4 pl-4 pt-1">
            {shipment.events.map((ev, i) => (
              <div key={ev.id} className="relative group">
                <div className="absolute -left-[23px] top-1 w-3 h-3 rounded-full bg-[#E88B2A] ring-4 ring-[#0F1D33]"></div>
                <div className="flex items-baseline justify-between">
                  <h4 className="font-semibold text-sm text-[#F4EFE6]">{ev.title}</h4>
                  <span className="text-[10px] font-mono text-[#A8A299]">{auditTimeText(ev.timestamp)}</span>
                </div>
                <p className="text-zinc-300 text-xs mt-0.5">{timelineEventText(ev, carrierOf(shipment))}</p>
                <div className="flex items-center gap-3 text-[10px] text-[#6E6A64] mt-1 font-mono">
                  <span>Location: {ev.location}</span>
                  <span>•</span>
                  <span>Source: {ev.source}</span>
                  {ev.user && (
                    <>
                      <span>•</span>
                      <span>By: {ev.user}</span>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: CHARGES & PROFITABILITY (Unified P&L + Editable ROE + Per-Head Actual/Estimate) */}
      {activeTab === 'charges' && (() => {
        const jobBills = vendorBills.filter(b => b.shipmentId === shipment.id);
        const revComparison = computeInvoiceVsPlannedRevenue(shipment, invoices);
        return (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#1C2D4A]">
            <div>
              <span className="font-bold text-sm text-[#F4EFE6] block">
                Shipment Revenue, Booked Vendor Costs &amp; True Margin
              </span>
              {canViewFinancialMetrics(currentUser.role) && (
                <span className="text-[10px] text-[#A8A299]">
                  Revenue: {formatINR(unifiedPnl.totalRevenueINR)} • Effective Cost (Per-Head): {formatINR(unifiedPnl.effectiveCostINR)} ({jobBills.filter(isApprovedVendorBill).length} approved bills: {formatINR(unifiedPnl.actualBilledCostINR)} • Planned Est: {formatINR(unifiedPnl.plannedCostINR)})
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-[11px] font-mono">
                <span className="text-[#A8A299]">Job USD ROE ₹</span>
                <input
                  type="number"
                  step="0.05"
                  value={jobRoe || ''}
                  placeholder="Not set"
                  onChange={e => setJobRoe(Number(e.target.value) || 0)}
                  className="w-16 bg-transparent text-[#F4EFE6] text-right focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!(jobRoe > 0)) { showToast('error', 'USD Rate Not Set', `${noRateMessage('USD')}, then enter the Job ROE.`); return; }
                    const prevRoe = getEffectiveJobRoe(shipment, companyRateFor('USD', invoices, exchangeRates).rate);
                    const updatedCharges = (shipment.charges || []).map(ch =>
                      String(ch.currency || 'INR').toUpperCase() === 'USD'
                        ? { ...ch, rate: jobRoe, amountInINR: Math.round(ch.amount * jobRoe) }
                        : ch
                    );
                    updateShipment(shipment.id, {
                      roe: jobRoe,
                      roeDate: formatDateStandard(getSystemDate()),
                      charges: updatedCharges,
                    });
                    addAuditLog('Updated Job ROE', 'Shipments', shipment.id, `Updated USD/INR ROE from ${prevRoe} to ${jobRoe}`);
                    showToast('success', 'Job ROE Updated', `Applied ROE ₹${jobRoe.toFixed(2)} across all USD charge lines.`);
                  }}
                  className="ml-1 px-1.5 py-0.5 rounded bg-[#E88B2A] text-[#0A1628] font-sans font-bold text-[10px]"
                >
                  Apply ROE
                </button>
              </div>
              {canViewFinancialMetrics(currentUser.role) && (
                <>
                  <span className={`font-mono font-bold text-sm ${unifiedPnl.awaitingRebill ? 'text-amber-300' : unifiedPnl.marginINR >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {unifiedPnl.awaitingRebill ? 'True Margin: Invoice credited — re-bill needed' : `True Margin: ${formatINR(unifiedPnl.marginINR)} (${unifiedPnl.marginPercent}%)`}
                    {marginBasisNow !== 'Actual' && <span className="ml-1.5 text-[10px] font-sans font-semibold text-[#A8A299]">{marginBasisNow === 'Estimate' ? 'Estimate' : 'Part estimate'}</span>}
                    {marginCheck && <span className="ml-1.5 text-[10px] font-sans font-bold text-amber-300" data-check-margin>check margin</span>}
                    {isLossMargin(unifiedPnl.marginINR, unifiedPnl.awaitingRebill) && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-950 border border-rose-800 text-[10px] font-sans font-bold text-rose-300" data-loss-badge>Loss</span>}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveView('payables')}
                    className="px-2.5 py-1 rounded bg-[#16263F] hover:bg-[#1D3251] text-[#E88B2A] border border-[#26395A] font-semibold text-[11px]"
                  >
                    + Book Vendor Bill
                  </button>
                  {/* B10: clear the planned-cost estimate so the margin reflects actual booked costs only. */}
                  {marginBasisNow !== 'Actual' && (Number(shipment.totalCostINR) > 0 || (shipment.charges || []).some(c => (c as any).isCost)) && (
                    <button
                      type="button"
                      data-clear-estimate
                      onClick={() => {
                        updateShipment(shipment.id, {
                          totalCostINR: 0,
                          charges: (shipment.charges || []).filter(c => !(c as any).isCost),
                        });
                        addAuditLog('Cleared Planned Cost Estimate', 'Shipments', shipment.id, 'Removed planned (un-billed) cost estimate; margin now actual-only.');
                        showToast('success', 'Estimate Cleared', 'Planned cost estimate removed. Margin now reflects booked vendor bills only.');
                      }}
                      className="px-2.5 py-1 rounded bg-[#16263F] hover:bg-[#1D3251] text-[#A8A299] border border-[#26395A] font-semibold text-[11px]"
                      title="Remove the planned (un-billed) cost estimate so the margin uses actual vendor bills only"
                    >
                      Clear estimate
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Invoice vs Planned Revenue Comparison Card (Round 3 Item 4) */}
          <div className={`p-3 rounded-lg border flex flex-wrap items-center justify-between gap-2 ${
            revComparison.exceeds105Pct
              ? 'bg-rose-950/40 border-rose-600/60 text-rose-200'
              : 'bg-[#16263F] border-[#26395A] text-[#F4EFE6]'
          }`}>
            <div className="space-y-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider block text-[#E88B2A]">
                Invoice vs Planned Revenue Check (Active Invoices Net of Credit Notes)
              </span>
              <p className="font-mono text-[11px]">
                Active Invoiced Net: <strong>{formatINR(revComparison.netInvoicedINR)}</strong>
                {revComparison.creditNotesINR > 0 ? ` (Gross ${formatINR(revComparison.activeInvoicedGrossINR)} − CN ${formatINR(revComparison.creditNotesINR)})` : ''}
                {' · '}Planned Revenue: <strong>{formatINR(revComparison.plannedRevenueINR)}</strong>
                {' · '}105% Cap: <span className="text-[#A8A299]">{formatINR(revComparison.limit105INR)}</span>
                {revComparison.ddInvoicedINR > 0 ? ` · D&D billed besides: ${formatINR(revComparison.ddInvoicedINR)}` : ''}
              </p>
            </div>
            <span className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold border ${
              revComparison.exceeds105Pct
                ? 'bg-rose-900/70 text-rose-200 border-rose-500'
                : 'bg-emerald-950 text-emerald-300 border-emerald-800'
            }`}>
              {revComparison.exceeds105Pct
                ? `WARNING: >105% (+${revComparison.variancePct}%)`
                : !(Number(revComparison.netInvoicedINR) > 0) ? 'Nothing invoiced yet' : `Within Plan (${revComparison.variancePct >= 0 ? '+' : ''}${revComparison.variancePct}%)`}
            </span>
          </div>

          {/* D19: slot / co-loading purchases (cost flows into the job P&L above) */}
          {canViewFinancialMetrics(currentUser.role) && (
            <SlotPurchasesPanel
              shipment={shipment}
              parties={parties}
              currentUser={currentUser}
              tenantDefaultRoe={companyRateFor('USD', invoices, exchangeRates).rate}
              onChange={next => {
                updateShipment(shipment.id, { slotPurchases: next });
                addAuditLog('Updated slot purchases', 'Shipments', shipment.id, `${currentUser.name} changed the slot / co-loading purchases on ${shipment.id} (${next.length} line${next.length === 1 ? '' : 's'}).`);
              }}
            />
          )}

          {jobBills.length > 0 && (
            <div className="p-3 rounded-lg bg-[#16263F] border border-[#26395A] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase text-[#E88B2A]">
                  Booked Vendor Payables Against {shipment.id} (Job ROE: ₹{unifiedPnl.roe.toFixed(2)})
                </span>
                <span className="text-[10px] text-[#A8A299]">Only Approved / Paid bills feed Actual Cost</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {jobBills.map(b => {
                  const approved = isApprovedVendorBill(b);
                  const bRoe = getVendorBillLineRoe(b.currency, undefined, b.fxRate, unifiedPnl.roe);
                  const bBaseInr = getVendorBillBaseINR(b, unifiedPnl.roe);
                  const headsLabel =
                    b.lineItems && b.lineItems.length > 0
                      ? b.lineItems.map(li => li.costCategory).join(', ')
                      : b.costCategory;
                  return (
                    <div key={b.id} className="flex items-center justify-between p-2 rounded bg-[#0F1D33] border border-[#26395A] font-mono">
                      <div>
                        <span className="text-[#F4EFE6] font-bold block font-sans">{b.vendorName} ({headsLabel})</span>
                        <span className="text-[10px] text-[#A8A299]">
                          {b.billNumber} •{' '}
                          <span className={approved ? 'text-emerald-400 font-semibold' : 'text-amber-400'}>
                            {b.status}
                          </span>
                          {b.currency !== 'INR' && (
                            <> • {b.currency} {b.amount.toLocaleString()} × Bill ROE ₹{bRoe}</>
                          )}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-rose-300 font-bold block">-{formatINR(bBaseInr)}</span>
                        {b.gstAmountINR > 0 && (
                          <span className="text-[9px] text-[#A8A299]">Gross {formatINR(b.totalAmountINR)}</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              {(unifiedPnl.exchangeDifferenceINR !== 0 || jobBills.some(b => String(b.currency || 'INR').toUpperCase() !== 'INR')) && (
                <div className="pt-2 border-t border-[#26395A] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                  <span className="text-[#A8A299] font-sans">
                    Exchange Difference — sum of <code className="text-sky-300">(Bill ROE − Job ROE ₹{unifiedPnl.roe.toFixed(2)}) × FCY</code>
                  </span>
                  <span className={`font-bold ${unifiedPnl.exchangeDifferenceINR > 0 ? 'text-amber-300' : 'text-emerald-400'}`}>
                    {unifiedPnl.exchangeDifferenceINR >= 0 ? '+' : ''}
                    {formatINR(unifiedPnl.exchangeDifferenceINR)}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Fix 16 1.5: Fill from tariff (the one price finder) */}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" data-fill-from-tariff onClick={fillJobFromTariff} className="px-3 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs">Fill from tariff</button>
            <span className="text-[11px] text-[#A8A299]">Adds the charges your tariff, customer rates or approved rate request price for this job. Lines already on the job stay as they are.</span>
          </div>
          {tariffFill && <FilledNote text={tariffFill.text} onUndo={tariffFill.undo} onClose={() => setTariffFill(null)} />}

          {/* Add Charge */}
          <div className="p-3 rounded-lg bg-[#16263F] border border-[#26395A] flex flex-wrap gap-2 items-center">
            <div className="w-full sm:w-56" data-add-charge-head>
              <PickList value={newChargeCode} options={chargeMaster.map(h => ({ value: h.code, label: `${h.code} — ${h.name}`, hint: h.category }))} onChange={pickChargeHead} placeholder="Pick a charge head" emptyLabel="Pick a charge head" ariaLabel="Charge head" onAddNew={() => setActiveView('settings')} addLabel="+ Add a charge head (Settings)" />
            </div>
            {newChargeSource && newChargeSource.rate === newChargeAmount && <span className="w-full text-[10.5px] text-sky-300" data-add-charge-source>{newChargeSource.line.sourceLabel}</span>}
            <input
              type="text"
              value={newChargeDesc}
              onChange={e => setNewChargeDesc(e.target.value)}
              placeholder="Charge Description (e.g. Origin THC, VGM Filing, BAF...)"
              className="flex-1 min-w-[200px] bg-[#0F1D33] border border-[#26395A] rounded-lg px-3 py-1.5 text-[#F4EFE6]"
            />
            <select
              value={newChargeCategory}
              onChange={e => setNewChargeCategory(e.target.value as any)}
              className="bg-[#0F1D33] border border-[#26395A] rounded-lg px-2 py-1.5 text-[#F4EFE6]"
            >
              <option value="Ocean Freight">Ocean Freight</option>
              <option value="THC">THC</option>
              <option value="Documentation">Documentation</option>
              <option value="VGM">VGM Fee</option>
              <option value="Customs">Customs Clearance</option>
              <option value="CFS">CFS Handling</option>
            </select>
            <select
              value={newChargeBasis}
              data-job-charge-basis
              onChange={e => { const b = e.target.value as ChargeBasis; setNewChargeBasis(b); setNewChargeQty(quantityForBasis(b, jobChargeFacts(shipment, hbls.filter(h => h.shipmentId === shipment.id && h.status !== 'Cancelled').length))); }}
              className="bg-[#0F1D33] border border-[#26395A] rounded-lg px-2 py-1.5 text-[#F4EFE6]"
            >
              {CHARGE_BASES.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
            <input
              type="number"
              min={0}
              step="any"
              value={newChargeQty}
              data-job-charge-qty
              onChange={e => setNewChargeQty(Math.max(0, Number(e.target.value)))}
              title="Quantity (filled from the job; change it if needed)"
              className="w-20 bg-[#0F1D33] border border-[#26395A] rounded-lg px-2 py-1.5 text-[#F4EFE6] font-mono text-right"
            />
            <input
              type="number"
              value={newChargeAmount || ''}
              onChange={e => setNewChargeAmount(Number(e.target.value))}
              placeholder="Rate"
              data-job-charge-rate
              title="Rate per unit of the basis; amount = quantity x rate"
              className="w-24 bg-[#0F1D33] border border-[#26395A] rounded-lg px-3 py-1.5 text-[#F4EFE6] font-mono"
            />
            <span className="font-mono text-[11px] text-[#A8A299]" data-job-charge-amount>= {newChargeCurrency} {lineAmount(newChargeQty, newChargeAmount).toLocaleString('en-IN')}</span>
            <select
              value={newChargeCurrency}
              onChange={e => setNewChargeCurrency(e.target.value as any)}
              className="bg-[#0F1D33] border border-[#26395A] rounded-lg px-2 py-1.5 text-[#F4EFE6]"
            >
              <option value="USD">USD</option>
              <option value="INR">INR</option>
            </select>
            <button
              onClick={handleAddCharge}
              className="px-4 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold"
            >
              + Add Line Item
            </button>
          </div>

          {/* Charges Table (S7: USD lines strictly converted using job.roe) */}
          <table className="w-full text-left border border-[#26395A] rounded-lg overflow-hidden">
            <thead className="bg-[#16263F] text-[#A8A299] font-semibold">
              <tr>
                <th className="p-3">Description</th>
                <th className="p-3">Category</th>
                <th className="p-3">Basis</th>
                <th className="p-3">Currency</th>
                <th className="p-3 text-right">Amount</th>
                <th className="p-3 text-right">ROE</th>
                <th className="p-3 text-right">Amount (INR)</th>
                <th className="p-3">Payment Term</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1C2D4A] font-mono">
              {shipment.charges.map(chg => {
                const isUsd = String(chg.currency || 'INR').toUpperCase() === 'USD';
                const effRoe = unifiedPnl.roe;
                const liveInr = isUsd ? Math.round(chg.amount * effRoe) : chg.amountInINR;
                return (
                <tr key={chg.id} className="hover:bg-[#16263F]/40">
                  <td className="p-3 font-sans font-medium text-[#F4EFE6]">
                    {chg.category === 'Ocean Freight' || /jebel\s*ali\s*\/\s*sohar/i.test(chg.chargeName)
                      ? buildRouteChargeDescription(chg.chargeName, shipment.polCode, shipment.podCode)
                      : chg.chargeName}
                    {/* Fix 16 2.4 / 1.5: where the price came from (tariff, customer rate, rate request, last jobs) */}
                    {chg.priceSource?.label && <span data-job-charge-source className="block text-[10px] font-normal text-[#A8A299]">From {chg.priceSource.label}</span>}
                  </td>
                  <td className="p-3 font-sans text-zinc-400">{chg.category}</td>
                  <td className="p-3 font-sans text-[#A8A299]" data-job-charge-basis-cell>{(() => { const lb = lineBasisOf(chg); return lb.legacy ? 'Per shipment, qty 1' : basisText(lb.basis, lb.quantity, chg.currency, lb.unitRate); })()}</td>
                  <td className="p-3">{chg.currency}</td>
                  <td className="p-3 text-right font-bold text-[#F4EFE6]">{chg.amount.toLocaleString()}</td>
                  <td className="p-3 text-right text-[#A8A299]">{isUsd ? effRoe.toFixed(2) : '1.00'}</td>
                  <td className="p-3 text-right text-emerald-400 font-bold">{formatINR(liveInr)}</td>
                  <td className="p-3 font-sans text-zinc-300">{chg.paymentTerm}</td>
                  <td className="p-3 font-sans capitalize text-[#E88B2A]">{chg.status}</td>
                </tr>
                );
              })}
            </tbody>
          </table>

          {/* Per-Head P&L Breakdown: Approved Bill Actual vs Unbilled Estimate (Round 3 Item 1) */}
          {canViewFinancialMetrics(currentUser.role) && unifiedPnl.heads.length > 0 && (
            <div className="p-3 rounded-lg bg-[#16263F]/70 border border-[#26395A] space-y-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#E88B2A] block">
                Per-Head Job P&amp;L Breakdown (Job ROE ₹{unifiedPnl.roe.toFixed(2)} · Unbilled heads retain Planned Cost Estimate)
              </span>
              <table className="w-full text-left font-mono text-[11px]">
                <thead className="text-[#A8A299] border-b border-[#26395A] font-sans text-[10px] uppercase">
                  <tr>
                    <th className="py-1.5 px-2">Charge Head</th>
                    <th className="py-1.5 px-2 text-right">Sell (INR)</th>
                    <th className="py-1.5 px-2 text-right">Planned Cost</th>
                    <th className="py-1.5 px-2 text-right">Approved Bill</th>
                    <th className="py-1.5 px-2 text-right">Effective Cost</th>
                    <th className="py-1.5 px-2 text-center">Cost Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1C2D4A]">
                  {unifiedPnl.heads.map(h => (
                    <tr key={h.head}>
                      <td className="py-1.5 px-2 font-sans text-[#F4EFE6]">{h.head}</td>
                      <td className="py-1.5 px-2 text-right text-sky-300">{formatINR(h.effectiveSellINR)}</td>
                      <td className="py-1.5 px-2 text-right text-[#A8A299]">{formatINR(h.plannedCostINR)}</td>
                      <td className="py-1.5 px-2 text-right text-rose-300">{h.actualCostINR > 0 ? formatINR(h.actualCostINR) : '—'}</td>
                      <td className="py-1.5 px-2 text-right text-amber-300 font-bold">{formatINR(h.effectiveCostINR)}</td>
                      <td className="py-1.5 px-2 text-center font-sans">
                        <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold ${
                          h.costSource === 'Actual'
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                            : 'bg-[#0F1D33] text-amber-300 border border-amber-800/50'
                        }`}>
                          {h.costSource}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        );
      })()}

      {/* TAB 6: COMMUNICATION */}
      {activeTab === 'communication' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-4 text-xs">
          <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
            <span className="font-bold text-sm text-[#F4EFE6]">
              WhatsApp and e-mail messages for {shipment.id}
            </span>
            <span className="text-[10px] text-amber-300 font-mono">{commGatewayLabel()}</span>
          </div>

          <div className="space-y-3">
            {shipmentComms.length === 0 ? (
              <p className="text-center text-[#A8A299] py-6">No messages yet for {shipment.id} yet.</p>
            ) : (
              shipmentComms.map(msg => (
                <div key={msg.id} className="p-3 rounded-lg bg-[#16263F] border border-[#26395A] space-y-1">
                  <div className="flex items-center justify-between">
                    <span className={`font-bold ${msg.channel === 'WhatsApp' ? 'text-emerald-400' : 'text-sky-400'}`}>
                      [{msg.channel}] {msg.direction} → {msg.recipient}
                    </span>
                    <span className="text-[10px] font-mono text-[#A8A299]">{auditTimeText(msg.timestamp)}</span>
                  </div>
                  <p className="text-zinc-200">{cleanCommBody(msg.body)}</p>
                  <p className="text-[10px] font-bold uppercase text-amber-300">{commStatusLabel(msg.status)}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 7: NOTES */}
      {activeTab === 'notes' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-4 text-xs">
          <span className="font-bold text-sm text-[#F4EFE6]">Internal Instructions & Notes</span>
          <textarea
            value={shipment.notes || ''}
            onChange={e => updateShipment(shipment.id, { notes: e.target.value })}
            rows={4}
            placeholder="Add internal notes, LC conditions, customer delivery instructions..."
            className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-3 text-[#F4EFE6] text-xs focus:border-[#E88B2A]"
          />
          <p className="text-[10px] text-[#A8A299]">Notes are saved as you type. Your customer does not see them.</p>
        </div>
      )}

      {/* TAB 8: HISTORY (Fix 14 N5: exact numbers only, every source, the whole history) */}
      {activeTab === 'audit' && <React.Suspense fallback={<p className="text-xs text-[#A8A299] p-4">Loading…</p>}><JobHistoryTab key={shipment.id} shipment={shipment} /></React.Suspense>}

      {/* D7: Mark arrived — confirm the real arrival date (default today, editable) */}
      <ConfirmDialog
        open={arrivedAsk}
        title="Mark arrived"
        message={`Record the arrival of ${shipment.id}. Confirm the real arrival date.`}
        confirmLabel="Mark arrived"
        onCancel={() => setArrivedAsk(false)}
        onConfirm={() => {
          // Fix 11 C2 / C6: arrival = "discharged" (Arrived) with the real date, stored ISO; the discharge date is its own
          // fact and is not copied from the arrival
          const iso = (arrivalDateInput || getSystemDateISO()).trim();
          const disp = formatDateStandard(iso);
          if (iso > getSystemDateISO()) { showToast('error', 'Arrival date', 'The arrival date cannot be in the future.'); return; }
          const before = statusSnapshot(shipment);
          const ok = updateShipment(shipment.id, { status: 'discharged', statusLabel: 'Arrived', actualArrival: iso });
          if (ok === false) return;
          addAuditLog('Marked Arrived', 'Shipments', shipment.id, `${currentUser.name} marked ${shipment.id} arrived on ${disp}.`);
          setJobUndo({ text: `Done: ${shipment.id} marked arrived.`, u: { label: `Mark arrived: ${shipment.id}`, entityId: shipment.id, jobs: [{ id: shipment.id, before }], setStatus: 'discharged' } });
          showToast('success', 'Marked Arrived', `${shipment.id} arrival recorded (${disp}).`);
          setArrivedAsk(false);
        }}
      >
        <label className="block text-[11px] text-[#A8A299] mt-2">Arrival date
          <input
            type="date"
            data-arrival-date
            value={arrivalDateInput || getSystemDateISO()}
            onChange={e => setArrivalDateInput(e.target.value)}
            className="mt-1 w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6]"
          />
        </label>
      </ConfirmDialog>

      {/* Fix 11 D11: Mark sailed asks for the real ATD (default today); it is written on the job and on its sailing */}
      <ConfirmDialog
        open={sailedAsk}
        title="Mark sailed"
        message={`Record the departure of ${shipment.id}. Type the real ATD (actual time of departure).`}
        confirmLabel="Mark sailed"
        onCancel={() => setSailedAsk(false)}
        onConfirm={() => {
          const iso = (atdInput || getSystemDateISO()).trim();
          if (iso > getSystemDateISO()) { showToast('error', 'ATD', 'The ATD cannot be in the future.'); return; }
          setSailedAsk(false);
          const current = shownStatus?.status || shipment.status;
          const move = applyJobStatus(shipment, 'sailed', 'job page', { vgms: vgmDeclarations as any[], currentStatus: current, source: 'user' });
          if (!move.ok) {
            if (!isImport && move.problems.length > 0) { setLeoAlert(move.message); setStatusAsk({ kind: 'override', next: 'sailed', extra: { atd: iso }, issues: move.problems }); }
            else showToast('error', 'Status not changed', move.message);
            return;
          }
          const before = statusSnapshot(shipment);
          if (commitStatus('sailed', { atd: iso })) {
            const sl = findJobSailing(shipment as any, sailings as any[]);
            const slAtdBefore = sl ? (sl as any).atd : undefined;
            if (sl && !String((sl as any).atd || '').trim()) updateSailing(sl.id, { atd: iso } as any);
            addAuditLog('Marked Sailed', 'Shipments', shipment.id, `${currentUser.name} marked ${shipment.id} sailed (ATD ${formatDateStandard(iso)}).`);
            setJobUndo({ text: `Done: ${shipment.id} marked sailed.`, u: { label: `Mark sailed: ${shipment.id}`, entityId: shipment.id, jobs: [{ id: shipment.id, before }], setStatus: 'sailed', ...(sl && !String(slAtdBefore || '').trim() ? { sailing: { id: sl.id, before: { atd: slAtdBefore } } } : {}) } });
          }
        }}
      >
        <label className="block text-[11px] text-[#A8A299] mt-2">ATD (actual departure)
          <input
            type="date"
            data-atd-date
            value={atdInput || getSystemDateISO()}
            onChange={e => setAtdInput(e.target.value)}
            className="mt-1 w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6]"
          />
        </label>
      </ConfirmDialog>

      {/* Fix 11 C3 / D4: going back, or past the export gates, needs a reason (saved in the Audit Log) and the permission */}
      <OverrideReasonDialog
        open={Boolean(statusAsk)}
        title={statusAsk?.kind === 'revert' ? 'Move the job back' : `Not ready for ${jobStatusLabel(statusAsk?.next)}`}
        issues={statusAsk?.issues || []}
        actionLabel={statusAsk?.kind === 'revert' ? 'Move back' : 'Override and continue'}
        allowed={statusAsk?.kind === 'revert' ? can(currentUser, 'job.status.revert') : can(currentUser, 'job.status.override')}
        deniedText={statusAsk?.kind === 'revert'
          ? 'Your role cannot move a job back. Ask a Super Admin or Operations.'
          : 'Fix the items above first. Only a role with the override permission (Super Admin by default) can continue without them.'}
        reasonLabel={statusAsk?.kind === 'revert' ? 'Why is the job moving back? (saved in the Audit Log)' : 'Override reason (saved in the Audit Log)'}
        onCancel={() => setStatusAsk(null)}
        onConfirm={reason => {
          const ask = statusAsk;
          setStatusAsk(null);
          if (!ask) return;
          const ok = commitStatus(ask.next, ask.extra || {}, ask.kind === 'revert' ? { revertReason: reason } : { overrideReason: reason });
          if (ok && ask.next === 'sailed' && ask.extra?.atd) {
            const sl = findJobSailing(shipment as any, sailings as any[]);
            if (sl && !String((sl as any).atd || '').trim()) updateSailing(sl.id, { atd: ask.extra.atd } as any);
          }
        }}
      />
    </div>
  );
};
