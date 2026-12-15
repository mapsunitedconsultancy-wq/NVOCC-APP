import React, { useState } from 'react';
import { demoSample, isNewTenantWorkspace } from '../../lib/tenantWorkspace';
import { PLAIN_TEXT_INPUT_PROPS } from '../../utils/plainTextInput';
import { useApp } from '../../context/AppContext';
import { Modal } from '../../components/common/Modal';
import { DeliveryOrderItem } from '../../types';
import { FileCheck, ArrowRight, ArrowLeft, Check, ShieldCheck, Printer, Boxes, Ship, MapPin, Building2, Calendar, AlertCircle } from 'lucide-react';
import { addDays, formatDateDMY, getSystemDate } from '../../utils/systemClock';
import { getPortDisplayName, getFullPortLabel } from '../../utils/portUtils';
import { canWaiveDoGate } from '../../lib/doRelease';
import { listImportJobs, doNumberHint } from '../../lib/doJobPicker';

interface CreateDeliveryOrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  preSelectedShipmentId?: string;
}

const POPULAR_CFS_LIST = [
  { name: 'MUNDRA CFS, MUNDRA', address: 'Old Port Road, Near APSEZ Gate 2, Mundra, Kutch, Gujarat - 370421' },
  { name: 'APSEZ CFS, MUNDRA', address: 'Adani Ports & SEZ Terminal Area, Mundra, Kutch, Gujarat - 370421' },
  { name: 'SAURASHTRA CFS, MUNDRA', address: 'Plot No. 12/B, Baroi Road, Mundra, Kutch, Gujarat - 370421' },
  { name: 'SEABIRD MARINE CFS, MUNDRA', address: 'National Highway 8A, Village Dhrub, Mundra, Kutch, Gujarat - 370421' },
  { name: 'CONTINENTAL CFS, KANDLA', address: 'Kandla Free Trade Zone (KASEZ) Gate, Gandhidham, Gujarat - 370230' },
  { name: 'ACTL CFS, GANDHIDHAM', address: 'Plot 45-48, Sector 9, Gandhidham, Kutch, Gujarat - 370201' }
];

const EMPTY_RETURN_DEPOTS = [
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

export const CreateDeliveryOrderModal: React.FC<CreateDeliveryOrderModalProps> = ({
  isOpen,
  onClose,
  preSelectedShipmentId
}) => {
  const { shipments, addDeliveryOrder, setActivePrintDoc, showToast, firmDetails, allocateNextDocNumber, ensureNumberingPrefix, currentUser, hbls, invoices, addAuditLog, requestDoGateOverride, numberingConfig } = useApp();

  // A Delivery Order belongs to an IMPORT job. Export and cross-trade jobs are never offered.
  const importJobs = listImportJobs(shipments);
  const initialShipment = importJobs.find(s => s.id === preSelectedShipmentId) || importJobs[0];

  const [step, setStep] = useState(1);
  const [selectedShipmentId, setSelectedShipmentId] = useState(initialShipment?.id || '');

  const defaultDoDate = formatDateDMY(getSystemDate());
  const defaultArrivalDate = formatDateDMY(addDays(getSystemDate(), -3));
  const defaultValidTillDate = formatDateDMY(addDays(getSystemDate(), 10));

  // DO Header Particulars - Point 06 Golden Import Defaults
  const [doNumber, setDoNumber] = useState(demoSample('LANDOMUN3632026', ''));
  // The number hint comes from the company's own DO series. LANDO is shown only for the demo company.
  const doHint = doNumberHint(numberingConfig, isNewTenantWorkspace());
  const [doDate, setDoDate] = useState(defaultDoDate);
  const [blNumber, setBlNumber] = useState(initialShipment?.hblNo || initialShipment?.mblNo || demoSample('LCSOHMUNSOH2600163', ''));
  const [blDate, setBlDate] = useState(() => demoSample(formatDateDMY(addDays(getSystemDate(), -43)), ''));
  const [vesselVoyage, setVesselVoyage] = useState(initialShipment ? `${initialShipment.vesselName || ''} / '${initialShipment.voyageNumber || ''}` : demoSample("EUPHORIA / 'E603WMUN", ''));
  const [arrivalDate, setArrivalDate] = useState(demoSample(defaultArrivalDate, ''));
  const [loadPort, setLoadPort] = useState(getFullPortLabel(initialShipment?.polName, initialShipment?.polCode || demoSample('SOHAR', '')).toUpperCase());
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
  const [totalGrossWt, setTotalGrossWt] = useState(demoSample('25.730 MT', ''));

  // Containers
  const [containers, setContainers] = useState<Array<{
    containerNumber: string;
    sealNumber: string;
    sizeType: string;
    doValidTill: string;
    selectedForDO?: boolean;
  }>>(isNewTenantWorkspace() ? [
    { containerNumber: '', sealNumber: '', sizeType: '40HC', doValidTill: '', selectedForDO: true }
  ] : [
    {
      containerNumber: 'MSCU6678413',
      sealNumber: 'MSK-789013',
      sizeType: '40HC',
      doValidTill: defaultValidTillDate,
      selectedForDO: true
    }
  ]);
  const [totalContainersSummary, setTotalContainersSummary] = useState(demoSample("01X40'HC", ''));

  // Empty Return Depot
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

  // Sync when shipment is selected
  const handleSelectShipment = (shipmentId: string) => {
    setSelectedShipmentId(shipmentId);
    const s = importJobs.find(item => item.id === shipmentId);
    if (!s) return;

    setBlNumber(s.hblNo || s.mblNo || `LC${s.polCode || 'MUN'}${s.podCode || 'HAM'}2600${Math.floor(100 + Math.random()*900)}`);
    setVesselVoyage(`${s.vesselName} / '${s.voyageNumber}`);
    setLoadPort(getFullPortLabel(s.polName, s.polCode).toUpperCase());
    setDischargePort(getFullPortLabel(s.podName, s.podCode).toUpperCase());
    setFinalPlaceOfDelivery(getFullPortLabel(s.placeOfDelivery || s.podName, s.podCode || 'MUNDRA').toUpperCase());
    setConsigneeName(s.consigneeName.toUpperCase());
    setConsigneeAddress(s.consigneeAddress);
    setDeliverToParty(`UNIQUE SPEDITORER PVT LTD or bearer ${s.consigneeName.toUpperCase()}`);
    setCargoDescription(s.cargoDescription.toUpperCase());
    setHsCode(s.hsCode || demoSample('76020010', ''));
    setTotalGrossWt(`${(s.grossWeight / 1000).toFixed(3)} MT`);

    if (s.containers && s.containers.length > 0) {
      setContainers(
        s.containers.map(c => ({
          containerNumber: c.containerNumber,
          sealNumber: c.sealNumber,
          sizeType: c.equipmentType || '20GP',
          doValidTill: defaultValidTillDate
        }))
      );
      setTotalContainersSummary(
        s.containers.length === 1 
          ? `01X${s.containers[0].equipmentType.includes('40') ? '40\'HC' : '20\''}`
          : `${String(s.containers.length).padStart(2, '0')}XCONTAINERS`
      );
    }
  };

  const handleCfsChange = (name: string) => {
    setCfsName(name);
    const found = POPULAR_CFS_LIST.find(c => c.name === name);
    if (found) setCfsAddress(found.address);
  };

  const handleEmptyDepotChange = (name: string) => {
    setEmptyReturnDepot(name);
    const found = EMPTY_RETURN_DEPOTS.find(d => d.name === name);
    if (found) {
      setEmptyReturnAddress(found.address);
      setEmptyReturnContact(found.contact);
      setEmptyReturnEmail(found.email);
    }
  };

  const addContainerRow = () => {
    const nextCntr = isNewTenantWorkspace() ? '' : `MSKU${Math.floor(2000000 + Math.random() * 8000000)}`;
    const nextSeal = isNewTenantWorkspace() ? '' : String(Math.floor(1100000 + Math.random() * 900000));
    setContainers(prev => [
      ...prev,
      {
        containerNumber: nextCntr,
        sealNumber: nextSeal,
        sizeType: '20GP',
        doValidTill: defaultValidTillDate
      }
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
  const jobInvoices = invoices.filter(
    i => i.shipmentId === gateJobId && i.invoiceType !== 'Credit Note' && i.invoiceType !== 'Proforma'
  );
  const recordPaymentCleared = jobInvoices.length > 0 && jobInvoices.every(i => (Number(i.balanceDue) || 0) <= 0);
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

  const handleIssueDO = () => {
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

    // A blank DO number is taken from the company's own numbering series
    if (!doNumber.trim() && !ensureNumberingPrefix()) return;
    const finalDoNumber = doNumber.trim() || allocateNextDocNumber('DO');
    const newDo: DeliveryOrderItem = {
      id: `do-${Date.now()}`,
      doNumber: finalDoNumber,
      doDate,
      shipmentId: selectedShipmentId || demoSample('MAPS-IMP-260163', ''),
      mblNumber: initialShipment?.mblNo || demoSample('MSKUSOH2600091', ''),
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
      containers,
      totalContainersSummary: totalContainersSummary || `${String(containers.length).padStart(2, '0')}X40'HC`,
      emptyReturnDepot,
      emptyReturnAddress,
      emptyReturnContact,
      emptyReturnEmail,
      status: 'Issued',
      validTillDate: containers[0]?.doValidTill || defaultValidTillDate,
      paymentCleared: true,
      securityDepositINR
    };

    // The data layer re-checks the release rules (Finance / Super Admin only for a waiver) and logs it
    if (!addDeliveryOrder(newDo)) return;
    showToast('success', `Delivery Order ${finalDoNumber} Issued!`, 'All gates verified (Telex Released + Charges Paid).');
    onClose();
    // Open immediately in PrintModal so user can download PDF
    setActivePrintDoc({ type: 'DO', data: newDo });
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Create & Issue Delivery Order (DO)"
      subtitle="Full Indian NVOCC Combined Transport Format — Mundra / Kandla Gateway"
      maxWidth="xl"
    >
      <div className="space-y-4">
        {/* DO Compliance Gates Banner (Point 06) */}
        <div className="p-3 bg-[#0F1D33] border border-[#26395A] rounded-xl space-y-2 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-[#E88B2A] uppercase tracking-wider flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" /> Point 06 DO Release Compliance Gates
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setHblSurrenderStatus('Pending');
                  setPaymentCleared(false);
                  setGateBlockReason(null);
                  showToast('info', 'Test State Set', 'Gates reset to PENDING (attempt DO issue to verify block).');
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
            DO #{doNumber}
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
                {importJobs.length === 0 && <option value="">No import jobs yet</option>}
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
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">DO Date (DD-MM-YYYY) *</label>
                <input
                  type="text"
                  value={doDate}
                  onChange={e => setDoDate(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs font-mono text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder={defaultDoDate}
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">B/L Number *</label>
                <input
                  type="text"
                  value={blNumber}
                  onChange={e => setBlNumber(e.target.value.toUpperCase())}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs font-mono font-bold text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder="LCSOHMUNSOH2600163"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">B/L Date (DD-MM-YYYY) *</label>
                <input
                  type="text"
                  value={blDate}
                  onChange={e => setBlDate(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs font-mono text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder={blDate}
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
                  placeholder="EUPHORIA / 'E603WMUN"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">Arrival Date (ETA/ATA) *</label>
                <input
                  type="text"
                  value={arrivalDate}
                  onChange={e => setArrivalDate(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs font-mono text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder={defaultArrivalDate}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">Port of Loading (POL)</label>
                <input
                  type="text"
                  value={loadPort}
                  onChange={e => setLoadPort(e.target.value.toUpperCase())}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder="SOHAR"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">Discharge Port (POD)</label>
                <input
                  type="text"
                  value={dischargePort}
                  onChange={e => setDischargePort(e.target.value.toUpperCase())}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder="MUNDRA"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">Final Place of Delivery</label>
                <input
                  type="text"
                  value={finalPlaceOfDelivery}
                  onChange={e => setFinalPlaceOfDelivery(e.target.value.toUpperCase())}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder="MUNDRA"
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
                    {POPULAR_CFS_LIST.map(c => (
                      <option key={c.name} value={c.name}>{c.name}</option>
                    ))}
                  </select>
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
                  placeholder="ANANTA METAL RECYCLING PRIVATE LIMITED"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">Notify Party</label>
                <input
                  type="text"
                  value={notifyParty}
                  onChange={e => setNotifyParty(e.target.value.toUpperCase())}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder="SAME AS CONSIGNEE"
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
                placeholder="SURVEY NO. 112, 114 AND 115, PLOT NO. 5, PORT BIZ INDUSTRIAL PARK, MUNDRA GANDHIDHAM ROAD..."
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
                placeholder="UNIQUE SPEDITORER PVT LTD or bearer ANANTA METAL RECYCLING PRIVATE LIMITED"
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
                  placeholder="ALUMINIUM SCRAP"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">HS Code</label>
                <input
                  type="text"
                  value={hsCode}
                  onChange={e => setHsCode(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs font-mono text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder="76020010"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">Total Gross Weight</label>
                <input
                  type="text"
                  value={totalGrossWt}
                  onChange={e => setTotalGrossWt(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs font-mono font-bold text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                  placeholder="25.730 MT"
                />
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
                            onChange={e => updateContainerRow(idx, 'sizeType', e.target.value)}
                            className="bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-xs text-[#F4EFE6] w-full"
                          >
                            <option value="20GP">20GP (20' Standard Dry)</option>
                            <option value="40GP">40GP (40' Standard Dry)</option>
                            <option value="40HC">40HC (40' High Cube)</option>
                            <option value="20RF">20RF (20' Reefer)</option>
                            <option value="40RF">40RF (40' Reefer)</option>
                          </select>
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={c.doValidTill}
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
                  placeholder="01X20'"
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
                  <option value="">Select empty return depot…</option>
                  {EMPTY_RETURN_DEPOTS.map(d => (
                    <option key={d.name} value={d.name}>{d.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="bg-[#16263F] border border-[#26395A] rounded-xl p-3 space-y-2 text-xs">
              <label className="font-bold text-[#F4EFE6] block">Empty Container Return Address & Contact:</label>
              <p className="text-[11px] text-[#A8A299] leading-relaxed">{emptyReturnAddress}</p>
              <div className="flex items-center gap-4 text-[11px] font-mono text-[#E88B2A]">
                <span>CONT: {emptyReturnContact}</span>
                <span>MAIL ID: {emptyReturnEmail}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#1C2D4A]">
              <div>
                <label className="block text-xs font-semibold text-[#A8A299] mb-1">Security Deposit / Detention Bond (₹)</label>
                <input
                  type="number"
                  value={securityDepositINR}
                  onChange={e => setSecurityDepositINR(Number(e.target.value))}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs font-mono text-[#F4EFE6] focus:border-[#E88B2A] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between p-3 bg-[#16263F] border border-[#26395A] rounded-lg self-end">
                <div>
                  <span className="block text-xs font-semibold text-[#F4EFE6]">THC & Local Charges Cleared</span>
                  <span className="text-[10px] text-[#A8A299]">Ready for instant customs gate-out</span>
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
                className="flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] text-xs font-bold transition-colors shadow-md shadow-[#E88B2A]/20"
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
