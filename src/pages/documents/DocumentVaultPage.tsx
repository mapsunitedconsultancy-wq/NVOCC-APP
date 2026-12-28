import { jobNumberOf } from '../../lib/jobNumber';
import { useOpenRecord } from '../../utils/useOpenRecord';
import React, { useState, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { DocumentItem } from '../../types';
import { formatSystemTimestamp } from '../../utils/systemClock';
import { Archive, Upload, Search, FileText, Eye, ArrowRight, RotateCcw, AlertTriangle, CheckCircle2, Download } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { FileUploadField } from '../../components/common/FileUploadField';
import { FilePreview } from '../../components/common/FilePreview';
import { canEditModule } from '../../utils/rbac';
import { usePermission } from '../../utils/usePermission';
import { PORTAL_SOURCE, PORTAL_TAG, VAULT_CATEGORIES, appDocumentsForJob, filterVaultDocs, jobKeyFacts, vaultFileOf } from '../../lib/vaultDocs';
import { readFileText, SCANNED_PDF_MESSAGE } from '../../lib/fileText';
import { fileFromRef, getFileUrl, isImageRef } from '../../lib/fileStore';
import { AiReadButton, type AcceptedRead } from '../../components/common/AiReadButton';
import type { AiDocKind } from '../../../supabase/functions/_shared/aiSchemas';
import { offerRead } from '../../lib/readHandoff';
import { documentFieldsFromText, docFieldsFoundCount, type DocField } from '../../lib/docRead';
import { FileSearch } from 'lucide-react';

interface DocumentVaultProps {
  onOpenNewShipment: () => void;
}

export const DocumentVaultPage: React.FC<DocumentVaultProps> = ({ onOpenNewShipment }) => {
  const { documents, addDocument, updateDocument, removeDocument, currentUser, addAuditLog, showToast, shipments, hbls, mbls, deliveryOrders, invoices, arrivalNotices, vgmDeclarations, dgShipments, truckingTrips, setActivePrintDoc, setActiveView } = useApp();
  const perm = usePermission();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [ocrModalDoc, setOcrModalDoc] = useState<DocumentItem | null>(null);
  // Fix 9 C9: upload linked to a job (optional) and a type; filters by job and date; remove with confirmation
  const [showUpload, setShowUpload] = useState(false);
  const [uploadJobId, setUploadJobId] = useState('');
  const [uploadCategory, setUploadCategory] = useState<DocumentItem['category']>('Other');
  const [jobFilter, setJobFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [removeTarget, setRemoveTarget] = useState<DocumentItem | null>(null);
  // Fix 10 D8: real document reading (text PDF / Excel) — found/not-found, no AI
  const [readState, setReadState] = useState<{ docId: string; status: 'reading' | 'scanned' | 'done' | 'error'; fields: DocField[]; message?: string } | null>(null);

  const liveJobs = (shipments as any[]).filter(j => !j.deleted_at);
  const jobLabel = (id?: string) => { const j = liveJobs.find(x => x.id === id); return j ? (jobNumberOf(j)) : (id || ''); };
  useOpenRecord(id => { // Fix 14 N1: one file, from the search window or the job history
    const d = documents.find(x => x.id === id && !x.deleted); if (!d) return false;
    setJobFilter(''); setCategoryFilter('all'); setFromDate(''); setToDate(''); setSearchTerm(d.title || d.fileName); setOcrModalDoc(d); return true;
  });
  const filteredDocs = filterVaultDocs(documents, { jobId: jobFilter, category: categoryFilter, from: fromDate, to: toDate, search: searchTerm });
  const filterJob = liveJobs.find(j => j.id === jobFilter);
  const appDocs = appDocumentsForJob(filterJob, { hbls, mbls, deliveryOrders, invoices, arrivalNotices, vgmDeclarations, dgShipments, truckingTrips });
  const canRemove = perm.can('doc.delete');
  const canEditVault = canEditModule(currentUser?.role, 'vault');

  // Fix 10 D8: read the file's text (in the browser, nothing sent) and list the fields found.
  // A scan has no text, so we ask the user to type. No AI, no invented values.
  const handleReadFields = async (doc: DocumentItem) => {
    const ref = vaultFileOf(doc);
    if (!ref) { setReadState({ docId: doc.id, status: 'error', fields: [], message: 'The file itself is not stored for this document.' }); return; }
    if (isImageRef(ref)) { setReadState({ docId: doc.id, status: 'scanned', fields: [] }); return; }
    setReadState({ docId: doc.id, status: 'reading', fields: [] });
    try {
      const { url, error } = await getFileUrl(ref);
      if (!url) throw new Error(error || 'no url');
      const resp = await fetch(url);
      const blob = await resp.blob();
      const file = new File([blob], ref.fileName, { type: ref.mimeType });
      const read = await readFileText(file);
      if (!read.ok) {
        const scanned = read.error === SCANNED_PDF_MESSAGE || /scanned|no text/i.test(read.error);
        setReadState({ docId: doc.id, status: scanned ? 'scanned' : 'error', fields: [], message: read.error });
        return;
      }
      const fields = documentFieldsFromText(read.text);
      setReadState({ docId: doc.id, status: 'done', fields });
      addAuditLog('Read fields from document', 'Vault', doc.title, `${currentUser.name} read ${doc.fileName}: ${docFieldsFoundCount(fields)} of ${fields.length} fields found.`);
    } catch {
      setReadState({ docId: doc.id, status: 'error', fields: [], message: 'Could not read the file. Download it and type the fields.' });
    }
  };

  // Fix 13 A4: read the file as one of four documents and carry the accepted fields to that screen (nothing is saved here)
  const [readKind, setReadKind] = useState<AiDocKind>('booking_confirmation');
  const sendRead = (doc: DocumentItem, read: AcceptedRead) => {
    offerRead(read);
    addAuditLog('Read document', 'Vault', doc.title, `${currentUser.name} read ${doc.fileName} as ${read.lib.kindTitle(read.docKind)}: ${read.acceptedCount} field(s) accepted.`);
    setOcrModalDoc(null);
    if (read.docKind === 'booking_confirmation') onOpenNewShipment();
    else setActiveView(read.docKind === 'shipping_instruction' ? 'shipping_instructions' : read.docKind === 'carrier_mbl' ? 'mbl' : 'payables');
  };

  const handleAcceptReadFields = (doc: DocumentItem, fields: DocField[]) => {
    const extracted: Record<string, string | number> = {};
    fields.filter(f => f.found).forEach(f => { extracted[f.label] = f.value; });
    updateDocument(doc.id, { ocrExtracted: extracted, status: 'Verified' });
    setOcrModalDoc(prev => (prev && prev.id === doc.id ? { ...prev, ocrExtracted: extracted, status: 'Verified' } : prev));
    addAuditLog('Accepted read fields', 'Vault', doc.title, `${currentUser.name} accepted ${Object.keys(extracted).length} field(s) read from ${doc.fileName}.`);
    showToast('success', 'Fields saved', `${Object.keys(extracted).length} field(s) from ${doc.fileName} saved to the document.`);
  };

  const handleMarkHumanVerified = (doc: DocumentItem) => {
    updateDocument(doc.id, { status: 'Verified', ocrError: undefined });
    setOcrModalDoc(prev => (prev && prev.id === doc.id ? { ...prev, status: 'Verified', ocrError: undefined } : prev));
    addAuditLog('Human Verified Document', 'Vault', doc.title, `Manually verified ${doc.fileName} by ${currentUser.name}`, doc.status, 'Verified');
    showToast('success', 'Document Verified', `${doc.fileName} marked Verified after operator review.`);
  };

  // DV1 / Fix 9 C9: the file goes to Storage (B1), linked to the job picked (optional) and the type picked
  const handleVaultUpload = (ref: import('../../lib/fileStore').FileRef) => {
    const sizeKb = Math.max(1, Math.round(ref.sizeBytes / 1024));
    const sizeLabel = sizeKb >= 1024 ? `${(sizeKb / 1024).toFixed(2)} MB` : `${sizeKb} KB`;
    const newDoc: DocumentItem = {
      id: 'doc-' + Date.now(),
      ...(uploadJobId ? { shipmentId: uploadJobId } : {}),
      title: ref.fileName.replace(/\.[^.]+$/, ''),
      category: uploadCategory,
      fileName: ref.fileName,
      fileSize: sizeLabel,
      mimeType: ref.mimeType,
      file: ref,
      uploadedAt: formatSystemTimestamp(),
      uploadedBy: currentUser.name,
      status: 'Pending'
    };
    addDocument(newDoc);
    setShowUpload(false);
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
            <Archive className="w-6 h-6 text-[#E88B2A]" />
            Digital Document Vault
          </h1>
          <p className="text-xs text-[#A8A299] mt-0.5">
            20+ document types, organised per shipment and stored in your company's cloud storage
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowUpload(v => !v)}
          data-vault-upload-open
          className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md shadow-[#E88B2A]/20"
        >
          <Upload className="w-4 h-4" />
          Upload File to Vault
        </button>
      </div>


      {showUpload && (
        <div className="bg-[#0F1D33] border border-[#E88B2A]/50 rounded-xl p-3 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end" data-vault-upload>
          <div>
            <label className="text-[#A8A299] block mb-1">Job (optional)</label>
            <select value={uploadJobId} onChange={e => setUploadJobId(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1.5 text-[#F4EFE6]" data-vault-upload-job>
              <option value="">Not linked to a job</option>
              {liveJobs.map((j: any) => <option key={j.id} value={j.id}>{jobNumberOf(j)}{j.shipperName ? ` · ${j.shipperName}` : ''}</option>)}
            </select>
          </div>
          <div>
            <label className="text-[#A8A299] block mb-1">Document type</label>
            <select value={uploadCategory} onChange={e => setUploadCategory(e.target.value as DocumentItem['category'])} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1.5 text-[#F4EFE6]" data-vault-upload-type>
              {VAULT_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <FileUploadField module="vault" recordId={uploadJobId || 'general'} label="Choose file and upload" onUploaded={ref => handleVaultUpload(ref)} />
        </div>
      )}

      {/* Controls */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative flex-1 w-full sm:max-w-md">
          <Search className="w-4 h-4 text-[#A8A299] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="Search document title, filename, shipment #..."
            className="w-full bg-[#16263F] border border-[#26395A] rounded-lg pl-9 pr-3 py-1.5 text-xs text-[#F4EFE6] placeholder-[#6E6A64] focus:outline-none focus:border-[#E88B2A]"
          />
        </div>

        <div className="flex items-center gap-2">
          <select value={jobFilter} onChange={e => setJobFilter(e.target.value)} className="bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-1.5 text-xs text-[#F4EFE6]" data-vault-filter-job>
            <option value="">All jobs</option>
            {liveJobs.map((j: any) => <option key={j.id} value={j.id}>{jobNumberOf(j)}</option>)}
          </select>
          <select
            value={categoryFilter}
            onChange={e => setCategoryFilter(e.target.value)}
            className="bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-1.5 text-xs text-[#F4EFE6]"
          >
            <option value="all">All Document Categories</option>
            {VAULT_CATEGORIES.map(c => <option key={c} value={c.toLowerCase()}>{c}</option>)}
          </select>
          <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} aria-label="Uploaded from" title="Uploaded from" className="bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1.5 text-xs text-[#F4EFE6]" data-vault-from />
          <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} aria-label="Uploaded to" title="Uploaded to" className="bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1.5 text-xs text-[#F4EFE6]" data-vault-to />
        </div>
      </div>

      {filterJob && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 space-y-2" data-vault-app-docs>
          <span className="text-[10px] font-bold text-[#A8A299] uppercase block">App documents for {jobNumberOf(filterJob)} (printed on demand)</span>
          {appDocs.length === 0 ? (
            <p className="text-[11px] text-[#6E6A64]">The app has no printable document for this job yet.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {appDocs.map((a, i) => (
                <button key={i} type="button" onClick={() => setActivePrintDoc(a.print as any)} className="px-2.5 py-1 rounded-lg bg-[#16263F] border border-[#26395A] text-[#F4EFE6] text-[11px]" data-vault-app-doc={a.kind}>
                  Open {a.label} <span className="font-mono text-[#E88B2A]">{a.number}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Documents Grid */}
      {/* Round 11c fix 2 (Part 3.6): show a clean empty state when the vault is empty. */}
      {filteredDocs.length === 0 && (
        <div className="p-10 rounded-xl bg-[#0F1D33] border border-dashed border-[#26395A] text-center">
          <p className="text-sm text-[#F4EFE6] font-semibold">No documents yet</p>
          <p className="text-xs text-[#A8A299] mt-1 font-mono">
            Upload documents from a shipment or booking to see them here.
          </p>
        </div>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {filteredDocs.map(doc => (
          <div
            key={doc.id}
            className="p-4 rounded-xl bg-[#0F1D33] border border-[#26395A] hover:border-[#E88B2A]/50 transition-all flex flex-col justify-between group"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold text-[#E88B2A] uppercase tracking-wider">
                  {doc.category}
                  {doc.source === PORTAL_SOURCE && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-800 normal-case tracking-normal" data-vault-portal-tag>{PORTAL_TAG}</span>}
                </span>
                <div className="flex items-center gap-2">
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase flex items-center gap-1 ${
                      doc.status === 'OCR Failed'
                        ? 'bg-rose-950/70 text-rose-300 border border-rose-800/60'
                        : 'bg-emerald-950/60 text-emerald-300 border border-emerald-800/40'
                    }`}
                  >
                    {doc.status === 'OCR Failed' ? (
                      <AlertTriangle className="w-2.5 h-2.5" />
                    ) : (
                      <CheckCircle2 className="w-2.5 h-2.5" />
                    )}
                    {/* B20/D8: never show the old "OCR" wording — a legacy 'OCR Failed' reads as "Needs review" */}
                    {doc.status === 'OCR Failed' ? 'Needs review' : doc.status}
                  </span>
                  <span className="text-[10px] font-mono text-[#6E6A64]">{doc.fileSize}</span>
                </div>
              </div>
              <h3 className="font-bold text-sm text-[#F4EFE6] mt-1 group-hover:text-[#E88B2A] transition-colors">
                {doc.title}
              </h3>
              <p className="font-mono text-[10px] text-zinc-400 mt-0.5">{doc.fileName}</p>
              <p className="text-[10px] text-[#A8A299] mt-0.5">{doc.shipmentId ? <>Job <span className="font-mono">{jobLabel(doc.shipmentId)}</span></> : 'Not linked to a job'}</p>
              {/* Fix 11 A7: a staff document reaches the customer portal only when it is ticked here (customer uploads always show to that customer) */}
              {doc.source !== PORTAL_SOURCE && doc.shipmentId && (
                <label className="mt-1 flex items-center gap-1.5 text-[10px] text-[#A8A299]" title={canEditVault ? 'The customer on this job sees this document in their portal' : 'You can only view the vault'} data-vault-customer-visible>
                  <input
                    type="checkbox"
                    checked={doc.customerVisible === true}
                    disabled={!canEditVault}
                    onChange={e => {
                      updateDocument(doc.id, { customerVisible: e.target.checked });
                      addAuditLog(e.target.checked ? 'Shown on customer portal' : 'Hidden from customer portal', 'Document Vault', doc.id, `${currentUser?.name || 'User'} ${e.target.checked ? 'showed' : 'hid'} ${doc.fileName} ${e.target.checked ? 'on' : 'from'} the customer portal.`);
                    }}
                  />
                  Show on customer portal
                </label>
              )}

              {/* B20: the old fake machine-parse / extracted-data / retry UI is removed; D8 adds real reading in the viewer. */}
            </div>

            <div className="mt-3 pt-2 border-t border-[#1C2D4A] flex items-center justify-between text-[10px] text-[#6E6A64]">
              <span>Uploaded: {doc.uploadedAt}</span>
              <div className="flex items-center gap-2.5">
                <button
                  onClick={() => setOcrModalDoc(doc)}
                  className="text-sky-400 hover:underline flex items-center gap-1"
                >
                  <Eye className="w-3.5 h-3.5" /> View
                </button>
                <button
                  type="button"
                  onClick={() => setRemoveTarget(doc)}
                  disabled={!canRemove}
                  title={canRemove ? 'Remove this document' : perm.why('doc.delete')}
                  className="text-rose-400 hover:underline disabled:opacity-40 disabled:cursor-not-allowed"
                  data-vault-remove
                >
                  Remove
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {removeTarget && (
        <Modal isOpen={true} onClose={() => setRemoveTarget(null)} title="Remove document?" subtitle={removeTarget.fileName} maxWidth="sm">
          <div className="space-y-3 text-xs" data-vault-remove-dialog>
            <p className="text-[#F4EFE6]">{removeTarget.file?.storagePath ? 'The file is removed from storage and the document leaves the vault.' : 'The document leaves the vault.'} An audit row records who removed it.</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRemoveTarget(null)} className="px-3 py-1.5 rounded bg-[#16263F] text-[#F4EFE6]">Keep it</button>
              <button type="button" onClick={async () => { const ok = await removeDocument(removeTarget.id); if (ok) setRemoveTarget(null); }} className="px-3 py-1.5 rounded bg-rose-700 text-white font-bold" data-vault-remove-confirm>Remove</button>
            </div>
          </div>
        </Modal>
      )}

      {/* OCR View Dialog */}
      {ocrModalDoc && (
        <Modal
          isOpen={true}
          onClose={() => setOcrModalDoc(null)}
          title={`Document Details: ${ocrModalDoc.title}`}
          subtitle={`Uploaded by ${ocrModalDoc.uploadedBy} on ${ocrModalDoc.uploadedAt}`}
          maxWidth="lg"
        >
          <div className="space-y-3 text-xs">
            {/* Fix 9 C9: the file itself, and the job's key facts beside it to compare (no automatic match) */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3" data-vault-preview>
              <div className="md:col-span-2">
                {vaultFileOf(ocrModalDoc) ? <FilePreview file={vaultFileOf(ocrModalDoc)!} height={360} /> : <p className="text-[#A8A299] text-[11px]">Only the file name was saved for this document; the file itself is not stored.</p>}
              </div>
              {(() => {
                const job = liveJobs.find(j => j.id === ocrModalDoc.shipmentId);
                const facts = jobKeyFacts(job, { hbls, vgmDeclarations });
                if (!facts) return <div className="text-[11px] text-[#6E6A64]">Not linked to a job: no job facts to compare.</div>;
                return (
                  <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A] space-y-1.5 text-[11px]" data-vault-key-facts>
                    <span className="text-[10px] font-bold text-[#A8A299] uppercase block">Job {facts.jobRef}: compare with the file</span>
                    <p><span className="text-[#A8A299]">HBL:</span> <span className="font-mono">{facts.hblNumbers.join(', ') || '—'}</span></p>
                    <p><span className="text-[#A8A299]">MBL:</span> <span className="font-mono">{facts.mblNumber || '—'}</span></p>
                    <p><span className="text-[#A8A299]">Gross weight:</span> <span className="font-mono">{facts.grossWeightKg ? `${facts.grossWeightKg.toLocaleString('en-IN')} KG` : '—'}</span></p>
                    <div>
                      <span className="text-[#A8A299]">Containers / seals / VGM:</span>
                      {facts.containers.length === 0 ? <span> —</span> : (
                        <ul className="font-mono">
                          {facts.containers.map(c => <li key={c.containerNumber}>{c.containerNumber || '—'} · {c.sealNumber || '—'} · {c.vgmKg ? `${c.vgmKg.toLocaleString('en-IN')} KG` : 'VGM —'}</li>)}
                        </ul>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
            <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A] space-y-2">
              <div className="flex justify-between font-mono">
                <span className="text-[#A8A299]">File Name:</span>
                <span className="font-bold text-[#F4EFE6]">{ocrModalDoc.fileName}</span>
              </div>
              <div className="flex justify-between font-mono">
                <span className="text-[#A8A299]">Category:</span>
                <span className="text-[#E88B2A]">{ocrModalDoc.category}</span>
              </div>
              <div className="flex justify-between font-mono">
                <span className="text-[#A8A299]">Status:</span>
                <span className="text-emerald-400 font-bold">{ocrModalDoc.status}</span>
              </div>
            </div>

            {/* Fix 10 D8: real document reading — the file's own text, found/not-found, no AI (R-f/R-c) */}
            <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A] space-y-2" data-vault-read>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[#F4EFE6]">Read fields from the file</span>
                <button
                  type="button"
                  onClick={() => handleReadFields(ocrModalDoc)}
                  disabled={readState?.docId === ocrModalDoc.id && readState?.status === 'reading'}
                  data-vault-read-btn
                  className="px-3 py-1.5 rounded bg-sky-950 text-sky-300 border border-sky-800 font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <FileSearch className="w-3.5 h-3.5" /> {readState?.docId === ocrModalDoc.id && readState?.status === 'reading' ? 'Reading…' : 'Read fields'}
                </button>
              </div>
              <p className="text-[10px] text-[#A8A299]">Reads the text in a PDF or Excel here in your browser — nothing is sent anywhere, and nothing is filled unless it is actually written in the file.</p>

              {readState?.docId === ocrModalDoc.id && readState.status === 'scanned' && (
                <p className="text-[11px] text-amber-300" data-vault-read-scanned>This file is a scan (an image with no text). Type the fields from it, or download it and read it by hand.</p>
              )}
              {readState?.docId === ocrModalDoc.id && readState.status === 'error' && (
                <p className="text-[11px] text-rose-300" data-vault-read-error>{readState.message || 'Could not read the file.'}</p>
              )}
              {readState?.docId === ocrModalDoc.id && readState.status === 'done' && (
                <div className="space-y-2" data-vault-read-result>
                  <p className="text-[11px] text-[#A8A299]">{docFieldsFoundCount(readState.fields)} of {readState.fields.length} fields found.</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                    {readState.fields.map(f => (
                      <div key={f.key} className="flex justify-between gap-2 text-[11px]">
                        <span className="text-[#A8A299]">{f.label}</span>
                        {f.found
                          ? <span className="text-[#F4EFE6] font-mono text-right truncate max-w-[55%]" title={f.value} data-vault-field-found>{f.value}</span>
                          : <span className="text-[#6E6A64]" data-vault-field-missing>not found</span>}
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAcceptReadFields(ocrModalDoc, readState.fields)}
                    disabled={docFieldsFoundCount(readState.fields) === 0}
                    data-vault-read-accept
                    className="px-3 py-1.5 rounded bg-emerald-600 text-slate-950 font-bold flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Accept the found fields
                  </button>
                </div>
              )}
            </div>

            {vaultFileOf(ocrModalDoc) && canEditVault && (
              <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A] space-y-2" data-vault-ai-read>
                <span className="text-[11px] font-bold text-[#F4EFE6]">Fill a form from this file</span>
                <div className="flex flex-wrap items-start gap-2">
                  <select aria-label="What is this document" value={readKind} onChange={e => setReadKind(e.target.value as AiDocKind)} className="bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] text-xs">
                    <option value="booking_confirmation">Line's booking → new job</option>
                    <option value="shipping_instruction">Shipper's SI → SI inbox</option>
                    <option value="carrier_mbl">Line's MBL → MBL form</option>
                    <option value="vendor_invoice">Vendor bill → Payables</option>
                  </select>
                  <AiReadButton key={`${ocrModalDoc.id}-${readKind}`} docKind={readKind} label="Read with AI" module="vault" recordId={ocrModalDoc.id}
                    existing={{ ref: vaultFileOf(ocrModalDoc), getFile: () => fileFromRef(vaultFileOf(ocrModalDoc)) }} onAccepted={r => sendRead(ocrModalDoc, r)} />
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-[#1C2D4A] flex flex-wrap justify-end gap-2">
              {ocrModalDoc.fileDataUrl && (
                <a
                  href={ocrModalDoc.fileDataUrl}
                  download={ocrModalDoc.fileName}
                  className="px-3.5 py-1.5 rounded bg-sky-950 hover:bg-sky-900 text-sky-300 border border-sky-800 font-bold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Download Attached File
                </a>
              )}
              {ocrModalDoc.status !== 'Verified' && (
                <button
                  type="button"
                  onClick={() => handleMarkHumanVerified(ocrModalDoc)}
                  className="px-3.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Mark Verified
                </button>
              )}
              <button
                onClick={() => setOcrModalDoc(null)}
                className="px-4 py-1.5 rounded bg-[#16263F] text-[#F4EFE6]"
              >
                Close Viewer
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
