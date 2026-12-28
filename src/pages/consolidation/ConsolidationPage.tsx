import { EmptyRow } from '../../components/common/EmptyList';
import { askYesNo } from '../../lib/questionDialog';
import React, { useState, useEffect } from 'react';
import { lclManifestVoyage } from '../../lib/sailingHub';
import { demoSample } from '../../lib/tenantWorkspace';
import { useApp } from '../../context/AppContext';
import { Modal } from '../../components/common/Modal';
import { Boxes, Plus, Trash2, Printer, Check, AlertCircle, ArrowRight, X } from 'lucide-react';
import { formatUSD, formatINR } from '../../utils/formatters';
import { getContainerCapacitySpec } from '../../lib/iso6346';
import { validateISO6346 } from '../../utils/validators';
import { PortSelect } from '../../components/common/PortSelect';
import { portLabel } from '../../lib/portList';
import { lclShareChanges, lclShareUsd, type LclShareChange } from '../../lib/lclShares';
import { BLANK_LCL_BOX, changeLclBox, type LclBoxItem, type LclConsolidationBox } from '../../lib/lclBoxes';
import { newRecordId } from '../../lib/recordIds';

export const ConsolidationPage: React.FC = () => {
  const { hbls, shipments, parties, mbls, sailings, addAuditLog, setActivePrintDoc, showToast, consolidationBoxes, setConsolidationBoxes, updateHBL } = useApp();

  // Fix 10 A3: LCL consolidation boxes live in AppContext now (synced to a second browser). The active-tab id stays
  // local UI state. A company that somehow has no box yet gets a single blank one so the screen always has a box.
  const boxes = consolidationBoxes.length > 0 ? consolidationBoxes : [BLANK_LCL_BOX];
  const setBoxes = setConsolidationBoxes;
  const [activeBoxId, setActiveBoxId] = useState<string>(() => boxes[0]?.id || 'lcl-box-1');

  const activeBox = boxes.find(b => b.id === activeBoxId) || boxes[0];
  const containerNumber = activeBox.containerNumber;
  const equipmentType = activeBox.equipmentType;
  const items = activeBox.items;

  const updateActiveBox = (updater: (box: LclConsolidationBox) => LclConsolidationBox) => {
    setBoxes(prev => changeLclBox(prev, activeBox, updater));
  };
  const setContainerNumber = (val: string) => updateActiveBox(b => ({ ...b, containerNumber: val }));
  const setEquipmentType = (val: "20'GP" | "40'HC") => updateActiveBox(b => ({ ...b, equipmentType: val }));

  const eqSpec = getContainerCapacitySpec(equipmentType);
  const spec20 = getContainerCapacitySpec("20'GP");
  const spec40 = getContainerCapacitySpec("40'HC");
  const maxWeightKg = eqSpec.maxPayloadKg;
  const maxCbm = eqSpec.maxCbm;

  // Modal for adding consignment
  const [showAddModal, setShowAddModal] = useState(false);
  const [newHblNumber, setNewHblNumber] = useState('');
  const [newShipper, setNewShipper] = useState('');
  const [newConsigneeName, setNewConsigneeName] = useState('');
  const [newConsigneeAddress, setNewConsigneeAddress] = useState('');
  const [newPkgs, setNewPkgs] = useState('');
  const [newCbm, setNewCbm] = useState<string>('');
  const [newWeight, setNewWeight] = useState<string>('');
  const [newDest, setNewDest] = useState(activeBox.portOfDischarge || '');

  // Allocation Method
  const [allocationMethod, setAllocationMethod] = useState<'weight' | 'volume' | 'equal'>('volume');
  // Shared ocean freight for the active box: persisted inside maps_nvocc_lcl_boxes_v1 so reloads never reset to $0.00 (L1)
  const sharedFreightInput = activeBox.sharedFreightUSD !== undefined
    ? (activeBox.sharedFreightUSD > 0 ? String(activeBox.sharedFreightUSD) : '')
    : demoSample('3200', '');
  const setSharedFreightInput = (val: string) => {
    const n = Number(val);
    updateActiveBox(b => ({ ...b, sharedFreightUSD: Number.isFinite(n) && n >= 0 ? n : 0 }));
  };
  const totalSharedOceanFreightUSD = Number(sharedFreightInput) || 0;

  // Pending consignment waiting for the user to confirm that other shippers' freight shares will change
  const [pendingAdd, setPendingAdd] = useState<{ item: LclBoxItem; changes: LclShareChange[] } | null>(null);

  // Calculate totals
  const totalWeight = items.reduce((sum, item) => sum + item.weight, 0);
  const totalCbm = items.reduce((sum, item) => sum + item.cbm, 0);

  const rawWeightPct = Math.round((totalWeight / maxWeightKg) * 100);
  const rawCbmPct = Math.round((totalCbm / maxCbm) * 100);
  const weightPct = Math.min(100, rawWeightPct);
  const cbmPct = Math.min(100, rawCbmPct);

  const isOverWeight = totalWeight > maxWeightKg;
  const isOverCbm = totalCbm > maxCbm;
  const hasPortMismatch = items.some(
    it => !it.dest.toLowerCase().includes(activeBox.portOfDischarge.toLowerCase().slice(0, 5)) &&
          !activeBox.portOfDischarge.toLowerCase().includes(it.dest.toLowerCase().slice(0, 5))
  );

  const handlePrintManifest = (issueFinal = false) => {
    if (!containerNumber.trim()) {
      showToast('error', 'Container Number Required', 'Enter the container (box) number first.');
      return;
    }
    if (!validateISO6346(containerNumber).isValid) {
      showToast('error', 'Invalid Container ISO 6346', `Container ${containerNumber} fails ISO 6346 check digit.`);
      return;
    }
    if (isOverWeight || isOverCbm) {
      showToast(
        'error',
        'Over-Capacity Manifest Blocked',
        `Box ${containerNumber} exceeds ISO capacity (${totalWeight}/${maxWeightKg} KG, ${totalCbm.toFixed(1)}/${maxCbm} CBM). Reallocate cargo before issuing manifest.`
      );
      return;
    }
    if (hasPortMismatch) {
      showToast(
        'error',
        'Destination Port Mismatch',
        `One or more HBLs have a destination different from box POD (${activeBox.portOfDischarge}).`
      );
      return;
    }
    if (issueFinal && (!activeBox.sealNumber?.trim() || /^(SEAL|TBA|PENDING)$/i.test(activeBox.sealNumber.trim()))) {
      showToast('error', 'Valid Seal Required Before Issue', 'Enter an actual carrier/customs seal number before issuing the final LCL Manifest.');
      return;
    }

    const effectiveStatus = issueFinal ? 'ISSUED' : (activeBox.status || 'DRAFT');
    if (issueFinal && activeBox.status !== 'ISSUED') {
      const issuedAt = new Date().toISOString();
      updateActiveBox(b => ({ ...b, status: 'ISSUED', issuedAt }));
      // Fix 11 D15: the box number, seal and (when it is an MBL record) the MBL go onto each Draft HBL in the box; an
      // issued HBL is never changed by itself: it is listed for an amendment
      const mblRecord = mbls.find(m => m.mblNumber === activeBox.mblNumber && m.status !== 'Cancelled');
      const needAmend: string[] = [];
      for (const it of items) {
        const h = hbls.find(x => x.hblNumber.toUpperCase() === it.hbl.toUpperCase() && !(x as any).deletedAt);
        if (!h) continue;
        if (h.status !== 'Draft') { needAmend.push(h.hblNumber); continue; }
        updateHBL(h.id, {
          containers: [{
            containerNumber: containerNumber.trim().toUpperCase(),
            containerType: equipmentType,
            sealNumber: activeBox.sealNumber.trim(),
            packageCount: (h.containers?.[0] as any)?.packageCount || '',
            packageDescription: (h.containers?.[0] as any)?.packageDescription || '',
            grossWeightKg: Number(h.grossWeightKg) || it.weight,
            netWeightKg: Number((h.containers?.[0] as any)?.netWeightKg) || 0,
            volumeCbm: Number(h.measurementCbm) || it.cbm,
          }] as any,
          containerAndSeals: `${containerNumber.trim().toUpperCase()} / SEAL ${activeBox.sealNumber.trim()}`,
          ...(mblRecord ? { mblNumber: mblRecord.mblNumber } : {}),
        });
      }
      if (needAmend.length > 0) showToast('warning', 'HBL amendment needed', `${needAmend.join(', ')} ${needAmend.length === 1 ? 'is' : 'are'} already issued; amend ${needAmend.length === 1 ? 'it' : 'them'} on the HBL page to show box ${containerNumber.trim().toUpperCase()}.`);
      addAuditLog('Issued LCL Manifest', 'LCL Consolidation', activeBox.mblNumber, `Issued consolidated manifest for box ${containerNumber} (${items.length} HBLs)`);
      showToast('success', 'LCL Manifest Issued', `MBL ${activeBox.mblNumber} issued with ${items.length} LCL HBLs in container ${containerNumber}`);
    } else {
      showToast('info', 'LCL Manifest Preview', `Opened ${effectiveStatus} consolidated manifest for ${containerNumber}.`);
    }

    // Hydrate full consignee name & address from Party Master / HBLs for LCL2
    const hydratedItems = items.map(it => {
      const matchedHbl = hbls.find(h => h.hblNumber === it.hbl);
      const matchedParty = parties.find(p =>
        (it.consigneeName && p.name.toLowerCase() === it.consigneeName.toLowerCase()) ||
        (matchedHbl?.consigneeText && matchedHbl.consigneeText.toLowerCase().includes(p.name.toLowerCase()))
      );
      const cName = it.consigneeName || matchedParty?.name || matchedHbl?.consigneeText?.split('\n')[0] || it.dest;
      const cAddr = it.consigneeAddress || matchedParty?.address || matchedHbl?.consigneeText?.split('\n').slice(1).join(', ') || '';
      return { ...it, consigneeName: cName, consigneeAddress: cAddr };
    });

    setActivePrintDoc({
      type: 'MANIFEST',
      data: {
        status: effectiveStatus,
        isDraft: effectiveStatus !== 'ISSUED',
        containerNumber,
        // Fix 9 D24: vessel and voyage from the sailing record of the MBL (voyage blank when no sailing matches)
        vessel: lclManifestVoyage(mbls.find(m => m.mblNumber === activeBox.mblNumber)?.vesselVoyage, sailings).vessel || demoSample('MSC JADE 437W', ''),
        voyage: lclManifestVoyage(mbls.find(m => m.mblNumber === activeBox.mblNumber)?.vesselVoyage, sailings).voyage || demoSample('437W', ''),
        portOfLoading: activeBox.portOfLoading,
        portOfDischarge: activeBox.portOfDischarge,
        seal: activeBox.sealNumber,
        utilization: `${rawCbmPct}% (Volume) / ${rawWeightPct}% (Weight)`,
        totalWeight: `${totalWeight.toLocaleString()} KG`,
        totalCbm: `${totalCbm.toFixed(1)} CBM`,
        mblNumber: activeBox.mblNumber,
        hbls: hydratedItems
      }
    });
  };

  const handleRemoveItem = async (id: string) => {
    // Fix 9 D24: removing a consignment asks first
    const item = activeBox?.items.find(i => i.id === id);
    if (!(await askYesNo({ title: 'Remove this consignment?', message: `${item?.hbl || 'This consignment'} will be taken out of container ${activeBox?.containerNumber || '—'}.`, confirmLabel: 'Remove', tone: 'danger' }))) return;
    updateActiveBox(b => ({ ...b, items: b.items.filter(i => i.id !== id) }));
    showToast('info', 'Consignment Removed', 'Container utilization recalculated.');
  };

  const handleCreateNewBox = () => {
    const newBox: LclConsolidationBox = {
      id: newRecordId('lcl-box'),
      containerNumber: '',
      equipmentType: "40'HC",
      portOfLoading: demoSample('Mundra (INMUN)', ''),
      portOfDischarge: demoSample('Jebel Ali (AEJEA)', ''),
      sealNumber: '',
      // Fix 11 D15 / R6: no made-up MBL number; it is picked from the MBL records
      mblNumber: '',
      items: []
    };
    setBoxes(prev => [...prev, newBox]);
    setActiveBoxId(newBox.id);
    showToast('success', 'New LCL Box Added', 'Enter ISO container number, destination port, and stuff LCL consignments.');
  };

  /** Fix 14 T1: weight and volume are read-only (they belong to the HBL), so a typed HBL number fills them exactly like the list does. */
  const fillFromHbl = (h?: (typeof hbls)[number]) => {
    if (!h) return;
    setNewHblNumber(h.hblNumber); setNewShipper(h.shipperName);
    const matchedParty = parties.find(p => h.consigneeText?.toLowerCase().includes(p.name.toLowerCase()));
    setNewConsigneeName(matchedParty?.name || h.consigneeText?.split('\n')[0] || '');
    setNewConsigneeAddress(matchedParty?.address || h.consigneeText?.split('\n').slice(1).join(', ') || '');
    setNewPkgs(h.packageCountAndType || h.cargoDescription);
    setNewCbm(h.measurementCbm ? String(h.measurementCbm) : ''); setNewWeight(h.grossWeightKg ? String(h.grossWeightKg) : '');
    setNewDest(h.portOfDischarge || activeBox.portOfDischarge);
  };

  const handleAddConsignment = (e: React.FormEvent) => {
    e.preventDefault();
    if (containerNumber.trim() && !validateISO6346(containerNumber).isValid) {
      showToast('error', 'Invalid Container ISO 6346', `Container ${containerNumber} fails ISO 6346 check digit. Correct it before adding consignments.`);
      return;
    }
    const hblCode = newHblNumber.trim();
    if (!hblCode || !newShipper.trim()) {
      showToast('error', 'Missing Fields', 'HBL Number and Shipper Name are required.');
      return;
    }
    // LCL1: Reject FCL HBLs
    const linkedHbl = hbls.find(h => h.hblNumber.toUpperCase() === hblCode.toUpperCase() && !(h as any).deletedAt && h.status !== 'Cancelled');
    // Fix 11 D15: only an existing House B/L, and one HBL goes into one box
    if (!linkedHbl) {
      showToast('error', 'Pick an HBL', `${hblCode} is not a live House B/L. Pick an LCL HBL from the list.`);
      return;
    }
    const inBox = boxes.find(b => b.items.some(it => it.hbl.toUpperCase() === hblCode.toUpperCase()));
    if (inBox) {
      showToast('error', 'Already in a box', `${hblCode} is already in box ${inBox.containerNumber || inBox.id}.`);
      return;
    }
    const linkedShipment = linkedHbl
      ? shipments.find(s => s.id === linkedHbl.shipmentId || s.hblNo === linkedHbl.hblNumber)
      : undefined;
    if (linkedShipment && (linkedShipment.cargoMode === 'FCL' || linkedShipment.serviceType === 'FCL')) {
      showToast('error', 'FCL Job Blocked in LCL Consolidation', `HBL ${hblCode} belongs to an FCL shipment (${linkedShipment.id}). Only LCL jobs may be stuffed.`);
      return;
    }
    // LCL1: Destination POD guard
    const boxPodNorm = activeBox.portOfDischarge.toLowerCase();
    const itemDestNorm = newDest.trim().toLowerCase();
    if (!itemDestNorm.includes(boxPodNorm.slice(0, 5)) && !boxPodNorm.includes(itemDestNorm.slice(0, 5))) {
      showToast('error', 'Port Mismatch Blocked', `Consignment destination (${newDest}) does not match container POD (${activeBox.portOfDischarge}).`);
      return;
    }
    // LCL1: Weight & CBM capacity enforcement
    // Fix 11 D15: weight and volume come from the HBL itself (not typed again)
    const addedWeight = Number(linkedHbl.grossWeightKg) || Number(newWeight);
    const addedCbm = Number(linkedHbl.measurementCbm) || Number(newCbm);
    if (!Number.isFinite(addedWeight) || addedWeight <= 0) {
      showToast('error', 'Weight Required', 'Enter valid consignment weight (KG) > 0.');
      return;
    }
    if (!Number.isFinite(addedCbm) || addedCbm <= 0) {
      showToast('error', 'CBM Volume Required', 'Enter valid consignment volume (CBM) > 0.');
      return;
    }
    const remWeight = Math.max(0, maxWeightKg - totalWeight);
    const remCbm = Math.max(0, Number((maxCbm - totalCbm).toFixed(1)));
    if (addedWeight > remWeight) {
      showToast('error', 'Container Max Weight Exceeded', `Entered ${addedWeight.toLocaleString()} KG exceeds remaining capacity (${remWeight.toLocaleString()} KG left of ${maxWeightKg.toLocaleString()} KG).`);
      return;
    }
    if (addedCbm > remCbm) {
      showToast('error', 'Container CBM Capacity Exceeded', `Entered ${addedCbm} CBM exceeds remaining volume (${remCbm} CBM left of ${maxCbm} CBM).`);
      return;
    }

    const newItem: LclBoxItem = {
      id: newRecordId('lcl'),
      hbl: linkedHbl.hblNumber,
      shipper: newShipper.trim(),
      consigneeName: newConsigneeName.trim() || linkedHbl?.consigneeText?.split('\n')[0] || '',
      consigneeAddress: newConsigneeAddress.trim() || linkedHbl?.consigneeText?.split('\n').slice(1).join(', ') || '',
      cbm: addedCbm,
      weight: addedWeight,
      pkgs: newPkgs.trim() || 'CARTONS',
      dest: newDest.trim()
    };
    // Other shippers already in the box pay a different share once this consignment joins: ask first
    const changes = lclShareChanges(items, newItem, allocationMethod, totalSharedOceanFreightUSD);
    if (changes.length > 0) {
      setPendingAdd({ item: newItem, changes });
      return;
    }
    commitConsignment(newItem);
  };

  const commitConsignment = (newItem: LclBoxItem) => {
    updateActiveBox(b => ({ ...b, items: [...b.items, newItem] }));
    setPendingAdd(null);
    setShowAddModal(false);
    showToast('success', 'Consignment Added', `Linked ${newItem.hbl} to container ${containerNumber}.`);
    addAuditLog('Added LCL Consignment', 'Consolidation', containerNumber || activeBox.id, `${newItem.hbl} (${newItem.shipper}) added to LCL box ${containerNumber || activeBox.id}`);
    setNewHblNumber('');
    setNewShipper('');
    setNewConsigneeName('');
    setNewConsigneeAddress('');
    setNewPkgs('');
    setNewCbm('');
    setNewWeight('');
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
            <Boxes className="w-6 h-6 text-[#E88B2A]" />
            LCL Consolidation
          </h1>
          <p className="text-xs text-[#A8A299] mt-0.5">
            Optimize container stuffing capacity, allocate shared ocean freight, and generate consolidated manifests
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              setNewCbm('');
              setNewWeight('');
              setShowAddModal(true);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] transition-colors"
          >
            <Plus className="w-3.5 h-3.5 text-[#E88B2A]" />
            Add Consignment
          </button>

          <button
            onClick={() => handlePrintManifest(false)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A]"
          >
            <Printer className="w-4 h-4" />
            Preview {activeBox.status === 'ISSUED' ? 'ORIGINAL' : 'DRAFT'} Manifest
          </button>
          {activeBox.status !== 'ISSUED' && (
            <button
              onClick={() => handlePrintManifest(true)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md shadow-[#E88B2A]/20"
            >
              <Check className="w-4 h-4" />
              Issue Manifest (Final Original)
            </button>
          )}
        </div>
      </div>

      {/* Consolidation Box Selector Bar (LCL5) */}
      <div className="flex flex-wrap items-center gap-2">
        {boxes.map(box => (
          <button
            key={box.id}
            type="button"
            onClick={() => {
              setActiveBoxId(box.id);
              setNewDest(box.portOfDischarge);
            }}
            className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-semibold transition-colors ${
              box.id === activeBox.id
                ? 'bg-[#E88B2A]/20 border-[#E88B2A] text-[#E88B2A]'
                : 'bg-[#0F1D33] border-[#26395A] text-[#A8A299] hover:text-[#F4EFE6]'
            }`}
          >
            {box.containerNumber || 'NEW BOX'} · {box.portOfDischarge} ({box.items.length} HBL)
          </button>
        ))}
        <button
          type="button"
          onClick={handleCreateNewBox}
          className="px-3 py-1.5 rounded-lg border border-dashed border-[#26395A] hover:border-[#E88B2A] text-xs font-semibold text-sky-400 flex items-center gap-1"
        >
          <Plus className="w-3.5 h-3.5" /> New Consolidation Box
        </button>
      </div>

      {/* Over-Capacity Warning Banner */}
      {(isOverWeight || isOverCbm) && (
        <div className="bg-rose-950/80 border border-rose-500/80 rounded-xl p-3.5 text-rose-200 flex items-start gap-3 shadow-lg animate-in fade-in duration-200">
          <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h4 className="font-bold text-rose-100 flex items-center gap-2">
              <span>CRITICAL CONTAINER OVER-CAPACITY WARNING</span>
              <span className="text-[10px] px-2 py-0.5 rounded bg-rose-900 border border-rose-600 font-mono">
                {isOverWeight && `Weight: +${(totalWeight - maxWeightKg).toLocaleString()} KG OVER`}
                {isOverWeight && isOverCbm && ' | '}
                {isOverCbm && `Volume: +${(totalCbm - maxCbm).toFixed(1)} CBM OVER`}
              </span>
            </h4>
            <p className="text-[11px] text-rose-300">
              Payload exceeds ISO standards for equipment {equipmentType}. The terminal gate-in weighbridge may reject this container. Offload or reallocate consignments before releasing the EIR pass.
            </p>
          </div>
        </div>
      )}

      {/* Equipment Selector Strip */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <span className="font-bold text-[#A8A299] mr-2">Box No:</span>
            <input
              type="text"
              value={containerNumber}
              onChange={e => setContainerNumber(e.target.value.toUpperCase())}
              className={`bg-[#16263F] border rounded px-2.5 py-1 text-xs text-[#F4EFE6] font-mono font-bold ${
                !containerNumber.trim() ? 'border-[#26395A]' : validateISO6346(containerNumber).isValid ? 'border-emerald-700' : 'border-rose-500'
              }`}
            />
            {containerNumber.trim() && !validateISO6346(containerNumber).isValid && (
              <span className="ml-2 text-[10px] text-rose-400 font-semibold">
                {validateISO6346(containerNumber).message}
              </span>
            )}
          </div>
          <div>
            <span className="font-bold text-[#A8A299] mr-2">Seal No:</span>
            <input
              type="text"
              value={activeBox.sealNumber || ''}
              onChange={e => updateActiveBox(b => ({ ...b, sealNumber: e.target.value.toUpperCase() }))}
              className="bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1 text-xs text-[#F4EFE6] font-mono"
              data-lcl-seal
            />
          </div>
          <div>
            <span className="font-bold text-[#A8A299] mr-2">MBL:</span>
            {(() => {
              // Fix 11 D15: the MBL is picked from the MBL records; free text only when there are none ("Not linked")
              const liveMbls = mbls.filter(m => m.status !== 'Cancelled' && !(m as any).deletedAt);
              if (liveMbls.length === 0) {
                return (
                  <>
                    <input type="text" value={activeBox.mblNumber || ''} onChange={e => updateActiveBox(b => ({ ...b, mblNumber: e.target.value.toUpperCase() }))} className="bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1 text-xs text-[#F4EFE6] font-mono" data-lcl-mbl-text />
                    <span className="ml-1 text-[10px] text-amber-300">Not linked</span>
                  </>
                );
              }
              const linked = liveMbls.some(m => m.mblNumber === activeBox.mblNumber);
              return (
                <>
                  <select value={linked ? activeBox.mblNumber : ''} onChange={e => { const rec = liveMbls.find(m => m.mblNumber === e.target.value); updateActiveBox(b => ({ ...b, mblNumber: e.target.value, portOfLoading: b.portOfLoading || rec?.pol || '', portOfDischarge: b.portOfDischarge || rec?.pod || '' })); if (rec?.pod && !newDest) setNewDest(rec.pod); }} className="bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-xs text-[#F4EFE6] font-mono" data-lcl-mbl-select>
                    <option value="">-- Pick MBL --</option>
                    {liveMbls.map(m => <option key={m.id} value={m.mblNumber}>{m.mblNumber} ({m.vesselVoyage || '—'})</option>)}
                  </select>
                  {activeBox.mblNumber && !linked && <span className="ml-1 text-[10px] text-amber-300">{activeBox.mblNumber}: Not linked</span>}
                </>
              );
            })()}
          </div>
          <span className="font-bold text-[#A8A299] ml-2">Equipment:</span>
          <div className="inline-flex rounded-lg bg-[#16263F] p-0.5 border border-[#26395A]">
            <button
              type="button"
              onClick={() => setEquipmentType("20'GP")}
              className={`px-2.5 py-1 rounded text-xs font-bold transition-all ${
                equipmentType === "20'GP" ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
              }`}
            >
              20'GP ({spec20.maxCbm} CBM / {(spec20.maxPayloadKg / 1000).toFixed(2)}T)
            </button>
            <button
              type="button"
              onClick={() => setEquipmentType("40'HC")}
              className={`px-2.5 py-1 rounded text-xs font-bold transition-all ${
                equipmentType === "40'HC" ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
              }`}
            >
              40'HC ({spec40.maxCbm} CBM / {(spec40.maxPayloadKg / 1000).toFixed(2)}T)
            </button>
          </div>
        </div>

        <div className="text-[11px] text-[#A8A299] flex items-center gap-2">
          <span>POD:</span>
          <div className="w-64">
            <PortSelect
              value={activeBox.portOfDischarge}
              onChange={pt => updateActiveBox(b => ({ ...b, portOfDischarge: portLabel(pt) }))}
              ariaLabel="Port of discharge"
            />
          </div>
        </div>
      </div>

      {/* Container Tank Meter Gauges */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Weight Gauge */}
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2">
          <div className="flex justify-between items-center">
            <span className="font-bold text-[#A8A299] uppercase tracking-wider text-[11px]">Payload Weight Utilization</span>
            <span className="font-mono font-bold text-sm text-[#F4EFE6]">
              {totalWeight.toLocaleString()} / {maxWeightKg.toLocaleString()} KG ({weightPct}%)
            </span>
          </div>
          <div className="w-full bg-[#16263F] h-4 rounded-full overflow-hidden p-0.5 border border-[#26395A]">
            <div
              style={{ width: `${weightPct}%` }}
              className={`h-full rounded-full transition-all ${
                weightPct > 95 ? 'bg-rose-500' : weightPct > 80 ? 'bg-[#E88B2A]' : 'bg-emerald-500'
              }`}
            ></div>
          </div>
          <p className="text-[10px] text-[#6E6A64]">
            Remaining Weight Allowance: {(maxWeightKg - totalWeight).toLocaleString()} KG
          </p>
        </div>

        {/* Volume CBM Gauge */}
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2">
          <div className="flex justify-between items-center">
            <span className="font-bold text-[#A8A299] uppercase tracking-wider text-[11px]">Volumetric CBM Utilization</span>
            <span className="font-mono font-bold text-sm text-[#E88B2A]">
              {totalCbm.toFixed(1)} / {maxCbm} CBM ({cbmPct}%)
            </span>
          </div>
          <div className="w-full bg-[#16263F] h-4 rounded-full overflow-hidden p-0.5 border border-[#26395A]">
            <div
              style={{ width: `${cbmPct}%` }}
              className={`h-full rounded-full transition-all ${
                cbmPct > 95 ? 'bg-rose-500' : 'bg-[#E88B2A]'
              }`}
            ></div>
          </div>
          <p className="text-[10px] text-[#6E6A64]">
            Remaining Volume: {(maxCbm - totalCbm).toFixed(1)} CBM available in container
          </p>
        </div>
      </div>

      {/* Stuffing Manifest Table */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
          <span className="font-bold text-sm text-[#F4EFE6]">
            Consolidated Consignments Inside Container {containerNumber} ({equipmentType})
          </span>
          <span className="text-[#A8A299]">{items.length} HBL Consignments</span>
        </div>

        <div className="overflow-x-auto"><table className="w-full text-left border border-[#26395A] rounded-lg overflow-hidden">
          <thead className="bg-[#16263F] text-[#A8A299] font-semibold text-[10px] uppercase">
            <tr>
              <th className="p-3">HBL Number</th>
              <th className="p-3">Shipper</th>
              <th className="p-3">Cargo Description</th>
              <th className="p-3 text-right">CBM</th>
              <th className="p-3 text-right">Gross Weight</th>
              <th className="p-3 text-right">Allocated Freight (USD)</th>
              <th className="p-3 text-center">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1C2D4A] font-mono">
            <EmptyRow show={items.length === 0} colSpan={9} total={0} none="No house B/L in this consolidation yet. Add one to share the freight." />
            {items.map(item => {
              // Calculate allocated cost based on allocation method
              const shareUSD = lclShareUsd(item, items, allocationMethod, totalSharedOceanFreightUSD);

              return (
                <tr key={item.id} className="hover:bg-[#16263F]/40">
                  <td className="p-3 font-bold text-[#E88B2A]">{item.hbl}</td>
                  <td className="p-3 font-sans font-medium text-[#F4EFE6]">{item.shipper}</td>
                  <td className="p-3 font-sans text-zinc-300">{item.pkgs}</td>
                  <td className="p-3 text-right font-bold text-[#F4EFE6]">{item.cbm} CBM</td>
                  <td className="p-3 text-right text-zinc-300">{item.weight.toLocaleString()} KG</td>
                  <td className="p-3 text-right font-bold text-emerald-400">{formatUSD(shareUSD)}</td>
                  <td className="p-3 text-center">
                    <button
                      onClick={() => handleRemoveItem(item.id)}
                      className="p-1 rounded text-rose-400 hover:bg-rose-950"
                      title="Remove from Container"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table></div>

        {/* Cost Allocation Controls */}
        <div className="pt-3 border-t border-[#1C2D4A] flex flex-col sm:flex-row items-center justify-between gap-3 bg-[#16263F]/40 p-3 rounded-lg">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[#A8A299]">Allocation Formula:</span>
            <select
              value={allocationMethod}
              onChange={e => setAllocationMethod(e.target.value as any)}
              className="bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 text-[#F4EFE6]"
            >
              <option value="volume">Pro-rata by Volume (CBM)</option>
              <option value="weight">Pro-rata by Weight (KG)</option>
              <option value="equal">Equal Split per Consignment</option>
            </select>
          </div>

          <div className="font-mono text-xs">
            <span className="text-[#A8A299]">Total Shared Freight: </span>
            <strong className="text-emerald-400 text-sm ml-1" data-lcl-freight-currency title="Shared ocean freight is entered in US dollars">USD</strong>
            <input
              type="number"
              min={0}
              value={sharedFreightInput}
              onChange={e => setSharedFreightInput(e.target.value)}
              placeholder="0"
              className="w-24 bg-[#16263F] border border-[#26395A] rounded px-2 py-0.5 text-emerald-400 font-bold"
            />
          </div>
        </div>
      </div>

      {/* Add Consignment Modal */}
      <Modal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        title="Add LCL Consignment to Container"
        subtitle={`Stuffing into container ${containerNumber} (${equipmentType})`}
        maxWidth="lg"
      >
        <form onSubmit={handleAddConsignment} className="space-y-4 text-xs">
          {/* Live Remaining Box Capacity & Eligible LCL-only Same-Route HBLs (LCL1) */}
          <div className="p-2.5 rounded-lg bg-[#16263F] border border-[#26395A] flex flex-wrap justify-between items-center text-[11px]">
            <span className="text-[#A8A299]">Box Remaining Capacity ({equipmentType}):</span>
            <span className="font-mono font-bold text-emerald-400">
              {(maxWeightKg - totalWeight).toLocaleString()} KG · {(maxCbm - totalCbm).toFixed(1)} CBM available
            </span>
          </div>
          {(() => {
            const remWeight = Math.max(0, maxWeightKg - totalWeight);
            const remCbm = Math.max(0, maxCbm - totalCbm);
            const consolidatedHblSet = new Set(boxes.flatMap(b => b.items.map(it => it.hbl.toUpperCase())));
            const boxPolNorm = activeBox.portOfLoading.toUpperCase().replace(/\s*\([^)]*\)/g, '').slice(0, 5);
            const boxPodNorm = activeBox.portOfDischarge.toUpperCase().replace(/\s*\([^)]*\)/g, '').slice(0, 5);
            const eligibleHbls = (hbls || []).filter(h => {
              if (consolidatedHblSet.has(h.hblNumber.toUpperCase())) return false;
              const shp = shipments.find(s => s.id === h.shipmentId || s.hblNo === h.hblNumber);
              const isLcl = shp ? (shp.serviceType === 'LCL' || shp.cargoMode === 'LCL') : /LCL/i.test(h.hblNumber);
              if (!isLcl) return false;
              const hPol = (h.portOfLoading || '').toUpperCase();
              const hPod = `${h.portOfDischarge || ''} ${h.fpodName || ''} ${h.placeOfDelivery || ''}`.toUpperCase();
              if (!hPol.includes(boxPolNorm) && !(h.polCode && activeBox.portOfLoading.toUpperCase().includes(h.polCode))) return false;
              if (!hPod.includes(boxPodNorm) && !(h.podCode && activeBox.portOfDischarge.toUpperCase().includes(h.podCode))) return false;
              if ((h.grossWeightKg || 0) > remWeight || (h.measurementCbm || 0) > remCbm) return false;
              return true;
            });
            return (
              <div>
                <label className="block text-[#A8A299] font-bold uppercase tracking-wider text-[10px] mb-1">
                  Eligible Unconsolidated LCL HBLs ({eligibleHbls.length} matching {activeBox.portOfDischarge})
                </label>
                <select
                  onChange={e => fillFromHbl(eligibleHbls.find(h => h.hblNumber === e.target.value))}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6]"
                >
                  <option value="">
                    {eligibleHbls.length > 0
                      ? `-- Select eligible LCL HBL (${eligibleHbls.length}) --`
                      : '-- No remaining unconsolidated LCL HBLs fit capacity on this lane --'}
                  </option>
                  {eligibleHbls.map(h => (
                    <option key={h.id || h.hblNumber} value={h.hblNumber}>
                      {h.hblNumber} — {h.shipperName} ({h.measurementCbm} CBM / {h.grossWeightKg} KG)
                    </option>
                  ))}
                </select>
              </div>
            );
          })()}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[#A8A299] font-bold text-[10px] uppercase mb-1">HBL Number</label>
              <input
                type="text"
                required
                value={newHblNumber}
                onChange={e => { setNewHblNumber(e.target.value); fillFromHbl(hbls.find(h => h.hblNumber.toUpperCase() === e.target.value.trim().toUpperCase() && !(h as any).deletedAt)); }}
                placeholder="e.g. MAPS-HBL-240325-01"
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] font-mono"
              />
            </div>
            <div>
              <label className="block text-[#A8A299] font-bold text-[10px] uppercase mb-1">Shipper Name</label>
              <input
                type="text"
                required
                value={newShipper}
                onChange={e => setNewShipper(e.target.value)}
                placeholder="e.g. Sun Ceramic Exports"
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[#A8A299] font-bold text-[10px] uppercase mb-1">Packages & Cargo Description</label>
            <input
              type="text"
              required
              value={newPkgs}
              onChange={e => setNewPkgs(e.target.value)}
              placeholder="e.g. 350 Wooden Crates of Glazed Tiles"
              className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6]"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[#A8A299] font-bold text-[10px] uppercase mb-1">
                Volume (CBM) * <span className="text-sky-400">({Math.max(0, Number((maxCbm - totalCbm).toFixed(1)))} left)</span>
              </label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                required
                placeholder="From the HBL"
                value={newCbm}
                readOnly
                title="Taken from the HBL (edit it on the HBL)"
                className={`w-full bg-[#16263F] border rounded-lg px-3 py-2 text-xs text-[#F4EFE6] font-mono ${
                  newCbm && Number(newCbm) > Math.max(0, Number((maxCbm - totalCbm).toFixed(1))) ? 'border-rose-500' : 'border-[#26395A]'
                }`}
              />
            </div>
            <div>
              <label className="block text-[#A8A299] font-bold text-[10px] uppercase mb-1">
                Weight (KG) * <span className="text-amber-400">({Math.max(0, maxWeightKg - totalWeight).toLocaleString()} left)</span>
              </label>
              <input
                type="number"
                min="1"
                required
                placeholder="From the HBL"
                value={newWeight}
                readOnly
                title="Taken from the HBL (edit it on the HBL)"
                className={`w-full bg-[#16263F] border rounded-lg px-3 py-2 text-xs text-[#F4EFE6] font-mono ${
                  newWeight && Number(newWeight) > Math.max(0, maxWeightKg - totalWeight) ? 'border-rose-500' : 'border-[#26395A]'
                }`}
              />
            </div>
            <div>
              <label className="block text-[#A8A299] font-bold text-[10px] uppercase mb-1">Destination</label>
              <input
                type="text"
                required
                value={newDest}
                onChange={e => setNewDest(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#1C2D4A]">
            <button
              type="button"
              onClick={() => setShowAddModal(false)}
              className="px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-[#A8A299] font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold shadow-md shadow-[#E88B2A]/20"
            >
              Add to Container
            </button>
          </div>
        </form>
      </Modal>

      {/* Confirm: adding this consignment changes the freight share of shippers already in the box */}
      <Modal
        isOpen={Boolean(pendingAdd)}
        onClose={() => setPendingAdd(null)}
        title="Freight shares will change"
        subtitle={pendingAdd ? `Adding ${pendingAdd.item.hbl} (${pendingAdd.item.shipper})` : ''}
        maxWidth="md"
      >
        {pendingAdd && (
          <div className="space-y-3 text-xs" data-lcl-share-confirm>
            <p className="text-[#A8A299] leading-relaxed">
              The shared ocean freight is split across every consignment in the box. Adding this one lowers the share
              of the shippers below. Confirm to add it, or cancel to leave the box as it is.
            </p>
            <table className="w-full text-left border border-[#26395A] rounded-lg overflow-hidden">
              <thead className="bg-[#16263F] text-[#A8A299] text-[10px] uppercase">
                <tr>
                  <th className="p-2">HBL</th>
                  <th className="p-2">Shipper</th>
                  <th className="p-2 text-right">Now (USD)</th>
                  <th className="p-2 text-right">After (USD)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A] font-mono">
                {pendingAdd.changes.map(c => (
                  <tr key={c.hbl}>
                    <td className="p-2 font-bold text-[#E88B2A]">{c.hbl}</td>
                    <td className="p-2 font-sans text-[#F4EFE6]">{c.shipper}</td>
                    <td className="p-2 text-right text-zinc-300">{formatUSD(c.beforeUsd)}</td>
                    <td className="p-2 text-right font-bold text-emerald-400">{formatUSD(c.afterUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#1C2D4A]">
              <button
                type="button"
                onClick={() => setPendingAdd(null)}
                className="px-3.5 py-1.5 rounded-lg bg-[#16263F] text-[#A8A299] hover:text-[#F4EFE6]"
              >
                Cancel
              </button>
              <button
                type="button"
                data-lcl-confirm-add
                onClick={() => commitConsignment(pendingAdd.item)}
                className="px-4 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold"
              >
                Confirm &amp; Add
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
