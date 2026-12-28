import { mainHblOfJob } from '../../lib/jobHbl';
import { jobArrivalDate } from '../../lib/trackingMilestones';
import { toIsoDay } from '../../lib/manifestDocs';
import { usePermission } from '../../utils/usePermission';
import { formatPackages } from '../../lib/packageKind';
import React, { useState } from 'react';
import { demoSample, isNewTenantWorkspace } from '../../lib/tenantWorkspace';
import { PLAIN_TEXT_INPUT_PROPS } from '../../utils/plainTextInput';
import { useApp } from '../../context/AppContext';
import { jobChargesPaid } from '../../lib/moneyFacts';
import { Modal } from '../../components/common/Modal';
import { DeliveryOrderItem } from '../../types';
import { FileCheck, ArrowRight, ArrowLeft, Check, ShieldCheck, Printer, Boxes, Ship, MapPin, Building2, Calendar, AlertCircle } from 'lucide-react';
import { addDays, formatDateDMY, getSystemDate, getSystemDateISO } from '../../utils/systemClock';
import { getPortDisplayName, getFullPortLabel } from '../../utils/portUtils';
import { canWaiveDoGate } from '../../lib/doRelease';
import { doValidTillDefaultIso } from '../../lib/doExtend';
import { listImportJobs, doNumberHint } from '../../lib/doJobPicker';
import { PortSelect } from '../../components/common/PortSelect';
import { enteredNetWeight } from '../../lib/printFacts';
import { portLabel } from '../../lib/portList';
import { DO_SIZE_TYPES, normaliseSizeType, containerSummary, formatWeightMt, deliverToLine, doIssueReadiness, companyDepots, type DepotOption } from '../../lib/doForm';
import { formatDocDate, parseManifestDate } from '../../lib/manifestDocs';

interface CreateDeliveryOrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  preSelectedShipmentId?: string;
}

// Sample facilities: shown to the demo company only. Every other company uses its own CFS operators (Party Master).
const DEMO_CFS_LIST = [
  { name: 'MUNDRA CFS, MUNDRA', address: 'Old Port Road, Near APSEZ Gate 2, Mundra, Kutch, Gujarat - 370421' },
  { name: 'APSEZ CFS, MUNDRA', address: 'Adani Ports & SEZ Terminal Area, Mundra, Kutch, Gujarat - 370421' },
  { name: 'SAURASHTRA CFS, MUNDRA', address: 'Plot No. 12/B, Baroi Road, Mundra, Kutch, Gujarat - 370421' },
  { name: 'SEABIRD MARINE CFS, MUNDRA', address: 'National Highway 8A, Village Dhrub, Mundra, Kutch, Gujarat - 370421' },
  { name: 'CONTINENTAL CFS, KANDLA', address: 'Kandla Free Trade Zone (KASEZ) Gate, Gandhidham, Gujarat - 370230' },
  { name: 'ACTL CFS, GANDHIDHAM', address: 'Plot 45-48, Sector 9, Gandhidham, Kutch, Gujarat - 370201' }
];

const DEMO_DEPOT_LIST: DepotOption[] = [
  {
    name: 'KDPP TERMINALS',
    address: 'Samagoga Survey no.120/1,- Near Borana yash water plant ,Pragpar-,Vill - Nana Kapaya Kutch - 370421',
    contact: '8488006739',
    email: 'docs.mundra@kdppcontainer.com'
  },
  {
    name: 'CONCOR CONTAINER DEPOT MUNDRA',
    address: 'CONCOR Multi-Modal Logistics Park, Village Baroi, Mundra, Kutch - 370421',
    contact: '02838-271900',
    email: 'mundra.yard@concorindia.com'
  },
  {
    name: 'GATEWAY DISTRIPARKS DEPOT',
    address: 'Survey No. 45/1, Mundra-Gandhidham Highway, Dhrub, Mundra - 370421',
    contact: '9825201944',
    email: 'operations.mun@gatewaydistriparks.com'
  },
  {
    name: 'ALLCARGO EMPTY YARD GANDHIDHAM',
    address: 'Plot 104, Transport Nagar, NH-8A, Gandhidham, Gujarat - 370201',
    contact: '02836-234910',
    email: 'emptyreturn.gim@allcargologistics.com'
  }
];

/** E7: "VESSEL / VOYAGE" with no stray quote or apostrophe marks. */
export function voyageLine(vessel?: string | null, voyage?: string | null): string {
  const clean = (t?: string | null) => String(t || '').replace(/['"`\u2018\u2019\u201C\u201D]/g, '').trim();
  const v = clean(vessel);
  const y = clean(voyage);
  return [v, y].filter(Boolean).join(' / ');
}

/** E7: a date from a job as DD-MMM-YYYY (the text as typed when it cannot be read). */
export function doDateText(raw?: string | null): string {
  const d = parseManifestDate(raw);
  return d ? formatDocDate(d) : String(raw ?? '').trim();
}

/** E7: the job's MBL number: the job's own, else the MBL record linked to the job or to its HBL. */
export function linkedMblNumber(job: { id?: string; mblNo?: string; hblNo?: string } | undefined, mbls: Array<Record<string, any>>, hbls: Array<Record<string, any>>): string {
  if (!job) return '';
  if (String(job.mblNo || '').trim()) return String(job.mblNo).trim();
  const byShipment = (mbls || []).find(m => m.shipmentId === job.id && m.mblNumber);
  if (byShipment) return String(byShipment.mblNumber);
  const hbl = mainHblOfJob((hbls || []).filter(h => h.mblNumber), job);
  return hbl ? String(hbl.mblNumber) : '';
}

export const CreateDeliveryOrderModal: React.FC<CreateDeliveryOrderModalProps> = ({
  isOpen,
  onClose,
  preSelectedShipmentId
}) => {
  const { shipments, deliveryOrders, addDeliveryOrder, setActivePrintDoc, showToast, firmDetails, ensureNumberingPrefix, currentUser, hbls, mbls, invoices, addAuditLog, requestDoGateOverride, numberingConfig, parties, managedContainers, sailings, ddTariffs } = useApp();
  const perm = usePermission();

  // A Delivery Order belongs to an IMPORT job. Export and cross-trade jobs are never offered.
  const importJobs = listImportJobs(shipments);
  // Round 11c (C2): a new DO opens empty. A job is used only when the form is opened for a specific job.
  const initialShipment = preSelectedShipmentId ? importJobs.find(s => s.id === preSelectedShipmentId) : undefined;

  const [step, setStep] = useState(1);
  const [selectedShipmentId, setSelectedShipmentId] = useState(initialShipment?.id || '');

  const defaultDoDate = formatDateDMY(getSystemDate());
  const defaultArrivalDate = formatDateDMY(addDays(getSystemDate(), -3));

  // DO Header Particulars - Point 06 Golden Import Defaults
  const [doNumber, setDoNumber] = useState(demoSample('LANDOMUN3632026', ''));
  // The number hint comes from the company's own DO series. LANDO is shown only for the demo company.
  const doHint = doNumberHint(numberingConfig, isNewTenantWorkspace(), (deliveryOrders || []).map(d => d.doNumber));
  const [doDate, setDoDate] = useState(defaultDoDate);
  const [blNumber, setBlNumber] = useState(initialShipment?.hblNo || initialShipment?.mblNo || demoSample('LCSOHMUNSOH2600163', ''));
  const [mblNumber, setMblNumber] = useState(initialShipment?.mblNo || '');
  const [blDate, setBlDate] = useState(() => demoSample(formatDateDMY(addDays(getSystemDate(), -43)), ''));
  const [vesselVoyage, setVesselVoyage] = useState(initialShipment ? voyageLine(initialShipment.vesselName, initialShipment.voyageNumber) : demoSample("EUPHORIA / 'E603WMUN", ''));
  const [arrivalDate, setArrivalDate] = useState(demoSample(defaultArrivalDate, ''));
  // Round 11c fix 2 (Part 1.11 / 1.6): for an import DO, Load Port = the overseas origin, never the Indian port.
  const [loadPort, setLoadPort] = useState(() => {
    const isImport = initialShipment?.jobType === 'Import';
    if (isImport) {
      const originLabel = getFullPortLabel(initialShipment?.originPortName || initialShipment?.polName, initialShipment?.originPortCode || initialShipment?.polCode || '');
      return originLabel.toUpperCase();
    }
    return getFullPortLabel(initialShipment?.polName, initialShipment?.polCode || demoSample('SOHAR', '')).toUpperCase();
  });
  const [dischargePort, setDischargePort] = useState(getFullPortLabel(initialShipment?.podName, initialShipment?.podCode || demoSample('MUNDRA', '')).toUpperCase());
  const [finalPlaceOfDelivery, setFinalPlaceOfDelivery] = useState(getFullPortLabel(initialShipment?.placeOfDelivery || initialShipment?.podName, demoSample('MUNDRA', '')).toUpperCase());
  const [destuffingType, setDestuffingType] = useState<'FACTORY DE-STUFF' | 'CFS DE-STUFF' | 'DOCK DE-STUFF'>('FACTORY DE-STUFF');

  // CFS / Terminal
  const [cfsName, setCfsName] = useState(demoSample('MUNDRA CFS, MUNDRA', ''));
  const [cfsAddress, setCfsAddress] = useState(demoSample('Near Port Gate No. 2, Old Port Road, Mundra Kutch - 370421', ''));

  // Parties
  const [consigneeName, setConsigneeName] = useState(initialShipment?.consigneeName || demoSample('ANANTA METAL RECYCLING PRIVATE LIMITED', ''));
  const [consigneeAddress, setConsigneeAddress] = useState(
    initialShipment?.consigneeAddress || demoSample('SURVEY NO. 112, 114 AND 115, PLOT NO. 5,\nPORT BIZ INDUSTRIAL PARK, MUNDRA GANDHIDHAM\nROAD, VILL. HATDI MUNDRA INDIA 370410', '')
  );
  const [notifyParty, setNotifyParty] = useState(demoSample('SAME AS CONSIGNEE', ''));
  const [deliverToParty, setDeliverToParty] = useState(demoSample('UNIQUE SPEDITORER PVT LTD or bearer ANANTA METAL RECYCLING PRIVATE LIMITED', ''));

  // Cargo & Weight
  const [cargoDescription, setCargoDescription] = useState(initialShipment?.cargoDescription || demoSample('ALUMINIUM SCRAP', ''));
  const [hsCode, setHsCode] = useState(initialShipment?.hsCode || demoSample('76020010', ''));
  const [packageCount, setPackageCount] = useState(demoSample('1 LOT', ''));
  const [totalGrossWt, setTotalGrossWt] = useState(initialShipment ? formatWeightMt(initialShipment.grossWeight) : demoSample('25.730 MT', ''));
  const [totalNetWt, setTotalNetWt] = useState(initialShipment ? formatWeightMt(enteredNetWeight(initialShipment.grossWeight, initialShipment.netWeight)) : demoSample('24.900 MT', ''));

  // Containers
  // No default container type and no default valid-till date: both come from the job or from the person (C4)
  const [containers, setContainers] = useState<Array<{
    containerNumber: string;
    sealNumber: string;
    sizeType: string;
    doValidTill: string;
    selectedForDO?: boolean;
  }>>(isNewTenantWorkspace() ? [
    { containerNumber: '', sealNumber: '', sizeType: '', doValidTill: '', selectedForDO: true }
  ] : [
    {
      containerNumber: 'MSCU6678413',
      sealNumber: 'MSK-789013',
      sizeType: '40HC',
      doValidTill: '',
      selectedForDO: true
    }
  ]);
  const [totalContainersSummary, setTotalContainersSummary] = useState(demoSample("01X40'HC", ''));

  // Empty Return Depot
  // Depots and CFS facilities come from the company's own list (Party Master, type CFS Operator); the demo company also keeps its samples
  const depotChoices = companyDepots(parties, isNewTenantWorkspace() ? [] : DEMO_DEPOT_LIST);
  const cfsChoices = companyDepots(parties, isNewTenantWorkspace() ? [] : DEMO_CFS_LIST.map(c => ({ name: c.name, address: c.address, contact: '', email: '' })));
  const [emptyReturnDepot, setEmptyReturnDepot] = useState(demoSample('KDPP TERMINALS', ''));
  const [emptyReturnAddress, setEmptyReturnAddress] = useState(
    demoSample('Samagoga Survey no.120/1,- Near Borana yash water plant ,Pragpar-,Vill - Nana Kapaya Kutch - 370421', '')
  );
  const [emptyReturnContact, setEmptyReturnContact] = useState(demoSample('8488006739', ''));
  const [emptyReturnEmail, setEmptyReturnEmail] = useState(demoSample('docs.mundra@kdppcontainer.com', ''));

  // Compliance Gates (Point 06)
  const [hblSurrenderStatus, setHblSurrenderStatus] = useState<'Pending' | 'Telex Released' | 'Original Surrendered'>('Pending');
  const [securityDepositINR, setSecurityDepositINR] = useState(demoSample(25000, 0));
  const [paymentCleared, setPaymentCleared] = useState(false);
  const [gateBlockReason, setGateBlockReason] = useState<string | null>(null);

  // Sync when shipment is selected: everything comes from the job's own record; nothing is invented (C4)
  const handleSelectShipment = (shipmentId: string) => {
    setSelectedShipmentId(shipmentId);
    const s = importJobs.find(item => item.id === shipmentId);
    if (!s) return;

    setBlNumber(s.hblNo || s.mblNo || '');
    setMblNumber(linkedMblNumber(s, mbls as any[], hbls as any[]));
    const jobHbl = (hbls as any[]).find(h => h.shipmentId === s.id || (s.hblNo && h.hblNumber === s.hblNo));
    const jobBlDate = doDateText(jobHbl?.dateOfIssue || jobHbl?.onBoardDate || '');
    if (jobBlDate) setBlDate(jobBlDate);
    setVesselVoyage(voyageLine(s.vesselName, s.voyageNumber).toUpperCase());
    setLoadPort(s.originPortName ? s.originPortName.toUpperCase() : getFullPortLabel(s.polName, s.polCode).toUpperCase());
    setDischargePort(getFullPortLabel(s.podName, s.podCode).toUpperCase());
    setFinalPlaceOfDelivery(getFullPortLabel(s.placeOfDelivery || s.podName, s.podCode).toUpperCase());
    // Fix 11 C6: the REAL arrival (typed arrival, sailing ATA, box arrived stage); blank when none, never the ETA
    {
      const arrived = jobArrivalDate(s as any, { managedContainers: managedContainers as any[], sailings: sailings as any[] });
      setArrivalDate(arrived ? doDateText(toIsoDay(arrived)) : '');
    }
    if (s.cfsName) setCfsName(String(s.cfsName).toUpperCase());
    setConsigneeName((s.consigneeName || '').toUpperCase());
    setConsigneeAddress(s.consigneeAddress || '');
    setDeliverToParty(deliverToLine('', (s.consigneeName || '').toUpperCase()));
    setCargoDescription((s.cargoDescription || '').toUpperCase());
    setHsCode(s.hsCode || '');
    setPackageCount(formatPackages(s.packagesCount, s.packageType).toUpperCase());
    // Net and gross are two separate figures from the job (MT, 3 decimals)
    setTotalGrossWt(formatWeightMt(s.grossWeight));
    setTotalNetWt(formatWeightMt(enteredNetWeight(s.grossWeight, s.netWeight)));

    if (s.containers && s.containers.length > 0) {
      const rows = s.containers.map(c => ({
        containerNumber: c.containerNumber,
        sealNumber: c.sealNumber,
        // the container type of the job, never a default
        sizeType: normaliseSizeType(c.equipmentType),
        // Fix 11 E4: valid till = the box's free-time end on the D&D clock (blank while not known); editable
        doValidTill: (() => {
          const iso = doValidTillDefaultIso(s as any, c.containerNumber, { shipments: shipments as any[], managedContainers: managedContainers as any[], ddTariffs, sailings: sailings as any[] });
          return iso && iso >= getSystemDateISO() ? formatDateDMY(iso) : '';
        })()
      }));
      setContainers(rows);
      setTotalContainersSummary(containerSummary(rows));
    }
  };

  const handleCfsChange = (name: string) => {
    setCfsName(name);
    const found = cfsChoices.find(c => c.name === name);
    if (found) setCfsAddress(found.address);
  };

  const handleEmptyDepotChange = (name: string) => {
    setEmptyReturnDepot(name);
    const found = depotChoices.find(d => d.name === name);
    if (found) {
      setEmptyReturnAddress(found.address);
      setEmptyReturnContact(found.contact);
      setEmptyReturnEmail(found.email);
    }
  };

  const addContainerRow = () => {
    // A new row is blank: no made-up container, seal, type or valid-till date
    setContainers(prev => [
      ...prev,
      { containerNumber: '', sealNumber: '', sizeType: '', doValidTill: '' }
    ]);
  };

  const updateContainerRow = (idx: number, field: string, val: string) => {
    setContainers(prev => {
      const copy = [...prev];
      copy[idx] = { ...copy[idx], [field]: val };
      return copy;
    });
  };

  // ── Release gates (Round 11 fix 1, item 3): Mark Released, Mark Paid and Pass All Gates are WAIVERS.
  // Only Finance or a Super Admin may press them: the buttons are greyed out for everyone else, AND the press
  // itself is refused in the data layer (AppContext.requestDoGateOverride). A gate the company's own records prove
  // (HBL surrendered / invoices fully paid) shows as cleared by itself and needs no button.
  const canWaiveGate = canWaiveDoGate(currentUser?.role);
  const gateJobId = selectedShipmentId || initialShipment?.id || '';
  const gateRef = gateJobId || blNumber || 'NEW_DO';
  const recordHblCleared = hbls.some(
    h => (h.shipmentId === gateJobId || (blNumber && h.hblNumber === blNumber)) && (h.status === 'Surrendered' || h.status === 'Telex Released')
  );
  // Fix 11 C8 (found in self-review): the one "job charges paid" rule (billable invoices only; a cancelled or draft
  // invoice never blocks), the same as the arrival notice and the DO release gate
  const recordPaymentCleared = Boolean(gateJobId) && jobChargesPaid(gateJobId, invoices as any[]);
  const hblGateCleared = hblSurrenderStatus !== 'Pending' || recordHblCleared;
  const paymentGateCleared = paymentCleared || recordPaymentCleared;
  const overrideTitle = canWaiveGate ? 'Finance / Super Admin: waive this gate (logged in the audit log)' : 'Finance or Super Admin only';

  const toggleHblGate = () => {
    if (hblSurrenderStatus !== 'Pending') {
      setHblSurrenderStatus('Pending');
      setGateBlockReason(null);
      return;
    }
    if (recordHblCleared) return; // already proven by records
    if (!requestDoGateOverride('Gate 1 (HBL surrender)', gateRef)) {
      setGateBlockReason('Gate 1 (HBL surrender) cannot be marked done: only Finance or a Super Admin can waive it.');
      return;
    }
    setHblSurrenderStatus('Telex Released');
    setGateBlockReason(null);
  };
  const togglePaymentGate = () => {
    if (paymentCleared) {
      setPaymentCleared(false);
      setGateBlockReason(null);
      return;
    }
    if (recordPaymentCleared) return; // already proven by records
    if (!requestDoGateOverride('Gate 2 (payment)', gateRef)) {
      setGateBlockReason('Gate 2 (payment) cannot be marked done: only Finance or a Super Admin can waive it.');
      return;
    }
    setPaymentCleared(true);
    setGateBlockReason(null);
  };
  const passAllGates = () => {
    if (!requestDoGateOverride('Both gates (Pass All Gates)', gateRef)) {
      setGateBlockReason('Pass All Gates is for Finance or a Super Admin only.');
      return;
    }
    setHblSurrenderStatus('Telex Released');
    setPaymentCleared(true);
    setGateBlockReason(null);
    showToast('success', 'Gates Cleared', 'Cleared by Finance / Super Admin. The waiver is recorded in the audit log.');
  };

  const removeContainerRow = (idx: number) => {
    if (containers.length <= 1) return;
    setContainers(prev => prev.filter((_, i) => i !== idx));
  };

  // Round 11c (C5): "Issue & Generate DO" is available only when the form is complete AND the release gates pass
  // (HBL surrendered / telex released, invoices paid) or a Finance / Super Admin waiver has been logged.
  const issueReadiness = doIssueReadiness({
    jobSelected: Boolean(selectedShipmentId && importJobs.some(j => j.id === selectedShipmentId)),
    blNumber,
    vesselVoyage,
    consigneeName,
    dischargePort,
    containers,
    todayIso: getSystemDateISO(),
    hblGateCleared,
    paymentGateCleared,
  });

  const handleIssueDO = async () => {
    if (!issueReadiness.formComplete) {
      showToast('error', 'Delivery Order Incomplete', `Still needed: ${issueReadiness.missing.filter(m => !m.startsWith('Gate')).join(', ')}.`);
      return;
    }
    // Point 06 DO Compliance Gate 1: HBL Surrender Check
    if (!hblGateCleared) {
      const err = `DO Gate Violation: House Bill of Lading ${blNumber} has NOT been surrendered or telex-released. DO release is legally blocked to protect cargo title.`;
      setGateBlockReason(err);
      showToast('error', 'DO Blocked (Gate 1)', 'HBL must be surrendered or telex-released.');
      return;
    }

    // Point 06 DO Compliance Gate 2: Freight & Local Charges Cleared
    if (!paymentGateCleared) {
      const err = 'DO Gate Violation: Ocean freight, THC, CFS charges, or mandatory container detention security deposit have not been cleared by accounts.';
      setGateBlockReason(err);
      showToast('error', 'DO Blocked (Gate 2)', 'Local charges and deposit must be marked paid.');
      return;
    }

    // A blank DO number is taken from the company's own series, from the server, when the DO is saved (Fix 11 B6)
    if (!doNumber.trim() && !(await ensureNumberingPrefix())) return;
    const newDo: DeliveryOrderItem = {
      id: '',
      doNumber: doNumber.trim(),
      doDate,
      shipmentId: selectedShipmentId,
      mblNumber: mblNumber.trim() || linkedMblNumber(importJobs.find(j => j.id === selectedShipmentId), mbls as any[], hbls as any[]),
      blNumber,
      blDate,
      vesselVoyage,
      arrivalDate,
      loadPort,
      dischargePort,
      finalPlaceOfDelivery,
      destuffingType,
      cfsName,
      cfsAddress,
      consigneeName,
      consigneeAddress,
      notifyParty,
      deliverToParty,
      cargoDescription,
      hsCode,
      packageCount,
      totalGrossWt,
      totalNetWt,
      containers,
      totalContainersSummary: totalContainersSummary || containerSummary(containers),
      emptyReturnDepot,
      emptyReturnAddress,
      emptyReturnContact,
      emptyReturnEmail,
      status: 'Issued',
      validTillDate: containers.find(c => c.doValidTill)?.doValidTill || '',
      paymentCleared: true,
      securityDepositINR
    };

    // The data layer re-checks the release rules (Finance / Super Admin only for a waiver) and logs it
    const saved = await addDeliveryOrder(newDo);
    if (!saved) return;
    onClose();
    // Open immediately in PrintModal so user can download PDF
    setActivePrintDoc({ type: 'DO', data: saved });
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Create & Issue Delivery Order (DO)"
      subtitle="Full Indian NVOCC Combined Transport Format"
      maxWidth="xl"
    >
      <div className="space-y-4">
        {/* DO Compliance Gates Banner (Point 06) */}
        <div className="p-3 bg-[#0F1D33] border border-[#26395A] rounded-xl space-y-2 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-[#E88B2A] uppercase tracking-wider flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" /> Checks before the DO is released
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setHblSurrenderStatus('Pending');
                  setPaymentCleared(false);
                  setGateBlockReason(null);
                  showToast('info', 'Gates Reset', 'Both release gates are back to pending.');
                }}
                className="text-[10px] px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-800 hover:bg-rose-900"
              >
                Reset to Blocked
              </button>
              <button
                type="button"
                onClick={passAllGates}
                disabled={!canWaiveGate}
                aria-disabled={!canWaiveGate}
                title={canWaiveGate ? 'Finance / Super Admin: clear both gates (logged in the audit log)' : 'Finance or Super Admin only'}
                className={`text-[10px] px-2 py-0.5 rounded border ${canWaiveGate ? 'bg-emerald-950 text-emerald-300 border-emerald-800 hover:bg-emerald-900' : 'bg-zinc-900 text-zinc-500 border-zinc-700 cursor-not-allowed opacity-60'}`}
              >
                Pass All Gates
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            {/* Gate 1: HBL Surrender */}
            <div className={`p-2 rounded-lg border flex items-center justify-between ${
              hblGateCleared ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-200' : 'bg-rose-950/40 border-rose-700/60 text-rose-200'
            }`}>
              <div>
                <span className="font-bold text-[11px] block">Gate 1: HBL Surrender</span>
                <span className="text-[10px] opacity-80">{!hblGateCleared ? 'Original HBL not surrendered' : recordHblCleared && hblSurrenderStatus === 'Pending' ? 'Verified by the HBL record' : `Verified (${hblSurrenderStatus})`}</span>
              </div>
              <button
                type="button"
                onClick={toggleHblGate}
                disabled={!canWaiveGate || (recordHblCleared && hblSurrenderStatus === 'Pending')}
                aria-disabled={!canWaiveGate}
                title={overrideTitle}
                className={`text-[10px] px-2 py-1 rounded font-bold transition-colors ${
                  !canWaiveGate ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed opacity-60'
                  : hblGateCleared ? 'bg-emerald-600 text-slate-950' : 'bg-rose-600 text-white'
                }`}
              >
                {hblGateCleared ? '✓ Released' : 'Mark Released'}
              </button>
            </div>

            {/* Gate 2: Local Charges Clearance */}
            <div className={`p-2 rounded-lg border flex items-center justify-between ${
              paymentGateCleared ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-200' : 'bg-rose-950/40 border-rose-700/60 text-rose-200'
            }`}>
              <div>
                <span className="font-bold text-[11px] block">Gate 2: Finance Clearance</span>
                <span className="text-[10px] opacity-80">{paymentGateCleared ? (paymentCleared ? 'Freight & Deposit Cleared' : 'Verified by paid invoices') : 'Invoices & Deposit unpaid'}</span>
              </div>
              <button
                type="button"
                onClick={togglePaymentGate}
                disabled={!canWaiveGate || (recordPaymentCleared && !paymentCleared)}
                aria-disabled={!canWaiveGate}
                title={overrideTitle}
                className={`text-[10px] px-2 py-1 rounded font-bold transition-colors ${
                  !canWaiveGate ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed opacity-60'
                  : paymentGateCleared ? 'bg-emerald-600 text-slate-950' : 'bg-rose-600 text-white'
                }`}
              >
                {paymentGateCleared ? '✓ Paid' : 'Mark Paid'}
              </button>
            </div>
          </div>

          {gateBlockReason && (
            <div className="p-2.5 bg-rose-900/80 border border-rose-500 rounded-lg text-rose-100 text-xs flex items-center justify-between shadow-md">
              <span className="font-medium">{gateBlockReason}</span>
              <button
                type="button"
                onClick={() => setGateBlockReason(null)}
                className="underline text-[10px] text-rose-200 ml-2 shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>

        {/* Step Indicator */}
        <div className="flex items-center justify-between border-b border-[#1C2D4A] pb-3">
          <div className="flex items-center gap-3">
            {[
              { num: 1, title: 'Routing & BL Details' },
              { num: 2, title: 'Consignee & CFS Party' },
              { num: 3, title: 'Containers & Empty Return' }
            ].map(s => (
              <button
                key={s.num}
                type="button"
                onClick={() => setStep(s.num)}
                className={`flex items-center gap-2 text-xs font-semibold px-2.5 py-1 rounded-lg transition-colors ${
                  step === s.num
                    ? 'bg-[#E88B2A]/20 text-[#E88B2A] border border-[#E88B2A]/40'
                    : 'text-[#A8A299] hover:text-[#F4EFE6]'
                }`}
              >
                <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] ${
                  step === s.num ? 'bg-[#E88B2A] text-[#0A1628] font-bold' : 'bg-[#16263F] text-[#A8A299]'
                }`}>
                  {s.num}
                </span>
                <span>{s.title}</span>
              </button>
            ))}
          </div>
          <span className="text-[11px] font-mono text-[#E88B2A] font-bold">
            {doNumber ? `DO ${doNumber}` : ''}
          </span>
        </div>

        {/* STEP 1: Routing & BL Details */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="bg-[#16263F] border border-[#26395A] rounded-xl p-3 flex items-center justify-between">
              <div>
                <label className="text-xs font-bold text-[#F4EFE6] block">
                  Select Associated Inbound Shipment / Consignment:
                </label>
                <p className="text-[11px] text-[#A8A299]">
                  Auto-fills Vessel, Voyage, Discharge Port, BL Details, Consignee & Containers.
                </p>
              </div>
              <select
                value={selectedShipmentId}
                onChange={e => handleSelectShipment(e.target.value)}
                className="bg-[#0F1D33] border border-[#26395A] rounded-lg px-3 py-1.5 text-xs text-[#F4EFE6] font-semibold max-w-xs focus:outline-none focus:border-[#E88B2A]"
              >
                <option value="">{importJobs.length === 0 ? 'No import jobs yet' : '— Select an import job —'}</option>
                {importJobs.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.id} — {s.consigneeName} ({getPortDisplayName(s.podName, s.podCode)})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">DO Number *</label>
                <input
                  type="text"
                  value={doNumber}
                  onChange={e => setDoNumber(e.target.value.toUpperCase())}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs font-mono font-bold text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder={doHint}
                />
                <span className="block text-[10px] text-[#A8A299] mt-0.5">Leave blank to use the next number in your series ({doHint}).</span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">DO Date (DD-MM-YYYY) *</label>
                <input
                  type="text"
                  value={doDate}
                  onChange={e => setDoDate(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs font-mono text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder="DD-MM-YYYY"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">Destuffing Type *</label>
                <select
                  value={destuffingType}
                  onChange={e => setDestuffingType(e.target.value as any)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] font-semibold focus:border-[#E88B2A] focus:outline-none"
                >
                  <option value="FACTORY DE-STUFF">FACTORY DE-STUFF (Direct to Consignee)</option>
                  <option value="CFS DE-STUFF">CFS DE-STUFF (Destuff at Port CFS)</option>
                  <option value="DOCK DE-STUFF">DOCK DE-STUFF (Terminal Area)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">MBL Number</label>
                <input
                  type="text"
                  value={mblNumber}
                  onChange={e => setMblNumber(e.target.value.toUpperCase())}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs font-mono font-bold text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder="MBL number"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">B/L Number *</label>
                <input
                  type="text"
                  value={blNumber}
                  onChange={e => setBlNumber(e.target.value.toUpperCase())}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs font-mono font-bold text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder="B/L number"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">B/L Date (DD-MM-YYYY) *</label>
                <input
                  type="text"
                  value={blDate}
                  onChange={e => setBlDate(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs font-mono text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder="DD-MM-YYYY"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">Vessel / Voyage *</label>
                <input
                  type="text"
                  value={vesselVoyage}
                  onChange={e => setVesselVoyage(e.target.value.toUpperCase())}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder="Vessel / voyage"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">Arrival Date (actual) *</label>
                <input
                  type="text"
                  value={arrivalDate}
                  onChange={e => setArrivalDate(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs font-mono text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder="DD-MM-YYYY"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">Port of Loading (POL)</label>
                <PortSelect
                  value={loadPort}
                  onChange={pt => setLoadPort(portLabel(pt).toUpperCase())}
                  excludeCountries={['IN']}
                  ariaLabel="Port of loading"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">Discharge Port (POD)</label>
                <PortSelect
                  value={dischargePort}
                  onChange={pt => setDischargePort(portLabel(pt).toUpperCase())}
                  countries={['IN']}
                  kinds={['Seaport']}
                  ariaLabel="Discharge port"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">Final Place of Delivery</label>
                <PortSelect
                  value={finalPlaceOfDelivery}
                  onChange={pt => setFinalPlaceOfDelivery(portLabel(pt).toUpperCase())}
                  countries={['IN']}
                  ariaLabel="Final place of delivery"
                />
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: Consignee & CFS Details */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="bg-[#16263F] border border-[#26395A] rounded-xl p-3 space-y-2">
              <label className="text-xs font-bold text-[#F4EFE6] block">
                Destination CFS / Terminal Address:
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-[#A8A299] block mb-1">Select CFS Facility</label>
                  <select
                    value={cfsName}
                    onChange={e => handleCfsChange(e.target.value)}
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  >
                    <option value="">{cfsChoices.length === 0 ? 'Add CFS operators in Party Master (or type below)' : 'Select CFS facility…'}</option>
                    {cfsName && !cfsChoices.some(c => c.name === cfsName) && <option value={cfsName}>{cfsName}</option>}
                    {cfsChoices.map(c => (
                      <option key={c.name} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                  {/* R10: a CFS that is not in the Party Master can be typed; it prints exactly as typed */}
                  <input
                    type="text"
                    value={cfsName}
                    onChange={e => setCfsName(e.target.value.toUpperCase())}
                    placeholder="Or type the CFS / terminal name"
                    className="mt-1.5 w-full bg-[#0F1D33] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-[#A8A299] block mb-1">CFS Address / Details</label>
                  <input
                    type="text"
                    value={cfsAddress}
                    onChange={e => setCfsAddress(e.target.value)}
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">Consignee Name *</label>
                <input
                  type="text"
                  value={consigneeName}
                  onChange={e => setConsigneeName(e.target.value.toUpperCase())}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs font-bold text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder="Consignee name"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">Notify Party</label>
                <input
                  type="text"
                  value={notifyParty}
                  onChange={e => setNotifyParty(e.target.value.toUpperCase())}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder="Same as consignee"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#A8A299] mb-1">Consignee Full Address *</label>
              <textarea
                rows={2}
                value={consigneeAddress}
                onChange={e => setConsigneeAddress(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                placeholder="Consignee address"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#A8A299] mb-1">
                Deliver To Party (CHA / Transporter / Bearer) *
              </label>
              <input
                type="text"
                value={deliverToParty}
                onChange={e => setDeliverToParty(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs font-semibold text-[#E88B2A] focus:border-[#E88B2A] focus:outline-none"
                placeholder="CHA / transporter / bearer"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">Cargo Description</label>
                <input
                  type="text"
                  value={cargoDescription}
                  onChange={e => setCargoDescription(e.target.value.toUpperCase())}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder="Cargo description"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">HS Code</label>
                <input
                  type="text"
                  value={hsCode}
                  onChange={e => setHsCode(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs font-mono text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder="HS code"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">Total Gross / Net Weight</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={totalGrossWt}
                    onChange={e => setTotalGrossWt(e.target.value)}
                    aria-label="Total gross weight"
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-2 text-xs font-mono font-bold text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                    placeholder="Gross, e.g. 25.730 MT"
                  />
                  <input
                    type="text"
                    value={totalNetWt}
                    onChange={e => setTotalNetWt(e.target.value)}
                    aria-label="Total net weight"
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-2 text-xs font-mono text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                    placeholder="Net, e.g. 24.900 MT"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: Containers & Empty Return Location */}
        {step === 3 && (
          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-bold text-[#F4EFE6] flex items-center gap-1.5">
                  <Boxes className="w-4 h-4 text-[#E88B2A]" />
                  Authorized Containers Under Delivery Order:
                </label>
                <button
                  type="button"
                  onClick={addContainerRow}
                  className="px-2.5 py-1 rounded bg-[#E88B2A]/20 hover:bg-[#E88B2A]/30 text-[#E88B2A] text-xs font-semibold transition-colors"
                >
                  + Add Container
                </button>
              </div>

              <div className="border border-[#26395A] rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#16263F] text-[#A8A299] border-b border-[#26395A]">
                    <tr>
                      <th className="p-2">Container Number</th>
                      <th className="p-2">Seal Number</th>
                      <th className="p-2">Size / Type</th>
                      <th className="p-2">DO Valid Till</th>
                      <th className="p-2 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1C2D4A] font-mono">
                    {containers.map((c, idx) => (
                      <tr key={idx} className="bg-[#0F1D33]">
                        <td className="p-2">
                          <input
                            type="text"
                            value={c.containerNumber}
                            onChange={e => updateContainerRow(idx, 'containerNumber', e.target.value.toUpperCase())}
                            className="bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-xs font-bold text-[#F4EFE6] w-full"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            {...PLAIN_TEXT_INPUT_PROPS}
                            value={c.sealNumber}
                            name="sealNumber"
                            onChange={e => updateContainerRow(idx, 'sealNumber', e.target.value)}
                            className="bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-xs text-[#F4EFE6] w-full"
                          />
                        </td>
                        <td className="p-2">
                          <select
                            value={c.sizeType}
                            onChange={e => {
                              updateContainerRow(idx, 'sizeType', e.target.value);
                              setTotalContainersSummary(containerSummary(containers.map((r, i) => (i === idx ? { ...r, sizeType: e.target.value } : r))));
                            }}
                            className="bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-xs text-[#F4EFE6] w-full"
                          >
                            <option value="">Select type…</option>
                            {c.sizeType && !(DO_SIZE_TYPES as readonly string[]).includes(c.sizeType) && <option value={c.sizeType}>{c.sizeType}</option>}
                            {DO_SIZE_TYPES.map(t => (
                              <option key={t} value={t}>{t}</option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={c.doValidTill}
                            placeholder="DD-MM-YYYY"
                            onChange={e => updateContainerRow(idx, 'doValidTill', e.target.value)}
                            className="bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-xs text-amber-400 font-bold w-full"
                          />
                        </td>
                        <td className="p-2 text-center font-sans">
                          {containers.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeContainerRow(idx)}
                              className="text-rose-400 hover:text-rose-300 text-xs px-1"
                            >
                              Remove
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {containers.some(c => c.containerNumber && !c.doValidTill) && (
                <p className="text-[11px] text-amber-400 mt-1.5" data-do-validity-note>Enter until when the DO is valid. It fills by itself while the box still has free days.</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">
                  Container Count Summary (e.g. 01X20', 02X40'HC)
                </label>
                <input
                  type="text"
                  value={totalContainersSummary}
                  onChange={e => setTotalContainersSummary(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs font-mono font-bold text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder="Auto from the container rows"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">
                  Empty Return Depot Selection
                </label>
                <select
                  value={emptyReturnDepot}
                  onChange={e => handleEmptyDepotChange(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] font-semibold focus:border-[#E88B2A] focus:outline-none"
                >
                  <option value="">{depotChoices.length === 0 ? 'Add CFS operators in Party Master (or type below)' : 'Select empty return depot…'}</option>
                  {emptyReturnDepot && !depotChoices.some(d => d.name === emptyReturnDepot) && <option value={emptyReturnDepot}>{emptyReturnDepot}</option>}
                  {depotChoices.map(d => (
                    <option key={d.name} value={d.name}>{d.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="bg-[#16263F] border border-[#26395A] rounded-xl p-3 space-y-2 text-xs">
              <label className="font-bold text-[#F4EFE6] block">Empty Container Return Address & Contact:</label>
              <input
                type="text"
                value={emptyReturnDepot}
                onChange={e => setEmptyReturnDepot(e.target.value.toUpperCase())}
                placeholder="Depot name"
                className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
              />
              <textarea
                rows={2}
                value={emptyReturnAddress}
                onChange={e => setEmptyReturnAddress(e.target.value)}
                placeholder="Depot address"
                className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={emptyReturnContact}
                  onChange={e => setEmptyReturnContact(e.target.value)}
                  placeholder="Contact number"
                  className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#E88B2A] focus:border-[#E88B2A] focus:outline-none"
                />
                <input
                  type="text"
                  value={emptyReturnEmail}
                  onChange={e => setEmptyReturnEmail(e.target.value)}
                  placeholder="Mail ID"
                  className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#E88B2A] focus:border-[#E88B2A] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#1C2D4A]">
              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">Security Deposit / Detention Bond (₹)</label>
                <input
                  type="number"
                  value={securityDepositINR || ''}
                  placeholder="Amount, if any"
                  onChange={e => setSecurityDepositINR(Number(e.target.value))}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs font-mono text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between p-3 bg-[#16263F] border border-[#26395A] rounded-lg self-end">
                <div>
                  <span className="block text-xs font-semibold text-[#F4EFE6]">THC & Local Charges Cleared</span>
                  <span className="text-[10px] text-[#A8A299]">Tick when these are paid</span>
                </div>
                <input
                  type="checkbox"
                  checked={paymentCleared}
                  onChange={e => setPaymentCleared(e.target.checked)}
                  className="w-4 h-4 accent-[#E88B2A] rounded cursor-pointer"
                />
              </div>
            </div>
          </div>
        )}

        {step === 3 && !issueReadiness.canIssue && (
          <div className="p-2.5 rounded-lg bg-[#16263F] border border-[#26395A] text-[11px] text-[#A8A299]" data-do-missing>
            <span className="font-semibold text-[#F4EFE6]">Before the DO can be issued:</span>{' '}
            {issueReadiness.missing.join(' · ')}
          </div>
        )}

        {/* Modal Footer Actions */}
        <div className="flex items-center justify-between pt-3 border-t border-[#1C2D4A]">
          <div>
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep(step - 1)}
                className="flex items-center gap-1 px-3 py-2 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-xs font-medium text-[#F4EFE6] transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Previous Step
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-[#26395A] text-xs font-medium text-[#A8A299] hover:text-[#F4EFE6] hover:bg-[#16263F] transition-colors"
            >
              Cancel
            </button>

            {step < 3 ? (
              <button
                type="button"
                onClick={() => setStep(step + 1)}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] text-xs font-bold transition-colors shadow-sm"
              >
                <span>Continue</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleIssueDO}
                disabled={!issueReadiness.canIssue || !perm.can('do.release')}
                aria-disabled={!issueReadiness.canIssue || !perm.can('do.release')}
                title={perm.why('do.release') || (issueReadiness.canIssue ? 'Issue the Delivery Order and open the PDF' : `Not ready: ${issueReadiness.missing.join('; ')}`)}
                className={`flex items-center gap-1.5 px-5 py-2 rounded-lg text-xs font-bold transition-colors ${
                  issueReadiness.canIssue && perm.can('do.release')
                    ? 'bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] shadow-md shadow-[#E88B2A]/20'
                    : 'bg-[#26395A] text-[#7A8599] cursor-not-allowed opacity-70'
                }`}
              >
                <FileCheck className="w-4 h-4" />
                <span>Issue & Generate DO (PDF)</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
};
