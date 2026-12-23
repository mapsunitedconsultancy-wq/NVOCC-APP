import React, { useState, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { DocumentItem } from '../../types';
import { formatSystemTimestamp } from '../../utils/systemClock';
import { Archive, Upload, Search, FileText, Eye, ArrowRight, RotateCcw, AlertTriangle, CheckCircle2, Download } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { FileUploadField } from '../../components/common/FileUploadField';
import { FilePreview } from '../../components/common/FilePreview';
import { usePermission } from '../../utils/usePermission';
import { PORTAL_SOURCE, PORTAL_TAG, VAULT_CATEGORIES, appDocumentsForJob, filterVaultDocs, jobKeyFacts, vaultFileOf } from '../../lib/vaultDocs';

interface DocumentVaultProps {
  onOpenNewShipment: () => void;
}

export const DocumentVaultPage: React.FC<DocumentVaultProps> = ({ onOpenNewShipment }) => {
  const { documents, addDocument, updateDocument, removeDocument, currentUser, addAuditLog, showToast, shipments, hbls, mbls, deliveryOrders, invoices, arrivalNotices, vgmDeclarations, dgShipments, truckingTrips, setActivePrintDoc } = useApp();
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

  const liveJobs = (shipments as any[]).filter(j => !j.deleted_at);
  const jobLabel = (id?: string) => { const j = liveJobs.find(x => x.id === id); return j ? (j.referenceNo || j.id) : (id || ''); };
  const filteredDocs = filterVaultDocs(documents, { jobId: jobFilter, category: categoryFilter, from: fromDate, to: toDate, search: searchTerm });
  const filterJob = liveJobs.find(j => j.id === jobFilter);
  const appDocs = appDocumentsForJob(filterJob, { hbls, mbls, deliveryOrders, invoices, arrivalNotices, vgmDeclarations, dgShipments, truckingTrips });
  const canRemove = perm.can('doc.delete');

  const handleRetryOcr = (doc: DocumentItem) => {
    // DV2: Extract only basic file metadata and require human verification instead of synthetic verified UN codes
    const parsedMeta: Record<string, string | number> = {
      fileName: doc.fileName,
      documentCategory: doc.category,
      shipmentRef: doc.shipmentId || 'Unlinked',
      extractionNote: 'Requires human verification against attached document'
    };

    updateDocument(doc.id, {
      status: 'Pending',
      ocrError: undefined,
      ocrExtracted: doc.ocrExtracted || parsedMeta,
    });
    const nextDoc: DocumentItem = {
      ...doc,
      status: 'Pending',
      ocrError: undefined,
      ocrExtracted: doc.ocrExtracted || parsedMeta,
    };
    setOcrModalDoc(nextDoc);
    addAuditLog('Retried Document Metadata Scan', 'Vault', doc.title, `Prepared ${doc.fileName} for manual verification`, doc.status, 'Pending');
    showToast('info', 'Ready for Human Review', `Inspect ${doc.fileName} and click "Confirm Human Verified" to verify.`);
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
            Digital Document Vault & AI OCR Processing
          </h1>
          <p className="text-xs text-[#A8A299] mt-0.5">
            20+ compliant document types, automated metadata extraction, and encrypted cloud storage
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

      {/* AI Extraction Banner */}
      <div className="p-4 rounded-xl bg-gradient-to-r from-purple-950/40 via-[#0F1D33] to-[#0F1D33] border border-purple-800/40 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-purple-500/20 text-purple-300 flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5 text-purple-300" />
          </div>
          <div>
            <h3 className="font-bold text-sm text-[#F4EFE6]">AI Trade Document Parser</h3>
            <p className="text-xs text-[#A8A299]">Upload any PDF Commercial Invoice or Bill of Entry to auto-populate shipments</p>
          </div>
        </div>

      </div>

      {showUpload && (
        <div className="bg-[#0F1D33] border border-[#E88B2A]/50 rounded-xl p-3 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end" data-vault-upload>
          <div>
            <label className="text-[#A8A299] block mb-1">Job (optional)</label>
            <select value={uploadJobId} onChange={e => setUploadJobId(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1.5 text-[#F4EFE6]" data-vault-upload-job>
              <option value="">Not linked to a job</option>
              {liveJobs.map((j: any) => <option key={j.id} value={j.id}>{j.referenceNo || j.id}{j.shipperName ? ` · ${j.shipperName}` : ''}</option>)}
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
            {liveJobs.map((j: any) => <option key={j.id} value={j.id}>{j.referenceNo || j.id}</option>)}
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
          <span className="text-[10px] font-bold text-[#A8A299] uppercase block">App documents for {filterJob.referenceNo || filterJob.id} (printed on demand)</span>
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
                    {doc.status}
                  </span>
                  <span className="text-[10px] font-mono text-[#6E6A64]">{doc.fileSize}</span>
                </div>
              </div>
              <h3 className="font-bold text-sm text-[#F4EFE6] mt-1 group-hover:text-[#E88B2A] transition-colors">
                {doc.title}
              </h3>
              <p className="font-mono text-[10px] text-zinc-400 mt-0.5">{doc.fileName}</p>
              <p className="text-[10px] text-[#A8A299] mt-0.5">{doc.shipmentId ? <>Job <span className="font-mono">{jobLabel(doc.shipmentId)}</span></> : 'Not linked to a job'}</p>

              {doc.status === 'OCR Failed' && (
                <div className="mt-3 p-2.5 bg-rose-950/30 rounded border border-rose-800/40 text-[10px] text-rose-200 space-y-1.5">
                  <div className="font-bold text-rose-300 uppercase text-[9px]">AI OCR Parsing Failed</div>
                  <p className="text-rose-200/90 leading-relaxed">
                    {doc.ocrError || 'Automatic text recognition did not complete. Retry AI OCR pass.'}
                  </p>
                </div>
              )}
              
              {doc.ocrExtracted && (
                <div className="mt-3 p-2 bg-[#16263F] rounded border border-[#1C2D4A] space-y-1 font-mono text-[10px]">
                  <span className="font-sans text-[9px] font-bold text-purple-300 uppercase block">
                    OCR Extracted Data:
                  </span>
                  {Object.entries(doc.ocrExtracted).map(([k, v]) => (
                    <div key={k} className="flex justify-between">
                      <span className="text-[#6E6A64] font-sans capitalize">{k}:</span>
                      <span className="text-[#F4EFE6] font-semibold">{String(v)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-3 pt-2 border-t border-[#1C2D4A] flex items-center justify-between text-[10px] text-[#6E6A64]">
              <span>Uploaded: {doc.uploadedAt}</span>
              <div className="flex items-center gap-2.5">
                {(doc.status === 'OCR Failed' || !doc.ocrExtracted) && (
                  <button
                    onClick={() => handleRetryOcr(doc)}
                    className="px-2 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 font-semibold flex items-center gap-1 transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" /> Retry OCR
                  </button>
                )}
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

            {ocrModalDoc.ocrExtracted && (
              <div className="p-3 bg-purple-950/30 rounded-lg border border-purple-800/40 space-y-2 font-mono">
                <h4 className="font-bold text-xs text-purple-300">Parsed OCR Key-Value Fields</h4>
                {Object.entries(ocrModalDoc.ocrExtracted).map(([k, v]) => (
                  <div key={k} className="flex justify-between text-[11px]">
                    <span className="text-[#A8A299] capitalize">{k}:</span>
                    <span className="text-[#F4EFE6] font-bold">{String(v)}</span>
                  </div>
                ))}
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
                  <CheckCircle2 className="w-3.5 h-3.5" /> Confirm Human Verified
                </button>
              )}
              {(ocrModalDoc.status === 'OCR Failed' || !ocrModalDoc.ocrExtracted) && (
                <button
                  onClick={() => handleRetryOcr(ocrModalDoc)}
                  className="px-3.5 py-1.5 rounded bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Scan Metadata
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
