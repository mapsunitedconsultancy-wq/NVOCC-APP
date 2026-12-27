import { can } from '../../utils/rbac';
import React, { useEffect, useMemo, useState } from 'react';
import { FileUploadField } from '../../components/common/FileUploadField';
import { FilePreview } from '../../components/common/FilePreview';
import { legacyFileRef, type FileRef } from '../../lib/fileStore';
import { mblEditRule, mblHblCandidates } from '../../lib/mblActions';
import { usePermission } from '../../utils/usePermission';
import { canonicalCarrierKey, formatCarrierLabel } from '../../lib/carrierLabel';
import { AiReadButton, type AcceptedRead } from '../../components/common/AiReadButton';
import { takeRead } from '../../lib/readHandoff';
import { useApp } from '../../context/AppContext';
import { MBL } from '../../types';
import { PortSelect } from '../../components/common/PortSelect';
import { OverrideReasonDialog } from '../../components/common/OverrideReasonDialog';
import { portLabel, findPort, getAllPorts } from '../../lib/portList';
import { resolveJobRoute, isSamePort, samePortMessage } from '../../lib/importRoute';
import { mblParties } from '../../lib/printFacts';
import { findDuplicateMbl, duplicateMblMessage, suggestMblTotals, teuOfEquipment } from '../../lib/mblForm';
import { X, Layers, Plus, Check, Ship, DollarSign, Boxes, Calendar, Upload, AlertTriangle } from 'lucide-react';
import { formatDateStandard, getSystemDate } from '../../utils/systemClock';
import { validateISO6346 } from '../../utils/validators';
import { findActiveContainerConflicts, checkCarrierVesselMatch, reconcileMblRecord, validateContainerLoadCapacity } from '../../lib/iso6346';

interface RecordMblModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Fix 9 C4: a saved MBL to edit (the same form, filled with its data). */
  editMbl?: MBL | null;
}

export const RecordMblModal: React.FC<RecordMblModalProps> = ({ isOpen, onClose, editMbl }) => {
  const { addMBL, editMBL, mbls, hbls, shipments, firmDetails, showToast, currentUser, customPorts, parties, addAiRead } = useApp();
  const perm = usePermission();

  const carriers = [
    { name: 'Mediterranean Shipping Company (MSC)', scac: 'MSCU', prefix: 'MEDU' },
    { name: 'Maersk Line', scac: 'MAEU', prefix: 'MAEU' },
    { name: 'CMA CGM', scac: 'CMDU', prefix: 'CMDU' },
    { name: 'Hapag-Lloyd', scac: 'HLCU', prefix: 'HLCU' },
    { name: 'Ocean Network Express (ONE)', scac: 'ONEY', prefix: 'ONEU' },
    { name: 'COSCO Shipping Lines', scac: 'COSU', prefix: 'COSU' },
    { name: 'Evergreen Line', scac: 'EGLV', prefix: 'EGHU' },
    { name: 'ZIM Integrated Shipping', scac: 'ZIMU', prefix: 'ZIMU' },
    { name: 'HMM (Hyundai Merchant Marine)', scac: 'HDMU', prefix: 'HMMU' },
    { name: 'Yang Ming Marine Transport', scac: 'YMLU', prefix: 'YMLU' },
    { name: 'OOCL (Orient Overseas Container Line)', scac: 'OOLU', prefix: 'OOLU' },
    { name: 'PIL (Pacific International Lines)', scac: 'PCIU', prefix: 'PCIU' },
    { name: 'Wan Hai Lines', scac: 'WHLC', prefix: 'WHLU' },
    { name: 'X-Press Feeders', scac: 'XPRS', prefix: 'XPRU' },
    { name: 'Gold Star Line', scac: 'GSLL', prefix: 'GSLU' },
    { name: 'Emirates Shipping Line', scac: 'ESPU', prefix: 'ESPU' },
    { name: 'SeaLead Shipping', scac: 'SLSL', prefix: 'SLSU' },
  ];

  // Start clean/empty (MBL1)
  const [selectedCarrier, setSelectedCarrier] = useState(carriers[0]);
  const [mblNumber, setMblNumber] = useState('');
  const [bookingRef, setBookingRef] = useState('');
  // C2: shipper and consignee are filled from the linked job (import: overseas agent -> the company; export: the company -> destination agent) and stay editable
  const [mblShipper, setMblShipper] = useState('');
  const [mblConsignee, setMblConsignee] = useState('');
  // C11: the MBL is linked to a booking (job) of this company
  const [linkedShipmentId, setLinkedShipmentId] = useState('');
  // C11: figures the person typed are never overwritten by ticking an HBL
  const [teuTouched, setTeuTouched] = useState(false);
  const [weightTouched, setWeightTouched] = useState(false);
  // C11: in-app director override (was a browser prompt)
  const [overrideAsk, setOverrideAsk] = useState<{ mbl: MBL; issues: string[] } | null>(null);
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
  // Fix 9 C4: new carrier MBL files go to Storage; consignee / notify with address; edit reason; HBL picker filter.
  const [uploadedCopy, setUploadedCopy] = useState<FileRef | null>(null);
  const [consigneeAddress, setConsigneeAddress] = useState('');
  const [notifyName, setNotifyName] = useState('');
  const [notifyAddress, setNotifyAddress] = useState('');
  const [editReason, setEditReason] = useState('');
  const [showAllHbls, setShowAllHbls] = useState(false);
  const [draftId, setDraftId] = useState(() => `mbl-${Date.now()}`);
  const isEdit = Boolean(editMbl);
  const editRule = editMbl ? mblEditRule(editMbl) : null;

  useEffect(() => {
    if (!isOpen) return;
    if (!editMbl) { setDraftId(`mbl-${Date.now()}`); return; }
    const c = carriers.find(x => x.name === editMbl.carrierName || x.scac === editMbl.carrierScac);
    if (c) setSelectedCarrier(c);
    setMblNumber(editMbl.mblNumber || '');
    setBookingRef(editMbl.carrierBookingRef || '');
    setMblShipper(editMbl.shipperName || '');
    setMblConsignee(editMbl.consigneeName || '');
    setConsigneeAddress(editMbl.consigneeAddress || '');
    setNotifyName(editMbl.notifyParty || '');
    setNotifyAddress(editMbl.notifyAddress || '');
    setLinkedShipmentId(editMbl.shipmentId || '');
    setVesselVoyage(editMbl.vesselVoyage || '');
    setPol(editMbl.pol || '');
    setPod(editMbl.pod || '');
    setEtd(editMbl.etd || '');
    setEta(editMbl.eta || '');
    setContainerInput((editMbl.containerNumbers || []).join(', '));
    setTotalTeu(editMbl.totalTeu || 0); setTeuTouched(true);
    setTotalWeightKg(editMbl.totalWeightKg || 0); setWeightTouched(true);
    setFreightAmountUSD(editMbl.freightAmountUSD || 0);
    setPaymentStatus(editMbl.paymentStatus || 'Paid');
    setStatus(editMbl.status);
    setSelectedHbls(editMbl.linkedHbls || []);
    setUploadedCopyName(editMbl.uploadedCopyName || '');
    setUploadedCopyUrl(editMbl.uploadedCopyUrl || '');
    setUploadedCopy(editMbl.uploadedCopy || null);
    setEditReason('');
    setDraftId(editMbl.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editMbl?.id]);

  // Fix 13 A4: the line's MBL, read and accepted, fills this form (nothing is saved until Save)
  const [mblRead, setMblRead] = useState<AcceptedRead | null>(null);
  const [readNotes, setReadNotes] = useState<string[]>([]);
  const applyMblRead = (read: AcceptedRead) => {
    const p = read.lib.mblReadToForm(read.fields, getAllPorts(customPorts));
    const notes = [...p.notes];
    if (p.carrier) {
      const c = carriers.find(x => canonicalCarrierKey(x.name, x.scac) === canonicalCarrierKey(p.carrier)) || carriers.find(x => p.carrier.trim().toUpperCase() === x.scac);
      if (c) setSelectedCarrier(c); else notes.push(`Shipping line "${p.carrier}" is not in the list. Choose the line by hand.`);
    }
    const put = (v: string, set: (x: string) => void) => { if (v) set(v); };
    put(p.mblNumber, setMblNumber); put(p.bookingRef, setBookingRef); put(p.shipper, setMblShipper); put(p.consigneeName, setMblConsignee); put(p.consigneeAddress, setConsigneeAddress);
    put(p.notifyName, setNotifyName); put(p.notifyAddress, setNotifyAddress); put(p.vesselVoyage, setVesselVoyage); put(p.pol, setPol); put(p.pod, setPod);
    if (p.containers.length) setContainerInput(p.containers.join(', '));
    if (p.totalWeightKg) { setTotalWeightKg(p.totalWeightKg); setWeightTouched(true); }
    if (p.paymentStatus) setPaymentStatus(p.paymentStatus);
    if (read.fileRef) { setUploadedCopy(read.fileRef); setUploadedCopyName(read.fileRef.fileName); setUploadedCopyUrl(''); }
    setMblRead(read); setReadNotes(notes);
    showToast('success', `${read.acceptedCount} fields filled from the line's MBL`, read.leftCount + notes.length ? `${read.leftCount + notes.length} need a look.` : 'Link it to its booking, then save.');
  };
  useEffect(() => { const r = isOpen && !editMbl ? takeRead('carrier_mbl') : null; if (r) applyMblRead(r); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [isOpen]);
  const keepMblRead = (m: MBL) => { if (mblRead) addAiRead(mblRead.lib.buildReadRecord('carrier_mbl', mblRead.fields, { method: mblRead.method, source: mblRead.source, mblId: m.id, ...(m.shipmentId ? { shipmentId: m.shipmentId } : {}) })); };

  const hblChoices = useMemo(() => mblHblCandidates(hbls, mbls, {
    vesselVoyage, pol, pod,
    currentMblNumber: editMbl?.mblNumber || mblNumber,
    direction: linkedShipmentId ? (isImportMblFor(linkedShipmentId) ? 'Import' : 'Export') : '',
    jobDirection: h => {
      const job = shipments.find(sh => sh.id === h.shipmentId);
      return job ? (job.jobType === 'Import' || (job as any).direction === 'IMPORT' ? 'Import' : 'Export') : '';
    },
  }), [hbls, mbls, vesselVoyage, pol, pod, editMbl?.mblNumber, mblNumber, linkedShipmentId, shipments]);
  function isImportMblFor(jobId: string) {
    const j = shipments.find(sh => sh.id === jobId);
    return Boolean(j && (j.jobType === 'Import' || (j as any).direction === 'IMPORT'));
  }

  const linkedJob = shipments.find(sh => sh.id === linkedShipmentId);
  const isImportMbl = Boolean(linkedJob && (linkedJob.jobType === 'Import' || (linkedJob as any).direction === 'IMPORT'));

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

    // Sync empty particulars from first selected HBL (only fields that are still empty)
    const matchedList = hbls.filter(h => next.includes(h.hblNumber));
    if (matchedList.length > 0) {
      const first = matchedList[0];
      if (!vesselVoyage) setVesselVoyage(`${first.oceanVessel} / ${first.voyageNo}`);
      if (!pol) setPol(first.portOfLoading);
      if (!pod) setPod(first.portOfDischarge);
      const cnts = Array.from(new Set(matchedList.flatMap(h => (h.containers || []).map(c => c.containerNumber))));
      if (cnts.length > 0 && !containerInput.trim()) setContainerInput(cnts.join(', '));
    }
    // TEU and weight: suggested only while the person has not typed their own figure
    const sug = suggestMblTotals({
      linkedHbls: matchedList as any,
      teuTouched,
      weightTouched,
      currentTeu: Number(totalTeu) || 0,
      currentWeightKg: Number(totalWeightKg) || 0,
    });
    if (sug.teu !== totalTeu) setTotalTeu(sug.teu);
    if (sug.weightKg !== totalWeightKg) setTotalWeightKg(sug.weightKg);
  };

  const handleLinkBooking = (id: string) => {
    setLinkedShipmentId(id);
    const job = shipments.find(sh => sh.id === id);
    if (!job) return;
    // H6: the carrier booking reference is the shipping line's number; our own booking number is never copied into it.
    if (!vesselVoyage.trim() && job.vesselName) setVesselVoyage(`${job.vesselName}${job.voyageNumber ? ` / ${job.voyageNumber}` : ''}`);
    // C3: an import MBL loads at the job's origin port and discharges at the Indian port
    const route = resolveJobRoute({
      jobType: job.jobType, direction: (job as any).direction,
      polCode: job.polCode, polName: job.polName, podCode: job.podCode, podName: job.podName,
      originPortCode: (job as any).originPortCode, originPortName: (job as any).originPortName, placeOfReceipt: (job as any).placeOfReceipt,
    });
    const polP = findPort(route.polCode || route.polName, getAllPorts(customPorts));
    const podP = findPort(route.podCode || route.podName, getAllPorts(customPorts));
    if (!pol && polP && !route.originMissing) setPol(portLabel(polP));
    if (!pod && podP) setPod(portLabel(podP));
    const parts = mblParties({ shipperName: '', consigneeName: '' }, job, firmDetails, []);
    if (!mblShipper.trim() && parts.shipper.name) setMblShipper(parts.shipper.name.toUpperCase());
    if (!mblConsignee.trim() && parts.consignee.name) setMblConsignee(parts.consignee.name.toUpperCase());
    if (!etd.trim() && job.etd) setEtd(String(job.etd));
    if (!eta.trim() && job.eta) setEta(String(job.eta));
    // L4: containers, TEU and weight come from the job's own boxes and the HBLs already issued on it
    const jobBoxes = (job.containers || []).filter((c: any) => String(c.containerNumber || '').trim());
    if (!containerInput.trim() && jobBoxes.length > 0) {
      setContainerInput(jobBoxes.map((c: any) => String(c.containerNumber).trim().toUpperCase()).join(', '));
    }
    const jobHbls = hbls.filter(h => h.shipmentId === job.id);
    if (selectedHbls.length === 0 && jobHbls.length > 0) setSelectedHbls(jobHbls.map(h => h.hblNumber));
    if (!teuTouched && !Number(totalTeu)) {
      const teu = jobBoxes.reduce((sum: number, c: any) => sum + teuOfEquipment(c.equipmentType), 0);
      if (teu > 0) setTotalTeu(teu);
    }
    if (!weightTouched && !Number(totalWeightKg)) {
      // Fix 11 D9: cargo only (the job box gross is cargo; the box tare is never added: that would be a VGM figure)
      const fromBoxes = jobBoxes.reduce((sum: number, c: any) => sum + (Number(c.grossWeight) || Number(c.cargoWeight) || 0), 0);
      const fromHbls = jobHbls.reduce((sum, h) => sum + (Number(h.grossWeightKg) || 0), 0);
      const w = fromHbls || fromBoxes || Number((job as any).grossWeight) || 0;
      if (w > 0) setTotalWeightKg(w);
    }
  };

  // Fix 9 C4: the carrier MBL file is stored in Storage (B1), never as base64 in the snapshot.
  const handleCarrierFileUploaded = (ref: FileRef) => {
    setUploadedCopy(ref);
    setUploadedCopyName(ref.fileName);
    setUploadedCopyUrl('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!mblNumber.trim() || !vesselVoyage.trim() || !pol.trim() || !pod.trim()) {
      showToast('error', 'Missing MBL Details', 'MBL Number, Vessel/Voyage, POL, and POD are required.');
      return;
    }
    if (!bookingRef.trim()) {
      showToast('error', 'Carrier Booking Reference Required', 'Enter the carrier booking reference, or link the MBL to a booking that has one.');
      return;
    }
    if (isSamePort(pol, pod)) {
      showToast('error', 'Same Port of Loading and Discharge', samePortMessage(pol));
      return;
    }
    if (isEdit && editRule && !editRule.allowed) {
      showToast('error', 'MBL not edited', editRule.blockReason);
      return;
    }
    if (isEdit && editRule?.needsReason && !editReason.trim()) {
      showToast('error', 'Reason needed', `This MBL is ${editMbl!.status}: type why it is changed (shown in its history).`);
      return;
    }
    const dupMbl = findDuplicateMbl(mbls, mblNumber, editMbl?.id);
    if (dupMbl) {
      showToast('error', `Duplicate MBL ${mblNumber.trim().toUpperCase()}`, duplicateMblMessage(mblNumber, dupMbl));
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
      const conflicts = findActiveContainerConflicts(c, (editMbl?.mblNumber || mblNumber).trim().toUpperCase(), [], mbls.filter(m => m.status !== 'Cancelled'));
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

    const vesselCheck = checkCarrierVesselMatch(selectedCarrier.scac, vesselVoyage, mblNumber, selectedCarrier.name);
    if (!vesselCheck.ok) {
      showToast('error', 'MBL SCAC / Vessel Carrier Mismatch (BRD2)', vesselCheck.warnings[0]);
      return;
    }

    const tempMbl: MBL = {
      id: editMbl?.id || draftId,
      mblNumber: mblNumber.trim().toUpperCase(),
      carrierName: selectedCarrier.name,
      carrierScac: selectedCarrier.scac,
      carrierBookingRef: bookingRef.trim().toUpperCase(),
      shipmentId: linkedShipmentId || undefined,
      vesselVoyage: vesselVoyage.trim(),
      pol: pol.trim(),
      pod: pod.trim(),
      etd: etd.trim(),
      eta: eta.trim(),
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
      uploadedCopy: uploadedCopy || undefined,
      consigneeAddress: consigneeAddress.trim() || undefined,
      notifyParty: notifyName.trim().toUpperCase() || undefined,
      notifyAddress: notifyAddress.trim() || undefined,
      shipperName: (mblShipper.trim() || (isImportMbl ? '' : (firmDetails?.legalName || firmDetails?.tradeName || ''))).toUpperCase(),
      consigneeName: (mblConsignee.trim() || (isImportMbl ? (firmDetails?.legalName || firmDetails?.tradeName || '') : '')).toUpperCase(),
      dateOfIssue: editMbl?.dateOfIssue || formatDateStandard(getSystemDate()).replace(/-/g, ' '),
      placeOfIssue: editMbl?.placeOfIssue || firmDetails?.city || pol.trim()
    };
    if (isEdit && editMbl) {
      // Fix 9 C4: an edit goes through editMBL (role check, reason after Issued, history old -> new).
      const { id: _id, reconciled: _r, ...updates } = tempMbl;
      if (editMBL(editMbl.id, updates, editReason)) { keepMblRead(tempMbl); onClose(); }
      return;
    }
    const reconCheck = reconcileMblRecord(tempMbl, hbls, mbls);
    const newMbl: MBL = { ...tempMbl, reconciled: reconCheck.isReconciled };

    // MBL2: a listed issue (carrier vs vessel, POD, weight ...) needs a Director's logged reason - same prompt the MBL page already uses
    const listedIssues = reconCheck.issues.filter(i => !/^No HBLs linked/i.test(i));
    let directorReason: string | undefined;
    if (listedIssues.length > 0) {
      // C11: in-app form (role checked, reason required and logged) instead of the browser prompt
      setOverrideAsk({ mbl: newMbl, issues: listedIssues });
      return;
    }

    addMBL(newMbl, directorReason);
    keepMblRead(newMbl);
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
                {isEdit ? `Edit MBL ${editMbl?.mblNumber}` : 'Record Carrier Master Bill of Lading (MBL)'}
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
          <div className="p-3 rounded-lg border border-[#26395A] bg-[#16263F]/60 space-y-1.5">
            <AiReadButton docKind="carrier_mbl" label="Read the line's MBL" module="mbl" recordId={draftId} onAccepted={applyMblRead} />
            {readNotes.map(n => <p key={n} className="text-[11px] text-amber-300">{n}</p>)}
          </div>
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

          {/* Link to a booking (job) of this company */}
          <div>
            <label className="block text-[#A8A299] mb-1 font-semibold">Link to Booking / Job</label>
            <select
              value={linkedShipmentId}
              onChange={e => handleLinkBooking(e.target.value)}
              className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2.5 text-[#F4EFE6]"
            >
              <option value="">— Not linked —</option>
              {shipments.filter(sh => !(sh as any).deleted_at).map(sh => (
                <option key={sh.id} value={sh.id}>
                  {sh.id}{(sh as any).bookingNo ? ` · ${(sh as any).bookingNo}` : ''}{sh.shipperName ? ` · ${sh.shipperName}` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Booking & Vessel */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Carrier Booking Reference *</label>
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

          {/* C2: parties (filled from the linked job; edit if needed; a blank one is warned about, never given placeholder text) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-mbl-parties>
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">{isImportMbl ? 'Shipper (overseas agent / origin forwarder)' : 'Shipper (your company)'}</label>
              <input type="text" value={mblShipper || (isImportMbl ? '' : (firmDetails?.legalName || ''))} onChange={e => setMblShipper(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2.5 text-[#F4EFE6] uppercase" />
              {isImportMbl && !mblShipper.trim() && <p className="text-amber-300 text-[10px] mt-1">No overseas agent on this job. Enter the shipper, or add the agent on the job.</p>}
            </div>
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">{isImportMbl ? 'Consignee (your company)' : 'Consignee (destination agent)'}</label>
              <input type="text" value={mblConsignee || (isImportMbl ? (firmDetails?.legalName || '') : '')} onChange={e => setMblConsignee(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2.5 text-[#F4EFE6] uppercase" />
              {!isImportMbl && !mblConsignee.trim() && <p className="text-amber-300 text-[10px] mt-1">{linkedShipmentId ? 'This job has no destination agent. The consignee stays blank until you enter one.' : 'Enter the destination agent, or link a booking that has one.'}</p>}
              <textarea rows={2} value={consigneeAddress} onChange={e => setConsigneeAddress(e.target.value)} placeholder="Consignee address" className="mt-1.5 w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" data-mbl-consignee-address />
              <select
                value=""
                onChange={e => {
                  const p = parties.find(x => x.id === e.target.value);
                  if (p) { setMblConsignee(p.name.toUpperCase()); setConsigneeAddress([p.address, p.city, p.country].filter(Boolean).join(', ')); }
                }}
                className="mt-1 w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-1.5 text-[11px] text-[#A8A299]"
                aria-label="Pick consignee from Party Master"
              >
                <option value="">Pick from Party Master…</option>
                {parties.filter(p => !p.deleted_at && !p.isSelf).map(p => <option key={p.id} value={p.id}>{p.name} ({p.type})</option>)}
              </select>
            </div>
          </div>

          {/* Fix 9 C4: notify party (name + address), printed on the MBL */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-mbl-notify>
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Notify party</label>
              <input type="text" value={notifyName} onChange={e => setNotifyName(e.target.value)} placeholder="e.g. SAME AS CONSIGNEE" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2.5 text-[#F4EFE6] uppercase" />
              <select
                value=""
                onChange={e => {
                  const p = parties.find(x => x.id === e.target.value);
                  if (p) { setNotifyName(p.name.toUpperCase()); setNotifyAddress([p.address, p.city, p.country].filter(Boolean).join(', ')); }
                }}
                className="mt-1 w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-1.5 text-[11px] text-[#A8A299]"
                aria-label="Pick notify party from Party Master"
              >
                <option value="">Pick from Party Master…</option>
                {parties.filter(p => !p.deleted_at && !p.isSelf).map(p => <option key={p.id} value={p.id}>{p.name} ({p.type})</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Notify party address</label>
              <textarea rows={3} value={notifyAddress} onChange={e => setNotifyAddress(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" />
            </div>
          </div>

          {/* Ports & Dates */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Port of Loading (Port Master)</label>
              <PortSelect value={pol} onChange={pt => setPol(portLabel(pt))} ariaLabel="Port of loading" />
            </div>
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Port of Discharge (Port Master)</label>
              <PortSelect value={pod} onChange={pt => setPod(portLabel(pt))} ariaLabel="Port of discharge" />
            </div>
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">ETD (Port of Loading)</label>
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
                const dups = toks.map(t => findActiveContainerConflicts(t, mblNumber, shipments.filter(sh => sh.id !== linkedShipmentId), mbls)).filter(c => c.hasConflict);
                if (bad.length === 0 && dups.length === 0) return null;
                return (
                  <div className="mt-1 space-y-0.5 text-[10px] font-semibold text-rose-400">
                    {bad.map(b => <div key={b.t}>{b.t}: {b.r.message}</div>)}
                    {dups.map((d, di) => <div key={di}>{d.message}</div>)}
                  </div>
                );
              })()}
              {(() => {
                const vc = checkCarrierVesselMatch(selectedCarrier.scac, vesselVoyage, mblNumber, selectedCarrier.name);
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
                  onChange={e => { setTotalTeu(Number(e.target.value)); setTeuTouched(true); }}
                  min={1}
                  className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Cargo gross (kg)</label>
                <input
                  type="number"
                  value={totalWeightKg}
                  onChange={e => { setTotalWeightKg(Number(e.target.value)); setWeightTouched(true); }}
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
            <div className="flex items-center justify-between mb-1 text-[10px] text-[#A8A299]">
              <span>Showing HBLs of the same vessel / voyage, POL, POD and direction, not on another MBL.</span>
              <label className="flex items-center gap-1 cursor-pointer">
                <input type="checkbox" checked={showAllHbls} onChange={e => setShowAllHbls(e.target.checked)} data-mbl-show-all />
                Show all
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2 max-h-36 overflow-y-auto p-2 bg-[#16263F] rounded-lg border border-[#26395A]" data-mbl-hbl-picker>
              {hblChoices.filter(c => c.fits || showAllHbls || selectedHbls.includes(c.hbl.hblNumber)).length === 0 && (
                <p className="col-span-2 text-[11px] text-[#6E6A64]">No HBL fits this MBL yet. Tick "Show all" to see the others and why they don't fit.</p>
              )}
              {hblChoices.filter(c => c.fits || showAllHbls || selectedHbls.includes(c.hbl.hblNumber)).map(({ hbl: h, fits, reasons }, idx) => {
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
                      {!fits && <span className="text-[10px] text-amber-300 block line-clamp-2" data-hbl-misfit>Doesn't fit: {reasons.join(', ')}</span>}
                    </div>
                    {isSelected && <Check className="w-4 h-4 text-[#E88B2A]" />}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Upload Carrier MBL Copy (MBL3) — Fix 9 C4: stored in Storage, opens in the preview */}
          <div className="bg-[#16263F] p-3 rounded-xl border border-[#26395A] space-y-2" data-mbl-upload>
            <div className="flex items-center justify-between gap-3">
              <div>
                <span className="block text-[#F4EFE6] font-semibold">Attach Official Carrier MBL PDF / Scan (Optional)</span>
                <span className="text-[10px] text-[#A8A299]">
                  {uploadedCopyName ? `Attached: ${uploadedCopyName}` : 'Attach original shipping line PDF for reconciliation'}
                </span>
              </div>
              <FileUploadField
                module="mbl"
                recordId={editMbl?.id || draftId}
                label={uploadedCopyName ? 'Change File' : 'Upload Copy'}
                allowed={['pdf', 'png', 'jpg', 'jpeg', 'webp']}
                onUploaded={ref => handleCarrierFileUploaded(ref)}
              />
            </div>
            {(uploadedCopy || uploadedCopyUrl) && (
              <FilePreview file={uploadedCopy || legacyFileRef(uploadedCopyUrl, uploadedCopyName || 'Carrier MBL')} height={240} compact />
            )}
          </div>

          {isEdit && editRule?.needsReason && (
            <div className="p-3 rounded-xl border border-amber-700/60 bg-amber-950/40" data-mbl-edit-reason>
              <label className="block text-amber-200 mb-1 font-semibold">Reason for the change * (this MBL is {editMbl?.status})</label>
              <input type="text" value={editReason} onChange={e => setEditReason(e.target.value)} placeholder="e.g. Carrier corrected the weight on the final MBL" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2.5 text-[#F4EFE6]" />
              <p className="text-[10px] text-[#A8A299] mt-1">Every changed field is listed in the MBL's history (old → new).</p>
            </div>
          )}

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
              {isEdit ? 'Save changes' : 'Save & Link Master B/L'}
            </button>
          </div>
        </form>
      </div>
      <OverrideReasonDialog
        open={!!overrideAsk}
        title={overrideAsk ? `MBL ${overrideAsk.mbl.mblNumber} has ${overrideAsk.issues.length} issue(s)` : ''}
        issues={overrideAsk?.issues || []}
        actionLabel="Save with Director override"
        allowed={can(currentUser, 'mbl.override')}
        onCancel={() => setOverrideAsk(null)}
        onConfirm={reason => {
          if (overrideAsk) { addMBL(overrideAsk.mbl, reason); keepMblRead(overrideAsk.mbl); }
          setOverrideAsk(null);
          onClose();
        }}
      />
    </div>
  );
};
