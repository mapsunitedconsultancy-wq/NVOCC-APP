import { EmptyRow, Shown } from '../../components/common/EmptyList';
import { askYesNo } from '../../lib/questionDialog';
import { useOpenRecord } from '../../utils/useOpenRecord';
import { resolveContainerLimits, resolveVgmTotal, vgmDifferenceNote, checkVgmAgainstLimits } from '../../lib/vgmCalc';
import React, { useState } from 'react';
import { demoSample } from '../../lib/tenantWorkspace';
import { useApp } from '../../context/AppContext';
import { VgmDeclaration, EquipmentType } from '../../types';
import { Modal } from '../../components/common/Modal';
import { getEquipmentSpec, EQUIPMENT_MASTER } from '../../utils/equipmentMaster';
import { isVgmAcknowledged, vgmCarrierAckPatch, openVgmFor } from '../../lib/vgmChecks';
import { vgmNumberOf } from '../../lib/vgmNumbering';
import { permissionButtonProps } from '../../utils/rbac';
import { validateISO6346 } from '../../utils/validators';
import { formatDateStandard, getSystemDate } from '../../utils/systemClock';
import {
  Scale,
  Plus,
  ShieldCheck,
  AlertTriangle,
  Printer,
  Send,
  Search,
  CheckCircle2,
  XCircle,
  Truck
} from 'lucide-react';

export const VgmPage: React.FC = () => {
  const {
    vgmDeclarations,
    addVgmDeclaration,
    updateVgmDeclaration,
    shipments,
    sailings,
    parties,
    currentUser,
    setActivePrintDoc,
    addAuditLog,
    firmDetails,
    showToast,
    viewParam,
    setViewParam
  } = useApp();

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Form states. Round 11c (C2): a new VGM opens EMPTY (no first job, no last record's figures). Only the demo company
  // keeps its sample figures. Opening the form again resets everything.
  const blankForm = () => ({
    shipmentId: '',
    container: demoSample('MSKU2345619', ''),
    equipment: "40'HC" as EquipmentType,
    reading: demoSample(29430, 0) as number,
    wbName: demoSample('APSEZ Container Terminal Weighbridge #04, Mundra', ''),
    wbSlip: '', // Fix 11 R6: the weighbridge slip number is typed, never made up
    cargo: demoSample(24900, 0) as number,
    packing: demoSample(580, 0) as number,
    signatory: '',
    designation: '',
  });
  const [selectedShipmentId, setSelectedShipmentId] = useState(() => blankForm().shipmentId);
  const activeShipment = shipments.find(s => s.id === selectedShipmentId);

  const [containerNumber, setContainerNumber] = useState(() => blankForm().container);
  const [equipmentType, setEquipmentType] = useState<EquipmentType>(() => blankForm().equipment);
  const [method, setMethod] = useState<'METHOD_1' | 'METHOD_2'>('METHOD_1');

  const [weighbridgeReadingKg, setWeighbridgeReadingKg] = useState<number>(() => blankForm().reading);
  const [weighbridgeName, setWeighbridgeName] = useState(() => blankForm().wbName);
  const [weighbridgeSlipNo, setWeighbridgeSlipNo] = useState(() => blankForm().wbSlip);

  const activeShipperParty = activeShipment
    ? parties.find(p => p.id === activeShipment.shipperId || p.name.toLowerCase() === (activeShipment.shipperName || '').toLowerCase())
    : undefined;
  const [cargoWeightKg, setCargoWeightKg] = useState<number>(() => blankForm().cargo);
  const [packingWeightKg, setPackingWeightKg] = useState<number>(() => blankForm().packing);
  const [dunnageWeightKg, setDunnageWeightKg] = useState<number>(0);
  const [signatoryName, setSignatoryName] = useState(() => blankForm().signatory);
  const [signatoryDesignation, setSignatoryDesignation] = useState(() => blankForm().designation);
  // H2: the SHIPPER's authorised signatory (blank by default); the company's own VGM officer is a different person.
  const [shipperSigName, setShipperSigName] = useState('');
  const [shipperSigDesignation, setShipperSigDesignation] = useState('');
  const [sigEdit, setSigEdit] = useState<{ vgm: VgmDeclaration; name: string; designation: string } | null>(null);

  const openCreateForm = () => {
    const f = blankForm();
    setSelectedShipmentId(f.shipmentId);
    setContainerNumber(f.container);
    setEquipmentType(f.equipment);
    setMethod('METHOD_1');
    setWeighbridgeReadingKg(f.reading);
    setWeighbridgeName(f.wbName);
    setWeighbridgeSlipNo(f.wbSlip);
    setCargoWeightKg(f.cargo);
    setPackingWeightKg(f.packing);
    setDunnageWeightKg(0);
    setSignatoryName(f.signatory);
    setSignatoryDesignation(f.designation);
    setShipperSigName('');
    setShipperSigDesignation('');
    setShowCreateModal(true);
  };

  const eqSpec = getEquipmentSpec(equipmentType);
  // Round 11 fix 1 (B2): the container's own record values win; otherwise the ISO table for its type.
  const activeContainerRecord = activeShipment?.containers?.find(c => c.containerNumber === containerNumber) || activeShipment?.containers?.[0];
  const limits = resolveContainerLimits({
    isoCode: eqSpec.isoCode,
    equipmentType,
    tareKg: (activeContainerRecord as any)?.tareWeight,
    maxGrossKg: (activeContainerRecord as any)?.maxGrossKg,
    maxPayloadKg: (activeContainerRecord as any)?.maxPayloadKg,
  });
  const tareWeightKg = limits.tareKg;
  const maxGrossKg = limits.maxGrossKg;

  // B5: Method 1 keeps the weighed reading as the VGM and warns when it differs from cargo + dunnage + tare.
  // Method 2 keeps the calculated sum.
  const vgmResult = resolveVgmTotal({
    method,
    weighbridgeReadingKg: Number(weighbridgeReadingKg) || 0,
    cargoKg: Number(cargoWeightKg) || 0,
    packingKg: method === 'METHOD_2' ? Number(packingWeightKg) || 0 : 0,
    dunnageKg: Number(dunnageWeightKg) || 0,
    tareKg: tareWeightKg,
  });
  const computedVgmKg = vgmResult.totalKg;
  const hasVarianceWarning = vgmResult.differs;
  const varianceNote = vgmDifferenceNote(vgmResult);

  const containerCheck = validateISO6346(containerNumber);
  const limitCheck = checkVgmAgainstLimits(computedVgmKg, tareWeightKg, maxGrossKg);
  const exceedsMaxGross = limitCheck.exceeds;
  const belowTare = limitCheck.belowTare;

  // R17 / P7: the cargo weight of a box is that box's own weight: the figure stored on the box, else the job's cargo split
  // evenly over its boxes. Never the whole job's cargo on one box.
  const boxCargoKg = (job: any, box: any): number => {
    const own = Number(box?.cargoWeight) || 0;
    if (own > 0) return own;
    const total = Number(job?.grossWeight) || 0;
    const n = Math.max(1, (job?.containers || []).length);
    return total > 0 ? Math.round(total / n) : 0;
  };
  const fillFromBox = (job: any, box: any) => {
    if (!box) return;
    setEquipmentType(getEquipmentSpec(box.equipmentType || "40'HC").type);
    setCargoWeightKg(boxCargoKg(job, box));
  };
  const handleShipmentChange = (sId: string) => {
    setSelectedShipmentId(sId);
    const shp = shipments.find(s => s.id === sId);
    if (shp) {
      const cntr = shp.containers?.[0];
      setContainerNumber(cntr?.containerNumber || '');
      if (cntr) fillFromBox(shp, cntr);
      else setCargoWeightKg(Number(shp.grossWeight) || 0);
      // The weighbridge reading is a measured figure: it is never pre-filled from cargo + tare (B5).
      // The signatory is the person who signs, typed or set in Settings; it is not taken from the shipper's contact.
    }
  };
  const handleContainerTyped = (raw: string) => {
    const no = raw.toUpperCase();
    setContainerNumber(no);
    const box = activeShipment?.containers?.find(c => (c.containerNumber || '').toUpperCase() === no);
    if (box) fillFromBox(activeShipment, box);
  };

  const handleSubmitVgm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedShipmentId) {
      showToast('error', 'Select the Shipment', 'Choose the job this VGM belongs to.');
      return;
    }
    if (!containerCheck.isValid) {
      showToast('error', 'Invalid Container Number', containerCheck.message);
      return;
    }
    if (exceedsMaxGross) {
      showToast('error', 'SOLAS Overload Blocked', `Declared VGM (${computedVgmKg.toLocaleString()} KG) exceeds ISO Max Gross Mass (${maxGrossKg.toLocaleString()} KG) for ${eqSpec.type}!`);
      return;
    }
    if (belowTare) {
      showToast('error', 'Invalid VGM Mass', `VGM (${computedVgmKg.toLocaleString()} KG) must exceed container tare weight (${tareWeightKg.toLocaleString()} KG).`);
      return;
    }

    const newVgm: VgmDeclaration = {
      // Fix 11 D3 / B6: a UUID id and a server number are given when it is saved (never the list length)
      id: '',
      shipmentId: selectedShipmentId,
      hblNumber: activeShipment?.hblNo,
      containerNumber: containerNumber.toUpperCase(),
      equipmentType,
      method,
      // B5: the declared cargo is kept as entered. Method 1 declares the weighed reading as the VGM (kept
      // in weighbridgeReadingKg); it is no longer back-solved into the cargo figure to hide a difference.
      cargoWeightKg: Number(cargoWeightKg) || 0,
      packingWeightKg: method === 'METHOD_2' ? Number(packingWeightKg) || 0 : 0,
      dunnageWeightKg: Number(dunnageWeightKg) || 0,
      tareWeightKg,
      vgmWeightKg: computedVgmKg,
      weighbridgeReadingKg: method === 'METHOD_1' ? computedVgmKg : undefined,
      maxGrossKg,
      varianceWarning: hasVarianceWarning ? varianceNote : undefined,
      weighbridgeName: method === 'METHOD_1' ? weighbridgeName : undefined,
      weighbridgeSlipNo: method === 'METHOD_1' ? weighbridgeSlipNo : undefined,
      weighbridgeDate: formatDateStandard(getSystemDate()),
      signatoryName,
      signatoryDesignation,
      shipperSignatoryName: shipperSigName.trim(),
      shipperSignatoryDesignation: shipperSigDesignation.trim(),
      signedAt: formatDateStandard(getSystemDate()),
      vgmCutoff: activeShipment?.vgmCutoff || formatDateStandard(getSystemDate()),
      // P7: a new VGM is a Draft until the person marks it verified
      status: 'Draft'
    };

    // Fix 11 D3: one open VGM per box on a job; a second one replaces the first only when the person says so
    const open = openVgmFor(selectedShipmentId, newVgm.containerNumber, vgmDeclarations as any[]);
    const replace = open
      ? await askYesNo({ title: 'This box already has a VGM', message: `${vgmNumberOf(open as any)} is already recorded for ${newVgm.containerNumber} on this job.\n\nReplace it with this new VGM? The old one is kept in the list, marked replaced, and no longer counts.`, confirmLabel: 'Replace it' })
      : false;
    if (open && !replace) return;
    const saved = await addVgmDeclaration(newVgm, { replaceExisting: replace });
    if (!saved) return;
    setShowCreateModal(false);
  };

  // P7: Draft -> Verified is a deliberate action, logged
  const handleMarkVerified = (vgm: VgmDeclaration) => {
    if (!(Number(vgm.vgmWeightKg) > 0)) {
      showToast('error', 'Cannot Verify', 'The VGM weight is empty. Open the declaration and enter the weights first.');
      return;
    }
    updateVgmDeclaration(vgm.id, { status: 'Verified', signedAt: formatDateStandard(getSystemDate()) });
    addAuditLog('Marked VGM Verified', 'VGM', vgm.id, `${currentUser.name} marked VGM ${vgmNumberOf(vgm)} (${vgm.containerNumber}) as verified.`);
    showToast('success', 'VGM Verified', `${vgm.containerNumber} is marked verified.`);
  };

  // R4 / P8: carrier acknowledged / accepted by terminal, marked by hand with an optional reference, logged in the audit log
  const [ackAsk, setAckAsk] = useState<{ vgm: VgmDeclaration; kind: 'carrier' | 'terminal' | 'submitted' | 'rejected' } | null>(null);
  // Fix 11 D3 / R13: every VGM status action needs vgm.edit; a button the user can't use is shown disabled with the reason
  const vgmEditProps = permissionButtonProps(currentUser, 'vgm.edit');
  const [ackRef, setAckRef] = useState('');
  // Fix 9 (A8): the date the line confirmed, typed with a date picker (no default)
  const [ackDate, setAckDate] = useState('');
  const confirmAck = () => {
    if (!ackAsk) return;
    const { vgm, kind } = ackAsk;
    const ref = ackRef.trim();
    const when = formatDateStandard(getSystemDate());
    if (kind === 'submitted') {
      // Fix 11 D3: the person sent it through the line's own portal; nothing is sent from here
      updateVgmDeclaration(vgm.id, { status: 'Submitted to Line', submittedToLineAt: when });
      addAuditLog('Marked VGM Submitted to Line', 'VGM', vgm.id, `${currentUser.name} marked VGM ${vgmNumberOf(vgm)} (${vgm.containerNumber}) as submitted to the line${ref ? `, ref ${ref}` : ''}.`, vgm.status, 'Submitted to Line');
      showToast('success', 'Submitted to line', `${vgm.containerNumber} is marked submitted to the line.`);
    } else if (kind === 'rejected') {
      if (!ref) {
        showToast('error', 'Reason needed', 'Type why the line or terminal rejected this VGM.');
        return;
      }
      updateVgmDeclaration(vgm.id, { status: 'Rejected', rejectedReason: ref });
      addAuditLog('Marked VGM Rejected', 'VGM', vgm.id, `${currentUser.name} marked VGM ${vgmNumberOf(vgm)} (${vgm.containerNumber}) as rejected: ${ref}`, vgm.status, 'Rejected');
      showToast('warning', 'VGM rejected', `${vgm.containerNumber}: file a corrected VGM (Replace).`);
    } else if (kind === 'carrier') {
      const patch = vgmCarrierAckPatch(ref, ackDate, currentUser.name, vgm);
      if (!patch) {
        showToast('error', 'Reference and date needed', 'Type the acknowledgement reference and the date the shipping line confirmed this VGM.');
        return;
      }
      updateVgmDeclaration(vgm.id, patch);
      addAuditLog('Marked VGM Carrier Acknowledged', 'VGM', vgm.id, `${currentUser.name} marked VGM ${vgmNumberOf(vgm)} (${vgm.containerNumber}) as acknowledged by the carrier, ref ${ref}, dated ${formatDateStandard(ackDate)}.`, vgm.status, 'Acknowledged');
      showToast('success', 'Carrier Acknowledged', `${vgm.containerNumber} is marked acknowledged by the carrier.`);
    } else {
      updateVgmDeclaration(vgm.id, { terminalAcceptedAt: when, terminalAcceptedRef: ref, terminalAcceptedBy: currentUser.name, status: vgm.status === 'Draft' ? 'Verified' : vgm.status });
      addAuditLog('Marked VGM Accepted by Terminal', 'VGM', vgm.id, `${currentUser.name} marked VGM ${vgmNumberOf(vgm)} (${vgm.containerNumber}) as accepted by the terminal${ref ? `, ref ${ref}` : ''}.`);
      showToast('success', 'Accepted by Terminal', `${vgm.containerNumber} is marked accepted by the terminal.`);
    }
    setAckAsk(null);
    setAckRef('');
    setAckDate('');
  };

  // Fix 9 (A8): there is no VERMAS connection, so nothing is "sent" and no acknowledgement is made up. The person sends the
  // VGM through the line's own portal and records the line's confirmation with "Mark carrier acknowledged".

  // Fix 9 (A8): "+ New VGM" from a job opens with that job (and box) chosen. viewParam = "<jobId>" or "<jobId>|<container>".
  React.useEffect(() => {
    const raw = String(viewParam || '');
    if (!raw || raw.startsWith('open:')) return;
    const [jobId, boxNo] = raw.split('|');
    const job = shipments.find(s => s.id === jobId);
    if (!job) return;
    openCreateForm();
    setSelectedShipmentId(job.id);
    const box = (job.containers || []).find(c => !boxNo || (c.containerNumber || '').toUpperCase() === boxNo.toUpperCase()) || job.containers?.[0];
    setContainerNumber(box?.containerNumber || '');
    if (box) fillFromBox(job, box);
    else setCargoWeightKg(Number(job.grossWeight) || 0);
    setViewParam(undefined as any);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewParam]);

  useOpenRecord(id => { // Fix 14 N1: one declaration, from the search window or the job history
    const v = vgmDeclarations.find(x => x.id === id); if (!v) return false;
    setShowCreateModal(false); setStatusFilter('ALL'); setSearchTerm(v.vgmNumber || v.containerNumber); return true;
  });

  const filteredVgm = vgmDeclarations.filter(v => {
    const term = searchTerm.toLowerCase();
    const matchSearch =
      v.containerNumber.toLowerCase().includes(term) ||
      (v.vgmNumber || '').toLowerCase().includes(term) ||
      v.shipmentId.toLowerCase().includes(term) ||
      (v.hblNumber || '').toLowerCase().includes(term) ||
      (v.lineAckRef || '').toLowerCase().includes(term);
    const matchStatus = statusFilter === 'ALL' || v.status === statusFilter;
    return matchSearch && matchStatus;
  });

  const verifiedCount = vgmDeclarations.filter(v => v.status === 'Verified' || v.status === 'Submitted to Line' || v.status === 'Acknowledged').length;
  const draftCount = vgmDeclarations.filter(v => v.status === 'Draft').length;

  return (
    <div className="space-y-4 text-xs">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
              <Scale className="w-6 h-6 text-[#E88B2A]" />
              SOLAS VGM (Verified Gross Mass) Control
            </h1>
            <span className="px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-400 font-mono text-[10px] font-bold border border-emerald-800">
              SOLAS CH. VI REG. 2
            </span>
          </div>
          <p className="text-xs text-[#A8A299] mt-0.5">
            Every export container needs a verified weight before it is loaded.
          </p>
        </div>

        <button
          onClick={openCreateForm}
          {...vgmEditProps}
          className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md shadow-[#E88B2A]/20 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Plus className="w-4 h-4 stroke-[3]" />
          File New VGM Declaration
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase block">Total VGM Filings</span>
            <span className="text-xl font-bold font-mono text-[#F4EFE6]">{vgmDeclarations.length} Containers</span>
          </div>
          <Scale className="w-5 h-5 text-[#E88B2A]" />
        </div>
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase block">Verified &amp; Cleared</span>
            <span className="text-xl font-bold font-mono text-emerald-400">{verifiedCount} Ready to Load</span>
          </div>
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
        </div>
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase block">Pending / Cut-off Risk</span>
            <span className="text-xl font-bold font-mono text-amber-400">{draftCount} Action Needed</span>
          </div>
          <AlertTriangle className="w-5 h-5 text-amber-400" />
        </div>
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase block">DG Shipping Rule</span>
            <span className="text-sm font-bold font-mono text-sky-400">Cargo + Tare ≤ ISO Max</span>
          </div>
          <ShieldCheck className="w-5 h-5 text-sky-400" />
        </div>
      </div>

      {/* Search & Filter */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative flex-1 w-full sm:max-w-md">
          <Search className="w-4 h-4 text-[#A8A299] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="Search container no, shipment ID, HBL, VERMAS ack..."
            className="w-full bg-[#16263F] border border-[#26395A] rounded-lg pl-9 pr-3 py-1.5 text-xs text-[#F4EFE6]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
          className="bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-1.5 text-xs text-[#F4EFE6] font-semibold"
        >
          <option value="ALL">All VGM Statuses</option>
          <option value="Draft">Draft (Loading Blocked)</option>
          <option value="Verified">Verified</option>
          <option value="Submitted to Line">Submitted to Line</option>
          <option value="Acknowledged">Acknowledged (VERMAS OK)</option>
          <option value="Rejected">Rejected</option>
        </select>
      </div>

      {/* Declarations Table */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[920px]">
            <thead className="bg-[#16263F] text-[#A8A299] border-b border-[#26395A] font-semibold uppercase text-[10px] tracking-wider">
              <tr>
                <th className="p-3">Container &amp; Size</th>
                <th className="p-3">Shipment / HBL</th>
                <th className="p-3">SOLAS Method</th>
                <th className="p-3 text-right">Cargo Gross</th>
                <th className="p-3 text-right">ISO Tare</th>
                <th className="p-3 text-right">Total VGM (KG)</th>
                <th className="p-3">Status / Line Ack</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1C2D4A] font-mono">
              <EmptyRow show={filteredVgm.length === 0} colSpan={8} total={vgmDeclarations.length} none="No VGM yet. File one for each export box before the port cut-off." />
              <Shown list={filteredVgm} colSpan={8}>{v => {
                const cargoTotal = v.cargoWeightKg + (v.packingWeightKg || 0); // cargo gross (dunnage is shown on the certificate)
                // B4: same ISO limits table as the certificate (the container's own record first); a stored figure from
                // an older record is never trusted over the table for the type.
                const rowCntr: any = shipments.find(sh => sh.id === v.shipmentId)?.containers?.find(c => c.containerNumber === v.containerNumber);
                const rowLimits = resolveContainerLimits({
                  isoCode: getEquipmentSpec(v.equipmentType).isoCode,
                  equipmentType: v.equipmentType,
                  tareKg: v.tareWeightKg ?? rowCntr?.tareWeight,
                  maxGrossKg: rowCntr?.maxGrossKg,
                  maxPayloadKg: rowCntr?.maxPayloadKg,
                });
                const rowTotal = resolveVgmTotal({
                  method: v.method,
                  weighbridgeReadingKg: v.weighbridgeReadingKg,
                  cargoKg: v.cargoWeightKg,
                  packingKg: v.packingWeightKg,
                  dunnageKg: v.dunnageWeightKg,
                  tareKg: v.tareWeightKg,
                });
                return (
                  <tr key={v.id} className="hover:bg-[#16263F]/50 transition-colors">
                    <td className="p-3">
                      <span className="font-bold text-[#E88B2A] block">{v.containerNumber}</span>
                      <span className="text-[10px] text-[#A8A299] font-sans">
                        {v.equipmentType} (Max {rowLimits.maxGrossKg.toLocaleString()} KG)
                      </span>
                      <span className="block text-[10px] text-sky-300 font-mono" data-vgm-number>{vgmNumberOf(v)}</span>
                    </td>
                    <td className="p-3 font-sans">
                      <span className="font-bold text-[#F4EFE6] block">{v.shipmentId}</span>
                      <span className="text-[10px] text-[#A8A299] font-mono">{v.hblNumber || '—'}</span>
                    </td>
                    <td className="p-3 font-sans">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                        v.method === 'METHOD_1'
                          ? 'bg-sky-950 text-sky-300 border-sky-800'
                          : 'bg-purple-950 text-purple-300 border-purple-800'
                      }`}>
                        {v.method === 'METHOD_1' ? 'Method 1 (Weighbridge)' : 'Method 2 (Calculated)'}
                      </span>
                      {v.weighbridgeSlipNo && (
                        <span className="block text-[10px] text-[#A8A299] font-mono mt-0.5">{v.weighbridgeSlipNo}</span>
                      )}
                    </td>
                    <td className="p-3 text-right text-[#F4EFE6]">
                      {cargoTotal.toLocaleString()} KG
                    </td>
                    <td className="p-3 text-right text-[#A8A299]">
                      {v.tareWeightKg.toLocaleString()} KG
                    </td>
                    <td className="p-3 text-right font-bold text-emerald-400 text-sm">
                      {rowTotal.totalKg.toLocaleString()} KG
                      {rowTotal.differs && (
                        <span className="block text-[10px] font-semibold text-amber-300 font-sans" title={vgmDifferenceNote(rowTotal)}>
                          Differs from cargo + tare
                        </span>
                      )}
                    </td>
                    <td className="p-3 font-sans">
                      <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                        isVgmAcknowledged(v)
                          ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                          : v.status === 'Submitted to Line' || v.status === 'Verified'
                          ? 'bg-blue-950 text-blue-300 border-blue-800'
                          : 'bg-amber-950 text-amber-300 border-amber-800'
                      }`}>
                        {v.status}
                      </span>
                      {v.lineAckRef && (
                        <span className="block text-[10px] text-[#A8A299] font-mono mt-0.5">{v.lineAckRef}</span>
                      )}
                      {v.terminalAcceptedAt && (
                        <span className="block text-[10px] text-emerald-400 font-sans mt-0.5">
                          Accepted by terminal {v.terminalAcceptedAt}{v.terminalAcceptedRef ? ` · ${v.terminalAcceptedRef}` : ''}
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-right font-sans">
                      <div className="flex items-center justify-end gap-1.5">
                        {v.status === 'Draft' && (
                          <button
                            onClick={() => handleMarkVerified(v)}
                            {...vgmEditProps}
                            className="flex items-center gap-1 px-2.5 py-1 rounded bg-blue-950 hover:bg-blue-900 text-blue-200 border border-blue-800 font-semibold text-[11px] disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <CheckCircle2 className="w-3 h-3" /> Mark verified
                          </button>
                        )}
                        {v.status !== 'Draft' && v.status !== 'Rejected' && !v.terminalAcceptedAt && (
                          <button
                            onClick={() => { setAckRef(''); setAckAsk({ vgm: v, kind: 'terminal' }); }}
                            {...vgmEditProps}
                            className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#16263F] hover:bg-[#1D3251] text-sky-300 border border-[#26395A] font-semibold text-[11px] disabled:opacity-40 disabled:cursor-not-allowed"
                            title={vgmEditProps.title || 'The terminal accepted this VGM (logged in the audit log)'}
                          >
                            Mark accepted by terminal
                          </button>
                        )}
                        {v.status !== 'Draft' && v.status !== 'Acknowledged' && v.status !== 'Rejected' && (
                          <button
                            onClick={() => { setAckRef(''); setAckDate(''); setAckAsk({ vgm: v, kind: 'carrier' }); }}
                            {...vgmEditProps}
                            className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#16263F] hover:bg-[#1D3251] text-emerald-300 border border-[#26395A] font-semibold text-[11px] disabled:opacity-40 disabled:cursor-not-allowed"
                            title={vgmEditProps.title || 'The carrier acknowledged this VGM (logged in the audit log)'}
                          >
                            Mark carrier acknowledged
                          </button>
                        )}
                        {v.status === 'Verified' && (
                          <button
                            onClick={() => { setAckRef(''); setAckAsk({ vgm: v, kind: 'submitted' }); }}
                            {...vgmEditProps}
                            data-vgm-submitted-btn
                            className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#16263F] hover:bg-[#1D3251] text-amber-200 border border-[#26395A] font-semibold text-[11px] disabled:opacity-40 disabled:cursor-not-allowed"
                            title={vgmEditProps.title || 'You sent this VGM through the line\'s own portal (logged in the audit log)'}
                          >
                            Mark submitted to line
                          </button>
                        )}
                        {v.status !== 'Draft' && v.status !== 'Rejected' && !v.replacedById && (
                          <button
                            onClick={() => { setAckRef(''); setAckAsk({ vgm: v, kind: 'rejected' }); }}
                            {...vgmEditProps}
                            data-vgm-rejected-btn
                            className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#16263F] hover:bg-[#1D3251] text-rose-300 border border-[#26395A] font-semibold text-[11px] disabled:opacity-40 disabled:cursor-not-allowed"
                            title={vgmEditProps.title || 'The line or terminal rejected this VGM (logged in the audit log)'}
                          >
                            Mark rejected
                          </button>
                        )}
                        <button
                          onClick={() => setSigEdit({ vgm: v, name: v.shipperSignatoryName || '', designation: v.shipperSignatoryDesignation || '' })}
                          className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] font-semibold text-[11px]"
                          title="The shipper's authorised signatory printed in boxes 6 and 9"
                          data-vgm-signatory-btn
                        >
                          Signatory
                        </button>
                        <button
                          onClick={() => {
                            const shp = shipments.find(s => s.id === v.shipmentId);
                            const sp = shp ? parties.find(p => p.id === shp.shipperId || p.name.toLowerCase() === (shp.shipperName || '').toLowerCase()) : undefined;
                            const norm = (x?: string) => (x || '').trim().toUpperCase();
                            const sailing = shp ? sailings.find(sl => norm(sl.vesselName) === norm(shp.vesselName) && norm(sl.voyageNo) === norm(shp.voyageNumber)) : undefined;
                            setActivePrintDoc({
                              type: 'VGM',
                              data: {
                                ...v,
                                // H3: the certificate shows the same number as the list
                                vgmNumber: vgmNumberOf(v),
                                // Round 11 fix 1 (B12): vessel IMO from the sailing, booking ref and DG approval from the booking;
                                // blank when the record has none
                                imoNumber: sailing?.imoNumber || '',
                                bookingRef: shp?.bookingNo || '',
                                dgApprovalNo: shp?.dgApprovalNo || shp?.carrierApprovalRef || '',
                                dgApprovalValidTill: shp?.dgApprovalValidTill || '',
                                shipperName: shp?.shipperName || sp?.name || '',
                                shipperAddress: shp?.shipperAddress || sp?.address || '',
                                shipperIec: (sp as any)?.iec || (shp as any)?.shipperIec || '',
                                shipperGstin: (sp as any)?.gstin || (shp as any)?.shipperGstin || '',
                                shipperAuthorizedPerson: '',
                                vesselName: shp?.vesselName || '',
                                voyageNumber: shp?.voyageNumber || '',
                                polCode: shp?.polCode || '',
                                isoCode: getEquipmentSpec(v.equipmentType).isoCode,
                                // The container's own record (tare / max gross / max payload when it has them) beats the ISO table
                                containers: (shp?.containers || []).filter(c => c.containerNumber === v.containerNumber),
                                sealNumber: shp?.containers?.find(c => c.containerNumber === v.containerNumber)?.sealNumber || '',
                              }
                            });
                          }}
                          className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-[11px]"
                        >
                          <Printer className="w-3 h-3" /> VGM Cert
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              }}</Shown>
            </tbody>
          </table>
        </div>
      </div>

      {/* H2: edit the shipper's authorised signatory of an existing VGM */}
      <Modal
        isOpen={Boolean(sigEdit)}
        onClose={() => setSigEdit(null)}
        title="Shipper's authorised signatory"
        subtitle={sigEdit ? `${sigEdit.vgm.containerNumber} · ${vgmNumberOf(sigEdit.vgm)}` : ''}
        maxWidth="md"
      >
        {sigEdit && (
          <div className="space-y-3 text-xs">
            <p className="text-[#A8A299]">The person at the shipper who signs this VGM. It prints in boxes 6 and 9. The company's own VGM officer is printed separately as the person submitting on behalf of the shipper.</p>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Name</label>
              <input type="text" value={sigEdit.name} onChange={e => setSigEdit(prev => prev ? { ...prev, name: e.target.value } : prev)} className="w-full bg-[#16263F] border border-[#26395A] rounded p-2 text-[#F4EFE6]" />
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Designation</label>
              <input type="text" value={sigEdit.designation} onChange={e => setSigEdit(prev => prev ? { ...prev, designation: e.target.value } : prev)} className="w-full bg-[#16263F] border border-[#26395A] rounded p-2 text-[#F4EFE6]" />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#1C2D4A]">
              <button type="button" onClick={() => setSigEdit(null)} className="px-3 py-1.5 rounded bg-[#16263F] text-[#A8A299]">Cancel</button>
              <button
                type="button"
                onClick={() => {
                  updateVgmDeclaration(sigEdit.vgm.id, { shipperSignatoryName: sigEdit.name.trim(), shipperSignatoryDesignation: sigEdit.designation.trim() });
                  showToast('success', 'Signatory Saved', `The shipper's signatory is saved on ${vgmNumberOf(sigEdit.vgm)}.`);
                  setSigEdit(null);
                }}
                className="px-4 py-1.5 rounded bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold"
              >
                Save
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* R4 / P8: mark acknowledged / accepted by hand */}
      <Modal
        isOpen={Boolean(ackAsk)}
        onClose={() => setAckAsk(null)}
        title={ackAsk?.kind === 'terminal' ? 'Mark VGM accepted by terminal' : ackAsk?.kind === 'submitted' ? 'Mark VGM submitted to line' : ackAsk?.kind === 'rejected' ? 'Mark VGM rejected' : 'Mark VGM carrier acknowledged'}
        subtitle={ackAsk ? `${ackAsk.vgm.containerNumber} · ${vgmNumberOf(ackAsk.vgm)}` : ''}
        maxWidth="md"
      >
        <div className="space-y-3 text-xs">
          <p className="text-[#A8A299]">
            {ackAsk?.kind === 'submitted'
              ? 'Use this after you sent the VGM through the line\'s own portal (nothing is sent from here). It is saved in the audit log with your name.'
              : ackAsk?.kind === 'rejected'
              ? 'Use this when the line or terminal rejected the VGM. Then file a corrected VGM with Replace. Saved in the audit log with your name.'
              : ackAsk?.kind === 'terminal'
              ? 'Use this when the terminal has confirmed the VGM. It is saved in the audit log with your name.'
              : 'Use this when the shipping line has confirmed the VGM (VERMAS). It is saved in the audit log with your name.'}
          </p>
          <div>
            <label className="block text-[#A8A299] font-semibold mb-1">{ackAsk?.kind === 'carrier' ? 'Acknowledgement reference from the line *' : ackAsk?.kind === 'rejected' ? 'Reason for the rejection *' : 'Reference (optional)'}</label>
            <input
              type="text"
              value={ackRef}
              onChange={e => setAckRef(e.target.value)}
              placeholder="Acknowledgement / terminal reference"
              className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
            />
          </div>
          {ackAsk?.kind === 'carrier' && (
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Date the line confirmed *</label>
              <input
                type="date"
                value={ackDate}
                data-vgm-ack-date
                onChange={e => setAckDate(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
              />
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAckAsk(null)} className="px-3 py-1.5 rounded-lg bg-[#16263F] border border-[#26395A] text-[#F4EFE6] font-semibold">Cancel</button>
            <button type="button" onClick={confirmAck} disabled={(ackAsk?.kind === 'carrier' && (!ackRef.trim() || !ackDate)) || (ackAsk?.kind === 'rejected' && !ackRef.trim())} title={ackAsk?.kind === 'carrier' && (!ackRef.trim() || !ackDate) ? 'Type the reference and the date first' : ackAsk?.kind === 'rejected' && !ackRef.trim() ? 'Type the reason first' : undefined} className="px-3.5 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold disabled:opacity-40 disabled:cursor-not-allowed">Confirm</button>
          </div>
        </div>
      </Modal>

      {/* Create VGM Modal */}
      <Modal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        title="Submit SOLAS Verified Gross Mass (VGM)"
        subtitle="Method 1: weighbridge. Method 2: cargo plus tare."
        maxWidth="4xl"
      >
        <form onSubmit={handleSubmitVgm} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Shipment</label>
              <select
                value={selectedShipmentId}
                onChange={e => handleShipmentChange(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
              >
                <option value="">— Select the job / shipment —</option>
                {/* Round 11c fix 2 (Part 1.7): VGM is an export obligation; only export jobs are listed. */}
                {shipments.filter(s => !(s as any).deleted_at && s.jobType !== 'Import').map(s => (
                  <option key={s.id} value={s.id}>{s.id} — {s.shipperName}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Container No (ISO 6346)</label>
              <input
                type="text"
                value={containerNumber}
                onChange={e => handleContainerTyped(e.target.value)}
                list="vgm-job-boxes"
                className={`w-full bg-[#16263F] border rounded-lg p-2 font-mono font-bold text-[#F4EFE6] ${containerCheck.isValid ? 'border-emerald-700' : 'border-rose-500'}`}
              />
              <datalist id="vgm-job-boxes">
                {(activeShipment?.containers || []).map(c => <option key={c.containerNumber} value={c.containerNumber}>{c.equipmentType}</option>)}
              </datalist>
              {containerNumber.trim() && (
                <p className={`text-[10px] mt-1 font-semibold ${containerCheck.isValid ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {containerCheck.message}
                </p>
              )}
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Equipment Type (ISO Tare)</label>
              <select
                value={equipmentType}
                onChange={e => setEquipmentType(e.target.value as EquipmentType)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
              >
                {EQUIPMENT_MASTER.map(eq => {
                  // the list shows the same ISO table values the calculation uses (one source)
                  const lim = resolveContainerLimits({ isoCode: eq.isoCode, equipmentType: eq.type });
                  return (
                    <option key={eq.isoCode} value={eq.type}>
                      {eq.type} (Tare: {lim.tareKg.toLocaleString('en-IN')} kg, Max: {lim.maxGrossKg.toLocaleString('en-IN')} kg)
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {/* Method Toggle */}
          <div className="grid grid-cols-2 gap-3 p-1 bg-[#16263F] rounded-xl border border-[#26395A]">
            <button
              type="button"
              onClick={() => setMethod('METHOD_1')}
              className={`py-2 px-3 rounded-lg font-bold transition-colors ${method === 'METHOD_1' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'}`}
            >
              Method 1 — Calibrated Weighbridge
            </button>
            <button
              type="button"
              onClick={() => setMethod('METHOD_2')}
              className={`py-2 px-3 rounded-lg font-bold transition-colors ${method === 'METHOD_2' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'}`}
            >
              Method 2 — Cargo Gross + Dunnage + Tare
            </button>
          </div>

          {method === 'METHOD_1' ? (
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 p-3 bg-[#16263F] rounded-lg border border-[#26395A]">
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Weighbridge Reading (Total VGM KG)</label>
                <input
                  type="number"
                  value={weighbridgeReadingKg}
                  onChange={e => setWeighbridgeReadingKg(Number(e.target.value))}
                  className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 font-mono font-bold text-[#E88B2A]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Weighbridge Station</label>
                <input
                  type="text"
                  value={weighbridgeName}
                  onChange={e => setWeighbridgeName(e.target.value)}
                  className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Weighbridge Slip / Cert No</label>
                <input
                  type="text"
                  value={weighbridgeSlipNo}
                  onChange={e => setWeighbridgeSlipNo(e.target.value)}
                  className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 font-mono text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Declared cargo gross (KG)</label>
                <input
                  type="number"
                  value={cargoWeightKg}
                  onChange={e => setCargoWeightKg(Number(e.target.value))}
                  className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 font-mono text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Dunnage / Lashing in reading (KG)</label>
                <input
                  type="number"
                  value={dunnageWeightKg}
                  onChange={e => setDunnageWeightKg(Number(e.target.value))}
                  className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 font-mono text-[#F4EFE6]"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 bg-[#16263F] rounded-lg border border-[#26395A]">
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Cargo Gross Weight (KG)</label>
                <input
                  type="number"
                  value={cargoWeightKg}
                  onChange={e => setCargoWeightKg(Number(e.target.value))}
                  className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 font-mono font-bold text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Extra Packing / Pallets (KG, added to cargo gross)</label>
                <input
                  type="number"
                  value={packingWeightKg}
                  onChange={e => setPackingWeightKg(Number(e.target.value))}
                  className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 font-mono text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Lashing / Dunnage (KG)</label>
                <input
                  type="number"
                  value={dunnageWeightKg}
                  onChange={e => setDunnageWeightKg(Number(e.target.value))}
                  className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 font-mono text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">ISO Tare ({eqSpec.isoCode})</label>
                <input
                  type="text"
                  readOnly
                  value={`${tareWeightKg.toLocaleString()} KG`}
                  className="w-full bg-[#081220] border border-[#26395A] rounded p-2 font-mono text-sky-400 font-bold"
                />
              </div>
            </div>
          )}

          {/* H2: the shipper's authorised signatory (not the company's own VGM officer) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-[#16263F] rounded-lg border border-[#26395A]" data-shipper-signatory-fields>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Shipper's authorised signatory (name)</label>
              <input
                type="text"
                value={shipperSigName}
                onChange={e => setShipperSigName(e.target.value)}
                placeholder="Person at the shipper who signs the VGM"
                className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6]"
              />
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Designation</label>
              <input
                type="text"
                value={shipperSigDesignation}
                onChange={e => setShipperSigDesignation(e.target.value)}
                className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6]"
              />
            </div>
            {!shipperSigName.trim() && (
              <p className="sm:col-span-2 text-[11px] text-amber-300" data-shipper-signatory-hint>Leave blank if the shipper will sign by hand: the certificate then prints a blank signatory box.</p>
            )}
          </div>

          {/* Live Calculation Banner */}
          <div className={`p-3.5 rounded-xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 ${
            computedVgmKg <= 0
              ? 'bg-[#16263F] border-[#26395A] text-[#A8A299]'
              : exceedsMaxGross || belowTare
              ? 'bg-rose-950/60 border-rose-700 text-rose-200'
              : hasVarianceWarning
              ? 'bg-amber-950/60 border-amber-700 text-amber-200'
              : 'bg-emerald-950/40 border-emerald-800 text-emerald-200'
          }`}>
            <div>
              <span className="text-[10px] font-bold uppercase block">Computed Verified Gross Mass</span>
              <span className="font-mono text-lg font-black">
                {computedVgmKg.toLocaleString()} KG <span className="text-xs font-normal opacity-80">/ Max {maxGrossKg.toLocaleString()} KG</span>
              </span>
              {exceedsMaxGross && (
                <p className="text-[11px] font-bold text-rose-300 mt-0.5 flex items-center gap-1">
                  <XCircle className="w-3.5 h-3.5" /> REJECTED: Exceeds container ISO max gross mass ({maxGrossKg.toLocaleString()} KG)!
                </p>
              )}
              {hasVarianceWarning && !exceedsMaxGross && (
                <p className="text-[11px] font-semibold text-amber-300 mt-0.5 flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" /> WARNING: {varianceNote}
                </p>
              )}
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={exceedsMaxGross || belowTare || !containerCheck.isValid}
                className="px-4 py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold disabled:opacity-40 cursor-pointer"
              >
                Verify &amp; Save VGM
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
};
