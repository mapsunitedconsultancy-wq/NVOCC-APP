import { usePermission } from '../../utils/usePermission';
import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { Invoice } from '../../types';
import { formatINR } from '../../utils/formatters';
import { Receipt, Plus, Printer, CheckCircle2, Clock, AlertTriangle, Search, Filter, DollarSign, MessageSquare, Download, FileSpreadsheet, ArrowLeft, ExternalLink, Eye, Ban, FileMinus2 } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { WhatsAppPreviewModal } from '../../components/common/WhatsAppPreviewModal';
import { calculateInvoiceAging, formatDateStandard, getSystemDate, getSystemDateISO } from '../../utils/systemClock';
import { validateGSTIN } from '../../utils/validators';
import { DEFAULT_SYSTEM_ROE } from '../../lib/jobPnl';
import { findLegacyZeroGstInvoices } from '../../utils/invoiceUtils';
import { getPrimaryBankAccount } from '../../lib/tenantPrintGate';
import { isInvoiceOverdue, isOpenReceivable, summarizeReceivables } from '../../lib/invoiceOverdue';
import { cancelBlockReason, canCancelInvoiceRole } from '../../lib/invoiceRules';
import { splitCollected } from '../../lib/invoicePrintView';
import { classifyGstr1Invoice, defaultPaymentMode, resolveInvoiceBillTo } from '../../lib/gstCompliance';
import { invoiceRateRows, posPortalText } from '../../lib/gstr1Rows';
import { invoiceStatusWord, isFullyCredited, creditedLabel } from '../../lib/creditNotes';

interface InvoicingPageProps {
  onOpenNewInvoice: () => void;
}

export const InvoicingPage: React.FC<InvoicingPageProps> = ({ onOpenNewInvoice }) => {
  const { invoices, recordPayment, cancelInvoice, createCreditNote, setActivePrintDoc, showToast, viewParam, setViewParam, setActiveView, firmDetails, currentUser, parties } = useApp();
  const perm = usePermission();

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [activeBillingTab, setActiveBillingTab] = useState<'invoices' | 'ledger' | 'outstanding'>('invoices');

  const exactInvoiceMatch = React.useMemo(() => {
    if (!viewParam || viewParam.startsWith('filter:')) return null;
    return invoices.find(inv => inv.id === viewParam || inv.invoiceNumber === viewParam) || null;
  }, [invoices, viewParam]);

  // Sync drilldown filters
  React.useEffect(() => {
    if (viewParam) {
      if (viewParam === 'filter:pending') {
        setStatusFilter('pending');
      } else if (viewParam === 'filter:overdue') {
        setStatusFilter('Overdue');
      } else if (!viewParam.startsWith('filter:') && !exactInvoiceMatch) {
        setSearchTerm(viewParam);
      }
    }
  }, [viewParam, exactInvoiceMatch]);

  // Record payment modal & cancellation modal
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payDate, setPayDate] = useState<string>(getSystemDateISO());
  const [payTds, setPayTds] = useState<number>(0);
  const [payMode, setPayMode] = useState('RTGS / NEFT');
  const [payRef, setPayRef] = useState('');
  const [cancelTargetInvoice, setCancelTargetInvoice] = useState<Invoice | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const legacyZeroGstInvoices = React.useMemo(() => findLegacyZeroGstInvoices(invoices), [invoices]);

  const getInvAging = (inv: Invoice) =>
    calculateInvoiceAging(
      inv.dueDate,
      inv.status === 'Paid' || inv.status === 'Cancelled' || inv.invoiceType === 'Credit Note'
    );

  const filteredInvoices = invoices.filter(inv => {
    const matchSearch =
      inv.invoiceNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
      inv.billToPartyName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (inv.shipmentId && inv.shipmentId.toLowerCase().includes(searchTerm.toLowerCase()));
    const invAging = getInvAging(inv);
    // Same overdue/pending rule as the Dashboard (src/lib/invoiceOverdue.ts)
    const derivedOverdue = isInvoiceOverdue(inv);
    const matchStatus =
      statusFilter === 'all' ||
      (statusFilter.toLowerCase() === 'pending' && isOpenReceivable(inv)) ||
      (statusFilter.toLowerCase() === 'overdue' && derivedOverdue) ||
      (statusFilter.toLowerCase() !== 'pending' && statusFilter.toLowerCase() !== 'overdue' && inv.status.toLowerCase() === statusFilter.toLowerCase());
    return matchSearch && matchStatus;
  });

  // Aging summary (INV1, INV2): exclude Cancelled & Credit Notes from collections and compute dynamic aging buckets
  // D5: an invoice fully covered by a credit note is out of collections and outstanding
  const activeNonCnInvoices = invoices.filter(
    inv => inv.status !== 'Cancelled' && inv.invoiceType !== 'Credit Note' && !isFullyCredited(inv, invoices)
  );
  const totalReceivables = activeNonCnInvoices.reduce((sum, inv) => sum + Math.max(0, inv.balanceDue || 0), 0);
  // Real count behind the "Total Open Receivables" card: the company's own unpaid invoices
  const unpaidInvoices = activeNonCnInvoices.filter(inv => (inv.balanceDue || 0) > 0);
  const unpaidCustomerCount = new Set(unpaidInvoices.map(inv => inv.billToPartyName)).size;
  // A5: collections never exceed an invoice's total; any extra is shown apart as "Advance / excess received"
  const totalCollected = activeNonCnInvoices.reduce((sum, inv) => sum + splitCollected(inv).collected, 0);
  const totalExcessReceived = activeNonCnInvoices.reduce((sum, inv) => sum + splitCollected(inv).excess, 0);
  const receivables = summarizeReceivables(invoices);
  const overdueInvoices = receivables.overdueInvoices;
  const totalOverdueAmount = receivables.overdueTotal;
  const overdueAccountCount = receivables.overdueAccountCount;

  const handleOpenPayment = (inv: Invoice) => {
    setSelectedInvoice(inv);
    setPayMode(defaultPaymentMode(inv, parties));
    setPayAmount(inv.balanceDue);
    setPayDate(getSystemDateISO());
    setPayTds(0);
    setPayRef('');
  };

  const handleConfirmPayment = () => {
    if (!selectedInvoice || (!payAmount && !payTds)) return;
    // R14: more than the open balance is refused (the context checks it too); payment date and TDS are recorded
    const open = Number(selectedInvoice.balanceDue) || 0;
    if (payAmount + payTds > open + 0.005) {
      showToast('error', 'Amount Above Open Balance', `The open balance is ${formatINR(open)}. Enter that amount or less.`);
      return;
    }
    const dateText = payDate ? formatDateStandard(new Date(`${payDate}T00:00:00`)) : formatDateStandard(getSystemDate());
    recordPayment(selectedInvoice.id, payAmount, payMode, payRef, { receiptDate: dateText, tdsDeductedINR: payTds });
    setSelectedInvoice(null);
    setPayTds(0);
  };

  const handleConfirmCancel = () => {
    if (!cancelTargetInvoice) return;
    if (!canCancelInvoiceRole(currentUser?.role)) {
      showToast('error', 'Not Allowed', 'Only a Super Admin or Finance user can cancel an invoice.');
      return;
    }
    if (!cancelReason.trim()) {
      showToast('error', 'Reason Required', 'Enter a cancellation reason for the GST audit trail.');
      return;
    }
    cancelInvoice(cancelTargetInvoice.id, cancelReason.trim());
    setCancelTargetInvoice(null);
    setCancelReason('');
  };

  const handleCreateCn = (inv: Invoice) => {
    createCreditNote(inv.id, inv.grandTotal, `Credit Note against ${inv.invoiceNumber}`);
  };

  const [waReminderInvoice, setWaReminderInvoice] = useState<Invoice | null>(null);

  const handleSendReminder = (inv: Invoice) => {
    setWaReminderInvoice(inv);
  };

  // Official Indian GST Portal GSTR-1 B2B Format CSV Exporter (CSV1: Requires valid Firm GSTIN)
  const exportGstr1Csv = () => {
    const firmGstinCheck = validateGSTIN(firmDetails?.gstin || '');
    if (!firmGstinCheck.isValid) {
      showToast(
        'error',
        'Firm GSTIN Missing or Invalid',
        'Configure a valid 15-character GSTIN in Tenant Settings before exporting GSTR-1.'
      );
      return;
    }
    // A2: this file is the B2B table (registered Indian bill-to). Foreign, unregistered and credit-note rows have their own
    // tables in Reports > GSTR-1; cancelled invoices are never listed.
    const live = invoices.filter(inv => inv.status !== 'Cancelled');
    const exportable = live.filter(inv => classifyGstr1Invoice(inv, parties).table === '4A');
    if (exportable.length === 0) {
      showToast('warning', 'No B2B Invoices', live.length > 0
        ? 'None of the active invoices is a B2B invoice (registered Indian customer). Foreign and unregistered customers are in Reports > GSTR-1.'
        : 'There are no active invoices to export.');
      return;
    }

    const headers = 'GSTIN/UIN of Recipient,Receiver Name,Invoice Number,Invoice Date,Invoice Value,Place Of Supply,Reverse Charge,Applicable % of Tax Rate,Invoice Type,E-Commerce GSTIN,Rate,Taxable Value,Cess Amount\n';
    // D1: one row per invoice per GST rate (a 0% line is never counted at 18%); D2: place of supply as "24-Gujarat"
    const rows = exportable.flatMap(inv => {
      const cls = classifyGstr1Invoice(inv, parties);
      const gstin = (inv.billToGstin || '').trim();
      const receiver = inv.billToPartyName.replace(/"/g, '""');
      const invNo = inv.invoiceNumber;
      const invDate = formatDateStandard(inv.invoiceDate); // GST offline tool format dd-mmm-yyyy
      const invVal = Number(inv.grandTotal || 0).toFixed(2);
      const pos = posPortalText(cls.posCode || cls.formattedPos);
      return invoiceRateRows(inv).map(rr =>
        `"${gstin}","${receiver}","${invNo}","${invDate}","${invVal}","${pos}","${inv.isReverseCharge ? 'Y' : 'N'}","","Regular B2B","","${rr.rate}","${rr.taxable.toFixed(2)}","0"`
      );
    }).join('\n');

    const blob = new Blob([headers + rows], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `GSTR-1_B2B_Returns_${getSystemDateISO().slice(0, 7)}.csv`;
    a.click();
    const skipped = live.length - exportable.length;
    showToast('success', 'GSTR-1 B2B Return Exported', `${exportable.length} B2B invoice(s) exported for the GST Portal offline tool${skipped > 0 ? `; ${skipped} other invoice(s) (foreign, unregistered, credit notes) are in Reports > GSTR-1` : ''}.`);
  };

  return (
    <div className="space-y-4 text-xs">
      {exactInvoiceMatch ? (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
            <div>
              <button
                onClick={() => setViewParam(undefined)}
                className="flex items-center gap-1.5 text-xs text-[#A8A299] hover:text-[#F4EFE6] transition-colors mb-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Invoices Register
              </button>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl sm:text-2xl font-bold font-mono tracking-tight text-[#E88B2A]">
                  {exactInvoiceMatch.invoiceNumber}
                </h1>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                  exactInvoiceMatch.invoiceType === 'Credit Note'
                    ? 'bg-purple-950 text-purple-300 border border-purple-800'
                    : creditedLabel(exactInvoiceMatch, invoices)
                    ? 'bg-purple-950 text-purple-300 border border-purple-800'
                    : exactInvoiceMatch.status === 'Paid'
                    ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                    : exactInvoiceMatch.status === 'Overdue' || exactInvoiceMatch.status === 'Cancelled'
                    ? 'bg-rose-950 text-rose-300 border border-rose-800'
                    : 'bg-amber-950 text-amber-300 border border-amber-800'
                }`}>
                  {exactInvoiceMatch.invoiceType === 'Credit Note' ? 'Adjusted' : exactInvoiceMatch.status === 'Cancelled' ? 'CANCELLED' : invoiceStatusWord(exactInvoiceMatch, invoices)}
                </span>
                <span className="text-xs text-[#A8A299]">{exactInvoiceMatch.invoiceType}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {exactInvoiceMatch.shipmentId && (
                <button
                  onClick={() => {
                    setViewParam(exactInvoiceMatch.shipmentId);
                    setActiveView('shipments');
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-sky-300 border border-[#26395A] font-semibold"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Shipment ({exactInvoiceMatch.shipmentId})
                </button>
              )}
              {exactInvoiceMatch.status !== 'Paid' && exactInvoiceMatch.status !== 'Cancelled' && exactInvoiceMatch.invoiceType !== 'Credit Note' && !isFullyCredited(exactInvoiceMatch, invoices) && (
                <>
                  <button
                    onClick={() => handleSendReminder(exactInvoiceMatch)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-emerald-400 border border-[#26395A] font-semibold"
                  >
                    <MessageSquare className="w-3.5 h-3.5 disabled:opacity-40 disabled:cursor-not-allowed" />
                    WhatsApp Reminder
                  </button>
                  <button
                    {...perm.btn('invoice.recordPayment')}
                    onClick={() => handleOpenPayment(exactInvoiceMatch)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-950 hover:bg-emerald-900 text-emerald-300 border border-emerald-800 font-bold"
                  >
                    Record Payment
                  </button>
                  {!cancelBlockReason(exactInvoiceMatch, 'super_admin') && (
                    <button
                      {...perm.btn('invoice.cancel')}
                      onClick={() => { setCancelTargetInvoice(exactInvoiceMatch); setCancelReason(''); }}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-950/70 hover:bg-rose-900 text-rose-300 border border-rose-800 font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
                      title={perm.why('invoice.cancel') || "Cancel this unpaid invoice (Super Admin / Finance, reason is logged)"}
                    >
                      <Ban className="w-3.5 h-3.5" />
                      Cancel invoice
                    </button>
                  )}
                </>
              )}
              {exactInvoiceMatch.status !== 'Cancelled' && exactInvoiceMatch.invoiceType !== 'Credit Note' && (
                <button
                  {...perm.btn('creditNote.create')}
                  onClick={() => handleCreateCn(exactInvoiceMatch)}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-purple-950/70 hover:bg-purple-900 text-purple-300 border border-purple-800 font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <FileMinus2 className="w-3.5 h-3.5" />
                  Issue Credit Note
                </button>
              )}
              <button
                onClick={() => setActivePrintDoc({ type: 'INVOICE', data: exactInvoiceMatch })}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold shadow-md"
              >
                <Download className="w-3.5 h-3.5" />
                View / Download GST Tax Invoice PDF
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#E88B2A] block">Billed To Party</span>
              <p className="font-bold text-sm text-[#F4EFE6]">{exactInvoiceMatch.billToPartyName}</p>
              {(() => {
                const bt = resolveInvoiceBillTo(exactInvoiceMatch, parties);
                return (
                  <>
                    <p className="font-mono text-[#A8A299]">{bt.foreign ? 'Tax ID / VAT' : 'GSTIN'}: {(bt.foreign ? (exactInvoiceMatch.billToVatId || exactInvoiceMatch.billToGstin) : exactInvoiceMatch.billToGstin) || '—'}</p>
                    {bt.foreign && <p className="text-[#A8A299]">Country: {bt.country || '—'}</p>}
                    <p className="text-[#A8A299]">Place of Supply: {bt.foreign ? '96 — Other Country' : (bt.posCode ? `${bt.posCode} — ${bt.stateName}` : '—')}</p>
                  </>
                );
              })()}
            </div>

            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-1.5 font-mono">
              <span className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#E88B2A] block">Dates &amp; Compliance</span>
              <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Invoice Date:</span><span className="text-[#F4EFE6]">{formatDateStandard(exactInvoiceMatch.invoiceDate)}</span></div>
              <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Due Date:</span><span className="text-[#F4EFE6]">{formatDateStandard(exactInvoiceMatch.dueDate)}</span></div>
              <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Issuer Legal Name:</span><span className="text-[#F4EFE6] font-sans">{firmDetails?.legalName || '—'}</span></div>
            </div>

            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-1.5 font-mono">
              <span className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#E88B2A] block">Tax &amp; Balance Summary</span>
              <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Taxable Value:</span><span className="text-[#F4EFE6]">{formatINR(Math.round(exactInvoiceMatch.subtotal || 0))}</span></div>
              <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Total GST:</span><span className="text-amber-300">{formatINR(Math.round(exactInvoiceMatch.totalTax || 0))}</span></div>
              <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Grand Total:</span><span className="text-emerald-400 font-bold">{formatINR(Math.round(exactInvoiceMatch.grandTotal))}</span></div>
              <div className="flex justify-between border-t border-[#1C2D4A] pt-1"><span className="text-[#A8A299] font-sans">Balance Due:</span><span className="text-rose-400 font-bold">{formatINR(Math.round(exactInvoiceMatch.balanceDue || 0))}</span></div>
            </div>
          </div>

          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
            <span className="font-bold text-sm text-[#F4EFE6] block pb-2 border-b border-[#1C2D4A]">
              Line Items &amp; HSN/SAC Breakdown ({exactInvoiceMatch.lineItems?.length || 0})
            </span>
            <div className="border border-[#26395A] rounded-lg overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-[#16263F] text-[#A8A299] border-b border-[#26395A]">
                  <tr>
                    <th className="p-2.5">Description</th>
                    <th className="p-2.5">SAC/HSN</th>
                    <th className="p-2.5 text-right">Taxable (₹)</th>
                    <th className="p-2.5 text-right">GST %</th>
                    <th className="p-2.5 text-right">Total (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1C2D4A] font-mono">
                  {(exactInvoiceMatch.lineItems || []).map((li: any, idx: number) => {
                    const fxRate = Number(exactInvoiceMatch.exchangeRate || DEFAULT_SYSTEM_ROE);
                    const ccy = String(li.currency || 'INR').toUpperCase();
                    const qty = Number(li.quantity ?? 1);
                    const rate = Number(li.rate ?? 0);
                    const rawAmount = Number(li.amount ?? (qty * rate));
                    const derivedInrBase =
                      li.taxableAmountINR ??
                      li.amountINR ??
                      (ccy === 'USD' ? Math.round(rawAmount * fxRate) : rawAmount);
                    const gstPct = Number(li.gstRate ?? (exactInvoiceMatch.isExport ? 0 : 18));
                    const derivedGst = Number(li.gstAmount ?? Math.round((derivedInrBase * gstPct) / 100));
                    const derivedTotal =
                      li.totalINR ??
                      li.totalAmount ??
                      (ccy === 'USD' ? Math.round(derivedInrBase + derivedGst) : (derivedInrBase + derivedGst));
                    return (
                      <tr key={li.id || idx} className="hover:bg-[#16263F]/40">
                        <td className="p-2.5 font-sans text-[#F4EFE6]">{li.description}</td>
                        <td className="p-2.5 text-[#A8A299]">{li.sacCode || li.hsnSacCode || '996521'}</td>
                        <td className="p-2.5 text-right text-[#F4EFE6]">{formatINR(Math.round(Number(derivedInrBase) || 0))}</td>
                        <td className="p-2.5 text-right text-amber-300">{gstPct}%</td>
                        <td className="p-2.5 text-right font-bold text-emerald-400">{formatINR(Math.round(Number(derivedTotal) || 0))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
            <Receipt className="w-6 h-6 text-[#E88B2A]" />
            GST Tax Invoicing & Accounts Receivable
          </h1>
          <p className="text-xs text-[#A8A299] mt-0.5">
            {invoices.length} invoices generated • Multi-tier aging analysis and UPI QR collections
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={exportGstr1Csv}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] transition-colors"
            title="Download GSTR-1 B2B CSV ready for GST Portal upload"
          >
            <Download className="w-3.5 h-3.5 text-[#E88B2A]" />
            Export GSTR-1 (CSV)
          </button>
          <button
            onClick={onOpenNewInvoice}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md shadow-[#E88B2A]/20"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            + Create Tax Invoice
          </button>
        </div>
      </div>

      {/* Financial Aging KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-3.5 rounded-xl bg-[#0F1D33] border border-[#26395A]">
          <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider">Total Open Receivables</span>
          <p className="text-xl font-bold font-mono text-[#F4EFE6] mt-1">{formatINR(totalReceivables)}</p>
          {unpaidInvoices.length > 0 && (
            <p className="text-[10px] text-amber-400 mt-0.5">
              {unpaidInvoices.length} unpaid invoice(s) from {unpaidCustomerCount} customer(s)
            </p>
          )}
        </div>

        <div className="p-3.5 rounded-xl bg-[#0F1D33] border border-rose-800/50">
          <span className="text-[10px] font-bold text-rose-300 uppercase tracking-wider">Overdue Receivables (Past Due)</span>
          <p className="text-xl font-bold font-mono text-rose-200 mt-1">{formatINR(totalOverdueAmount)}</p>
          <p className="text-[10px] text-rose-300/80 mt-0.5">
            {overdueInvoices.length} overdue invoice(s) across {overdueAccountCount} account(s)
          </p>
        </div>

        <div className="p-3.5 rounded-xl bg-[#0F1D33] border border-emerald-800/50">
          <span className="text-[10px] font-bold text-emerald-300 uppercase tracking-wider">Total Realized Collections (Excl. CN)</span>
          <p className="text-xl font-bold font-mono text-emerald-300 mt-1">{formatINR(totalCollected)}</p>
          <p className="text-[10px] text-emerald-400/80 mt-0.5">Recorded invoice receipts</p>
          {totalExcessReceived > 0 && (
            <p className="text-[10px] text-sky-300 mt-0.5" data-excess-received>
              + {formatINR(totalExcessReceived)} Advance / excess received (not counted as collections)
            </p>
          )}
        </div>
      </div>

      {/* Legacy 0% GST Non-Export Invoice Audit Banner */}
      {legacyZeroGstInvoices.length > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-950/35 border border-amber-500/50 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="text-xs font-bold text-amber-200">
                {legacyZeroGstInvoices.length} Active Non-Export Invoice{legacyZeroGstInvoices.length === 1 ? '' : 's'} Found With 0% GST
              </span>
            </div>
            <span className="text-[10px] text-amber-300/85">
              If real: confirm with Aman, then raise Credit Note &amp; Reissue · If demo seed: run Seed Cleanup to wipe &amp; reset series to 0001
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {legacyZeroGstInvoices.slice(0, 6).map(inv => (
              <div key={inv.id} className="flex items-center gap-2 bg-[#0F1D33] border border-amber-800/40 rounded-lg px-2.5 py-1 text-[11px]">
                <span className="font-mono font-bold text-[#F4EFE6]">{inv.invoiceNumber}</span>
                <span className="text-[#A8A299] truncate max-w-[160px]">{inv.billToPartyName}</span>
                <button
                  type="button"
                  onClick={() => {
                    handleCreateCn(inv);
                    onOpenNewInvoice();
                  }}
                  className="px-2 py-0.5 rounded bg-purple-900/70 hover:bg-purple-800 border border-purple-500/50 text-purple-200 text-[10px] font-bold"
                >
                  Credit Note &amp; Reissue
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Controls & Billing View Tabs */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="inline-flex rounded-lg bg-[#16263F] border border-[#26395A] p-0.5">
            <button
              type="button"
              onClick={() => setActiveBillingTab('invoices')}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                activeBillingTab === 'invoices' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
              }`}
            >
              Invoice Listing ({invoices.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveBillingTab('ledger')}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                activeBillingTab === 'ledger' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
              }`}
            >
              Payment Ledger
            </button>
            <button
              type="button"
              onClick={() => setActiveBillingTab('outstanding')}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                activeBillingTab === 'outstanding' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
              }`}
            >
              Outstanding Tracking
            </button>
          </div>
        </div>

        <div className="flex flex-1 items-center justify-end gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="w-4 h-4 text-[#A8A299] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Search invoice #, customer, job..."
              className="w-full bg-[#16263F] border border-[#26395A] rounded-lg pl-9 pr-3 py-1.5 text-xs text-[#F4EFE6] placeholder-[#6E6A64] focus:outline-none focus:border-[#E88B2A]"
            />
          </div>

          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-1.5 text-xs text-[#F4EFE6]"
          >
            <option value="all">All Statuses</option>
            <option value="pending">Pending (all open)</option>
            <option value="issued">Issued / Unpaid</option>
            <option value="overdue">Overdue</option>
            <option value="partially paid">Partially Paid</option>
            <option value="paid">Paid</option>
          </select>
        </div>
      </div>

      {/* Invoices / Payment Ledger / Outstanding Tracking Views */}
      {activeBillingTab === 'ledger' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
          <div className="px-4 py-3 border-b border-[#1C2D4A] flex items-center justify-between">
            <div>
              <h2 className="font-bold text-sm text-[#F4EFE6]">Payment Ledger &amp; Settlement Receipts</h2>
              <p className="text-[11px] text-[#A8A299]">Chronological AR payment status across RTGS, NEFT, and UPI settlements</p>
            </div>
            <span className="font-mono text-xs font-bold text-emerald-400">
              Settled: {formatINR(totalCollected)}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#16263F] text-[#A8A299] border-b border-[#26395A] font-semibold uppercase text-[10px]">
                <tr>
                  <th className="p-3">Invoice Ref</th>
                  <th className="p-3">Customer</th>
                  <th className="p-3">Payment Terms</th>
                  <th className="p-3">Payment Mode</th>
                  <th className="p-3">UTR / Reference</th>
                  <th className="p-3 text-right">Billed (₹)</th>
                  <th className="p-3 text-right">Paid (₹)</th>
                  <th className="p-3 text-right">TDS (₹)</th>
                  <th className="p-3 text-right">Balance (₹)</th>
                  <th className="p-3">Settlement Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A] font-mono">
                {filteredInvoices.map(inv => (
                  <tr key={`ledger-${inv.id}`} className="hover:bg-[#16263F]/40">
                    <td className="p-3 font-bold text-[#E88B2A]">{inv.invoiceNumber}</td>
                    <td className="p-3 font-sans text-[#F4EFE6]">{inv.billToPartyName}</td>
                    <td className="p-3 font-sans text-[#A8A299]">{inv.paymentTerms || 'Due on Receipt'}</td>
                    <td className="p-3 font-sans text-[#A8A299]">{inv.receiptMode || '—'}</td>
                    <td className="p-3 text-[#A8A299]">{inv.receiptUtr || '—'}</td>
                    <td className="p-3 text-right text-zinc-300">{formatINR(Math.round(inv.grandTotal))}</td>
                    <td className="p-3 text-right font-bold text-emerald-400">
                      {formatINR(Math.round(splitCollected(inv).collected))}
                      {splitCollected(inv).excess > 0 && (
                        <span className="block text-[9px] font-sans font-normal text-sky-300">+ {formatINR(Math.round(splitCollected(inv).excess))} advance / excess received</span>
                      )}
                    </td>
                    <td className="p-3 text-right text-[#A8A299]">{Number(inv.tdsDeductedINR) > 0 ? formatINR(Math.round(inv.tdsDeductedINR || 0)) : '—'}</td>
                    <td className="p-3 text-right font-bold text-amber-300">{formatINR(Math.round(inv.balanceDue || 0))}</td>
                    <td className="p-3 font-sans">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        inv.status === 'Paid' ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' :
                        inv.status === 'Partially Paid' ? 'bg-sky-950 text-sky-300 border border-sky-800' :
                        'bg-amber-950 text-amber-300 border border-amber-800'
                      }`}>{invoiceStatusWord(inv, invoices)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeBillingTab === 'outstanding' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
          <div className="px-4 py-3 border-b border-[#1C2D4A] flex items-center justify-between">
            <div>
              <h2 className="font-bold text-sm text-[#F4EFE6]">Customer Outstanding &amp; Aging Tracker</h2>
              <p className="text-[11px] text-[#A8A299]">Open receivables sorted by balance due with quick settlement actions</p>
            </div>
            <span className="font-mono text-xs font-bold text-rose-300">
              Total Outstanding: {formatINR(totalReceivables)}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#16263F] text-[#A8A299] border-b border-[#26395A] font-semibold uppercase text-[10px]">
                <tr>
                  <th className="p-3">Customer / Party</th>
                  <th className="p-3">Invoice #</th>
                  <th className="p-3">Due Date</th>
                  <th className="p-3 text-right">Balance Due (₹)</th>
                  <th className="p-3">Bucket</th>
                  <th className="p-3 text-right">Follow-Up</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A] font-mono">
                {filteredInvoices
                  .filter(inv => (inv.balanceDue || 0) > 0 && inv.status !== 'Paid' && inv.status !== 'Cancelled' && inv.invoiceType !== 'Credit Note' && !isFullyCredited(inv, invoices))
                  .sort((a, b) => (b.balanceDue || 0) - (a.balanceDue || 0))
                  .map(inv => {
                    const invAging = getInvAging(inv);
                    return (
                    <tr key={`out-${inv.id}`} className="hover:bg-[#16263F]/40">
                      <td className="p-3 font-sans font-semibold text-[#F4EFE6]">{inv.billToPartyName}</td>
                      <td className="p-3 font-bold text-[#E88B2A]">{inv.invoiceNumber}</td>
                      <td className="p-3 font-sans text-[#A8A299]">{formatDateStandard(inv.dueDate)}</td>
                      <td className="p-3 text-right font-bold text-rose-300">{formatINR(Math.round(inv.balanceDue))}</td>
                      <td className="p-3 font-sans">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          invAging.daysOverdue > 30
                            ? 'bg-rose-950 text-rose-300 border border-rose-800'
                            : invAging.daysOverdue > 0
                            ? 'bg-amber-950 text-amber-300 border border-amber-700'
                            : 'bg-sky-950 text-sky-300 border border-sky-800'
                        }`}>
                          {invAging.daysOverdue > 0 ? `${invAging.agingBucket} Days Overdue (${invAging.daysOverdue}d)` : 'Current Open'}
                        </span>
                      </td>
                      <td className="p-3 text-right font-sans disabled:opacity-40 disabled:cursor-not-allowed">
                        <button
                          {...perm.btn('invoice.recordPayment')}
                          onClick={() => handleOpenPayment(inv)}
                          className="px-2.5 py-1 rounded bg-emerald-950 text-emerald-300 hover:bg-emerald-900 border border-emerald-800 text-[10px] font-bold"
                        >
                          Record Payment
                        </button>
                      </td>
                    </tr>
                  );})}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Invoices Table */}
      {activeBillingTab === 'invoices' && (
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#16263F] text-[#A8A299] border-b border-[#26395A] font-semibold uppercase text-[10px] tracking-wider">
              <tr>
                <th className="p-3">Invoice Number</th>
                <th className="p-3">Type</th>
                <th className="p-3">Customer (Billed To)</th>
                <th className="p-3">Invoice Date</th>
                <th className="p-3">Due Date</th>
                <th className="p-3 text-right">Taxable</th>
                <th className="p-3 text-right">GST Tax</th>
                <th className="p-3 text-right">Grand Total (₹)</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1C2D4A] font-mono">
              {filteredInvoices.map((inv, idx) => (
                <tr
                  key={`${inv.id}-${idx}`}
                  onClick={() => setViewParam(inv.id || inv.invoiceNumber)}
                  className="hover:bg-[#16263F]/40 transition-colors cursor-pointer"
                >
                  <td className="p-3 font-bold text-[#E88B2A]">
                    {inv.invoiceNumber}
                    {inv.shipmentId && (
                      <span className="block text-[10px] font-sans text-[#A8A299]">Job: {inv.shipmentId}</span>
                    )}
                  </td>
                  <td className="p-3 font-sans text-zinc-300">
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                      inv.invoiceType === 'Credit Note'
                        ? 'bg-purple-950/80 text-purple-300 border border-purple-800'
                        : 'bg-[#16263F] text-zinc-300'
                    }`}>
                      {inv.invoiceType}
                    </span>
                  </td>
                  <td className="p-3 font-sans font-medium text-[#F4EFE6] max-w-[170px] truncate">
                    {inv.billToPartyName}
                  </td>
                  <td className="p-3 font-sans text-zinc-400">{formatDateStandard(inv.invoiceDate)}</td>
                  <td className="p-3 font-sans text-zinc-400">
                    {inv.invoiceType === 'Credit Note' ? '—' : formatDateStandard(inv.dueDate)}
                  </td>
                  <td className="p-3 text-right text-zinc-300">₹{Math.round(inv.subtotal || 0).toLocaleString('en-IN')}</td>
                  <td className="p-3 text-right text-zinc-400">
                    <div>₹{Math.round(inv.totalTax || 0).toLocaleString('en-IN')}</div>
                    {(() => {
                      if (!inv.lineItems || inv.lineItems.length === 0) return null;
                      const uniqueRates = Array.from(new Set(inv.lineItems.map(li => li.gstRate))).filter(r => typeof r === 'number');
                      if (uniqueRates.length === 1) {
                        return <span className="text-[9px] text-[#A8A299] block">@{uniqueRates[0]}%</span>;
                      }
                      if (uniqueRates.length > 1) {
                        return <span className="text-[9px] text-amber-400/90 block">Mixed ({uniqueRates.sort((a,b)=>a-b).join('% / ')}%)</span>;
                      }
                      return null;
                    })()}
                  </td>
                  <td className="p-3 text-right font-bold text-emerald-400">{formatINR(Math.round(inv.grandTotal))}</td>
                  <td className="p-3 font-sans">
                    <span
                      className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                        inv.invoiceType === 'Credit Note'
                          ? 'bg-purple-950 text-purple-300 border border-purple-800'
                          : creditedLabel(inv, invoices)
                          ? 'bg-purple-950 text-purple-300 border border-purple-800'
                          : inv.status === 'Paid'
                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                          : inv.status === 'Cancelled'
                          ? 'bg-zinc-800 text-zinc-300 border border-zinc-600 line-through decoration-rose-400'
                          : isInvoiceOverdue(inv)
                          ? 'bg-rose-950 text-rose-300 border border-rose-800'
                          : 'bg-amber-950 text-amber-300 border border-amber-800'
                      }`}
                    >
                      {inv.invoiceType === 'Credit Note' ? 'Adjusted' : inv.status === 'Cancelled' ? 'CANCELLED' : creditedLabel(inv, invoices) ? creditedLabel(inv, invoices) : isInvoiceOverdue(inv) ? 'Overdue' : inv.status}
                    </span>
                  </td>
                  <td onClick={e => e.stopPropagation()} className="p-3 text-right font-sans">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        onClick={() => setViewParam(inv.id || inv.invoiceNumber)}
                        className="p-1.5 rounded bg-[#16263F] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A] shrink-0"
                        title="Open Invoice Detail View"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      {inv.status !== 'Paid' && inv.status !== 'Cancelled' && inv.invoiceType !== 'Credit Note' && !isFullyCredited(inv, invoices) && (
                        <>
                          <button
                            onClick={() => handleSendReminder(inv)}
                            className="p-1.5 rounded bg-[#16263F] text-emerald-400 hover:bg-[#1D3251] border border-[#26395A] shrink-0"
                            title="Preview & Send WhatsApp Payment Reminder"
                          >
                            <MessageSquare className="w-3.5 h-3.5 disabled:opacity-40 disabled:cursor-not-allowed" />
                          </button>
                          <button
                            {...perm.btn('invoice.recordPayment')}
                            onClick={() => handleOpenPayment(inv)}
                            className="px-2 py-1 rounded bg-emerald-950 text-emerald-300 hover:bg-emerald-900 border border-emerald-800 text-[10px] font-bold whitespace-nowrap shrink-0"
                          >
                            Record Pay
                          </button>
                          {!cancelBlockReason(inv, 'super_admin') && (
                            <button
                              {...perm.btn('invoice.cancel')}
                              onClick={() => { setCancelTargetInvoice(inv); setCancelReason(''); }}
                              className="p-1.5 rounded bg-rose-950/70 text-rose-300 hover:bg-rose-900 border border-rose-800/70 shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                              title={perm.why('invoice.cancel') || "Cancel invoice (unpaid only, reason is logged)"}
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      )}
                      {inv.status !== 'Cancelled' && inv.invoiceType !== 'Credit Note' && (
                        <button
                          {...perm.btn('creditNote.create')}
                          onClick={() => handleCreateCn(inv)}
                          className="p-1.5 rounded bg-purple-950/70 text-purple-300 hover:bg-purple-900 border border-purple-800/70 shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                          title={perm.why('creditNote.create') || "Issue GST Credit Note"}
                        >
                          <FileMinus2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      <button
                        onClick={() => setActivePrintDoc({ type: 'INVOICE', data: inv })}
                        className="flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] text-[11px] font-bold whitespace-nowrap shrink-0"
                        title="Print / View & Download GST Tax Invoice"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>View / PDF</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      )}
        </>
      )}

      {/* Record Payment Dialog */}
      {selectedInvoice && (
        <Modal
          isOpen={true}
          onClose={() => setSelectedInvoice(null)}
          title={`Record Payment for ${selectedInvoice.invoiceNumber}`}
          subtitle={`Customer: ${selectedInvoice.billToPartyName} • Balance Due: ${formatINR(selectedInvoice.balanceDue)}`}
          maxWidth="md"
        >
          <div className="space-y-3 text-xs">
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Amount to Apply (INR)</label>
              <input
                type="number"
                value={payAmount}
                onChange={e => setPayAmount(Number(e.target.value))}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Payment Date</label>
                <input
                  type="date"
                  value={payDate}
                  max={getSystemDateISO()}
                  onChange={e => setPayDate(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">TDS Deducted by Customer (INR)</label>
                <input
                  type="number"
                  min={0}
                  value={payTds || ''}
                  onChange={e => setPayTds(Math.max(0, Number(e.target.value) || 0))}
                  placeholder="0"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
            </div>
            {payAmount + payTds > (Number(selectedInvoice.balanceDue) || 0) + 0.005 && (
              <p className="text-rose-300 bg-rose-950/40 border border-rose-700/40 rounded-lg p-2">
                The amount is more than the open balance ({formatINR(selectedInvoice.balanceDue)}). Enter the balance or less.
              </p>
            )}
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Payment Mode</label>
              <select
                value={payMode}
                onChange={e => setPayMode(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
              >
                <option value="SWIFT / Wire">SWIFT / Wire (foreign party)</option>
                <option value="RTGS / NEFT">RTGS / NEFT Wire</option>
                <option value="UPI">UPI (QR Code Payment)</option>
                <option value="Cheque">Account Payee Cheque</option>
                <option value="Razorpay">Razorpay Gateway Link</option>
              </select>
            </div>
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Bank Transaction UTR / Ref Number</label>
              <input
                type="text"
                value={payRef}
                onChange={e => setPayRef(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
              />
            </div>

            <div className="pt-3 border-t border-[#1C2D4A] flex justify-end gap-2">
              <button
                onClick={() => setSelectedInvoice(null)}
                className="px-3 py-1.5 rounded bg-[#16263F] text-[#A8A299]"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmPayment}
                className="px-4 py-1.5 rounded font-bold bg-emerald-500 hover:bg-emerald-600 text-slate-950"
              >
                Confirm Payment & Reconcile
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Cancel Invoice Modal (I7) */}
      {cancelTargetInvoice && (
        <Modal
          isOpen={true}
          onClose={() => setCancelTargetInvoice(null)}
          title={`Cancel Invoice ${cancelTargetInvoice.invoiceNumber}`}
          subtitle={`Party: ${cancelTargetInvoice.billToPartyName} • Total: ${formatINR(cancelTargetInvoice.grandTotal)}`}
          maxWidth="md"
        >
          <div className="space-y-3 text-xs">
            <p className="text-amber-300 bg-amber-950/40 border border-amber-700/40 rounded-lg p-2.5">
              Cancelling retains the FY sequential invoice number in the audit ledger with zero open balance (`Cancelled`), or use Credit Note for post-GSTR-1 adjustments.
            </p>
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Cancellation Reason *</label>
              <textarea
                rows={3}
                value={cancelReason}
                onChange={e => setCancelReason(e.target.value)}
                placeholder="e.g. Incorrect consignee billing / duplicate draft before GSTR-1 filing"
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#1C2D4A]">
              <button
                type="button"
                onClick={() => setCancelTargetInvoice(null)}
                className="px-3 py-1.5 rounded bg-[#16263F] text-[#A8A299]"
              >
                Keep Invoice
              </button>
              <button
                type="button"
                onClick={handleConfirmCancel}
                className="px-4 py-1.5 rounded bg-rose-600 hover:bg-rose-700 text-white font-bold"
              >
                Confirm Cancellation
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* WhatsApp Payment Reminder Preview Modal */}
      {waReminderInvoice && (
        <WhatsAppPreviewModal
          isOpen={true}
          onClose={() => setWaReminderInvoice(null)}
          recipientName={waReminderInvoice.billToPartyName}
          phoneNumber=""
          defaultMessage={`Dear Accounts Team at ${waReminderInvoice.billToPartyName}, this is a gentle payment reminder for Tax Invoice ${waReminderInvoice.invoiceNumber} with outstanding balance of ${formatINR(waReminderInvoice.balanceDue)}.${getPrimaryBankAccount(firmDetails)?.upiId ? ` Pay via UPI: ${getPrimaryBankAccount(firmDetails)!.upiId}` : ''}${getPrimaryBankAccount(firmDetails)?.bankName ? ` or ${getPrimaryBankAccount(firmDetails)!.bankName} RTGS.` : '.'}\n\n${firmDetails?.legalName || firmDetails?.tradeName || ''}`}
          shipmentId={waReminderInvoice.shipmentId}
          docTitle={`Tax Invoice ${waReminderInvoice.invoiceNumber}`}
        />
      )}
    </div>
  );
};
