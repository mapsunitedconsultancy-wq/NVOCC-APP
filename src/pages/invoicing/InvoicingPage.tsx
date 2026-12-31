import { EmptyRow, Shown } from '../../components/common/EmptyList';
import { partyWhatsAppNumber } from '../../lib/waNumber';
import { usePermission } from '../../utils/usePermission';
import { canAccessModule } from '../../utils/rbac';
import { sacText } from '../../lib/sacCode';
import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { Invoice } from '../../types';
import { formatINR } from '../../utils/formatters';
import { Receipt, Plus, Printer, CheckCircle2, Clock, AlertTriangle, Search, Filter, DollarSign, MessageSquare, Download, FileSpreadsheet, ArrowLeft, ExternalLink, Eye, Ban, FileMinus2, Mail, Link2 } from 'lucide-react';
import { BankMatchModal } from '../../components/invoicing/BankMatchModal';
import { EmailDraftModal } from '../../components/common/EmailDraftModal';
import type { EmailDocKind, EmailDraftContext } from '../../lib/messagingAdapter';
import { Modal } from '../../components/common/Modal';
import { PartyStatementPanel } from '../../components/common/PartyStatementPanel';
import { WhatsAppPreviewModal } from '../../components/common/WhatsAppPreviewModal';
import { calculateInvoiceAging, formatDateStandard, getSystemDate, getSystemDateISO } from '../../utils/systemClock';
import { validateGSTIN } from '../../utils/validators';
import { findLegacyZeroGstInvoices } from '../../utils/invoiceUtils';
import { DEMO_TENANT_KEY, resolveTenantKey } from '../../lib/tenantWorkspace';
import { getPrimaryBankAccount } from '../../lib/tenantPrintGate';
import { isInvoiceOverdue, isOpenReceivable, summarizeReceivables } from '../../lib/invoiceOverdue';
import { isBillableInvoice } from '../../lib/moneyFacts';
import { invoiceCancelProblem, canCancelInvoiceRole } from '../../lib/invoiceRules';
import { splitCollected } from '../../lib/invoicePrintView';
import { classifyGstr1Invoice, defaultPaymentMode, resolveInvoiceBillTo } from '../../lib/gstCompliance';
import { invoiceRateRows, posPortalText } from '../../lib/gstr1Rows';
import { isOpeningInvoice, openingInvoices } from '../../lib/openingBalances';
import { buildTallyVouchersXml, buildTallyLedgerMastersXml, tallySalesTotal, TALLY_DRAFT_NOTE } from '../../lib/tallyExport';
import { buildEInvoiceJson, eInvoiceFileName, EINVOICE_DRAFT_NOTE } from '../../lib/eInvoice';
import { invoiceStatusWord, isFullyCredited, creditedLabel, creditStandingLabel, openToCreditINR } from '../../lib/creditNotes';
import { PAYMENT_MODES, bankLabelOf, displayDate, duplicateUtrOf, tdsWarning, invoiceMoney, paymentLedgerCsv, paymentLedgerRows, paymentProblems, paymentsOf, type InvoicePayment } from '../../lib/invoicePayments';

const OutstandingPanel = React.lazy(() => import('./OutstandingPanel'));
// Fix 15b F2
const UnbilledPanel = React.lazy(() => import('./UnbilledPanel'));
const ExchangeRatesPanel = React.lazy(() => import('../settings/ExchangeRatesPanel').then(m => ({ default: m.ExchangeRatesPanel })));
const TallyLedgerPanel = React.lazy(() => import('../settings/TallyLedgerPanel').then(m => ({ default: m.TallyLedgerPanel })));
const ImportPanel = React.lazy(() => import('../settings/ImportPanel').then(m => ({ default: m.ImportPanel })));

interface InvoicingPageProps {
  onOpenNewInvoice: () => void;
}

export const InvoicingPage: React.FC<InvoicingPageProps> = ({ onOpenNewInvoice }) => {
  const { invoices, openingBalances, recordPayment, reversePayment, cancelInvoice, createCreditNote, setActivePrintDoc, showToast, viewParam, setViewParam, setActiveView, firmDetails, currentUser, parties, chargeMaster, vendorBills, updateInvoice, addAuditLog } = useApp();
  const bankAccounts = firmDetails?.bankAccounts || [];
  const perm = usePermission();

  // Fix 10 D3: Tally export date-range dialog
  const [tallyOpen, setTallyOpen] = useState(false);
  const [tallyFrom, setTallyFrom] = useState('');
  const [tallyTo, setTallyTo] = useState('');
  const downloadTally = (kind: 'vouchers' | 'masters') => {
    const opts = { fromIso: tallyFrom || undefined, toIso: tallyTo || undefined, ledgers: (firmDetails as any).tallyLedgers, companyName: firmDetails?.legalName };
    const bills = [...invoices, ...(openingInvoices(openingBalances) as unknown as Invoice[])];
    const xml = kind === 'vouchers' ? buildTallyVouchersXml(bills, vendorBills || [], opts) : buildTallyLedgerMastersXml(bills, vendorBills || [], opts);
    const blob = new Blob([xml], { type: 'application/xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Tally_${kind === 'vouchers' ? 'Vouchers' : 'Ledgers'}_${getSystemDateISO()}.xml`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('success', 'Tally file downloaded', `${kind === 'vouchers' ? 'Vouchers' : 'Ledger masters'} XML ready to import into TallyPrime (test in a sandbox first).`);
  };

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [activeBillingTab, setActiveBillingTab] = useState<'invoices' | 'ledger' | 'outstanding' | 'setup' | 'unbilled'>('invoices');

  const exactInvoiceMatch = React.useMemo(() => {
    if (!viewParam || /^(filter|tab):/.test(viewParam)) return null;
    return invoices.find(inv => inv.id === viewParam || inv.invoiceNumber === viewParam) || null;
  }, [invoices, viewParam]);

  // Fix 14 T2: Finance may set exchange rates, map Tally ledgers and import, but Settings is closed to them. The same
  // three panels open here for a login that has the right and no Settings page.
  const showFinanceSetup = !canAccessModule(currentUser?.role, 'settings') && (perm.can('exchangeRate.edit') || perm.can('tally.edit') || perm.can('data.import'));

  // Sync drilldown filters
  React.useEffect(() => {
    if (viewParam) {
      if (viewParam === 'filter:pending') {
        setStatusFilter('pending');
      } else if (viewParam === 'filter:overdue') {
        setStatusFilter('Overdue');
      } else if (viewParam === 'tab:ledger') {
        // Fix 15b O1: "Money received" on the Owner screen opens the Payment Ledger
        setActiveBillingTab('ledger');
        setViewParam(undefined);
      } else if (viewParam === 'tab:unbilled') {
        // Fix 15b F2: from the Today line and the Owner screen
        setActiveBillingTab(perm.can('finance.view') ? 'unbilled' : 'invoices');
        setViewParam(undefined);
      } else if (viewParam.startsWith('tab:outstanding')) {
        // Fix 14 N3: "Outstanding" from the search window and Today; an old bill also brings its customer's name
        setActiveBillingTab('outstanding');
        setStatusFilter('all');
        setSearchTerm(viewParam.split('|').slice(1).join('|'));
        setViewParam(undefined);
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
  const [payMode, setPayMode] = useState<string>('NEFT');
  const [payRef, setPayRef] = useState('');
  const [payBankId, setPayBankId] = useState('');
  const [payNote, setPayNote] = useState('');
  const [statementParty, setStatementParty] = useState<{ id?: string; name: string } | null>(null);
  const [reverseTarget, setReverseTarget] = useState<{ inv: Invoice; payment: InvoicePayment } | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  // Payment Ledger filters (one row per receipt)
  const [ledgerFrom, setLedgerFrom] = useState('');
  const [ledgerTo, setLedgerTo] = useState('');
  const [ledgerMode, setLedgerMode] = useState('');
  const [ledgerBank, setLedgerBank] = useState('');
  const [ledgerParty, setLedgerParty] = useState('');
  const [cancelTargetInvoice, setCancelTargetInvoice] = useState<Invoice | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  // Fix 10 A6: the credit-note dialog (amount capped to what is still open to credit, reason required, date, confirm)
  const [cnTarget, setCnTarget] = useState<Invoice | null>(null);
  const [cnAmount, setCnAmount] = useState<number>(0);
  const [cnReason, setCnReason] = useState('');
  const [cnDate, setCnDate] = useState<string>(getSystemDateISO());

  // Fix 14 S9: the IRN / Ack / QR typed back from the portal: only a role that issues invoices, one history line per edit
  const einvoiceBefore = React.useRef('');
  const einvoiceField = (key: 'irnNumber' | 'ackNumber' | 'ackDate' | 'signedInvoiceQr', label: string) => ({
    readOnly: Boolean(perm.why('invoice.issue')),
    title: perm.why('invoice.issue') || undefined,
    onFocus: (e: React.FocusEvent<HTMLInputElement>) => { einvoiceBefore.current = e.target.value; },
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => { if (exactInvoiceMatch && !perm.why('invoice.issue')) updateInvoice(exactInvoiceMatch.id, { [key]: e.target.value }); },
    onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
      if (!exactInvoiceMatch || e.target.value === einvoiceBefore.current) return;
      addAuditLog('Updated e-invoice details', 'Invoicing', exactInvoiceMatch.invoiceNumber, `${label} ${e.target.value ? 'typed in' : 'cleared'} on ${exactInvoiceMatch.invoiceNumber}.`, einvoiceBefore.current.slice(0, 80), e.target.value.slice(0, 80));
    },
  });

  // B21: the "0% GST / Seed Cleanup" audit banner is a demo-company tool only — it never shows for a real company
  // (and the "Seed Cleanup to wipe" action must never be offered on real data).
  const isDemoTenant = resolveTenantKey(firmDetails as any) === DEMO_TENANT_KEY;
  const legacyZeroGstInvoices = React.useMemo(
    () => (isDemoTenant ? findLegacyZeroGstInvoices(invoices) : []),
    [invoices, isDemoTenant]
  );

  const getInvAging = (inv: Invoice) =>
    calculateInvoiceAging(
      inv.dueDate,
      !isOpenReceivable(inv)
    );

  const matchesFilters = (inv: Invoice) => {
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
  };
  const filteredInvoices = invoices.filter(matchesFilters);

  // Aging summary (INV1, INV2): exclude Cancelled & Credit Notes from collections and compute dynamic aging buckets
  // D5: an invoice fully covered by a credit note is out of collections and outstanding
  // Fix 11 C8: real bills only (isBillableInvoice: no Draft, Proforma, Cancelled or credit note), the same open rule as the
  // Dashboard, the portal, the KPI report and the party outstanding (summarizeReceivables).
  const activeNonCnInvoices = [...invoices, ...(openingInvoices(openingBalances) as unknown as Invoice[])].filter(inv => isBillableInvoice(inv as any) && !isFullyCredited(inv, invoices));
  const receivables = summarizeReceivables(invoices, undefined, openingBalances);
  const totalReceivables = receivables.openTotal;
  // Real count behind the "Total Open Receivables" card: the company's own unpaid invoices
  const unpaidInvoices = receivables.openInvoices;
  const unpaidCustomerCount = new Set(unpaidInvoices.map(inv => inv.billToPartyName)).size;
  // A5: collections never exceed an invoice's total; any extra is shown apart as "Advance / excess received"
  const totalCollected = activeNonCnInvoices.reduce((sum, inv) => sum + splitCollected(inv).collected, 0);
  const totalExcessReceived = activeNonCnInvoices.reduce((sum, inv) => sum + splitCollected(inv).excess, 0);
  const overdueInvoices = receivables.overdueInvoices;
  const totalOverdueAmount = receivables.overdueTotal;
  const overdueAccountCount = receivables.overdueAccountCount;

  const handleOpenPayment = (inv: Invoice) => {
    setSelectedInvoice(inv);
    setPayMode(defaultPaymentMode(inv, parties) === 'SWIFT / Wire' ? 'SWIFT / Wire' : 'NEFT');
    setPayAmount(invoiceMoney(inv, invoices).balance);
    setPayDate(getSystemDateISO());
    setPayTds(0);
    setPayTdsOk(false);
    setPayRef('');
    setPayNote('');
    setPayBankId(bankAccounts.find(b => b.isPrimary)?.id || bankAccounts[0]?.id || '');
  };

  const [payTdsOk, setPayTdsOk] = useState(false);
  const payOpen = selectedInvoice ? invoiceMoney(selectedInvoice, invoices).balance : 0;
  const payDuplicate = selectedInvoice ? duplicateUtrOf([...invoices, ...openingInvoices(openingBalances)] as any[], payRef) : null;
  // Fix 11 F2 / F4: the same checks as the save (no receipt on a Draft / Proforma, duplicate UTR blocked, TDS > 10% confirmed)
  const payTdsWarning = selectedInvoice ? tdsWarning(payTds, selectedInvoice as any) : '';
  const payProblems = selectedInvoice ? paymentProblems({ amount: payAmount, tds: payTds, open: payOpen, date: payDate, mode: payMode, todayIso: getSystemDateISO(), invoice: selectedInvoice as any, duplicate: payDuplicate, tdsConfirmed: payTdsOk }) : [];
  // Fix 14 S8: receipts against imported opening balances are receipts too
  const billsWithOpening = [...invoices, ...(openingInvoices(openingBalances) as unknown as Invoice[])];
  // every open bill, imported opening balances included, so the list adds up to the total above it
  const openBills = billsWithOpening.filter(matchesFilters).filter(inv => isOpenReceivable(inv) && !isFullyCredited(inv, invoices)).sort((a, b) => (b.balanceDue || 0) - (a.balanceDue || 0));
  const ledgerRows = paymentLedgerRows(billsWithOpening, { from: ledgerFrom, to: ledgerTo, mode: ledgerMode, bank: ledgerBank, party: ledgerParty });
  const ledgerAllRows = paymentLedgerRows(billsWithOpening);
  const ledgerReceived = ledgerRows.filter(r => !r.payment.reversed).reduce((sum, r) => sum + (Number(r.payment.amount) || 0), 0);
  const exportLedgerCsv = () => {
    if (ledgerRows.length === 0) { showToast('info', 'Nothing to export', 'No receipts match these filters.'); return; }
    const blob = new Blob([paymentLedgerCsv(ledgerRows)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Payment_Ledger_${getSystemDateISO()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const printReceipt = (inv: Invoice, payment: InvoicePayment) => setActivePrintDoc({ type: 'RECEIPT', data: { invoice: inv, payment, all: invoices } } as any);

  const handleConfirmPayment = async () => {
    if (!selectedInvoice) return;
    // R14: more than the open balance is refused (the context checks it too); payment date and TDS are recorded
    if (payProblems.length > 0) return;
    const receiptNo = await recordPayment(selectedInvoice.id, payAmount, payMode, payRef, { paymentDateIso: payDate, tdsDeductedINR: payTds, receiptUtr: payRef, bankAccountId: payBankId || undefined, note: payNote, tdsConfirmed: payTdsOk });
    if (!receiptNo) return;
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

  // Fix 10 A6: open the credit-note dialog prefilled with what is still open to credit — no more one-click full credit.
  const handleCreateCn = (inv: Invoice) => {
    setCnTarget(inv);
    setCnAmount(openToCreditINR(inv, invoices));
    setCnReason('');
    setCnDate(getSystemDateISO());
  };

  const cnOpenToCredit = cnTarget ? openToCreditINR(cnTarget, invoices) : 0;
  const handleConfirmCn = async () => {
    if (!cnTarget) return;
    if (!cnReason.trim()) {
      showToast('error', 'Reason Required', 'Enter why this credit note is being issued.');
      return;
    }
    if (!(cnAmount > 0) || cnAmount > cnOpenToCredit + 1.01) {
      showToast('error', 'Check the amount', `Enter an amount between ₹1 and ₹${cnOpenToCredit.toLocaleString('en-IN')} (still open to credit).`);
      return;
    }
    const created = await createCreditNote(cnTarget.id, cnAmount, cnReason.trim(), cnDate);
    if (created) {
      setCnTarget(null);
      setCnReason('');
    }
  };

  const [waReminderInvoice, setWaReminderInvoice] = useState<Invoice | null>(null);
  // Fix 10 D11: email draft modal state
  const [emailDoc, setEmailDoc] = useState<null | { kind: EmailDocKind; shipmentId?: string; context: Omit<EmailDraftContext, 'fromName' | 'signature'>; pdf?: () => void }>(null);
  const [showBankMatch, setShowBankMatch] = useState(false);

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
        'Configure a valid 15-character GSTIN in Settings before exporting GSTR-1.'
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
              {isOpenReceivable(exactInvoiceMatch) && !isFullyCredited(exactInvoiceMatch, invoices) && (
                <>
                  <button
                    onClick={() => handleSendReminder(exactInvoiceMatch)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-emerald-400 border border-[#26395A] font-semibold"
                  >
                    <MessageSquare className="w-3.5 h-3.5 disabled:opacity-40 disabled:cursor-not-allowed" />
                    WhatsApp Reminder
                  </button>
                  <button
                    data-email-invoice
                    onClick={() => setEmailDoc({
                      kind: 'invoice', shipmentId: exactInvoiceMatch.shipmentId,
                      context: { docNumber: exactInvoiceMatch.invoiceNumber, partyName: exactInvoiceMatch.billToPartyName, amountText: formatINR(exactInvoiceMatch.grandTotal), dueDateText: formatDateStandard(exactInvoiceMatch.dueDate) },
                      pdf: () => setActivePrintDoc({ type: 'INVOICE', data: exactInvoiceMatch } as any),
                    })}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-sky-300 border border-[#26395A] font-semibold"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    Email
                  </button>
                  <button
                    {...perm.btn('invoice.recordPayment')}
                    onClick={() => handleOpenPayment(exactInvoiceMatch)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-950 hover:bg-emerald-900 text-emerald-300 border border-emerald-800 font-bold"
                  >
                    Record Payment
                  </button>
                  {!invoiceCancelProblem(exactInvoiceMatch) && (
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

          {/* Fix 10 D9: e-invoice (IRP) — typed-back IRN / Ack / QR and the INV-01 JSON download. Shown only when the company switched it on. */}
          {(firmDetails as any)?.eInvoiceEnabled && exactInvoiceMatch.status !== 'Cancelled' && exactInvoiceMatch.invoiceType !== 'Proforma' && (
            <div data-einvoice-panel className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-xs text-[#F4EFE6]">GST e-invoice (IRP / IRN)</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold border bg-slate-800 text-slate-300 border-slate-600">Not connected</span>
              </div>
              <div className="rounded-lg border border-amber-700 bg-amber-950/40 text-amber-200 text-[11px] p-2">{EINVOICE_DRAFT_NOTE}</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="block text-[10px] text-[#A8A299]">IRN
                  <input data-einvoice-irn value={exactInvoiceMatch.irnNumber || ''} {...einvoiceField('irnNumber', 'IRN')} placeholder="Paste the 64-char IRN from the IRP portal" className="mt-1 w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-xs font-mono text-[#F4EFE6]" />
                </label>
                <label className="block text-[10px] text-[#A8A299]">Ack No
                  <input data-einvoice-ack value={exactInvoiceMatch.ackNumber || ''} {...einvoiceField('ackNumber', 'Ack No')} className="mt-1 w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-xs font-mono text-[#F4EFE6]" />
                </label>
                <label className="block text-[10px] text-[#A8A299]">Ack Date
                  <input type="date" data-einvoice-ackdate value={exactInvoiceMatch.ackDate || ''} {...einvoiceField('ackDate', 'Ack date')} className="mt-1 w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6]" />
                </label>
                <label className="block text-[10px] text-[#A8A299]">Signed QR text
                  <input data-einvoice-qr value={exactInvoiceMatch.signedInvoiceQr || ''} {...einvoiceField('signedInvoiceQr', 'Signed QR text')} placeholder="Paste the signed QR string" className="mt-1 w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-xs font-mono text-[#F4EFE6]" />
                </label>
              </div>
              <button
                data-einvoice-json
                onClick={() => {
                  const seller = { gstin: firmDetails?.gstin || '', legalName: firmDetails?.legalName || '', address: (firmDetails as any)?.address || '', location: (firmDetails as any)?.city || '', stateCode: (firmDetails?.gstin || '').slice(0, 2), pin: (firmDetails as any)?.pincode };
                  const blob = new Blob([JSON.stringify(buildEInvoiceJson(exactInvoiceMatch, seller), null, 2)], { type: 'application/json' });
                  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = eInvoiceFileName(exactInvoiceMatch); a.click(); URL.revokeObjectURL(url);
                  showToast('success', 'e-invoice JSON downloaded', 'Upload it on the IRP offline tool, then paste the IRN / Ack / QR back here.');
                }}
                className="px-3 py-1.5 rounded bg-[#16263F] border border-[#26395A] text-[#F4EFE6] font-semibold text-xs"
              >
                Download e-invoice JSON (INV-01)
              </button>
            </div>
          )}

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
              <span className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#E88B2A] block">Dates</span>
              <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Invoice Date:</span><span className="text-[#F4EFE6]">{formatDateStandard(exactInvoiceMatch.invoiceDate)}</span></div>
              <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Due Date:</span><span className="text-[#F4EFE6]">{formatDateStandard(exactInvoiceMatch.dueDate)}</span></div>
              <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Issuer Legal Name:</span><span className="text-[#F4EFE6] font-sans">{firmDetails?.legalName || '—'}</span></div>
            </div>

            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-1.5 font-mono">
              <span className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#E88B2A] block">Tax &amp; Balance Summary</span>
              <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Taxable Value:</span><span className="text-[#F4EFE6]">{formatINR(exactInvoiceMatch.subtotal || 0)}</span></div>
              <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Total GST:</span><span className="text-amber-300">{formatINR(exactInvoiceMatch.totalTax || 0)}</span></div>
              <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Grand Total:</span><span className="text-emerald-400 font-bold">{formatINR(exactInvoiceMatch.grandTotal)}</span></div>
              <div className="flex justify-between border-t border-[#1C2D4A] pt-1"><span className="text-[#A8A299] font-sans">Balance Due:</span><span className="text-rose-400 font-bold">{formatINR(exactInvoiceMatch.balanceDue || 0)}</span></div>
            </div>
          </div>

          {exactInvoiceMatch.invoiceType !== 'Credit Note' && (() => {
            const pays = paymentsOf(exactInvoiceMatch);
            return (
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2" data-invoice-payments>
              <span className="font-bold text-sm text-[#F4EFE6] block pb-2 border-b border-[#1C2D4A]">Payments received ({pays.filter(p => !p.reversed).length})</span>
              {pays.length === 0 ? (
                <p className="text-[#A8A299]">No payment recorded yet.</p>
              ) : (
                <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="text-[#A8A299] text-[10px] uppercase">
                    <tr><th className="p-1.5">Receipt</th><th className="p-1.5">Date</th><th className="p-1.5">Mode</th><th className="p-1.5">UTR / Cheque</th><th className="p-1.5">Bank</th><th className="p-1.5 text-right">Amount</th><th className="p-1.5 text-right">TDS</th><th className="p-1.5">Status</th><th className="p-1.5 text-right">Actions</th></tr>
                  </thead>
                  <tbody className="divide-y divide-[#1C2D4A] font-mono">
                    {pays.map(p => (
                      <tr key={p.id} data-payment-row={p.receiptNo || p.id} className={p.reversed ? 'opacity-60' : ''}>
                        <td className="p-1.5 text-[#E88B2A] font-bold">{p.receiptNo || '—'}</td>
                        <td className="p-1.5">{displayDate(p.date)}</td>
                        <td className="p-1.5 font-sans">{p.mode || '—'}</td>
                        <td className="p-1.5">{p.utr || '—'}</td>
                        <td className="p-1.5 font-sans">{p.bankLabel || '—'}</td>
                        <td className="p-1.5 text-right text-emerald-400">{formatINR(Number(p.amount) || 0)}</td>
                        <td className="p-1.5 text-right">{Number(p.tds) > 0 ? formatINR(Number(p.tds)) : '—'}</td>
                        <td className="p-1.5 font-sans">{p.reversed ? <span className="text-rose-300" title={`${p.reversed.by}: ${p.reversed.reason}`}>Reversed ({displayDate(p.reversed.at)})</span> : <span className="text-emerald-300">Received</span>}</td>
                        <td className="p-1.5 text-right font-sans space-x-2 whitespace-nowrap">
                          <button type="button" data-payment-print onClick={() => printReceipt(exactInvoiceMatch, p)} className="text-sky-300 font-bold hover:underline">Receipt</button>
                          {!p.reversed && (
                            <button type="button" data-payment-reverse {...perm.btn('invoice.reversePayment')} onClick={() => { setReverseTarget({ inv: exactInvoiceMatch, payment: p }); setReverseReason(''); }} className="text-rose-300 font-bold hover:underline disabled:opacity-40 disabled:no-underline">Reverse</button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
            </div>
            );
          })()}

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
                    const fxRate = Number(exactInvoiceMatch.exchangeRate) || 0;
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
                        <td className="p-2.5 text-[#A8A299]">{sacText(li as any, chargeMaster)}</td>
                        <td className="p-2.5 text-right text-[#F4EFE6]">{formatINR(Number(derivedInrBase) || 0)}</td>
                        <td className="p-2.5 text-right text-amber-300">{gstPct}%</td>
                        <td className="p-2.5 text-right font-bold text-emerald-400">{formatINR(Number(derivedTotal) || 0)}</td>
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
            {invoices.length} invoice{invoices.length === 1 ? '' : 's'} · GST, receipts and outstanding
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
            data-tally-export
            onClick={() => setTallyOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] transition-colors"
            title="Download TallyPrime import XML (sales, purchase, receipts, payments)"
          >
            <Download className="w-3.5 h-3.5 text-[#E88B2A]" />
            Export for Tally
          </button>
          <button
            onClick={onOpenNewInvoice}
            {...perm.btn('invoice.issue')}
            title={perm.why('invoice.issue') || 'Create a new tax invoice'}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md shadow-[#E88B2A]/20 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            Create Tax Invoice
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
              {unpaidInvoices.length} unpaid invoice{unpaidInvoices.length === 1 ? '' : 's'} from {unpaidCustomerCount} customer{unpaidCustomerCount === 1 ? '' : 's'}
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
                {legacyZeroGstInvoices.length} invoice{legacyZeroGstInvoices.length === 1 ? '' : 's'} with 0% GST that {legacyZeroGstInvoices.length === 1 ? 'is' : 'are'} not for export
              </span>
            </div>
            <span className="text-[10px] text-amber-300/85">
              If the 0% is wrong, raise a credit note and issue the invoice again.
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
            {perm.can('finance.view') && (
              <button
                type="button"
                data-unbilled-tab
                onClick={() => setActiveBillingTab('unbilled')}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                  activeBillingTab === 'unbilled' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
                }`}
              >
                Money not billed
              </button>
            )}
            {showFinanceSetup && (
              <button
                type="button"
                data-finance-setup-tab
                onClick={() => setActiveBillingTab('setup')}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                  activeBillingTab === 'setup' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
                }`}
              >
                Rates, Tally &amp; Import
              </button>
            )}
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
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm" data-payment-ledger>
          <div className="px-4 py-3 border-b border-[#1C2D4A] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-bold text-sm text-[#F4EFE6]">Payment Ledger &amp; Settlement Receipts</h2>
              <p className="text-[11px] text-[#A8A299]">One row per receipt. Reversed receipts stay listed and do not count.</p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs font-bold text-emerald-400">
                Received (shown): {formatINR(ledgerReceived)}
              </span>
              <button type="button" onClick={() => setShowBankMatch(true)} data-bank-match-open className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#16263F] border border-[#26395A] text-[#F4EFE6] font-semibold">
                <Link2 className="w-3.5 h-3.5" /> Match bank statement
              </button>
              <button type="button" onClick={exportLedgerCsv} data-ledger-csv className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#16263F] border border-[#26395A] text-[#F4EFE6] font-semibold">
                <FileSpreadsheet className="w-3.5 h-3.5" /> CSV
              </button>
            </div>
          </div>
          <div className="px-4 py-2 border-b border-[#1C2D4A] flex flex-wrap items-center gap-2 text-[11px]">
            <label className="text-[#A8A299]">From <input type="date" data-ledger-from value={ledgerFrom} onChange={e => setLedgerFrom(e.target.value)} className="ml-1 bg-[#16263F] border border-[#26395A] rounded px-1.5 py-0.5 text-[#F4EFE6]" /></label>
            <label className="text-[#A8A299]">To <input type="date" data-ledger-to value={ledgerTo} onChange={e => setLedgerTo(e.target.value)} className="ml-1 bg-[#16263F] border border-[#26395A] rounded px-1.5 py-0.5 text-[#F4EFE6]" /></label>
            <select data-ledger-mode value={ledgerMode} onChange={e => setLedgerMode(e.target.value)} className="bg-[#16263F] border border-[#26395A] rounded px-1.5 py-0.5 text-[#F4EFE6]">
              <option value="">All modes</option>
              {Array.from(new Set([...PAYMENT_MODES, ...ledgerAllRows.map(r => String(r.payment.mode || '')).filter(Boolean)])).map(m => <option key={m} value={m}>{m}</option>)}
            </select>
            <select data-ledger-bank value={ledgerBank} onChange={e => setLedgerBank(e.target.value)} className="bg-[#16263F] border border-[#26395A] rounded px-1.5 py-0.5 text-[#F4EFE6]">
              <option value="">All banks</option>
              {Array.from(new Set(ledgerAllRows.map(r => r.payment.bankLabel || '').filter(Boolean))).map(b => <option key={b} value={b}>{b}</option>)}
            </select>
            <select data-ledger-party value={ledgerParty} onChange={e => setLedgerParty(e.target.value)} className="bg-[#16263F] border border-[#26395A] rounded px-1.5 py-0.5 text-[#F4EFE6] max-w-[200px]">
              <option value="">All parties</option>
              {Array.from(new Set(ledgerAllRows.map(r => r.partyName).filter(Boolean))).sort().map(pn => <option key={pn} value={pn}>{pn}</option>)}
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#16263F] text-[#A8A299] border-b border-[#26395A] font-semibold uppercase text-[10px]">
                <tr>
                  <th className="p-3">Receipt No</th>
                  <th className="p-3">Date</th>
                  <th className="p-3">Invoice Ref</th>
                  <th className="p-3">Customer</th>
                  <th className="p-3">Payment Mode</th>
                  <th className="p-3">UTR / Reference</th>
                  <th className="p-3">Bank</th>
                  <th className="p-3 text-right">Paid (₹)</th>
                  <th className="p-3 text-right">TDS (₹)</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A] font-mono">
                {ledgerRows.length === 0 && (
                  <tr><td colSpan={11} className="p-4 text-center font-sans text-[#A8A299]">{ledgerAllRows.length === 0 ? 'No payment recorded yet.' : 'No receipt matches these filters.'}</td></tr>
                )}
                <Shown list={ledgerRows} colSpan={11}>{r => (
                  <tr key={`ledger-${r.invoice.id}-${r.payment.id}`} data-ledger-row className={`hover:bg-[#16263F]/40 ${r.payment.reversed ? 'opacity-60' : ''}`}>
                    <td className="p-3 font-bold text-[#E88B2A]">{r.payment.receiptNo || '—'}</td>
                    <td className="p-3 font-sans text-[#A8A299]">{displayDate(r.payment.date)}</td>
                    <td className="p-3 text-[#F4EFE6]"><button type="button" onClick={() => setViewParam(r.invoice.id || r.invoice.invoiceNumber)} className="hover:underline">{r.invoice.invoiceNumber}</button></td>
                    <td className="p-3 font-sans text-[#F4EFE6]">{r.partyName}</td>
                    <td className="p-3 font-sans text-[#A8A299]">{r.payment.mode || '—'}</td>
                    <td className="p-3 text-[#A8A299]">{r.payment.utr || '—'}</td>
                    <td className="p-3 font-sans text-[#A8A299]">{r.payment.bankLabel || '—'}</td>
                    <td className="p-3 text-right font-bold text-emerald-400">{formatINR(Number(r.payment.amount) || 0)}</td>
                    <td className="p-3 text-right text-[#A8A299]">{Number(r.payment.tds) > 0 ? formatINR(Number(r.payment.tds)) : '—'}</td>
                    <td className="p-3 font-sans">
                      {r.payment.reversed
                        ? <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-rose-950 text-rose-300 border border-rose-800" title={r.payment.reversed.reason}>Reversed</span>
                        : <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-emerald-950 text-emerald-300 border border-emerald-800">Received</span>}
                    </td>
                    <td className="p-3 text-right font-sans"><button type="button" onClick={() => printReceipt(r.invoice as Invoice, r.payment)} className="text-sky-300 font-bold hover:underline">Print</button></td>
                  </tr>
                )}</Shown>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeBillingTab === 'setup' && showFinanceSetup && (
        <React.Suspense fallback={<p className="p-6 text-center text-xs text-[#A8A299]">Loading…</p>}>
          <div className="space-y-6" data-finance-setup>
            {perm.can('exchangeRate.edit') && <ExchangeRatesPanel />}
            {perm.can('tally.edit') && <TallyLedgerPanel />}
            {perm.can('data.import') && <ImportPanel />}
          </div>
        </React.Suspense>
      )}
      {activeBillingTab === 'unbilled' && perm.can('finance.view') && (
        <React.Suspense fallback={<p className="p-6 text-center text-xs text-[#A8A299]">Loading…</p>}><UnbilledPanel /></React.Suspense>
      )}
      {activeBillingTab === 'outstanding' && perm.can('finance.view') && (
        <React.Suspense fallback={<p className="p-6 text-center text-xs text-[#A8A299]">Loading…</p>}><OutstandingPanel search={searchTerm} onStatement={setStatementParty} /></React.Suspense>
      )}
      {activeBillingTab === 'outstanding' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
          <div className="px-4 py-3 border-b border-[#1C2D4A] flex items-center justify-between">
            <div>
              <h2 className="font-bold text-sm text-[#F4EFE6]">Open bills</h2>
              <p className="text-[11px] text-[#A8A299]">Every bill still to be paid, biggest first. Record a payment here.</p>
            </div>
            <span className="font-mono text-xs font-bold text-rose-300">
              Total outstanding{openBills.length < receivables.openCount ? ' (shown)' : ''}: {formatINR(openBills.reduce((n, i) => n + (Number(i.balanceDue) || 0), 0))}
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
                {openBills.length === 0 && (
                  <tr><td colSpan={6} className="p-6 text-center font-sans text-[#A8A299]">{receivables.openCount === 0 ? 'No open bills.' : 'No open bill matches this search or status.'}</td></tr>
                )}
                <Shown list={openBills} colSpan={6}>{inv => {
                    const invAging = getInvAging(inv);
                    return (
                    <tr key={`out-${inv.id}`} className="hover:bg-[#16263F]/40">
                      <td className="p-3 font-sans font-semibold text-[#F4EFE6]">{inv.billToPartyName}</td>
                      <td className="p-3 font-bold text-[#E88B2A]">{inv.invoiceNumber}{isOpeningInvoice(inv) && <span className="block font-sans font-normal text-[11px] text-[#A8A299]">Opening balance</span>}</td>
                      <td className="p-3 font-sans text-[#A8A299]">{formatDateStandard(inv.dueDate)}</td>
                      <td className="p-3 text-right font-bold text-rose-300">{formatINR(inv.balanceDue)}</td>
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
                          type="button"
                          data-outstanding-statement
                          onClick={() => setStatementParty({ id: inv.billToPartyId || undefined, name: inv.billToPartyName })}
                          className="mr-1.5 px-2.5 py-1 rounded bg-[#16263F] text-sky-300 hover:bg-[#1D3251] border border-[#26395A] text-[10px] font-bold"
                        >
                          Statement
                        </button>
                        <button
                          {...perm.btn('invoice.recordPayment')}
                          onClick={() => handleOpenPayment(inv)}
                          className="px-2.5 py-1 rounded bg-emerald-950 text-emerald-300 hover:bg-emerald-900 border border-emerald-800 text-[10px] font-bold"
                        >
                          Record Payment
                        </button>
                      </td>
                    </tr>
                  );}}</Shown>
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
                <th className="px-2 py-3">Invoice Number</th>
                <th className="px-2 py-3">Type</th>
                <th className="px-2 py-3">Customer (Billed To)</th>
                <th className="px-2 py-3">Invoice Date</th>
                <th className="px-2 py-3">Due Date</th>
                <th className="px-2 py-3 text-right">Taxable</th>
                <th className="px-2 py-3 text-right">GST Tax</th>
                <th className="px-2 py-3 text-right">Grand Total (₹)</th>
                <th className="px-2 py-3">Status</th>
                <th className="px-2 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1C2D4A] font-mono">
              <EmptyRow show={filteredInvoices.length === 0} colSpan={10} total={invoices.length} none="No invoices yet. Press Create Tax Invoice to raise the first one." />
              <Shown list={filteredInvoices} colSpan={10}>{(inv, idx) => (
                <tr
                  key={`${inv.id}-${idx}`}
                  onClick={() => setViewParam(inv.id || inv.invoiceNumber)}
                  className="hover:bg-[#16263F]/40 transition-colors cursor-pointer"
                >
                  <td className="px-2 py-3 font-bold text-[#E88B2A] whitespace-nowrap">
                    {inv.invoiceNumber}
                    {inv.shipmentId && (
                      <span className="block text-[10px] font-sans text-[#A8A299]">Job: {inv.shipmentId}</span>
                    )}
                  </td>
                  <td className="px-2 py-3 font-sans text-zinc-300">
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                      inv.invoiceType === 'Credit Note'
                        ? 'bg-purple-950/80 text-purple-300 border border-purple-800'
                        : 'bg-[#16263F] text-zinc-300'
                    }`}>
                      {inv.invoiceType}
                    </span>
                  </td>
                  <td className="px-2 py-3 font-sans font-medium text-[#F4EFE6] max-w-[170px] truncate">
                    {inv.billToPartyName}
                  </td>
                  <td className="px-2 py-3 font-sans text-zinc-400 whitespace-nowrap">{formatDateStandard(inv.invoiceDate)}</td>
                  <td className="px-2 py-3 font-sans text-zinc-400 whitespace-nowrap">
                    {inv.invoiceType === 'Credit Note' ? '—' : formatDateStandard(inv.dueDate)}
                  </td>
                  <td className="px-2 py-3 text-right text-zinc-300">₹{Math.round(inv.subtotal || 0).toLocaleString('en-IN')}</td>
                  <td className="px-2 py-3 text-right text-zinc-400">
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
                  <td className="px-2 py-3 text-right font-bold text-emerald-400">{formatINR(inv.grandTotal)}</td>
                  <td className="px-2 py-3 font-sans">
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
                      {inv.invoiceType === 'Credit Note' ? 'Adjusted' : inv.status === 'Cancelled' ? 'CANCELLED' : creditStandingLabel(inv, invoices) ? creditStandingLabel(inv, invoices) : isInvoiceOverdue(inv) ? 'Overdue' : inv.status}
                    </span>
                  </td>
                  <td onClick={e => e.stopPropagation()} className="px-2 py-3 text-right font-sans">
                    <div className="flex flex-wrap items-center justify-end gap-1.5 min-w-[200px]">
                      <button
                        onClick={() => setViewParam(inv.id || inv.invoiceNumber)}
                        className="p-1.5 rounded bg-[#16263F] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A] shrink-0"
                        title="Open Invoice Detail View"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      {isOpenReceivable(inv) && !isFullyCredited(inv, invoices) && (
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
                          {!invoiceCancelProblem(inv) && (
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
              )}</Shown>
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
          subtitle={`Customer: ${selectedInvoice.billToPartyName} • Balance Due: ${formatINR(payOpen)}`}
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

            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Payment Mode</label>
              <select
                value={payMode}
                onChange={e => setPayMode(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
              >
                {PAYMENT_MODES.map(m => <option key={m} value={m}>{m === 'SWIFT / Wire' ? 'SWIFT / Wire (foreign party)' : m === 'Cheque' ? 'Account Payee Cheque' : m}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Received in (company bank account)</label>
              {bankAccounts.length === 0 ? (
                <p className="text-amber-300 text-[11px]" data-pay-bank-missing>No bank account in Settings &gt; Bank Accounts yet. The receipt will show "—" for the bank.</p>
              ) : (
                <select data-pay-bank value={payBankId} onChange={e => setPayBankId(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]">
                  <option value="">Not set</option>
                  {bankAccounts.map(b => <option key={b.id} value={b.id}>{bankLabelOf(b)}{b.isPrimary ? ' (primary)' : ''}</option>)}
                </select>
              )}
            </div>
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Bank Transaction UTR / Ref Number</label>
              <input
                type="text"
                value={payRef}
                onChange={e => setPayRef(e.target.value)}
                data-pay-utr
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
              />
              {payDuplicate && (
                <p className="text-rose-300 text-[11px] mt-1" data-pay-duplicate>This UTR / cheque number is already on {payDuplicate.invoiceNumber}{payDuplicate.receiptNo ? ` (receipt ${payDuplicate.receiptNo})` : ''}. The same payment can't be recorded twice.</p>
              )}
              {payTdsWarning && (
                <label className="flex items-center gap-1.5 text-amber-300 text-[11px] mt-1" data-pay-tds-confirm>
                  <input type="checkbox" checked={payTdsOk} onChange={e => setPayTdsOk(e.target.checked)} className="accent-[#E88B2A]" />
                  TDS amount is correct (it is more than 10% of the taxable value)
                </label>
              )}
            </div>
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Note (optional)</label>
              <input type="text" data-pay-note value={payNote} onChange={e => setPayNote(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" />
            </div>
            <p className="text-[11px] text-[#A8A299]">Receipt number: given on save from the company receipt series.</p>
            {payProblems.length > 0 && (
              <ul className="text-rose-300 bg-rose-950/40 border border-rose-700/40 rounded-lg p-2 space-y-0.5 list-disc pl-5" data-pay-problems>
                {payProblems.map(pr => <li key={pr}>{pr}</li>)}
              </ul>
            )}

            <div className="pt-3 border-t border-[#1C2D4A] flex justify-end gap-2">
              <button
                onClick={() => setSelectedInvoice(null)}
                className="px-3 py-1.5 rounded bg-[#16263F] text-[#A8A299]"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmPayment}
                disabled={payProblems.length > 0}
                data-pay-confirm
                className="px-4 py-1.5 rounded font-bold bg-emerald-500 hover:bg-emerald-600 text-slate-950 disabled:opacity-40"
              >
                Confirm Payment & Reconcile
              </button>
            </div>
          </div>
        </Modal>
      )}

      {statementParty && (
        <Modal isOpen={true} onClose={() => setStatementParty(null)} title={`Statement: ${statementParty.name}`} subtitle="Opening balance, invoices, credit notes, receipts and ageing" maxWidth="6xl">
          <div className="flex justify-end mb-2">
            <button
              data-email-statement
              onClick={() => setEmailDoc({ kind: 'statement', context: { docNumber: statementParty.name, partyName: statementParty.name } })}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-sky-300 border border-[#26395A] font-semibold text-xs"
            >
              <Mail className="w-3.5 h-3.5" /> Email statement
            </button>
          </div>
          <PartyStatementPanel party={statementParty} />
        </Modal>
      )}

      {/* Fix 9 C13: reverse a receipt (kept in the list, marked Reversed) */}
      {reverseTarget && (
        <Modal isOpen={true} onClose={() => setReverseTarget(null)} title={`Reverse receipt ${reverseTarget.payment.receiptNo || '(old receipt)'}`} subtitle={`${reverseTarget.inv.invoiceNumber} • ${formatINR(Number(reverseTarget.payment.amount) || 0)}`} maxWidth="md">
          <div className="space-y-3 text-xs" data-reverse-dialog>
            <p className="text-[#A8A299]">The receipt stays on the invoice marked Reversed and no longer counts. The balance and status update. Nothing is deleted.</p>
            <label className="block text-[#A8A299] font-semibold">Reason (required)</label>
            <input type="text" data-reverse-reason value={reverseReason} onChange={e => setReverseReason(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" placeholder="e.g. cheque bounced" />
            <div className="flex justify-end gap-2 pt-2 border-t border-[#1C2D4A]">
              <button type="button" onClick={() => setReverseTarget(null)} className="px-3 py-1.5 rounded bg-[#16263F] text-[#A8A299]">Cancel</button>
              <button
                type="button"
                data-reverse-confirm
                disabled={!reverseReason.trim()}
                onClick={() => { if (reversePayment(reverseTarget.inv.id, reverseTarget.payment.id, reverseReason)) setReverseTarget(null); }}
                className="px-4 py-1.5 rounded font-bold bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-40"
              >
                Reverse payment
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

      {/* Fix 10 A6: Credit Note dialog — amount (≤ open to credit), reason (required), date, confirm */}
      {cnTarget && (
        <Modal
          isOpen={true}
          onClose={() => setCnTarget(null)}
          title={`Credit Note against ${cnTarget.invoiceNumber}`}
          subtitle={`Party: ${cnTarget.billToPartyName} • Invoice total: ${formatINR(cnTarget.grandTotal)} • Open to credit: ${formatINR(cnOpenToCredit)}`}
          maxWidth="md"
        >
          <div className="space-y-3 text-xs">
            <p className="text-sky-200 bg-sky-950/40 border border-sky-700/40 rounded-lg p-2.5">
              A credit note reduces the receivable on this invoice. You can credit part of it; the balance stays open for a later credit note. The note mirrors the invoice's GST in the same proportion.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Credit Amount (₹) *</label>
                <input
                  type="number"
                  step="0.01"
                  max={cnOpenToCredit}
                  value={cnAmount || ''}
                  onChange={e => setCnAmount(Number(e.target.value))}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
                <p className="text-[10px] text-[#A8A299] mt-1">At most {formatINR(cnOpenToCredit)} is open to credit.</p>
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Credit Note Date *</label>
                <input
                  type="date"
                  value={cnDate}
                  onChange={e => setCnDate(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
            </div>
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Reason *</label>
              <textarea
                rows={3}
                value={cnReason}
                onChange={e => setCnReason(e.target.value)}
                placeholder="e.g. Rate correction after customer dispute / short shipment / post-GSTR-1 adjustment"
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#1C2D4A]">
              <button type="button" onClick={() => setCnTarget(null)} className="px-3 py-1.5 rounded bg-[#16263F] text-[#A8A299]">
                Cancel
              </button>
              <button type="button" onClick={handleConfirmCn} className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold">
                Issue Credit Note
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
          phoneNumber={partyWhatsAppNumber(parties as any[], waReminderInvoice.billToPartyName)}
          defaultMessage={`Dear Accounts Team at ${waReminderInvoice.billToPartyName}, this is a gentle payment reminder for Tax Invoice ${waReminderInvoice.invoiceNumber} with outstanding balance of ${formatINR(waReminderInvoice.balanceDue)}.${getPrimaryBankAccount(firmDetails)?.upiId ? ` Pay via UPI: ${getPrimaryBankAccount(firmDetails)!.upiId}` : ''}${getPrimaryBankAccount(firmDetails)?.bankName ? ` or ${getPrimaryBankAccount(firmDetails)!.bankName} RTGS.` : '.'}\n\n${firmDetails?.legalName || firmDetails?.tradeName || ''}`}
          shipmentId={waReminderInvoice.shipmentId}
          docTitle={`Tax Invoice ${waReminderInvoice.invoiceNumber}`}
        />
      )}

      {/* Fix 10 D11: Email draft modal */}
      {emailDoc && (
        <EmailDraftModal
          isOpen={true}
          onClose={() => setEmailDoc(null)}
          kind={emailDoc.kind}
          context={emailDoc.context}
          shipmentId={emailDoc.shipmentId}
          onDownloadPdf={emailDoc.pdf}
        />
      )}

      {/* Fix 10 D13: match a bank statement to open invoices */}
      {showBankMatch && <BankMatchModal onClose={() => setShowBankMatch(false)} />}

      {/* Fix 10 D3: Export for Tally — date range + vouchers / ledger masters XML */}
      {tallyOpen && (
        <Modal isOpen={true} onClose={() => setTallyOpen(false)} title="Export for Tally" subtitle="TallyPrime import XML — sales, purchase, receipts, payments" maxWidth="md">
          <div className="space-y-3 text-xs">
            <div data-tally-modal-draft className="rounded-lg border border-amber-700 bg-amber-950/40 text-amber-200 p-2.5">{TALLY_DRAFT_NOTE}</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-[11px] text-[#A8A299]">From date
                <input type="date" data-tally-from value={tallyFrom} onChange={e => setTallyFrom(e.target.value)} className="mt-1 w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]" />
              </label>
              <label className="block text-[11px] text-[#A8A299]">To date
                <input type="date" data-tally-to value={tallyTo} onChange={e => setTallyTo(e.target.value)} className="mt-1 w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]" />
              </label>
            </div>
            <p className="text-[11px] text-[#A8A299]">Sales total in range: <strong className="text-[#F4EFE6]">{formatINR(tallySalesTotal(invoices, { fromIso: tallyFrom || undefined, toIso: tallyTo || undefined }))}</strong> — this must match your Invoicing total for the same dates.</p>
            <p className="text-[10px] text-[#6E6A64]">Leave the dates blank to export everything. Set the ledger names in Settings &gt; Tally Ledgers.</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button data-tally-dl-vouchers onClick={() => downloadTally('vouchers')} className="px-3 py-1.5 rounded bg-[#E88B2A] text-[#0A1628] font-bold">Download vouchers XML</button>
              <button data-tally-dl-masters onClick={() => downloadTally('masters')} className="px-3 py-1.5 rounded bg-[#16263F] border border-[#26395A] text-[#F4EFE6] font-semibold">Download ledger masters XML</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
