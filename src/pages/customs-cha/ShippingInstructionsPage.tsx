import { jobNumberOf } from '../../lib/jobNumber';
import { askYesNo } from '../../lib/questionDialog';
import { askText } from '../../lib/questionDialog';
import { useOpenRecord } from '../../utils/useOpenRecord';
import React, { useEffect, useState } from 'react';
import { getLoadedHs, loadHsList, onHsLoaded } from '../../lib/fullLists';
import { newRecordId } from '../../lib/recordIds';
import { useApp } from '../../context/AppContext';
import { ShippingInstruction } from '../../types/v4Types';
import { extractShippingInstructionFromText, SiExtractionResult } from '../../lib/siExtractor';
import { resolveUsesOfProduct } from '../../lib/usesOfProduct';
import { blankTypedSi, buildTypedSi, typedSiProblems, type TypedSiInput } from '../../lib/siTyped';
import { formatSystemTimestamp, auditTimeText } from '../../utils/systemClock';

/** Fix 11 A8 / R7: new SIs store an ISO time; older ones stored the text as shown. */
/** The names staff use for the fields read from an SI */
const SI_FIELD_NAMES: Record<string, string> = { shipperName: 'Shipper', consigneeName: 'Consignee', notifyParty: 'Notify party', pol: 'POL', pod: 'POD', cargoDescription: 'Cargo', hsCode: 'HS code', packageCount: 'Packages', equipmentSummary: 'Containers', vesselVoyage: 'Vessel / voyage', grossWeightKg: 'Gross weight (kg)', bookingRef: 'Booking', shipperGstin: 'Shipper GSTIN', shipperIec: 'Shipper IEC' };
const receivedText = (v: string | undefined) => (v ? auditTimeText(v) : '—');
import { PortSelect } from '../../components/common/PortSelect';
import { validateContainerLoadCapacity, validateContainerNo } from '../../lib/iso6346';
import { Modal } from '../../components/common/Modal';
import { extractSiFull, siFieldsFound, siStatusAfterRead, siStatusLabel } from '../../lib/siFull';
import { SiMoreFields } from './SiMoreFields';
import { FileUploadField } from '../../components/common/FileUploadField';
import { FilePreview } from '../../components/common/FilePreview';
import { readFileText } from '../../lib/fileText';
import { fileFromRef, uploadWorkspaceFile, type FileRef } from '../../lib/fileStore';
import { AiReadButton, type AcceptedRead } from '../../components/common/AiReadButton';
import { takeRead } from '../../lib/readHandoff';
import {
  FileText,
  MessageSquare,
  Globe,
  Mail,
  CheckCircle2,
  ArrowRight,
  Search,
  Filter,
  Plus,
  ArrowLeft,
  FileSpreadsheet,
  Layers,
  ChevronRight,
  ExternalLink
} from 'lucide-react';

export const ShippingInstructionsPage: React.FC = () => {
  // Fix 11 I2: "Uses of Product" reads the full HS list (loaded on demand); re-render once it arrives
  const [, setHsTick] = useState(0);
  useEffect(() => { if (!getLoadedHs()) void loadHsList(); return onHsLoaded(() => setHsTick(t => t + 1)); }, []);
  const {
    shippingInstructions,
    addShippingInstruction,
    updateShippingInstruction,
    convertSiToHblDraft,
    shipments,
    hbls,
    showToast,
    setActiveView,
    addAuditLog,
    addAiRead,
    currentUser,
  } = useApp();

  const [selectedSi, setSelectedSi] = useState<ShippingInstruction | null>(null);
  const [extractionReport, setExtractionReport] = useState<Record<string, SiExtractionResult>>({});
  const [draftReviewModal, setDraftReviewModal] = useState<{
    siId: string;
    shipmentId: string;
    mblNumber: string;
    shipperName: string;
    shipperAddress: string;
    consigneeText: string;
    notifyPartyText: string;
    pol: string;
    pod: string;
    oceanVessel: string;
    voyageNo: string;
    cargoDescription: string;
    hsCode: string;
    usesOfProduct: string;
    packageCountAndType: string;
    grossWeightKg: number;
    equipmentSummary: string;
    containerLines: string;
    // Fix 9 C3: the new SI fields, carried to the HBL draft
    marksAndNumbers: string;
    freightTerm: '' | 'Prepaid' | 'Collect';
    originalBls: number;
    placeOfReceipt: string;
    placeOfDelivery: string;
    volumeCbm: number;
    siLines: import('../../types/v4Types').SiContainerLine[];
  } | null>(null);
  // Fix 9 C3: problems found when saving the draft are listed on the page, one line each with the field to fix.
  const [reviewErrors, setReviewErrors] = useState<string[]>([]);
  const [filterChannel, setFilterChannel] = useState<'ALL' | 'WhatsApp' | 'Portal' | 'Email'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showNewSiModal, setShowNewSiModal] = useState(false);
  const [newChannel, setNewChannel] = useState<'WhatsApp' | 'Portal' | 'Email'>('WhatsApp');
  const [newSenderName, setNewSenderName] = useState('');
  const [newSenderContact, setNewSenderContact] = useState('');
  const [newRawText, setNewRawText] = useState('');
  // Round 11c (C7): a typed SI form (no paste needed) and the booking an SI is linked to.
  const [newMode, setNewMode] = useState<'paste' | 'typed'>('paste');
  const [newShipmentId, setNewShipmentId] = useState('');
  const [typedSi, setTypedSi] = useState<TypedSiInput>(blankTypedSi());
  // Fix 9 C3 (SI6): the SI file is uploaded to Storage under the SI's own id, so the id exists before the save.
  const [pendingSiId, setPendingSiId] = useState('');
  const [newAttachedFile, setNewAttachedFile] = useState<FileRef | null>(null);
  const [uploadNote, setUploadNote] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  const openNewSi = () => {
    setPendingSiId(`si-${Date.now()}`);
    setNewAttachedFile(null);
    setUploadNote(null);
    setShowNewSiModal(true);
  };
  const handleSiFileUploaded = async (ref: FileRef, file: File) => {
    setNewAttachedFile(ref);
    const read = await readFileText(file);
    if (read.ok && read.text.trim()) {
      setNewMode('paste');
      setNewRawText(read.text);
      setUploadNote({ tone: 'ok', text: `Read the text of ${ref.fileName}. Check it below, then save.` });
    } else {
      setUploadNote({ tone: 'warn', text: read.ok ? 'No text found in the file. Type the details or paste the text.' : read.error });
    }
  };
  // Round 11c fix 2 (Part 2.2): keep one row per booking id (no duplicate entries for different shippers).
  const exportBookings = (() => {
    const seen = new Set<string>();
    const out: any[] = [];
    for (const sh of shipments as any[]) {
      if (sh.deleted_at || sh.jobType === 'Import') continue;
      const key = (sh.id || sh.bookingNo || sh.referenceNo || '').toString().toUpperCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(sh);
    }
    return out;
  })();

  useOpenRecord(id => { // Fix 14 N1: one SI, from the search window or the job history
    const si = shippingInstructions.find(x => x.id === id); if (!si) return false;
    setFilterChannel('ALL'); setSearchQuery(si.siNumber); setSelectedSi(si); return true;
  });

  // Filtered SIs
  const filteredSis = shippingInstructions.filter(si => {
    const matchChannel = filterChannel === 'ALL' || si.channel === filterChannel;
    const matchQuery = si.senderName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      si.siNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (si.matchedShipmentId && si.matchedShipmentId.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchChannel && matchQuery;
  });

  // Deterministic source-only extractor (SI1: never invents entities or retains stale hallucinations absent from rawContent)
  const runStrictSiExtraction = (raw: string): { parsedData: NonNullable<ShippingInstruction['parsedData']>; report: SiExtractionResult; linkedShipmentId: string } => {
    // Fix 9 C3: the full SI reading (container lines, totals across lines, new fields, tidied commas).
    const full = extractSiFull(raw, shipments as any[]);
    const report = full.report;
    const legacyParsed: NonNullable<ShippingInstruction['parsedData']> = {
      shipperName: report.fields.shipperName.value || undefined,
      consigneeName: report.fields.consigneeName.value || undefined,
      notifyParty: report.fields.notifyParty.value || undefined,
      pol: report.fields.pol.value || undefined,
      pod: report.fields.pod.value || undefined,
      cargoDescription: report.fields.cargoDescription.value || undefined,
      hsCode: report.fields.hsCode.value || undefined,
      packageCount: report.fields.packageCount.value || undefined,
      equipmentSummary: report.fields.equipmentSummary.value || undefined,
      vesselVoyage: report.fields.vesselVoyage.value || undefined,
      grossWeightKg: report.fields.grossWeightKg.value > 0 ? report.fields.grossWeightKg.value : undefined,
      containers: report.containers.length > 0
        ? report.containers.map(c => ({ containerNumber: c.containerNumber, sealNumber: c.sealNumber, sizeType: c.sizeType }))
        : undefined,
    };
    const parsedData = { ...legacyParsed, ...full.parsedData };
    return { parsedData, report, linkedShipmentId: full.linkedShipmentId };
  };

  const handleRerunExtraction = (si: ShippingInstruction) => {
    const { parsedData, report, linkedShipmentId } = runStrictSiExtraction(si.rawContent || '');
    const confidence = report.overallConfidence;
    const found = siFieldsFound(parsedData);
    const nextSi: ShippingInstruction = {
      ...si,
      // Fix 9 C3: a converted or rejected SI keeps its status; otherwise Parsed / New by what was found.
      status: si.status === 'Converted to HBL Draft' || si.status === 'Rejected' ? si.status : siStatusAfterRead(parsedData),
      parsingConfidence: confidence,
      matchedShipmentId: si.matchedShipmentId || linkedShipmentId || undefined,
      parsedData: { ...parsedData, usesOfProduct: si.parsedData?.usesOfProduct ?? parsedData.usesOfProduct, shipperAddress: si.parsedData?.shipperAddress ?? parsedData.shipperAddress, consigneeAddress: si.parsedData?.consigneeAddress ?? parsedData.consigneeAddress, specialInstructions: si.parsedData?.specialInstructions ?? parsedData.specialInstructions },
    };
    setExtractionReport(prev => ({ ...prev, [si.id]: report }));
    updateShippingInstruction(si.id, nextSi);
    setSelectedSi(nextSi);
    showToast(
      found < 4 ? 'warning' : 'success',
      `Source Text Read (${found} fields found)`,
      `Fields absent from the SI were left empty for you to fill.${linkedShipmentId && !si.matchedShipmentId ? ` Linked to booking ${linkedShipmentId}.` : ''} Check every field before converting to a Draft HBL.`
    );
  };

  const handleUpdateSelectedSiField = (field: keyof NonNullable<ShippingInstruction['parsedData']>, value: any) => {
    if (!selectedSi) return;
    const nextParsed = { ...selectedSi.parsedData, [field]: value };
    const populatedFields = [
      nextParsed.shipperName,
      nextParsed.consigneeName,
      nextParsed.pol,
      nextParsed.pod,
      nextParsed.cargoDescription,
      nextParsed.grossWeightKg,
      nextParsed.equipmentSummary || (nextParsed.containers && nextParsed.containers.length > 0 ? 'YES' : ''),
      nextParsed.hsCode,
    ].filter(Boolean).length;
    const nextSi: ShippingInstruction = {
      ...selectedSi,
      parsingConfidence: Math.round((populatedFields / 8) * 100),
      parsedData: nextParsed
    };
    setSelectedSi(nextSi);
    updateShippingInstruction(selectedSi.id, { parsedData: nextParsed, parsingConfidence: nextSi.parsingConfidence });
  };

  const handleCreateDraft = (si: ShippingInstruction) => {
    if (si.status === 'Converted to HBL Draft') {
      showToast('warning', 'Already Converted', `This SI already generated Draft HBL ${si.convertedHblNo || si.matchedHblNumber || ''}.`);
      return;
    }
    const matchedShip = shipments.find(s => s.id === si.matchedShipmentId);
    const [vesselPart, voyPart] = (si.parsedData.vesselVoyage || '').split(/\/|Voy\.?/i).map(s => s.trim());
    setDraftReviewModal({
      siId: si.id,
      shipmentId: si.matchedShipmentId || '',
      mblNumber: matchedShip?.mblNo || '',
      shipperName: si.parsedData.shipperName || '',
      shipperAddress: si.parsedData.shipperAddress || '',
      consigneeText: si.parsedData.consigneeName || '',
      notifyPartyText: si.parsedData.notifyParty || 'SAME AS CONSIGNEE',
      pol: si.parsedData.pol || matchedShip?.polName || '',
      pod: si.parsedData.pod || matchedShip?.podName || '',
      oceanVessel: matchedShip?.vesselName || vesselPart || '',
      voyageNo: matchedShip?.voyageNumber || voyPart || '',
      cargoDescription: si.parsedData.cargoDescription || '',
      hsCode: si.parsedData.hsCode || '',
      usesOfProduct: si.parsedData.usesOfProduct || resolveUsesOfProduct('', si.parsedData.hsCode).toUpperCase(),
      packageCountAndType: si.parsedData.packageCount || '',
      grossWeightKg: Number(si.parsedData.grossWeightKg || 0),
      equipmentSummary: si.parsedData.equipmentSummary || '',
      containerLines: (si.parsedData.containers || []).map(c => c.containerNumber).join(', '),
      marksAndNumbers: si.parsedData.marksAndNumbers || '',
      freightTerm: si.parsedData.freightTerms || '',
      originalBls: si.parsedData.originalBls || 0,
      placeOfReceipt: si.parsedData.placeOfReceipt || '',
      placeOfDelivery: si.parsedData.placeOfDelivery || '',
      volumeCbm: Number(si.parsedData.volumeCbm || 0),
      siLines: si.parsedData.containerLines || [],
    });
    setReviewErrors([]);
  };

  const handleSaveReviewedHblDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftReviewModal) return;
    const rawCntrTokens = draftReviewModal.containerLines
      .split(/[\s,;]+/)
      .map(s => s.trim().toUpperCase())
      .filter(Boolean);

    const errors: string[] = [];
    if (!draftReviewModal.shipperName.trim()) errors.push('Shipper name: fill it in.');
    if (!draftReviewModal.consigneeText.trim()) errors.push('Consignee: fill it in.');
    if (!draftReviewModal.pol.trim()) errors.push('Port of loading (POL): fill it in.');
    if (!draftReviewModal.pod.trim()) errors.push('Port of discharge (POD): fill it in.');
    if (!draftReviewModal.cargoDescription.trim()) errors.push('Cargo description: fill it in.');
    if (!draftReviewModal.grossWeightKg || draftReviewModal.grossWeightKg <= 0) errors.push('Gross weight (KG): must be more than 0.');
    if (rawCntrTokens.length === 0 && !draftReviewModal.equipmentSummary.trim()) {
      errors.push('Container numbers or Equipment allocation: fill one of them.');
    }
    for (const c of rawCntrTokens) {
      const iso = validateContainerNo(c);
      if (!iso.valid) {
        errors.push(`Container numbers: ${c} ${iso.message}`);
      }
    }
    const eqSummary = draftReviewModal.equipmentSummary || '';
    const eqQtyMatch = eqSummary.match(/(\d+)\s*x/i);
    const eqCount = Math.max(rawCntrTokens.length, eqQtyMatch ? Number(eqQtyMatch[1]) : 1);
    const eqType = eqSummary.includes('20') ? "20'GP" : "40'HC";
    const capCheck = validateContainerLoadCapacity(eqType, eqCount, Number(draftReviewModal.grossWeightKg) || 0);
    if (!capCheck.valid && capCheck.error) {
      errors.push(`Gross weight (KG): ${capCheck.error}`);
    }

    setReviewErrors(errors);
    if (errors.length > 0) {
      showToast('error', 'Draft HBL not saved', `${errors.length} problem${errors.length === 1 ? '' : 's'} listed at the top of the form.`);
      return;
    }

    // Fix 14 T2: a draft HBL of the job is filled in; when the job's HBL is already issued a second one is made only on purpose
    const jobHbls = draftReviewModal.shipmentId ? hbls.filter(h => h.shipmentId === draftReviewModal.shipmentId && h.status !== 'Cancelled' && !(h as any).deleted_at) : [];
    if (jobHbls.length > 0 && !jobHbls.some(h => h.status === 'Draft')) {
      const again = await askYesNo({
        title: 'This job already has an HBL',
        message: `${draftReviewModal.shipmentId} already has ${jobHbls.map(h => `${h.hblNumber} (${h.status})`).join(', ')}. It stays as it is.\n\nMake one more HBL for this job from this SI?`,
        confirmLabel: 'Yes, make another HBL', cancelLabel: 'No, go back',
      });
      if (!again) return;
    }

    const parsedContainers = rawCntrTokens.map(code => {
      // Fix 9 C3: a container line from the SI gives this box its own seal, size, packages and weight.
      const line = draftReviewModal.siLines.find(l => l.containerNumber.toUpperCase() === code);
      return {
        containerNumber: code,
        // Fix 11 D7: the size is the SI line's own (else the job box's, filled in when converting); never guessed
        containerType: line?.sizeType || '',
        sealNumber: line?.sealNumber || '',
        // Fix 11 D7: a box with no weight of its own gets its share of the SI total when converting (adds up exactly)
        grossWeightKg: line?.grossKg || 0,
        packageCount: line?.packages ? String(line.packages) : '',
        packageDescription: line?.packageKind || '',
        volumeCbm: line?.cbm || 0,
      };
    });

    const hblNo = await convertSiToHblDraft(draftReviewModal.siId, {
      shipmentId: draftReviewModal.shipmentId || undefined,
      mblNumber: draftReviewModal.mblNumber || undefined,
      shipperName: draftReviewModal.shipperName.trim(),
      shipperAddress: draftReviewModal.shipperAddress.trim(),
      consigneeText: draftReviewModal.consigneeText.trim(),
      notifyPartyText: draftReviewModal.notifyPartyText.trim(),
      pol: draftReviewModal.pol.trim(),
      pod: draftReviewModal.pod.trim(),
      oceanVessel: draftReviewModal.oceanVessel.trim(),
      voyageNo: draftReviewModal.voyageNo.trim(),
      cargoDescription: draftReviewModal.cargoDescription.trim(),
      hsCodes: draftReviewModal.hsCode.trim() ? [draftReviewModal.hsCode.trim()] : undefined,
      usesOfProduct: draftReviewModal.usesOfProduct.trim() || undefined,
      packageCountAndType: draftReviewModal.packageCountAndType.trim() || draftReviewModal.equipmentSummary.trim(),
      grossWeightKg: draftReviewModal.grossWeightKg,
      equipmentSummary: draftReviewModal.equipmentSummary.trim(),
      containers: parsedContainers,
      marksAndNumbers: draftReviewModal.marksAndNumbers.trim() || undefined,
      freightTerm: draftReviewModal.freightTerm || undefined,
      numberOfOriginals: draftReviewModal.originalBls || undefined,
      placeOfReceipt: draftReviewModal.placeOfReceipt.trim() || undefined,
      placeOfDelivery: draftReviewModal.placeOfDelivery.trim() || undefined,
      measurementCbm: draftReviewModal.volumeCbm || undefined,
    });
    if (hblNo) {
      setDraftReviewModal(null);
      setSelectedSi(null);
      setActiveView('hbl');
    }
  };

  const handleSaveManualSi = async () => {
    if (!newSenderName.trim()) {
      showToast('error', 'Missing Information', 'Please provide the sender name.');
      return;
    }
    const id = pendingSiId || newRecordId('si');
    // Fix 11 B6: the SI number comes from the server when it is saved (after the checks below)
    const base = {
      id,
      siNumber: '',
      channel: newChannel,
      senderName: newSenderName.trim(),
      senderContact: newSenderContact || '',
      receivedAt: formatSystemTimestamp(), // C5: SI inbox shows date and time, not time only
      matchedShipmentId: newShipmentId || undefined,
      ...(newAttachedFile ? { attachedFile: newAttachedFile, attachedDocName: newAttachedFile.fileName } : {}),
    };
    let newSi: ShippingInstruction;
    if (newMode === 'typed') {
      const problems = typedSiProblems(typedSi);
      if (problems.length > 0) {
        showToast('error', 'Missing Information', `Please fill: ${problems.join(', ')}.`);
        return;
      }
      const built = buildTypedSi(typedSi);
      newSi = { ...base, status: 'Parsed', rawContent: built.rawContent, parsingConfidence: 100, parsedData: built.parsedData } as ShippingInstruction;
    } else {
      if (!newRawText.trim()) {
        showToast('error', 'Missing Information', 'Please paste the SI content, or switch to "Type the SI".');
        return;
      }
      const { parsedData, report, linkedShipmentId } = runStrictSiExtraction(newRawText);
      newSi = {
        ...base,
        matchedShipmentId: base.matchedShipmentId || linkedShipmentId || undefined,
        status: siStatusAfterRead(parsedData),
        rawContent: newRawText,
        parsingConfidence: report.overallConfidence,
        parsedData,
      } as ShippingInstruction;
      setExtractionReport(prev => ({ ...prev, [id]: report }));
    }
    if (!(await addShippingInstruction(newSi))) return;
    setShowNewSiModal(false);
    setNewSenderName('');
    setNewSenderContact('');
    setNewRawText('');
    setNewShipmentId('');
    setTypedSi(blankTypedSi());
    setNewAttachedFile(null);
    setUploadNote(null);
    setPendingSiId('');
    setSelectedSi(newSi);
  };

  // Fix 13 A4: an SI file read (by AI, or free from its text) and accepted becomes an SI through the same add path
  const createSiFromRead = async (read: AcceptedRead) => {
    const rec = read.lib.siReadToRecord(read.fields);
    const id = newRecordId('si');
    let ref = read.fileRef;
    if (!ref && read.file) {
      const up = await uploadWorkspaceFile(read.file, { module: 'si', recordId: id, uploadedBy: currentUser.name });
      if (up.ok) ref = up.ref;
    }
    const linked = linkedJobOf(rec.parsedData.bookingNo);
    const saved = await addShippingInstruction({
      id, siNumber: '', channel: 'Email', senderName: rec.senderName || read.source, senderContact: '', receivedAt: formatSystemTimestamp(), matchedShipmentId: linked,
      ...(ref ? { attachedFile: ref, attachedDocName: ref.fileName } : {}),
      status: siStatusAfterRead(rec.parsedData as any), rawContent: rec.rawContent, parsingConfidence: read.leftCount ? 90 : 100, parsedData: rec.parsedData,
    } as ShippingInstruction);
    if (!saved) return;
    addAiRead(read.lib.buildReadRecord('shipping_instruction', read.fields, { method: read.method, source: read.source, siId: saved.id, ...(linked ? { shipmentId: linked } : {}) }));
    showToast('success', `${read.acceptedCount} fields filled from the SI`, `${read.leftCount ? `${read.leftCount} need a look. ` : ''}${linked ? 'Linked to its booking. ' : ''}Next: make the HBL draft.`);
    setSelectedSi(saved);
  };
  /** The job with this booking number, only when exactly one has it. */
  const linkedJobOf = (bookingNo?: string): string | undefined => {
    const k = String(bookingNo || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const hits = k ? shipments.filter(s => !(s as any).deleted_at && String(s.bookingNo || '').toUpperCase().replace(/[^A-Z0-9]/g, '') === k) : [];
    return hits.length === 1 ? hits[0].id : undefined;
  };
  // The uploaded file of an SI already in the inbox (from the portal, or saved without reading)
  const readSavedSi = (si: ShippingInstruction, read: AcceptedRead) => {
    const rec = read.lib.siReadToRecord(read.fields);
    const parsedData = { ...(si.parsedData || {}), ...rec.parsedData } as ShippingInstruction['parsedData'];
    const updates: Partial<ShippingInstruction> = { parsedData, status: siStatusAfterRead(parsedData), parsingConfidence: read.leftCount ? 90 : 100, ...(String(si.rawContent || '').trim() ? {} : { rawContent: rec.rawContent }) };
    updateShippingInstruction(si.id, updates);
    addAiRead(read.lib.buildReadRecord('shipping_instruction', read.fields, { method: read.method, source: read.source, siId: si.id, ...(si.matchedShipmentId ? { shipmentId: si.matchedShipmentId } : {}) }));
    showToast('success', `${read.acceptedCount} fields filled from the SI`, read.leftCount ? `${read.leftCount} need a look.` : 'Next: make the HBL draft.');
    setSelectedSi({ ...si, ...updates });
  };
  useEffect(() => { const r = takeRead('shipping_instruction'); if (r) void createSiFromRead(r); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 sm:p-5 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-[#E88B2A]/20 text-[#E88B2A]">
              <FileText className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-xl font-display font-black text-[#F4EFE6] tracking-tight">
                Shipping Instructions (SI) Inbox
              </h1>
              <p className="text-xs text-[#A8A299]">
                Shipping instructions from WhatsApp, e-mail and the customer portal. Check one, then start the HBL from it.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-start gap-2">
          <AiReadButton docKind="shipping_instruction" label="Read an SI file" module="si" recordId="inbox" compact onAccepted={r => { void createSiFromRead(r); }}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#E88B2A]/60 font-bold text-xs disabled:opacity-40" />
          <button
            onClick={openNewSi}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Add Shipping Instruction</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Total SIs Received</span>
            <span className="p-1.5 rounded-lg bg-sky-950/60 text-sky-400">
              <FileText className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-[#F4EFE6] font-mono">{shippingInstructions.length}</span>
          <span className="text-[11px] text-[#A8A299] block mt-1">Across all 3 channels</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">WhatsApp Channel</span>
            <span className="p-1.5 rounded-lg bg-emerald-950/60 text-emerald-400">
              <MessageSquare className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-emerald-400 font-mono">
            {shippingInstructions.filter(s => s.channel === 'WhatsApp').length}
          </span>
          <span className="text-[11px] text-emerald-300/80 block mt-1">Logged from each intake channel</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Customer Portal</span>
            <span className="p-1.5 rounded-lg bg-purple-950/60 text-purple-400">
              <Globe className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-purple-400 font-mono">
            {shippingInstructions.filter(s => s.channel === 'Portal').length}
          </span>
          <span className="text-[11px] text-purple-300/80 block mt-1">Shipper direct submissions</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Converted to Draft HBL</span>
            <span className="p-1.5 rounded-lg bg-teal-950/60 text-teal-400">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-teal-400 font-mono">
            {shippingInstructions.filter(s => s.status === 'Converted to HBL Draft').length}
          </span>
          {/* Round 11c fix 2 (Part 1.14): show the real parse rate, never a fixed 100% claim. */}
          <span className="text-[11px] text-[#A8A299] block mt-1">{(() => {
            const total = shippingInstructions.length;
            const parsed = shippingInstructions.filter(s => s.status === 'Converted to HBL Draft').length;
            if (total === 0) return 'No SI records yet';
            const pct = Math.round((parsed / total) * 100);
            return `${pct}% turned into an HBL draft`;
          })()}</span>
        </div>
      </div>

      {/* Screen 2: Side-by-Side Parser View */}
      {selectedSi ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between bg-[#16263F] border border-[#26395A] rounded-xl p-3 sm:p-4">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setSelectedSi(null)}
                className="p-1.5 rounded-lg bg-[#0F1D33] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A]"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-[#F4EFE6] font-mono">
                    {selectedSi.siNumber}
                  </h2>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                    selectedSi.channel === 'WhatsApp' ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' :
                    selectedSi.channel === 'Portal' ? 'bg-purple-950 text-purple-300 border border-purple-800' :
                    'bg-sky-950 text-sky-300 border border-sky-800'
                  }`}>
                    {selectedSi.channel}
                  </span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#0A1628] text-amber-300 border border-[#26395A]">
                    {siStatusLabel(selectedSi.status)}
                  </span>
                </div>
                <p className="text-xs text-[#A8A299]">
                  From: <strong className="text-[#F4EFE6]">{selectedSi.senderName}</strong>{selectedSi.senderContact ? ` (${selectedSi.senderContact})` : ''} &bull; Received: {receivedText(selectedSi.receivedAt)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                data-si-reject
                onClick={async () => {
                  const reason = await askText({ title: `Reject ${selectedSi.siNumber}?`, message: 'The reason is kept in the history.', confirmLabel: 'Reject SI', tone: 'danger', input: { label: 'Why is it rejected?', multiline: true, check: v => (v ? '' : 'Type why the SI is rejected.') } });
                  if (reason === null) return;
                  const next = { ...selectedSi, status: 'Rejected' as const };
                  updateShippingInstruction(selectedSi.id, { status: 'Rejected' });
                  addAuditLog('Rejected SI', 'Shipping Instructions', selectedSi.siNumber, reason.trim(), siStatusLabel(selectedSi.status), 'Rejected');
                  setSelectedSi(next);
                }}
                disabled={selectedSi.status === 'Converted to HBL Draft' || selectedSi.status === 'Rejected'}
                title={selectedSi.status === 'Converted to HBL Draft' ? 'Already converted to an HBL draft' : selectedSi.status === 'Rejected' ? 'Already rejected' : 'Reject this SI'}
                className="px-3 py-2 rounded-xl border border-rose-800 text-rose-300 hover:bg-rose-950/60 disabled:opacity-40 disabled:cursor-not-allowed font-bold text-xs"
              >
                Reject SI
              </button>
              <button
                onClick={() => handleCreateDraft(selectedSi)}
                disabled={selectedSi.status === 'Converted to HBL Draft'}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs shadow-md shadow-emerald-600/20"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{selectedSi.status === 'Converted to HBL Draft' ? `Converted (${selectedSi.convertedHblNo})` : 'Confirm & Create Draft HBL'}</span>
              </button>
            </div>
          </div>

          {/* Side by Side Panel */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Left: Original Raw Content */}
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 flex flex-col justify-between">
              <div>
                <div className="flex justify-between items-center mb-3 pb-2 border-b border-[#1C2D4A]">
                  <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-[#E88B2A]" />
                    <span>Original Received SI Document / Text</span>
                  </h3>
                  {selectedSi.attachedDocName && (
                    <span className="text-[10px] text-sky-400 font-mono bg-sky-950/60 px-2 py-0.5 rounded border border-sky-800">
                      {selectedSi.attachedDocName}
                    </span>
                  )}
                </div>
                {selectedSi.attachedFile && siStatusLabel(selectedSi.status) !== 'Converted' && (
                  <AiReadButton docKind="shipping_instruction" label="Read the attached file" module="si" recordId={selectedSi.id}
                    existing={{ ref: selectedSi.attachedFile, getFile: () => fileFromRef(selectedSi.attachedFile) }} onAccepted={r => readSavedSi(selectedSi, r)} />
                )}
                {selectedSi.attachedFile && (
                  <div className="mb-3" data-si-attached-file>
                    <FilePreview file={selectedSi.attachedFile} height={320} />
                  </div>
                )}
                <div className="bg-[#0A1628] p-3 rounded-lg border border-[#1C2D4A] font-mono text-xs text-zinc-300 whitespace-pre-wrap leading-relaxed max-h-[400px] overflow-y-auto">
                  {selectedSi.rawContent}
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-[#1C2D4A] text-xs text-[#A8A299]">
                <label className="block text-[10px] uppercase font-bold mb-1">Linked booking</label>
                <select
                  aria-label="Linked booking"
                  value={selectedSi.matchedShipmentId || ''}
                  onChange={e => {
                    const v = e.target.value || undefined;
                    setSelectedSi({ ...selectedSi, matchedShipmentId: v });
                    updateShippingInstruction(selectedSi.id, { matchedShipmentId: v });
                  }}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                >
                  <option value="">{exportBookings.length === 0 ? '— No bookings yet —' : '— Not linked to a booking —'}</option>
                  {exportBookings.map((sh: any) => (
                    <option key={sh.id} value={sh.id}>{jobNumberOf(sh)}{sh.bookingNo ? ` · ${sh.bookingNo}` : ''}{sh.shipperName ? ` · ${sh.shipperName}` : ''}</option>
                  ))}
                </select>
              </div>

              <div className="mt-3 pt-3 border-t border-[#1C2D4A] flex justify-between items-center text-xs text-[#A8A299]">
                <span>Channel: <strong>{selectedSi.channel}</strong></span>
                <button
                  onClick={() => handleRerunExtraction(selectedSi)}
                  className="flex items-center gap-1 text-[#E88B2A] hover:underline font-semibold"
                >
                  <span>Re-run field extraction</span>
                </button>
              </div>
            </div>

            {/* Right: Structured AI Extracted Fields */}
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 flex flex-col justify-between">
              <div>
                <div className="flex justify-between items-center mb-3 pb-2 border-b border-[#1C2D4A]">
                  <h3 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                    <span>Extracted Structured Fields</span>
                  </h3>
                  <span className="text-[10px] font-bold text-emerald-300 bg-emerald-950 px-2 py-0.5 rounded border border-emerald-800">
                    Fields found: {siFieldsFound(selectedSi.parsedData)}
                  </span>
                </div>

                <div className="space-y-2.5 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-[#16263F] p-2.5 rounded-lg border border-[#26395A]">
                      <label className="text-[10px] text-[#A8A299] block uppercase font-bold mb-1">Shipper / Exporter *</label>
                      <input
                        type="text"
                        value={selectedSi.parsedData.shipperName || ''}
                        onChange={e => handleUpdateSelectedSiField('shipperName', e.target.value)}
                        placeholder="Not found in SI — enter shipper"
                        className="w-full bg-[#0A1628] border border-[#26395A] rounded px-2 py-1 font-semibold text-[#F4EFE6]"
                      />
                    </div>
                    <div className="bg-[#16263F] p-2.5 rounded-lg border border-[#26395A]">
                      <label className="text-[10px] text-[#A8A299] block uppercase font-bold mb-1">Consignee *</label>
                      <input
                        type="text"
                        value={selectedSi.parsedData.consigneeName || ''}
                        onChange={e => handleUpdateSelectedSiField('consigneeName', e.target.value)}
                        placeholder="Not found in SI — enter consignee"
                        className="w-full bg-[#0A1628] border border-[#26395A] rounded px-2 py-1 font-semibold text-[#F4EFE6]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-[#16263F] p-2.5 rounded-lg border border-[#26395A]">
                      <label className="text-[10px] text-[#A8A299] block uppercase font-bold mb-1">Port of Loading *</label>
                      <input
                        type="text"
                        value={selectedSi.parsedData.pol || ''}
                        onChange={e => handleUpdateSelectedSiField('pol', e.target.value)}
                        placeholder="Not found in SI — enter POL"
                        className="w-full bg-[#0A1628] border border-[#26395A] rounded px-2 py-1 font-semibold text-[#F4EFE6]"
                      />
                    </div>
                    <div className="bg-[#16263F] p-2.5 rounded-lg border border-[#26395A]">
                      <label className="text-[10px] text-[#A8A299] block uppercase font-bold mb-1">Port of Discharge *</label>
                      <input
                        type="text"
                        value={selectedSi.parsedData.pod || ''}
                        onChange={e => handleUpdateSelectedSiField('pod', e.target.value)}
                        placeholder="Not found in SI — enter POD"
                        className="w-full bg-[#0A1628] border border-[#26395A] rounded px-2 py-1 font-semibold text-sky-400"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2 bg-[#16263F] p-2.5 rounded-lg border border-[#26395A]">
                      <label className="text-[10px] text-[#A8A299] block uppercase font-bold mb-1">Cargo Description *</label>
                      <input
                        type="text"
                        value={selectedSi.parsedData.cargoDescription || ''}
                        onChange={e => handleUpdateSelectedSiField('cargoDescription', e.target.value)}
                        placeholder="Not found in SI — enter cargo description"
                        className="w-full bg-[#0A1628] border border-[#26395A] rounded px-2 py-1 font-semibold text-[#F4EFE6]"
                      />
                    </div>
                    <div className="bg-[#16263F] p-2.5 rounded-lg border border-[#26395A]">
                      <label className="text-[10px] text-[#A8A299] block uppercase font-bold mb-1">HS Code</label>
                      <input
                        type="text"
                        value={selectedSi.parsedData.hsCode || ''}
                        onChange={e => handleUpdateSelectedSiField('hsCode', e.target.value)}
                        placeholder="e.g. 69072100"
                        className="w-full bg-[#0A1628] border border-[#26395A] rounded px-2 py-1 font-mono text-[#F4EFE6]"
                      />
                    </div>
                  </div>

                  <div className="bg-[#16263F] p-2.5 rounded-lg border border-[#26395A]" data-si-uses-of-product>
                    <label className="text-[10px] text-[#A8A299] block uppercase font-bold mb-1">Uses of Product</label>
                    <input
                      type="text"
                      value={selectedSi.parsedData.usesOfProduct ?? resolveUsesOfProduct('', selectedSi.parsedData.hsCode).toUpperCase()}
                      onChange={e => handleUpdateSelectedSiField('usesOfProduct', e.target.value.toUpperCase())}
                      placeholder="Filled from the HS code description; edit if needed"
                      className="w-full bg-[#0A1628] border border-[#26395A] rounded px-2 py-1 font-semibold text-[#F4EFE6]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-[#16263F] p-2.5 rounded-lg border border-[#26395A]">
                      <label className="text-[10px] text-[#A8A299] block uppercase font-bold mb-1">Gross Weight (KG) *</label>
                      <input
                        type="number"
                        value={selectedSi.parsedData.grossWeightKg || ''}
                        onChange={e => handleUpdateSelectedSiField('grossWeightKg', Number(e.target.value))}
                        placeholder="Missing weight"
                        className="w-full bg-[#0A1628] border border-[#26395A] rounded px-2 py-1 font-mono font-bold text-[#F4EFE6]"
                      />
                    </div>
                    <div className="bg-[#16263F] p-2.5 rounded-lg border border-[#26395A]">
                      <label className="text-[10px] text-[#A8A299] block uppercase font-bold mb-1">Packages</label>
                      <input
                        type="text"
                        value={selectedSi.parsedData.packageCount || ''}
                        onChange={e => handleUpdateSelectedSiField('packageCount', e.target.value)}
                        placeholder="Not found in SI"
                        className="w-full bg-[#0A1628] border border-[#26395A] rounded px-2 py-1 font-semibold text-[#F4EFE6]"
                      />
                    </div>
                  </div>

                  <SiMoreFields
                    parsed={selectedSi.parsedData}
                    onChange={(field, value) => handleUpdateSelectedSiField(field, value)}
                    disabled={selectedSi.status === 'Converted to HBL Draft'}
                  />

                  {selectedSi.parsedData.equipmentSummary && (
                    <div className="bg-[#16263F] p-2.5 rounded-lg border border-[#26395A]">
                      <span className="text-[10px] text-[#A8A299] block uppercase font-bold mb-1">Container / Equipment Allocation (Extracted)</span>
                      <p className="font-mono text-xs text-amber-300 font-bold">{selectedSi.parsedData.equipmentSummary}</p>
                    </div>
                  )}

                  {(() => {
                    const activeReport = extractionReport[selectedSi.id] || extractShippingInstructionFromText(selectedSi.rawContent || '');
                    const badCntrs = activeReport.containers.filter(c => !c.isoValid);
                    return (
                      <div className="space-y-2">
                        {!activeReport.weightCapacityCheck.valid && activeReport.weightCapacityCheck.error && (
                          <div className="bg-rose-950/60 border border-rose-700 rounded-lg p-2.5 text-[11px] text-rose-200 font-semibold">
                            Too heavy for the box: {activeReport.weightCapacityCheck.error}
                          </div>
                        )}
                        {badCntrs.length > 0 && (
                          <div className="bg-rose-950/60 border border-rose-700 rounded-lg p-2.5 text-[11px] text-rose-200 font-mono">
                            Check these container numbers: {badCntrs.map(c => `${c.containerNumber} (${c.isoMessage})`).join(' | ')}
                          </div>
                        )}
                        <div className="bg-[#0A1628] p-2.5 rounded-lg border border-[#26395A] space-y-1 text-[10px]">
                          <span className="font-bold text-sky-400 uppercase block">Where each value came from</span>
                          {Object.entries(activeReport.fields)
                            .filter(([, f]) => f.value)
                            .map(([k, f]) => (
                              <div key={k} className="flex justify-between gap-2 font-mono text-zinc-300">
                                <span>{SI_FIELD_NAMES[k] || k}: <strong className="text-emerald-300">{String(f.value)}</strong></span>
                                <span className="text-zinc-500">"{f.sourceSpan}"</span>
                              </div>
                            ))}
                        </div>
                      </div>
                    );
                  })()}

                  {selectedSi.parsedData.containers && selectedSi.parsedData.containers.length > 0 && (
                    <div className="bg-[#16263F] p-2.5 rounded-lg border border-[#26395A]">
                      <span className="text-[10px] text-[#A8A299] block uppercase font-bold mb-1">Stuffed Containers:</span>
                      <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                        {selectedSi.parsedData.containers.map((c, idx) => (
                          <span key={idx} className="px-2 py-0.5 rounded bg-[#0A1628] border border-[#26395A] text-amber-300">
                            {c.containerNumber} ({c.sizeType}) {c.sealNumber ? `/ ${c.sealNumber}` : ''}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-[#1C2D4A] flex justify-end">
                <button
                  onClick={() => handleCreateDraft(selectedSi)}
                  disabled={selectedSi.status === 'Converted to HBL Draft'}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs"
                >
                  <span>{selectedSi.status === 'Converted to HBL Draft' ? `Converted (${selectedSi.convertedHblNo || selectedSi.matchedHblNumber})` : 'Review & Create HBL Draft'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Screen 1: SI Inbox Table */
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0F1D33] border border-[#26395A] rounded-xl p-3">
            <div className="flex items-center gap-1 p-1 bg-[#16263F] rounded-lg">
              <button
                onClick={() => setFilterChannel('ALL')}
                className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors ${
                  filterChannel === 'ALL' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
                }`}
              >
                All Channels ({shippingInstructions.length})
              </button>
              <button
                onClick={() => setFilterChannel('WhatsApp')}
                className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors flex items-center gap-1 ${
                  filterChannel === 'WhatsApp' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
                }`}
              >
                <MessageSquare className="w-3 h-3 text-emerald-400" />
                <span>WhatsApp</span>
              </button>
              <button
                onClick={() => setFilterChannel('Portal')}
                className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors flex items-center gap-1 ${
                  filterChannel === 'Portal' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
                }`}
              >
                <Globe className="w-3 h-3 text-purple-400" />
                <span>Customer Portal</span>
              </button>
              <button
                onClick={() => setFilterChannel('Email')}
                className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors flex items-center gap-1 ${
                  filterChannel === 'Email' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
                }`}
              >
                <Mail className="w-3 h-3 text-sky-400" />
                <span>E-mail</span>
              </button>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#A8A299]" />
              <input
                type="text"
                placeholder="Search SI, sender, shipment..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full sm:w-64 pl-9 pr-3 py-1.5 text-xs bg-[#16263F] border border-[#26395A] rounded-lg text-[#F4EFE6] placeholder-[#6E6A64] focus:outline-none focus:border-[#E88B2A]"
              />
            </div>
          </div>

          {/* Table */}
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0A1628] text-[#A8A299] border-b border-[#1C2D4A] font-semibold text-[11px]">
                  <tr>
                    <th className="p-3.5">SI Reference</th>
                    <th className="p-3.5">Channel</th>
                    <th className="p-3.5">Sender &amp; Contact</th>
                    <th className="p-3.5">Received Time</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5">Fields found</th>
                    <th className="p-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1C2D4A] text-[#F4EFE6]">
                  {filteredSis.length === 0 && (
                    <tr><td colSpan={7} className="p-8 text-center text-xs text-[#A8A299]">
                      {shippingInstructions.length === 0 ? 'No shipping instructions yet. Read an SI file, add one by hand, or let customers send them from the portal.' : 'No shipping instruction matches this search.'}
                    </td></tr>
                  )}
                  {filteredSis.map(si => (
                    <tr key={si.id} className="hover:bg-[#16263F]/50 transition-colors">
                      <td className="p-3.5">
                        <span className="font-bold text-[#E88B2A] font-mono block">{si.siNumber}</span>
                        {si.matchedShipmentId && (
                          <span className="text-[10px] text-[#A8A299] block">Job: {si.matchedShipmentId}</span>
                        )}
                      </td>

                      <td className="p-3.5">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          si.channel === 'WhatsApp' ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' :
                          si.channel === 'Portal' ? 'bg-purple-950 text-purple-300 border border-purple-800' :
                          'bg-sky-950 text-sky-300 border border-sky-800'
                        }`}>
                          {si.channel}
                        </span>
                      </td>

                      <td className="p-3.5">
                        <span className="font-semibold block">{si.senderName}</span>
                        <span className="text-[10px] text-[#A8A299] block font-mono">{si.senderContact}</span>
                      </td>

                      <td className="p-3.5 font-mono text-[#A8A299]">
                        {receivedText(si.receivedAt)}
                      </td>

                      <td className="p-3.5">
                        <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          si.status === 'Converted to HBL Draft'
                            ? 'bg-teal-950 text-teal-300 border border-teal-800'
                            : si.status === 'Parsed'
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                            : 'bg-amber-950 text-amber-300 border border-amber-800'
                        }`}>
                          {siStatusLabel(si.status)}
                        </span>
                      </td>

                      <td className="p-3.5 font-mono">
                        <span className="text-emerald-400 font-bold">{siFieldsFound(si.parsedData)}</span>
                      </td>

                      <td className="p-3.5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => setSelectedSi(si)}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs"
                          >
                            <span>Review</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Manual SI Ingestion Modal */}
      {showNewSiModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl w-full max-w-lg p-6 space-y-4 shadow-2xl">
            <div className="flex justify-between items-center pb-2 border-b border-[#1C2D4A]">
              <h3 className="font-bold text-sm text-[#F4EFE6] uppercase tracking-wider">
                Add a Shipping Instruction
              </h3>
              <button onClick={() => setShowNewSiModal(false)} className="text-[#A8A299] hover:text-[#F4EFE6]">
                &times;
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[#A8A299] block mb-1">Intake Channel:</label>
                  <select
                    value={newChannel}
                    onChange={e => setNewChannel(e.target.value as any)}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                  >
                    <option value="WhatsApp">WhatsApp</option>
                    <option value="Portal">Customer Portal</option>
                    <option value="Email">E-mail</option>
                  </select>
                </div>
                <div>
                  <label className="text-[#A8A299] block mb-1">Sender Name / Company:</label>
                  <input
                    type="text"
                    placeholder="Sender / company name"
                    value={newSenderName}
                    onChange={e => setNewSenderName(e.target.value)}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                  />
                </div>
              </div>

              <div>
                <label className="text-[#A8A299] block mb-1">Contact Phone / Email:</label>
                <input
                  type="text"
                  placeholder="Phone or email of the sender"
                  value={newSenderContact}
                  onChange={e => setNewSenderContact(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>

              <div>
                <label className="text-[#A8A299] block mb-1">Link to booking (optional):</label>
                <select
                  aria-label="Link this SI to a booking"
                  value={newShipmentId}
                  onChange={e => setNewShipmentId(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                >
                  <option value="">{exportBookings.length === 0 ? '— No bookings yet —' : '— Select the booking —'}</option>
                  {exportBookings.map((sh: any) => (
                    <option key={sh.id} value={sh.id}>{jobNumberOf(sh)}{sh.bookingNo ? ` · ${sh.bookingNo}` : ''}{sh.shipperName ? ` · ${sh.shipperName}` : ''}</option>
                  ))}
                </select>
              </div>

              <div className="p-2.5 rounded-lg bg-[#16263F] border border-[#26395A] space-y-1.5" data-si-upload>
                <FileUploadField
                  module="si"
                  recordId={pendingSiId || 'si-new'}
                  label="Upload SI file"
                  allowed={['pdf', 'xlsx', 'xls', 'csv', 'txt', 'eml']}
                  onUploaded={(ref, file) => { void handleSiFileUploaded(ref, file); }}
                />
                <p className="text-[10px] text-[#A8A299]">PDF, Excel, CSV, TXT or e-mail (.eml). The text is read in your browser and filled into the box below; the file stays attached to the SI.</p>
                {newAttachedFile && <p className="text-[10px] text-sky-300">Attached: {newAttachedFile.fileName}</p>}
                {uploadNote && (
                  <p className={`text-[11px] ${uploadNote.tone === 'ok' ? 'text-emerald-300' : 'text-amber-300'}`} data-si-upload-note>{uploadNote.text}</p>
                )}
              </div>

              <div className="flex gap-2" role="tablist" aria-label="How to enter the SI">
                <button type="button" onClick={() => setNewMode('paste')} className={`px-3 py-1.5 rounded-lg font-semibold border ${newMode === 'paste' ? 'bg-[#E88B2A] text-[#0A1628] border-[#E88B2A]' : 'bg-[#16263F] text-[#A8A299] border-[#26395A]'}`}>Paste text</button>
                <button type="button" onClick={() => setNewMode('typed')} className={`px-3 py-1.5 rounded-lg font-semibold border ${newMode === 'typed' ? 'bg-[#E88B2A] text-[#0A1628] border-[#E88B2A]' : 'bg-[#16263F] text-[#A8A299] border-[#26395A]'}`}>Type the SI</button>
              </div>

              {newMode === 'paste' ? (
                <div>
                  <label className="text-[#A8A299] block mb-1">Shipping Instruction Text / Body:</label>
                  <textarea
                    rows={6}
                    placeholder="Paste shipper message with containers, marks, weights..."
                    value={newRawText}
                    onChange={e => setNewRawText(e.target.value)}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                  />
                </div>
              ) : (
                <div data-si-typed-form className="grid grid-cols-2 gap-3">
                  {([
                    ['shipperName', 'Shipper / Exporter *'],
                    ['consigneeName', 'Consignee *'],
                    ['cargoDescription', 'Cargo description'],
                    ['hsCode', 'HS code'],
                    ['usesOfProduct', 'Uses of Product'],
                    ['packageCount', 'Package count (e.g. 2,400 BAGS)'],
                    ['grossWeightKg', 'Gross weight (KG)'],
                    ['equipmentSummary', "Equipment (e.g. 2 x 20'GP)"],
                    ['vesselVoyage', 'Vessel / Voyage'],
                  ] as Array<[keyof TypedSiInput, string]>).map(([key, label]) => (
                    <div key={key}>
                      <label className="text-[#A8A299] block mb-1">{label}</label>
                      <input
                        type={key === 'grossWeightKg' ? 'number' : 'text'}
                        value={String((typedSi as any)[key] ?? '')}
                        onChange={e => setTypedSi(prev => ({ ...prev, [key]: e.target.value }))}
                        className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                      />
                    </div>
                  ))}
                  <div>
                    <label className="text-[#A8A299] block mb-1">Port of loading *</label>
                    <PortSelect ariaLabel="SI port of loading" value={typedSi.pol} onChange={pt => setTypedSi(prev => ({ ...prev, pol: pt.name }))} onClear={() => setTypedSi(prev => ({ ...prev, pol: '' }))} />
                  </div>
                  <div>
                    <label className="text-[#A8A299] block mb-1">Port of discharge *</label>
                    <PortSelect ariaLabel="SI port of discharge" value={typedSi.pod} onChange={pt => setTypedSi(prev => ({ ...prev, pod: pt.name }))} onClear={() => setTypedSi(prev => ({ ...prev, pod: '' }))} />
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowNewSiModal(false)}
                className="px-3.5 py-1.5 rounded-lg bg-[#16263F] text-xs font-semibold text-[#A8A299]"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveManualSi}
                className="px-4 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs"
              >
                {newMode === 'typed' ? 'Save SI' : 'Save & Extract Fields'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* SI2: Editable Draft HBL Review Modal (Links Booking, validates Containers/Weights/Ports) */}
      <Modal
        isOpen={Boolean(draftReviewModal)}
        onClose={() => setDraftReviewModal(null)}
        title="Review Draft House B/L Before Saving"
        maxWidth="4xl"
      >
        {draftReviewModal && (
          <form onSubmit={handleSaveReviewedHblDraft} className="space-y-3 text-xs">
            {reviewErrors.length > 0 && (
              <div className="rounded-lg border border-rose-700 bg-rose-950/60 p-3 text-rose-200 space-y-1" role="alert" data-si-review-errors>
                <p className="font-bold">Fix these before the draft can be saved:</p>
                <ul className="list-disc pl-5 space-y-0.5">
                  {reviewErrors.map((e, i) => <li key={i}>{e}</li>)}
                </ul>
              </div>
            )}
            <div className="bg-[#16263F] border border-[#26395A] rounded-lg p-3">
              <label className="text-[10px] text-[#A8A299] uppercase font-bold block mb-1">
                Link to Existing Booking / Shipment (Auto-fills Vessel, MBL, Ports)
              </label>
              <select
                value={draftReviewModal.shipmentId}
                onChange={e => {
                  const sid = e.target.value;
                  const ship = shipments.find(s => s.id === sid);
                  setDraftReviewModal(prev =>
                    prev
                      ? {
                          ...prev,
                          shipmentId: sid,
                          mblNumber: ship?.mblNo || prev.mblNumber,
                          oceanVessel: ship?.vesselName || prev.oceanVessel,
                          voyageNo: ship?.voyageNumber || prev.voyageNo,
                          pol: ship?.polName || prev.pol,
                          pod: ship?.podName || prev.pod,
                          shipperName: prev.shipperName || ship?.shipperName || '',
                        }
                      : null
                  );
                }}
                className="w-full bg-[#0A1628] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
              >
                <option value="">-- Optional: Select Booking / Job --</option>
                {shipments.filter(s => s.status !== 'cancelled').map(s => (
                  <option key={s.id} value={s.id}>
                    {s.id} — {s.shipperName} ({s.polCode} &rarr; {s.podCode})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] text-[#A8A299] uppercase font-bold block mb-1">Shipper Name *</label>
                <input
                  type="text"
                  required
                  value={draftReviewModal.shipperName}
                  onChange={e => setDraftReviewModal({ ...draftReviewModal, shipperName: e.target.value })}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="text-[10px] text-[#A8A299] uppercase font-bold block mb-1">Consignee Name &amp; Address *</label>
                <input
                  type="text"
                  required
                  value={draftReviewModal.consigneeText}
                  onChange={e => setDraftReviewModal({ ...draftReviewModal, consigneeText: e.target.value })}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="text-[10px] text-[#A8A299] uppercase font-bold block mb-1">Port of Loading *</label>
                <input
                  type="text"
                  required
                  value={draftReviewModal.pol}
                  onChange={e => setDraftReviewModal({ ...draftReviewModal, pol: e.target.value })}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="text-[10px] text-[#A8A299] uppercase font-bold block mb-1">Port of Discharge *</label>
                <input
                  type="text"
                  required
                  value={draftReviewModal.pod}
                  onChange={e => setDraftReviewModal({ ...draftReviewModal, pod: e.target.value })}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="text-[10px] text-[#A8A299] uppercase font-bold block mb-1">Ocean Vessel</label>
                <input
                  type="text"
                  value={draftReviewModal.oceanVessel}
                  onChange={e => setDraftReviewModal({ ...draftReviewModal, oceanVessel: e.target.value })}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="text-[10px] text-[#A8A299] uppercase font-bold block mb-1">Voyage No</label>
                <input
                  type="text"
                  value={draftReviewModal.voyageNo}
                  onChange={e => setDraftReviewModal({ ...draftReviewModal, voyageNo: e.target.value })}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3" data-si-review-more>
              {([
                ['placeOfReceipt', 'Place of receipt'],
                ['placeOfDelivery', 'Place of delivery'],
                ['marksAndNumbers', 'Marks and numbers'],
              ] as const).map(([k, label]) => (
                <div key={k}>
                  <label className="text-[10px] text-[#A8A299] uppercase font-bold block mb-1">{label}</label>
                  <input
                    type="text"
                    value={draftReviewModal[k]}
                    onChange={e => setDraftReviewModal({ ...draftReviewModal, [k]: e.target.value })}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
                  />
                </div>
              ))}
              <div>
                <label className="text-[10px] text-[#A8A299] uppercase font-bold block mb-1">Freight terms</label>
                <select
                  value={draftReviewModal.freightTerm}
                  onChange={e => setDraftReviewModal({ ...draftReviewModal, freightTerm: e.target.value as any })}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
                >
                  <option value="">Not set</option>
                  <option value="Prepaid">Prepaid</option>
                  <option value="Collect">Collect</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] text-[#A8A299] uppercase font-bold block mb-1">No. of original B/Ls</label>
                <input
                  type="number"
                  min={0}
                  value={draftReviewModal.originalBls || ''}
                  onChange={e => setDraftReviewModal({ ...draftReviewModal, originalBls: Number(e.target.value) || 0 })}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="text-[10px] text-[#A8A299] uppercase font-bold block mb-1">Volume (CBM)</label>
                <input
                  type="number"
                  min={0}
                  step="0.001"
                  value={draftReviewModal.volumeCbm || ''}
                  onChange={e => setDraftReviewModal({ ...draftReviewModal, volumeCbm: Number(e.target.value) || 0 })}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] text-[#A8A299] uppercase font-bold block mb-1">
                  Container Numbers (comma-separated, ISO 6346 checked)
                </label>
                <input
                  type="text"
                  value={draftReviewModal.containerLines}
                  onChange={e => setDraftReviewModal({ ...draftReviewModal, containerLines: e.target.value.toUpperCase() })}
                  placeholder="e.g. FCIU4419206, MSKU2345671"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 font-mono text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="text-[10px] text-[#A8A299] uppercase font-bold block mb-1">
                  Equipment Allocation / Size Summary *
                </label>
                <input
                  type="text"
                  value={draftReviewModal.equipmentSummary}
                  onChange={e => setDraftReviewModal({ ...draftReviewModal, equipmentSummary: e.target.value })}
                  placeholder="e.g. 10 x 20' Dry Containers"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="text-[10px] text-[#A8A299] uppercase font-bold block mb-1">Cargo Description *</label>
                <input
                  type="text"
                  required
                  value={draftReviewModal.cargoDescription}
                  onChange={e => setDraftReviewModal({ ...draftReviewModal, cargoDescription: e.target.value })}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="text-[10px] text-[#A8A299] uppercase font-bold block mb-1">Gross Weight (KG) *</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={draftReviewModal.grossWeightKg || ''}
                  onChange={e => setDraftReviewModal({ ...draftReviewModal, grossWeightKg: Number(e.target.value) })}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 font-mono text-[#F4EFE6]"
                />
              </div>
            </div>

            <div data-si-review-uses>
              <label className="text-[10px] text-[#A8A299] uppercase font-bold block mb-1">Uses of Product</label>
              <input
                type="text"
                value={draftReviewModal.usesOfProduct}
                onChange={e => setDraftReviewModal({ ...draftReviewModal, usesOfProduct: e.target.value.toUpperCase() })}
                placeholder="Filled from the HS code description; edit if needed"
                className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#1C2D4A]">
              <button
                type="button"
                onClick={() => setDraftReviewModal(null)}
                className="px-3.5 py-1.5 rounded-lg bg-[#16263F] text-[#A8A299] font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold"
              >
                Save Draft HBL
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
