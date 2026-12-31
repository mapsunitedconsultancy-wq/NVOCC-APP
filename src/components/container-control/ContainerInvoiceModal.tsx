import React, { useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { ContainerControlInvoice } from '../../data/container-control';
import { X, Printer, Download, ShieldCheck, FileText, CheckCircle2 } from 'lucide-react';
import { amountInWordsINR } from '../../utils/formatters';
import { formatDateStandard } from '../../utils/systemClock';
import { getPrimaryBankAccount, missingFirmFieldsFor, settingsTabForMissing } from '../../lib/tenantPrintGate';
import { openSettingsTab } from '../../pages/settings/settingsTab';
import { invoiceJurisdictionText } from '../../lib/blLawJurisdiction';
import { firmImage } from '../../services/brandingService';
import { firmStateCodeOf } from '../../lib/gstCompliance';
import { UpiQr } from '../common/UpiQr';
import { stateNameOf as getStateName } from '../../lib/branchOffices';

interface ContainerInvoiceModalProps {
  invoice: ContainerControlInvoice | null;
  onClose: () => void;
}

export const ContainerInvoiceModal: React.FC<ContainerInvoiceModalProps> = ({
  invoice,
  onClose
}) => {
  const { firmDetails, showToast, setActiveView } = useApp();
  const printAreaRef = useRef<HTMLDivElement>(null);

  if (!invoice) return null;

  // Fix 11 H2: the same print gate as every other customer document (legal name, GSTIN, CIN, email, address, bank)
  const missingFirm = missingFirmFieldsFor('INVOICE', firmDetails as any);
  const printBlocked = missingFirm.length > 0;
  const blockedText = `Complete the company profile in Settings first: ${missingFirm.join(', ')}.`;
  const handlePrint = () => {
    if (printBlocked) { showToast('error', 'Print blocked', blockedText); return; }
    window.print();
  };

  const handleDownload = () => {
    if (printBlocked) { showToast('error', 'Print blocked', blockedText); return; }
    showToast('info', 'Opening Print Dialog', 'Select "Save as PDF" to download high-resolution GST invoice.');
    window.print();
  };
  const logo = firmImage(firmDetails as any, 'logo');
  const signature = firmImage(firmDetails as any, 'signature');
  const firmState = firmStateCodeOf(firmDetails as any);
  const sacCodes = [...new Set((invoice.items || []).map(i => String(i.hsnSac || '').trim()).filter(Boolean))];
  const money = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const upiBank = getPrimaryBankAccount(firmDetails);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 overflow-y-auto bg-black/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 no-print animate-fade-in"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="relative w-full max-w-4xl bg-[#0F1D33] border border-[#26395A] rounded-2xl shadow-2xl flex flex-col max-h-[96vh] overflow-hidden"
      >
        
        {/* Top Control Bar with Pinned Top-Right Close (X) */}
        <div className="px-5 py-3 border-b border-[#1C2D4A] flex items-start justify-between gap-3 bg-[#16263F] shrink-0 no-print">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 text-xs font-bold rounded-lg bg-[#E88B2A]/20 text-[#E88B2A] border border-[#E88B2A]/30 uppercase flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5" />
              GST Tax Invoice
            </span>
            <span className="text-sm font-bold text-[#F4EFE6] font-mono">
              {invoice.invoiceNumber}
            </span>
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${
              invoice.status === 'Paid'
                ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                : invoice.status === 'Overdue'
                ? 'bg-rose-950 text-rose-300 border border-rose-800'
                : 'bg-amber-950 text-amber-300 border border-amber-800'
            }`}>
              {invoice.status}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleDownload}
              disabled={printBlocked}
              title={printBlocked ? blockedText : undefined}
              data-cc-invoice-print-blocked={printBlocked ? 'true' : undefined}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-all shadow-md disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download PDF</span>
            </button>

            <button
              onClick={handlePrint}
              disabled={printBlocked}
              title={printBlocked ? blockedText : undefined}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print A4</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Print Preview"
              title="Close Invoice Preview"
              className="p-1.5 rounded-lg bg-[#0F1D33] hover:bg-rose-950/70 text-[#F4EFE6] hover:text-rose-300 border border-[#26395A] hover:border-rose-700/70 transition-colors ml-1 shrink-0"
            >
              <X className="w-5 h-5 stroke-[2.5]" />
            </button>
          </div>
        </div>

        {printBlocked && (
          <div className="px-5 py-2 bg-rose-950/60 border-b border-rose-800 text-rose-200 text-[11px] no-print flex flex-wrap items-center justify-between gap-2" data-cc-invoice-gate>
            <span>{blockedText}</span>
            {/* Fix 15b A9: straight to the tab that holds the first missing item */}
            <button type="button" onClick={() => { onClose(); openSettingsTab(settingsTabForMissing(missingFirm[0] || ''), setActiveView); }} className="px-2.5 py-1 rounded bg-[#E88B2A] text-[#0A1628] font-bold">
              {settingsTabForMissing(missingFirm[0] || '') === 'bank' ? 'Open Bank Accounts' : 'Open Firm Identity'}
            </button>
          </div>
        )}
        {/* Printable Document Sheet */}
        <div className="p-4 sm:p-8 overflow-y-auto flex-1 bg-[#1a2332] flex justify-center">
          <div
            ref={printAreaRef}
            className="printable-area w-full max-w-[800px] bg-white text-zinc-900 p-8 sm:p-10 shadow-2xl rounded-sm border border-zinc-300 text-xs leading-relaxed font-sans relative"
          >
            {/* Header Box */}
            <div className="border-2 border-zinc-900 pb-3 mb-0 p-4 rounded-t-sm flex justify-between items-start bg-zinc-50">
              <div className="flex items-center gap-3">
                {logo ? <img src={logo} alt="" className="w-12 h-12 object-contain" crossOrigin="anonymous" /> : null}
                <div>
                  <h1 className="font-extrabold text-base tracking-wider text-zinc-950 uppercase">{firmDetails.legalName}</h1>
                  <p className="text-[10px] text-zinc-600 font-medium leading-tight">
                    {firmDetails.registeredAddress}<br />
                    Phone: {firmDetails.phone} • Email: {firmDetails.email}<br />
                    GSTIN: <strong className="text-zinc-900">{firmDetails.gstin}</strong> • PAN: <strong className="text-zinc-900">{firmDetails.pan}</strong>
                  </p>
                </div>
              </div>

              <div className="text-right">
                <h2 className="text-xl font-black font-serif text-zinc-950 uppercase tracking-tight">TAX INVOICE</h2>
                <span className="inline-block px-2 py-0.5 bg-zinc-900 text-white font-bold text-[9px] rounded uppercase mt-1">
                  ORIGINAL FOR RECIPIENT
                </span>
                {/* Fix 11 H2: the SAC saved on the lines, never a fixed code */}
                <p className="text-[10px] text-zinc-600 font-mono mt-1">
                  SAC: <strong>{sacCodes.length > 0 ? sacCodes.join(', ') : '—'}</strong>
                </p>
              </div>
            </div>

            {/* Meta Details Row */}
            <div className="border-x-2 border-b-2 border-zinc-900 grid grid-cols-2 text-xs">
              <div className="p-3 border-r-2 border-zinc-900 bg-white">
                <span className="text-[9px] font-bold text-zinc-500 uppercase tracking-wider block mb-1">
                  Bill To (Customer Particulars):
                </span>
                <p className="font-bold text-zinc-950 text-[11px] uppercase">{invoice.customerName}</p>
                <p className="text-zinc-700 text-[10px] leading-tight mt-0.5">{invoice.customerAddress}</p>
                <p className="font-mono text-[10px] font-semibold text-zinc-900 mt-1">
                  GSTIN: {invoice.customerGstin}
                </p>
              </div>

              <div className="p-3 bg-zinc-50 space-y-1 font-mono text-[10.5px]">
                <div className="flex justify-between">
                  <span className="font-sans text-zinc-500 text-[10px]">Invoice Number:</span>
                  <span className="font-bold text-zinc-950">{invoice.invoiceNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-sans text-zinc-500 text-[10px]">Invoice Date:</span>
                  <span className="text-zinc-900">{invoice.invoiceDate ? formatDateStandard(invoice.invoiceDate) : '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-sans text-zinc-500 text-[10px]">Payment Due Date:</span>
                  <span className="font-bold text-zinc-950">{invoice.dueDate ? formatDateStandard(invoice.dueDate) : '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-sans text-zinc-500 text-[10px]">Place of Supply:</span>
                  <span className="text-zinc-900">{invoice.placeOfSupply}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-sans text-zinc-500 text-[10px]">Billing Model:</span>
                  <span className="font-sans font-semibold text-emerald-800">{invoice.billingModel}</span>
                </div>
              </div>
            </div>

            {/* Service Title */}
            <div className="border-x-2 border-b-2 border-zinc-900 px-3 py-1.5 bg-zinc-200 text-zinc-800 text-[10px] font-bold uppercase tracking-wider flex justify-between items-center">
              <span>Container Control Services — {invoice.billingPeriod}</span>
              <span className="text-[9px] font-mono text-zinc-600">State Code: {firmState ? `${firmState}${getStateName(firmState) ? ` (${getStateName(firmState)})` : ''}` : '—'}</span>
            </div>

            {/* Line Items Table */}
            <div className="border-x-2 border-b-2 border-zinc-900 overflow-hidden">
              <table className="w-full text-left text-[10px]">
                <thead className="bg-zinc-100 text-zinc-700 font-bold border-b border-zinc-300">
                  <tr>
                    <th className="p-2 w-8 text-center">Sl</th>
                    <th className="p-2">Description of Service</th>
                    <th className="p-2 text-center">HSN/SAC</th>
                    <th className="p-2 text-right">Qty</th>
                    <th className="p-2 text-right">Rate (₹)</th>
                    <th className="p-2 text-right">Amount (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 font-mono">
                  {invoice.items.map(item => (
                    <tr key={item.sl}>
                      <td className="p-2 text-center text-zinc-500">{item.sl}</td>
                      <td className="p-2 font-sans font-medium text-zinc-900">{item.description}</td>
                      <td className="p-2 text-center text-zinc-600">{item.hsnSac}</td>
                      <td className="p-2 text-right">{item.qty}</td>
                      <td className="p-2 text-right">{money(item.rate)}</td>
                      <td className="p-2 text-right font-bold text-zinc-950">{money(item.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Summary & Tax Table */}
            <div className="border-x-2 border-b-2 border-zinc-900 grid grid-cols-12 text-xs">
              <div className="col-span-7 p-3 border-r-2 border-zinc-900 flex flex-col justify-between bg-zinc-50">
                <div>
                  <span className="text-[9px] font-bold text-zinc-500 uppercase block mb-1">
                    Amount in Words:
                  </span>
                  <p className="font-serif italic text-zinc-900 text-[11px] font-bold leading-tight">
                    {amountInWordsINR(invoice.totalINR)}
                  </p>
                </div>

                {/* Bank Account Details */}
                {(() => {
                  const primaryBank = getPrimaryBankAccount(firmDetails);
                  return (
                    <div className="mt-4 pt-2 border-t border-zinc-300 text-[10px] space-y-0.5">
                      <span className="font-bold text-zinc-900 block text-[9px] uppercase">Bank Remittance Particulars:</span>
                      <p className="font-mono text-zinc-800">
                        Bank: <strong>{primaryBank?.bankName || '—'}</strong>{primaryBank?.branch ? `, ${primaryBank.branch}` : ''}<br />
                        Account Name: <strong>{primaryBank?.accountName || firmDetails.legalName || '—'}</strong><br />
                        Account No: <strong>{primaryBank?.accountNumber || '—'}</strong> • IFSC: <strong>{primaryBank?.ifsc || '—'}</strong><br />
                        UPI ID: <strong>{primaryBank?.upiId || '—'}</strong>
                      </p>
                    </div>
                  );
                })()}
              </div>

              <div className="col-span-5 p-3 font-mono text-[11px] space-y-1.5 bg-white">
                <div className="flex justify-between">
                  <span className="font-sans text-zinc-600">Taxable Subtotal:</span>
                  <span className="font-bold text-zinc-900">{money(invoice.subtotal)}</span>
                </div>
                {/* Fix 11 H2 / H4: the saved tax figures, no fixed "@ 9%" label */}
                <div className="flex justify-between text-zinc-700">
                  <span className="font-sans text-[10px]">CGST:</span>
                  <span>{money(invoice.cgst)}</span>
                </div>
                <div className="flex justify-between text-zinc-700">
                  <span className="font-sans text-[10px]">SGST:</span>
                  <span>{money(invoice.sgst)}</span>
                </div>
                <div className="pt-2 border-t-2 border-zinc-900 flex justify-between text-sm font-black text-zinc-950">
                  <span className="font-sans">Total (INR):</span>
                  <span className="text-[#0A1628]">{money(invoice.totalINR)}</span>
                </div>

                <div className="mt-3 flex items-center justify-between pt-2 border-t border-zinc-200">
                  {/* Fix 11 H2: a real UPI QR for this amount when the company has a UPI id (it was a picture of a QR) */}
                  <div className="text-[9px] text-zinc-500 font-sans leading-tight">
                    {upiBank?.upiId ? 'Scan the UPI QR to pay from any banking app' : 'UPI not set'}
                  </div>
                  {upiBank?.upiId ? (
                    <UpiQr upiId={upiBank.upiId} payeeName={firmDetails.legalName || firmDetails.tradeName || ''} amount={Math.round(Number(invoice.totalINR || 0) * 100) / 100} note={invoice.invoiceNumber} size={56} />
                  ) : null}
                </div>
              </div>
            </div>

            {/* Footer Signature */}
            <div className="border-x-2 border-b-2 border-zinc-900 p-4 rounded-b-sm grid grid-cols-2 bg-zinc-50 text-[10px]">
              <div className="text-zinc-600 flex flex-col justify-end">
                {/* Fix 11 H2: the company's own jurisdiction (its city / state, like the HBL); no interest clause the company did not set */}
                <p data-cc-invoice-jurisdiction>
                  {invoiceJurisdictionText(firmDetails as any)}
                </p>
              </div>

              <div className="flex flex-col items-end text-right justify-between">
                <span className="font-bold text-zinc-900">
                  For and on behalf of<br />
                  <strong className="text-[11px] uppercase font-black text-zinc-950">{firmDetails.legalName}</strong>
                </span>

                <div className="my-2 flex items-center gap-2">
                  {signature ? (
                    <img src={signature} alt="Authorized Signature" className="h-9 object-contain" crossOrigin="anonymous" />
                  ) : (
                    <div className="h-6 border-b border-zinc-400 w-32 text-center pb-0.5 text-[8px] text-zinc-400">
                      Signatory Not Uploaded
                    </div>
                  )}
                </div>

                <span className="text-[8.5px] text-zinc-500 uppercase font-semibold">Authorised Signatory</span>
              </div>
            </div>

          </div>
        </div>

      </div>
    </div>
  );
};
