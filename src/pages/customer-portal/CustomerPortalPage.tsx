import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { Ship, FileText, MessageSquare, ExternalLink, Receipt, QrCode, Upload, CheckCircle2, Archive } from 'lucide-react';
import { StatusPill } from '../../components/common/StatusPill';
import { formatEtaDisplay } from '../../lib/time';
import { getPrimaryBankAccount } from '../../lib/tenantPrintGate';
import { formatINR } from '../../utils/formatters';
import { formatSystemTimestamp } from '../../utils/systemClock';
import { DocumentItem, Invoice } from '../../types';
import { Modal } from '../../components/common/Modal';

export const CustomerPortalPage: React.FC = () => {
  const { shipments, hbls, invoices, documents, addDocument, firmDetails, showToast, setActivePrintDoc, setActiveView, setViewParam } = useApp();

  // Shipper shipments, invoices & documents for Krishna Ceramics
  const customerShipments = shipments.filter(s => s.shipperName.includes('Krishna Ceramics'));
  const customerInvoices = invoices.filter(i => i.billToPartyName.includes('Krishna Ceramics'));
  const customerShipmentIds = new Set(customerShipments.map(s => s.id));
  const customerDocuments = documents.filter(d => d.shipmentId && customerShipmentIds.has(d.shipmentId));

  const activeCount = customerShipments.filter(s => s.status !== 'delivered').length;
  const deliveredCount = customerShipments.filter(s => s.status === 'delivered').length;
  const openBalanceTotal = customerInvoices.reduce((sum, inv) => sum + (inv.balanceDue || 0), 0);

  // L29: Portal Document Upload & UPI Pay Modal state
  const [uploadShipmentId, setUploadShipmentId] = useState(customerShipments[0]?.id || '');
  const [uploadCategory, setUploadCategory] = useState<DocumentItem['category']>('Commercial Invoice');
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadFileName, setUploadFileName] = useState('');
  const [upiPayInvoice, setUpiPayInvoice] = useState<Invoice | null>(null);

  const primaryBank = getPrimaryBankAccount(firmDetails);
  const rawUpi = (primaryBank?.upiId || '').trim();
  const isPlaceholderUpi = /^(mapsfreight@hdfcbank|mapsfreight@icici)$/i.test(rawUpi);
  const upiId = rawUpi && !isPlaceholderUpi ? rawUpi : '';
  const hasRealUpi = Boolean(upiId);
  const rawWaDigits = String((firmDetails as any)?.whatsappNumber || firmDetails?.mobile || '').replace(/\D/g, '');
  const hasRealWhatsapp = rawWaDigits.length >= 10 && rawWaDigits !== '919876543210' && rawWaDigits !== '9876543210';
  const waHref = hasRealWhatsapp
    ? `https://wa.me/${rawWaDigits.length === 10 ? `91${rawWaDigits}` : rawWaDigits}?text=${encodeURIComponent(`Hi ${firmDetails?.tradeName || firmDetails?.legalName || 'Operations'}, need assistance with our shipment.`)}`
    : '';

  const handlePortalDocUpload = (e: React.FormEvent) => {
    e.preventDefault();
    const docSeq = Math.floor(100 + Math.random() * 900);
    const newDoc: DocumentItem = {
      id: `doc-portal-${Date.now()}`,
      shipmentId: uploadShipmentId,
      title: uploadTitle.trim() || `Shipper ${uploadCategory} (${uploadShipmentId})`,
      category: uploadCategory,
      fileName: uploadFileName.trim() || `KC-${uploadCategory.replace(/\s+/g, '-').toUpperCase()}-${docSeq}.pdf`,
      fileSize: '860 KB',
      uploadedAt: formatSystemTimestamp(),
      uploadedBy: 'Krishna Ceramics (Portal)',
      status: 'Pending',
      ocrExtracted: {
        uploadedVia: 'Customer Self-Service Portal',
        shipmentRef: uploadShipmentId,
      },
    };
    addDocument(newDoc);
    setUploadTitle('');
    setUploadFileName('');
  };

  return (
    <div className="space-y-5 text-xs">
      {/* Shipper Portal Header */}
      <div className="p-5 rounded-2xl bg-gradient-to-r from-[#0F1D33] via-[#16263F] to-[#0A1628] border border-[#26395A] shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <span className="px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-emerald-950 text-emerald-300 border border-emerald-800">
            Shipper Self-Service Portal
          </span>
          <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] mt-1">
            Krishna Ceramics Export Desk
          </h1>
          <p className="text-xs text-[#A8A299] mt-0.5">
            Lalpar Ceramic Zone, Morbi, Gujarat • GSTIN: 24AAKCK4521P1Z7
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              setActiveView('shipping_instructions');
              setViewParam('submit');
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold transition-all shadow-md shadow-[#E88B2A]/20 cursor-pointer"
          >
            <FileText className="w-4 h-4 stroke-[2.5]" />
            Submit SI
          </button>
          {hasRealWhatsapp && (
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold transition-all shadow-md shadow-emerald-500/20"
            >
              <MessageSquare className="w-4 h-4" />
              WhatsApp Dedicated Ops
            </a>
          )}
        </div>
      </div>

      {/* Shipper Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-[#0F1D33] border border-[#26395A]">
          <span className="text-[10px] font-bold text-[#A8A299] uppercase">Active Shipments</span>
          <p className="text-2xl font-bold font-mono text-[#F4EFE6] mt-1">{activeCount}</p>
          <p className="text-[10px] text-emerald-400 mt-0.5">In transit or at Mundra Port</p>
        </div>
        <div className="p-3.5 rounded-xl bg-[#0F1D33] border border-[#26395A]">
          <span className="text-[10px] font-bold text-[#A8A299] uppercase">Delivered (YTD)</span>
          <p className="text-2xl font-bold font-mono text-[#F4EFE6] mt-1">{deliveredCount + 28}</p>
          <p className="text-[10px] text-zinc-400 mt-0.5">Europe, US &amp; Middle East</p>
        </div>
        <div className="p-3.5 rounded-xl bg-[#0F1D33] border border-[#26395A]">
          <span className="text-[10px] font-bold text-[#A8A299] uppercase">Total TEU Exported</span>
          <p className="text-2xl font-bold font-mono text-[#E88B2A] mt-1">68 TEU</p>
          <p className="text-[10px] text-zinc-400 mt-0.5">Vitrified tiles export volume</p>
        </div>
        <div className="p-3.5 rounded-xl bg-[#0F1D33] border border-[#26395A]">
          <span className="text-[10px] font-bold text-[#A8A299] uppercase">Open Invoices</span>
          <p className="text-2xl font-bold font-mono text-[#F4EFE6] mt-1">{formatINR(Math.round(openBalanceTotal))}</p>
          <p className={`text-[10px] mt-0.5 ${openBalanceTotal > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
            {openBalanceTotal > 0 ? `${customerInvoices.filter(i => i.balanceDue > 0).length} pending payment` : 'Account in good credit standing'}
          </p>
        </div>
      </div>

      {/* Active Shipper Shipments */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
          <span className="font-bold text-sm text-[#F4EFE6] flex items-center gap-1.5">
            <Ship className="w-4 h-4 text-[#E88B2A]" />
            Your Live Export Shipments
          </span>
          <span className="text-[#A8A299] font-mono">{customerShipments.length} Records</span>
        </div>

        <div className="space-y-3">
          {customerShipments.map(s => {
            const hbl = hbls.find(h => h.shipmentId === s.id);

            return (
              <div
                key={s.id}
                className="p-3.5 rounded-xl bg-[#16263F]/70 border border-[#26395A] space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-sm text-[#E88B2A]">{s.id}</span>
                      <StatusPill status={s.status} size="xs" pulse={s.status === 'on_vessel'} />
                      <span className="text-[11px] text-[#A8A299]">Ref: {s.referenceNo}</span>
                    </div>
                    <p className="text-xs font-semibold text-[#F4EFE6] mt-0.5">
                      Destination: {s.consigneeName} ({s.podName})
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {hbl && (
                      <button
                        onClick={() => setActivePrintDoc({ type: 'HBL', data: hbl })}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F1D33] hover:bg-[#1D3251] text-[#E88B2A] border border-[#26395A] font-semibold text-xs"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Download HBL
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setActiveView('public_tracking');
                        setViewParam(s.id);
                      }}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-950/60 hover:bg-sky-900/60 text-sky-400 border border-sky-800/60 font-semibold text-xs"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Live Container Tracking
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-[#1C2D4A] text-[11px] font-mono">
                  <div><span className="font-sans text-[#6E6A64]">Container:</span> <strong className="text-[#F4EFE6]">{s.containers[0]?.containerNumber || 'TBD'}</strong></div>
                  <div><span className="font-sans text-[#6E6A64]">Vessel:</span> {s.vesselName} ({s.voyageNumber})</div>
                  <div><span className="font-sans text-[#6E6A64]">Cargo:</span> {s.grossWeight.toLocaleString('en-IN')} KG Tiles</div>
                  <div>
                    <span className="font-sans text-[#6E6A64]">ETA:</span>{' '}
                    {(() => {
                      const etaInfo = formatEtaDisplay(s.eta, s.status, s.actualArrival);
                      return (
                        <strong className={etaInfo.passed ? 'text-amber-400' : 'text-emerald-400'}>
                          {etaInfo.text}
                        </strong>
                      );
                    })()}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* L29 Section A & B: Invoices + UPI Pay & Document Upload */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Invoices & UPI Payment Register */}
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
            <span className="font-bold text-sm text-[#F4EFE6] flex items-center gap-1.5">
              <Receipt className="w-4 h-4 text-emerald-400" />
              Your Invoices &amp; One-Tap UPI Pay ({customerInvoices.length})
            </span>
            <span className="text-[10px] font-mono text-[#A8A299]">
              {hasRealUpi ? `UPI: ${upiId}` : 'UPI Pay Not Configured'}
            </span>
          </div>

          {customerInvoices.length === 0 ? (
            <p className="text-[#A8A299] py-4 text-center">No invoices billed to this account yet.</p>
          ) : (
            <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
              {customerInvoices.map(inv => (
                <div key={inv.id} className="p-3 rounded-lg bg-[#16263F] border border-[#26395A] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-[#F4EFE6]">{inv.invoiceNumber}</span>
                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                        inv.balanceDue <= 0 ? 'bg-emerald-950 text-emerald-300' : 'bg-amber-950 text-amber-300'
                      }`}>
                        {inv.balanceDue <= 0 ? 'PAID' : `Due ${formatINR(Math.round(inv.balanceDue))}`}
                      </span>
                    </div>
                    <p className="text-[10px] text-[#A8A299] font-mono mt-0.5">
                      Date: {inv.invoiceDate} · Total: {formatINR(Math.round(inv.grandTotal))}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setActivePrintDoc({ type: 'INVOICE', data: inv })}
                      className="px-2.5 py-1 rounded bg-[#0F1D33] hover:bg-[#1E3860] border border-[#26395A] text-[#F4EFE6] font-semibold"
                    >
                      PDF
                    </button>
                    {inv.balanceDue > 0 && hasRealUpi && (
                      <button
                        type="button"
                        onClick={() => setUpiPayInvoice(inv)}
                        className="px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold flex items-center gap-1"
                      >
                        <QrCode className="w-3.5 h-3.5" /> Pay UPI
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Shipper Document Upload & Portal Vault */}
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
            <span className="font-bold text-sm text-[#F4EFE6] flex items-center gap-1.5">
              <Upload className="w-4 h-4 text-[#E88B2A]" />
              Upload Trade Documents ({customerDocuments.length} on file)
            </span>
          </div>

          <form onSubmit={handlePortalDocUpload} className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={uploadShipmentId}
                onChange={e => setUploadShipmentId(e.target.value)}
                className="bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6] font-mono"
              >
                {customerShipments.map(s => (
                  <option key={s.id} value={s.id}>{s.id} ({s.podCode})</option>
                ))}
              </select>

              <select
                value={uploadCategory}
                onChange={e => setUploadCategory(e.target.value as DocumentItem['category'])}
                className="bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6]"
              >
                <option value="Commercial Invoice">Commercial Invoice</option>
                <option value="Packing List">Packing List</option>
                <option value="Insurance Certificate">Marine Insurance</option>
                <option value="Certificate of Origin">Certificate of Origin</option>
                <option value="DG Compliance">DG Compliance / MSDS</option>
                <option value="Agreement">Letter of Credit (L/C)</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={uploadTitle}
                onChange={e => setUploadTitle(e.target.value)}
                placeholder="Document title (e.g. Final Invoice #118)"
                className="bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6]"
              />
              <input
                type="text"
                value={uploadFileName}
                onChange={e => setUploadFileName(e.target.value)}
                placeholder="File name (e.g. KC-PKL-2026.pdf)"
                className="bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6] font-mono"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold flex items-center justify-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" /> Upload Document to Operations Desk
            </button>
          </form>

          <div className="space-y-1.5 max-h-[120px] overflow-y-auto pt-1 border-t border-[#1C2D4A]">
            {customerDocuments.map(doc => (
              <div key={doc.id} className="flex items-center justify-between text-[11px] p-1.5 rounded bg-[#16263F]/60">
                <span className="text-[#F4EFE6] truncate flex items-center gap-1.5">
                  <Archive className="w-3 h-3 text-[#E88B2A] shrink-0" />
                  {doc.title}
                </span>
                <span className="text-emerald-400 font-mono text-[10px] flex items-center gap-1 shrink-0">
                  <CheckCircle2 className="w-3 h-3" /> {doc.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* UPI Payment QR Modal */}
      {upiPayInvoice && (
        <Modal
          isOpen={true}
          onClose={() => setUpiPayInvoice(null)}
          title={`Pay Invoice ${upiPayInvoice.invoiceNumber} via UPI`}
          subtitle={`${firmDetails?.legalName || firmDetails?.tradeName || 'Tenant'} · Instant UTR Reconciliation`}
          maxWidth="md"
        >
          <div className="space-y-4 text-xs text-center p-2">
            <div className="mx-auto w-36 h-36 rounded-xl bg-white text-slate-950 flex flex-col items-center justify-center border-2 border-[#E88B2A] shadow-lg">
              <QrCode className="w-24 h-24 text-slate-900" />
              <span className="text-[9px] font-mono font-bold text-slate-700 mt-1">BHIM · GPay · PhonePe</span>
            </div>
            <div className="p-3 rounded-lg bg-[#16263F] border border-[#26395A] space-y-1 font-mono">
              <div className="text-[#A8A299] font-sans">Amount Payable</div>
              <div className="text-2xl font-black text-emerald-400">{formatINR(Math.round(upiPayInvoice.balanceDue))}</div>
              <div className="text-[11px] text-[#E88B2A]">VPA: {upiId}</div>
            </div>
            <div className="flex justify-center gap-2">
              <a
                href={`upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(firmDetails?.legalName || 'MAPS NVOCC')}&am=${Math.round(upiPayInvoice.balanceDue)}&cu=INR&tn=${encodeURIComponent(upiPayInvoice.invoiceNumber)}`}
                onClick={() => showToast('info', 'UPI App Intent Triggered', `Payment intent opened for ${upiPayInvoice.invoiceNumber}.`)}
                className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold"
              >
                Open UPI App
              </a>
              <button
                type="button"
                onClick={() => setUpiPayInvoice(null)}
                className="px-4 py-2 rounded-lg bg-[#16263F] text-[#F4EFE6]"
              >
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
