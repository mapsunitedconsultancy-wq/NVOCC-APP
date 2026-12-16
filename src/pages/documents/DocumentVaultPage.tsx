import React, { useState, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { DocumentItem } from '../../types';
import { formatSystemTimestamp } from '../../utils/systemClock';
import { Archive, Upload, Search, FileText, Eye, ArrowRight, RotateCcw, AlertTriangle, CheckCircle2, Download } from 'lucide-react';
import { Modal } from '../../components/common/Modal';

interface DocumentVaultProps {
  onOpenNewShipment: () => void;
}

export const DocumentVaultPage: React.FC<DocumentVaultProps> = ({ onOpenNewShipment }) => {
  const { documents, addDocument, updateDocument, currentUser, addAuditLog, showToast } = useApp();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [ocrModalDoc, setOcrModalDoc] = useState<DocumentItem | null>(null);

  const filteredDocs = documents.filter(doc => {
    const matchSearch =
      doc.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      doc.fileName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (doc.shipmentId && doc.shipmentId.toLowerCase().includes(searchTerm.toLowerCase()));
    const matchCat = categoryFilter === 'all' || doc.category.toLowerCase() === categoryFilter.toLowerCase();
    return matchSearch && matchCat;
  });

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

  // DV1: Real file picker upload persisted in vault with initial 'Pending' status
  const handleRealFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const sizeKb = Math.max(1, Math.round(file.size / 1024));
    const sizeLabel = sizeKb >= 1024 ? `${(sizeKb / 1024).toFixed(2)} MB` : `${sizeKb} KB`;

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : undefined;
      const newDoc: DocumentItem = {
        id: 'doc-' + Date.now(),
        title: file.name.replace(/\.[^.]+$/, ''),
        category: (categoryFilter === 'all' ? 'Other' : categoryFilter) as DocumentItem['category'],
        fileName: file.name,
        fileSize: sizeLabel,
        mimeType: file.type || 'application/octet-stream',
        fileDataUrl: dataUrl,
        uploadedAt: formatSystemTimestamp(),
        uploadedBy: currentUser.name,
        status: 'Pending'
      };
      addDocument(newDoc);
      addAuditLog('Uploaded Vault Document', 'Vault', newDoc.title, `${file.name} (${sizeLabel}) uploaded by ${currentUser.name}`);
      showToast('success', 'Document Stored in Vault', `${file.name} uploaded with status "Pending" verification.`);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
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

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.xlsx,.txt"
          onChange={handleRealFileUpload}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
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

        <button
          onClick={() => showToast('info', 'Coming soon', 'Scanning an invoice to create a shipment is not available yet. Upload the file to the vault below, or use + New Shipment to enter the booking yourself.')}
          className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-bold transition-all shrink-0"
        >
          Create Shipment from Scanned Invoice <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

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
          <select
            value={categoryFilter}
            onChange={e => setCategoryFilter(e.target.value)}
            className="bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-1.5 text-xs text-[#F4EFE6]"
          >
            <option value="all">All Document Categories</option>
            <option value="commercial invoice">Commercial Invoice</option>
            <option value="vgm certificate">VGM Certificate</option>
            <option value="customs leo">Customs LEO</option>
            <option value="packing list">Packing List</option>
            <option value="hbl">House Bill of Lading</option>
            <option value="phytosanitary">Phytosanitary Cert</option>
            <option value="dg compliance">DG Compliance</option>
          </select>
        </div>
      </div>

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
              </div>
            </div>
          </div>
        ))}
      </div>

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
