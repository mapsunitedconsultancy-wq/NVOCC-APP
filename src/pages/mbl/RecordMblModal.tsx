import React, { useState } from 'react';
import { formatCarrierLabel } from '../../lib/carrierLabel';
import { useApp } from '../../context/AppContext';
import { MBL } from '../../types';
import { MOCK_PORTS } from '../../data/mockData';
import { X, Layers, Plus, Check, Ship, DollarSign, Boxes, Calendar, Upload, AlertTriangle } from 'lucide-react';
import { formatDateStandard, getSystemDate } from '../../utils/systemClock';
import { validateISO6346 } from '../../utils/validators';
import { findActiveContainerConflicts, checkCarrierVesselMatch, reconcileMblRecord, validateContainerLoadCapacity } from '../../lib/iso6346';

interface RecordMblModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const RecordMblModal: React.FC<RecordMblModalProps> = ({ isOpen, onClose }) => {
  const { addMBL, mbls, hbls, shipments, firmDetails, showToast, currentUser } = useApp();

  const carriers = [
    { name: 'Mediterranean Shipping Company (MSC)', scac: 'MSCU', prefix: 'MEDU' },
    { name: 'Maersk Line', scac: 'MAEU', prefix: 'MAEU' },
    { name: 'CMA CGM', scac: 'CMDU', prefix: 'CMDU' },
    { name: 'Hapag-Lloyd', scac: 'HLCU', prefix: 'HLCU' },
    { name: 'Ocean Network Express (ONE)', scac: 'ONEY', prefix: 'ONEU' }
  ];

  // Start clean/empty (MBL1)
  const [selectedCarrier, setSelectedCarrier] = useState(carriers[0]);
  const [mblNumber, setMblNumber] = useState('');
  const [bookingRef, setBookingRef] = useState('');
  const [vesselVoyage, setVesselVoyage] = useState('');
  const [pol, setPol] = useState('');
  const [pod, setPod] = useState('');
  const [etd, setEtd] = useState('');
  const [eta, setEta] = useState('');
  const [containerInput, setContainerInput] = useState('');
  const [totalTeu, setTotalTeu] = useState(0);
  const [totalWeightKg, setTotalWeightKg] = useState(0);
  const [freightAmountUSD, setFreightAmountUSD] = useState(0);
  const [paymentStatus, setPaymentStatus] = useState<'Paid' | 'Collect'>('Paid');
  const [status, setStatus] = useState<MBL['status']>('Carrier Draft');
  const [selectedHbls, setSelectedHbls] = useState<string[]>([]);
  const [uploadedCopyName, setUploadedCopyName] = useState('');
  const [uploadedCopyUrl, setUploadedCopyUrl] = useState('');

  if (!isOpen) return null;

  const handleCarrierChange = (carrierName: string) => {
    const c = carriers.find(item => item.name === carrierName) || carriers[0];
    setSelectedCarrier(c);
  };

  const toggleHbl = (hblNo: string) => {
    const next = selectedHbls.includes(hblNo)
      ? selectedHbls.filter(h => h !== hblNo)
      : [...selectedHbls, hblNo];
    setSelectedHbls(next);

    // Sync empty particulars from first selected HBL
    const matchedList = hbls.filter(h => next.includes(h.hblNumber));
    if (matchedList.length > 0) {
      const first = matchedList[0];
      if (!vesselVoyage) setVesselVoyage(`${first.oceanVessel} / ${first.voyageNo}`);
      if (!pol) setPol(first.portOfLoading);
      if (!pod) setPod(first.portOfDischarge);
      const cnts = Array.from(new Set(matchedList.flatMap(h => (h.containers || []).map(c => c.containerNumber))));
      if (cnts.length > 0) setContainerInput(cnts.join(', '));
      const wt = matchedList.reduce((s, h) => s + (h.grossWeightKg || 0), 0);
      if (wt > 0) setTotalWeightKg(wt);
      setTotalTeu(Math.max(1, cnts.length));
    }
  };

  const handleUploadCarrierPdf = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadedCopyName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setUploadedCopyUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!mblNumber.trim() || !vesselVoyage.trim() || !pol.trim() || !pod.trim()) {
      showToast('error', 'Missing MBL Details', 'MBL Number, Vessel/Voyage, POL, and POD are required.');
      return;
    }

    const containers = containerInput
      .split(',')
      .map(s => s.trim().toUpperCase())
      .filter(Boolean);

    if (containers.length === 0) {
      showToast('error', 'No Containers Entered', 'Enter at least one ISO-6346 container number.');
      return;
    }

    // MBL2: ISO 6346 check digit validation
    const invalidChecks = containers.map(c => ({ c, res: validateISO6346(c) })).filter(x => !x.res.isValid);
    if (invalidChecks.length > 0) {
      showToast('error', 'Invalid Container ISO 6346', invalidChecks.map(x => `${x.c}: ${x.res.message}`).join(' | '));
      return;
    }

    // MBL2: Block duplicate containers across active open MBLs & open jobs
    const duplicateMsgs: string[] = [];
    for (const c of containers) {
      const conflicts = findActiveContainerConflicts(c, mblNumber.trim().toUpperCase(), [], mbls);
      if (conflicts.mblConflicts.length > 0) {
        duplicateMsgs.push(conflicts.message);
      }
    }
    if (duplicateMsgs.length > 0) {
      showToast('error', 'Duplicate Container Across MBLs', duplicateMsgs.join(' | '));
      return;
    }

    // MBL2: Route, Vessel, Capacity & Total Weight validation against linked HBLs
    const linkedObjs = hbls.filter(h => selectedHbls.includes(h.hblNumber));
    const normPort = (s: string) => s.toUpperCase().replace(/\s*\([^)]*\)/g, '').trim();
    const extractLoc = (s: string) => (s.match(/\(([A-Z]{5})\)/)?.[1] || '').toUpperCase();
    for (const h of linkedObjs) {
      const mPolCode = extractLoc(pol);
      const hPolCode = (h.polCode || extractLoc(h.portOfLoading)).toUpperCase();
      const polMatches = (mPolCode && hPolCode)
        ? mPolCode === hPolCode
        : normPort(pol).includes(normPort(h.portOfLoading).slice(0, 5)) || normPort(h.portOfLoading).includes(normPort(pol).slice(0, 5));
      if (!polMatches) {
        showToast('error', 'MBL/HBL POL Mismatch', `MBL POL (${pol}) does not match linked HBL ${h.hblNumber} POL (${h.portOfLoading}).`);
        return;
      }

      const mPodCode = extractLoc(pod);
      const hPodCode = (h.podCode || extractLoc(h.portOfDischarge)).toUpperCase();
      const podMatches = (mPodCode && hPodCode)
        ? mPodCode === hPodCode
        : normPort(pod).includes(normPort(h.portOfDischarge).slice(0, 5)) || normPort(h.portOfDischarge).includes(normPort(pod).slice(0, 5));
      if (!podMatches) {
        showToast('error', 'MBL/HBL POD Mismatch', `MBL POD (${pod}) does not match linked HBL ${h.hblNumber} POD (${h.portOfDischarge}).`);
        return;
      }

      const mVessel = vesselVoyage.split('/')[0].trim().toUpperCase();
      const hVessel = (h.oceanVessel || '').trim().toUpperCase();
      if (mVessel && hVessel && !mVessel.includes(hVessel) && !hVessel.includes(mVessel)) {
        showToast('error', 'MBL/HBL Vessel Mismatch', `MBL Vessel (${mVessel}) differs from HBL ${h.hblNumber} Vessel (${hVessel}).`);
        return;
      }
    }

    const totalLinkedHblWeight = linkedObjs.reduce((s, h) => s + (Number(h.grossWeightKg) || 0), 0);
    if (Number(totalWeightKg) > 0 && totalLinkedHblWeight > Number(totalWeightKg)) {
      showToast('error', 'Linked HBL Weight Exceeds MBL Weight', `Linked HBLs total ${totalLinkedHblWeight.toLocaleString()} KG > MBL declared ${Number(totalWeightKg).toLocaleString()} KG.`);
      return;
    }

    const eqCapacityCheck = validateContainerLoadCapacity(
      containers.length > 0 && Number(totalTeu) <= containers.length ? "20'GP" : "40'HC",
      containers.length,
      Number(totalWeightKg) || 0
    );
    if (!eqCapacityCheck.valid && eqCapacityCheck.error) {
      showToast('error', 'MBL Payload Exceeds Container Capacity', eqCapacityCheck.error);
      return;
    }

    const vesselCheck = checkCarrierVesselMatch(selectedCarrier.scac, vesselVoyage, mblNumber);
    if (!vesselCheck.ok) {
      showToast('error', 'MBL SCAC / Vessel Carrier Mismatch (BRD2)', vesselCheck.warnings[0]);
      return;
    }

    const tempMbl: MBL = {
      id: `mbl-${Date.now()}`,
      mblNumber: mblNumber.trim().toUpperCase(),
      carrierName: selectedCarrier.name,
      carrierScac: selectedCarrier.scac,
      carrierBookingRef: bookingRef.trim().toUpperCase() || `BKG-${mblNumber.trim().toUpperCase().slice(-6)}`,
      vesselVoyage: vesselVoyage.trim(),
      pol: pol.trim(),
      pod: pod.trim(),
      etd: etd.trim() || formatDateStandard(getSystemDate()),
      eta: eta.trim() || formatDateStandard(getSystemDate()),
      status,
      containerNumbers: containers,
      totalContainers: containers.length,
      totalTeu: Number(totalTeu) || containers.length,
      totalWeightKg: Number(totalWeightKg) || 0,
      linkedHbls: selectedHbls,
      freightAmountUSD: Number(freightAmountUSD) || 0,
      paymentStatus,
      reconciled: false,
      uploadedCopyName: uploadedCopyName || undefined,
      uploadedCopyUrl: uploadedCopyUrl || undefined,
      shipperName: (firmDetails?.legalName || firmDetails?.tradeName || '').toUpperCase(),
      consigneeName: 'TO ORDER OF DESTINATION AGENT',
      dateOfIssue: formatDateStandard(getSystemDate()).replace(/-/g, ' '),
      placeOfIssue: firmDetails?.city || pol.trim()
    };
    const reconCheck = reconcileMblRecord(tempMbl, hbls, mbls);
    const newMbl: MBL = { ...tempMbl, reconciled: reconCheck.isReconciled };

    // MBL2: a listed issue (carrier vs vessel, POD, weight ...) needs a Director's logged reason - same prompt the MBL page already uses
    const listedIssues = reconCheck.issues.filter(i => !/^No HBLs linked/i.test(i));
    let directorReason: string | undefined;
    if (listedIssues.length > 0) {
      if (currentUser?.role !== 'super_admin') {
        showToast('error', `MBL has ${listedIssues.length} issue(s)`, `${listedIssues[0]} Fix it, or ask a Director to save it with a reason.`);
        return;
      }
      const reason = window.prompt(`MBL ${newMbl.mblNumber} has ${listedIssues.length} issue(s):\n- ${listedIssues.join('\n- ')}\n\nEnter Director Override Reason (logged) to save anyway, or Cancel:`);
      if (!reason || reason.trim().length < 5) return;
      directorReason = reason.trim();
    }

    addMBL(newMbl, directorReason);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-fade-in">
      <div className="relative w-full max-w-2xl bg-[#0F1D33] border border-[#26395A] rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-[#1C2D4A] bg-[#16263F] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#E88B2A]/20 text-[#E88B2A] flex items-center justify-center font-bold">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#F4EFE6]">
                Record Carrier Master Bill of Lading (MBL)
              </h2>
              <p className="text-[11px] text-[#A8A299]">
                Ingest carrier contract bill of lading, booking reference, and container manifest
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#A8A299] hover:text-[#F4EFE6] hover:bg-[#1D3251] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto max-h-[80vh] text-xs">
          {/* Carrier Selection */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Ocean Shipping Line *</label>
              <select
                value={selectedCarrier.name}
                onChange={e => handleCarrierChange(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2.5 text-[#F4EFE6] font-semibold focus:outline-none focus:border-[#E88B2A]"
              >
                {carriers.map(c => (
                  <option key={c.scac} value={c.name}>
                    {formatCarrierLabel(c.name, c.scac)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Carrier MBL Number *</label>
              <input
                type="text"
                value={mblNumber}
                onChange={e => setMblNumber(e.target.value)}
                required
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2.5 text-[#E88B2A] font-mono font-bold focus:outline-none focus:border-[#E88B2A]"
              />
            </div>
          </div>

          {/* Booking & Vessel */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Carrier Booking Reference</label>
              <input
                type="text"
                value={bookingRef}
                onChange={e => setBookingRef(e.target.value)}
                required
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2.5 text-[#F4EFE6] font-mono"
              />
            </div>

            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Ocean Vessel & Voyage *</label>
              <input
                type="text"
                value={vesselVoyage}
                onChange={e => setVesselVoyage(e.target.value)}
                required
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2.5 text-[#F4EFE6]"
              />
            </div>
          </div>

          {/* Ports & Dates */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Port of Loading (Port Master)</label>
              <select
                value={pol}
                onChange={e => setPol(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
              >
                <option value="">-- Select POL --</option>
                {pol && !MOCK_PORTS.some(pt => `${pt.name} (${pt.code})` === pol) && (
                  <option value={pol}>{pol}</option>
                )}
                {MOCK_PORTS.map(pt => (
                  <option key={pt.code} value={`${pt.name} (${pt.code})`}>
                    {pt.name} ({pt.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Port of Discharge (Port Master)</label>
              <select
                value={pod}
                onChange={e => setPod(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
              >
                <option value="">-- Select POD --</option>
                {pod && !MOCK_PORTS.some(pt => `${pt.name} (${pt.code})` === pod) && (
                  <option value={pod}>{pod}</option>
                )}
                {MOCK_PORTS.map(pt => (
                  <option key={pt.code} value={`${pt.name} (${pt.code})`}>
                    {pt.name} ({pt.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">ETD Mundra</label>
              <input
                type="text"
                value={etd}
                onChange={e => setEtd(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
              />
            </div>
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">ETA Destination</label>
              <input
                type="text"
                value={eta}
                onChange={e => setEta(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
              />
            </div>
          </div>

          {/* Containers & Weights */}
          <div className="bg-[#16263F] p-3 rounded-xl border border-[#26395A] space-y-3">
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">
                Container Numbers (comma separated) *
              </label>
              <input
                type="text"
                value={containerInput}
                onChange={e => setContainerInput(e.target.value.toUpperCase())}
                placeholder="e.g. MSKU2345671, MSCU4492100"
                className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
              />
              {containerInput.trim() && (() => {
                const toks = containerInput.split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
                const bad = toks.map(t => ({ t, r: validateISO6346(t) })).filter(x => !x.r.isValid);
                const dups = toks.map(t => findActiveContainerConflicts(t, mblNumber, shipments, mbls)).filter(c => c.hasConflict);
                if (bad.length === 0 && dups.length === 0) return null;
                return (
                  <div className="mt-1 space-y-0.5 text-[10px] font-semibold text-rose-400">
                    {bad.map(b => <div key={b.t}>{b.t}: {b.r.message}</div>)}
                    {dups.map((d, di) => <div key={di}>{d.message}</div>)}
                  </div>
                );
              })()}
              {(() => {
                const vc = checkCarrierVesselMatch(selectedCarrier.scac, vesselVoyage, mblNumber);
                if (vc.ok) return null;
                return (
                  <div className="mt-1.5 p-2 rounded bg-amber-950/60 border border-amber-600/50 text-amber-300 text-[10px] flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{vc.warnings.join(' | ')}</span>
                  </div>
                );
              })()}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Total TEU</label>
                <input
                  type="number"
                  value={totalTeu}
                  onChange={e => setTotalTeu(Number(e.target.value))}
                  min={1}
                  className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Gross Weight (KG)</label>
                <input
                  type="number"
                  value={totalWeightKg}
                  onChange={e => setTotalWeightKg(Number(e.target.value))}
                  className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Ocean Freight (USD)</label>
                <input
                  type="number"
                  value={freightAmountUSD}
                  onChange={e => setFreightAmountUSD(Number(e.target.value))}
                  className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-emerald-400 font-mono font-bold"
                />
              </div>
            </div>
          </div>

          {/* Status & Payment */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">MBL Document Status</label>
              <select
                value={status}
                onChange={e => setStatus(e.target.value as any)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2.5 text-[#F4EFE6] font-semibold"
              >
                <option value="Carrier Draft">Carrier Draft</option>
                <option value="Issued">Issued</option>
                <option value="Originals Received">Originals Received</option>
                <option value="Surrendered">Surrendered</option>
                <option value="Telex Released">Telex Released</option>
              </select>
            </div>

            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Freight Terms</label>
              <select
                value={paymentStatus}
                onChange={e => setPaymentStatus(e.target.value as any)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2.5 text-[#F4EFE6] font-semibold"
              >
                <option value="Paid">Prepaid / Paid at Origin</option>
                <option value="Collect">Freight Collect at Destination</option>
              </select>
            </div>
          </div>

          {/* Linked HBLs Checklist */}
          <div>
            <label className="block text-[#A8A299] mb-1.5 font-semibold">
              Select Linked House Bills of Lading (HBLs) to Consolidate:
            </label>
            <div className="grid grid-cols-2 gap-2 max-h-36 overflow-y-auto p-2 bg-[#16263F] rounded-lg border border-[#26395A]">
              {hbls.map((h, idx) => {
                const isSelected = selectedHbls.includes(h.hblNumber);
                return (
                  <div
                    key={`${h.id || h.hblNumber || 'hbl'}-${idx}`}
                    onClick={() => toggleHbl(h.hblNumber)}
                    className={`p-2 rounded border cursor-pointer flex items-center justify-between transition-colors ${
                      isSelected
                        ? 'bg-[#E88B2A]/15 border-[#E88B2A] text-[#F4EFE6]'
                        : 'bg-[#0F1D33] border-[#26395A] text-[#A8A299] hover:text-[#F4EFE6]'
                    }`}
                  >
                    <div>
                      <span className="font-mono font-bold block">{h.hblNumber}</span>
                      <span className="text-[10px] text-[#A8A299] block line-clamp-1">{h.shipperName}</span>
                    </div>
                    {isSelected && <Check className="w-4 h-4 text-[#E88B2A]" />}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Upload Carrier MBL Copy (MBL3) */}
          <div className="bg-[#16263F] p-3 rounded-xl border border-[#26395A] flex items-center justify-between gap-3">
            <div>
              <span className="block text-[#F4EFE6] font-semibold">Attach Official Carrier MBL PDF / Scan (Optional)</span>
              <span className="text-[10px] text-[#A8A299]">
                {uploadedCopyName ? `Attached: ${uploadedCopyName}` : 'Attach original shipping line PDF for reconciliation'}
              </span>
            </div>
            <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F1D33] border border-[#26395A] hover:border-[#E88B2A] text-[#E88B2A] font-semibold cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>{uploadedCopyName ? 'Change File' : 'Upload Copy'}</span>
              <input type="file" accept=".pdf,image/*" onChange={handleUploadCarrierPdf} className="hidden" />
            </label>
          </div>

          {/* Footer Actions */}
          <div className="pt-4 border-t border-[#1C2D4A] flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-[#A8A299] hover:text-[#F4EFE6] hover:bg-[#16263F]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs transition-all shadow-md shadow-[#E88B2A]/20"
            >
              <Plus className="w-4 h-4 stroke-[3]" />
              Save & Link Master B/L
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
