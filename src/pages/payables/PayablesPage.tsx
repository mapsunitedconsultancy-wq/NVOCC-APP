import { EmptyRow, Shown } from '../../components/common/EmptyList';
import { useOpenRecord } from '../../utils/useOpenRecord';
import { marginBasis, marginNeedsCheck } from '../../lib/jobMarginView';
import { billContainerCheck, FOREIGN_GST_HINT, isForeignBill, isForeignVendor, isLossMargin } from '../../lib/vendorBillChecks';
import { payablesTotals } from '../../lib/payablesTotals';
import { VENDOR_COST_HEADS, findDuplicateVendorBill, vendorApproveProblem, vendorBillMoney, vendorDeleteProblem, vendorPaymentProblems, vendorPaymentsOf } from '../../lib/vendorBills';
import { PAYMENT_MODES, bankLabelOf, displayDate } from '../../lib/invoicePayments';
import { can } from '../../utils/rbac';
import { usePermission } from '../../utils/usePermission';
import React, { useEffect, useState } from 'react';
import { AiReadButton, type AcceptedRead } from '../../components/common/AiReadButton';
import { takeRead, waitingRead } from '../../lib/readHandoff';
import { newRecordId } from '../../lib/recordIds';
import { useApp } from '../../context/AppContext';
import { VendorBill, VendorBillLineItem } from '../../types';
import { Modal } from '../../components/common/Modal';
import { formatINR, formatINRFull } from '../../utils/formatters';
import { formatDateStandard, getSystemDate, getSystemDateISO, addDays, addDaysFormatted } from '../../utils/systemClock';
import { TDS_OPTIONS, TDS_DEFAULT_KEY, TDS_DRAFT_NOTE, tdsOption, tdsAmount } from '../../lib/tdsRates';
import {
  computeJobPnl,
  getEffectiveJobRoe,
  getVendorBillBaseINR,
  isApprovedVendorBill,
} from '../../lib/jobPnl';
import { companyRateFor } from '../../lib/companyFx';
import { makeRateFor, billableInvoicesOfJob } from '../../lib/moneyFacts';
import { noRateMessage } from '../../lib/exchangeRates';
import { openingInvoices } from '../../lib/openingBalances';
import { buildTallyVouchersXml, buildTallyLedgerMastersXml, tallySalesTotal, TALLY_DRAFT_NOTE } from '../../lib/tallyExport';
import {
  Wallet,
  Plus,
  Search,
  CheckCircle2,
  TrendingUp,
  Trash2,
  CreditCard,
  AlertCircle,
  ArrowUpRight,
  Printer,
  Check,
  Download
} from 'lucide-react';

export const PayablesPage: React.FC = () => {
  const {
    vendorBills,
    addVendorBill,
    updateVendorBill,
    recordVendorPayment,
    reverseVendorPayment,
    approveVendorBill,
    disputeVendorBill,
    cancelVendorBill,
    deleteVendorBill,
    currentUser,
    users,
    shipments,
    invoices,
    exchangeRates,
    parties,
    firmDetails,
    setActiveView,
    setViewParam,
    addAiRead,
    hbls,
    mbls,
    showToast,
    agentTransactions,
    openingBalances
  } = useApp();

  // Fix 10 D3: Export for Tally (same XML as Invoicing)
  const [tallyOpen, setTallyOpen] = useState(false);
  const [tallyFrom, setTallyFrom] = useState('');
  const [tallyTo, setTallyTo] = useState('');
  const downloadTally = (kind: 'vouchers' | 'masters') => {
    const opts = { fromIso: tallyFrom || undefined, toIso: tallyTo || undefined, ledgers: (firmDetails as any)?.tallyLedgers, companyName: firmDetails?.legalName };
    const bills = [...invoices, ...(openingInvoices(openingBalances) as any[])];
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

  const [activeTab, setActiveTab] = useState<'bills' | 'margins'>('bills');
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [showAddModal, setShowAddModal] = useState(() => waitingRead('vendor_invoice'));

  // Payment & Print Voucher modals
  const [payBill, setPayBill] = useState<VendorBill | null>(null);
  const [printBill, setPrintBill] = useState<VendorBill | null>(null);
  // Fix 9 (R-c): the bank reference is typed from the bank's advice, never made up
  const [payRef, setPayRef] = useState('');
  // Fix 11 F5: a payment is any amount up to the balance, on its own date, mode and bank account
  const [payAmt, setPayAmt] = useState(0);
  const [payDate, setPayDate] = useState(getSystemDateISO());
  const [payMode, setPayMode] = useState('NEFT');
  const [payBankId, setPayBankId] = useState('');
  const [reverseFor, setReverseFor] = useState<{ billId: string; paymentId: string } | null>(null);
  const [reverseText, setReverseText] = useState('');
  // Fix 11 F5: dispute / cancel need a reason
  const [reasonFor, setReasonFor] = useState<{ billId: string; kind: 'dispute' | 'cancel' } | null>(null);
  const [reasonText, setReasonText] = useState('');
  const perm = usePermission();
  const approverCount = (users || []).filter(u => (u as any).status !== 'inactive' && can(u as any, 'vendorBill.approve')).length;
  const openPay = (b: VendorBill) => {
    setPayRef(''); setPayAmt(vendorBillMoney(b).balance); setPayDate(getSystemDateISO()); setPayMode('NEFT');
    const banks = firmDetails?.bankAccounts || [];
    setPayBankId(banks.find(x => x.isPrimary)?.id || banks[0]?.id || '');
    setPayBill(b);
  };

  // New Vendor Bill state (multi-line per charge head + stored Bill ROE vs Job ROE)
  const [billNumber, setBillNumber] = useState('');
  const [selectedVendorId, setSelectedVendorId] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [vendorGstin, setVendorGstin] = useState('');
  const [costCategory, setCostCategory] = useState<VendorBill['costCategory']>('Ocean Freight');
  const [shipmentId, setShipmentId] = useState('');
  const [containerNumber, setContainerNumber] = useState('');
  const [currency, setCurrency] = useState<VendorBill['currency']>('INR');
  const [amount, setAmount] = useState<number>(0);
  const [fxRate, setFxRate] = useState<number>(1);
  const [billLines, setBillLines] = useState<VendorBillLineItem[]>([]);
  const [gstRate, setGstRate] = useState<number>(18);
  // B4: TDS by section AND deductee type, with an editable rate; billing dates are pickers.
  const [tdsKey, setTdsKey] = useState<string>(TDS_DEFAULT_KEY);
  const [tdsRatePct, setTdsRatePct] = useState<number>(0);
  const [billDate, setBillDate] = useState<string>(getSystemDateISO());
  const [dueDate, setDueDate] = useState<string>(getSystemDateISO(addDays(getSystemDate(), 15)));
  const tdsSelected = tdsOption(tdsKey);
  const tdsSection = tdsSelected.section;

  const selectedJob = shipments.find(s => s.id === shipmentId);
  // A5/D1: the USD rate comes from the job (if saved) else the company Exchange Rates table — never a silent 84.25.
  const companyUsdRate = companyRateFor('USD', invoices, exchangeRates).rate;
  const selectedJobRoe = getEffectiveJobRoe(selectedJob, 0) || companyUsdRate;
  const currencyRate = (ccy: VendorBill['currency']) =>
    ccy === 'INR' ? 1 : ccy === 'USD' ? selectedJobRoe : companyRateFor(ccy, invoices, exchangeRates).rate;

  const handleSelectVendor = (partyId: string) => {
    setSelectedVendorId(partyId);
    const vendor = parties.find(p => p.id === partyId);
    if (!vendor) return;
    setVendorName(vendor.name);
    setVendorGstin(vendor.gstin || '');
    // Fix 9 D21: a foreign carrier / overseas agent starts at GST 0% and no TDS (editable)
    if (isForeignBill(vendor, currency)) { setGstRate(0); setTdsKey(TDS_DEFAULT_KEY); setTdsRatePct(0); }
  };
  const selectedVendor = parties.find(p => p.id === selectedVendorId);
  const foreignBill = isForeignBill(selectedVendor, currency);
  const containerCheck = billContainerCheck(containerNumber, shipments.find(s => s.id === shipmentId));

  const billFxResolved = currency === 'INR' ? 1 : (Number(fxRate) || currencyRate(currency));
  const singleLineBaseInr = Math.round((Number(amount) || 0) * billFxResolved);
  const multiLineBaseInr = billLines.reduce((sum, li) => {
    const lFx = li.currency === 'INR' ? 1 : (Number(li.fxRate) || billFxResolved);
    return sum + Math.round((Number(li.amount) || 0) * lFx);
  }, 0);
  const baseInr = billLines.length > 0 ? multiLineBaseInr : singleLineBaseInr;
  const gstAmountINR = Math.round(baseInr * ((Number(gstRate) || 0) / 100));
  const totalAmountINR = baseInr + gstAmountINR;
  const tdsAmountINR = tdsAmount(baseInr, tdsRatePct);
  const netPayableINR = totalAmountINR - tdsAmountINR;

  const handleCurrencyChange = (curr: VendorBill['currency']) => {
    setCurrency(curr);
    if (curr === 'INR') {
      setFxRate(1);
      setGstRate(isForeignVendor(selectedVendor) ? 0 : costCategory === 'Ocean Freight' ? 5 : 18);
    } else if (curr === 'USD') {
      setFxRate(selectedJob ? selectedJobRoe : companyUsdRate);
      setGstRate(0);
      setTdsKey(TDS_DEFAULT_KEY); setTdsRatePct(0);
    } else {
      setFxRate(companyRateFor(curr, invoices, exchangeRates).rate);
      setGstRate(0);
      setTdsKey(TDS_DEFAULT_KEY); setTdsRatePct(0);
    }
  };

  // Fix 13 A4: the vendor's bill, read and accepted, fills this form. The vendor must already be in Party Master; the job is
  // only suggested. Nothing is saved until Save.
  const [billRead, setBillRead] = useState<AcceptedRead | null>(null);
  const [billNotes, setBillNotes] = useState<string[]>([]);
  const [jobHints, setJobHints] = useState<Array<{ jobId: string; why: string }>>([]);
  const applyBillRead = (read: AcceptedRead) => {
    const { costHeadOf, suggestJobsForBill } = read.lib;
    const p = read.lib.vendorReadToBill(read.fields, parties);
    if (p.party) handleSelectVendor(p.party.id); else { setSelectedVendorId(''); setVendorName(''); }
    if (p.vendorGstin) setVendorGstin(p.vendorGstin);
    if (p.billNumber) setBillNumber(p.billNumber);
    if (p.billDate) setBillDate(p.billDate);
    if (p.dueDate) setDueDate(p.dueDate);
    const ccy = p.currency || p.lines[0]?.currency || 'INR';
    handleCurrencyChange(ccy);
    if (p.gstRate !== null) setGstRate(p.gstRate);
    const heads = p.lines.map(l => costHeadOf(l.description));
    if (heads[0]) setCostCategory(heads[0]);
    if (p.lines.length === 1 && (p.lines[0].currency || ccy) === ccy) { setAmount(p.lines[0].amount); setBillLines([]); }
    else setBillLines(p.lines.map((l, i) => {
      const c = l.currency || ccy; const fx = currencyRate(c);
      return { id: newRecordId('vbl'), description: l.description, costCategory: heads[i] || 'Misc', currency: c, amount: l.amount, fxRate: fx, amountINR: Math.round(l.amount * fx) };
    }));
    const jobs = suggestJobsForBill(read.fields, { shipments, hbls: hbls as any[], mbls: mbls as any[] });
    const notes = [...p.notes];
    if (p.lines.some((_, i) => !heads[i]) && p.lines.length > 1) notes.push('Some lines had no clear cost head and are under Misc. Check them.');
    setJobHints(jobs); setBillNotes(notes); setBillRead(read);
    showToast('success', `${read.acceptedCount} fields filled from the bill`, read.leftCount + notes.length ? `${read.leftCount + notes.length} to check by hand.` : jobs.length ? 'Choose the job, then save.' : 'No job is named on the bill. Choose the job, then save.');
  };
  useEffect(() => { const r = takeRead('vendor_invoice'); if (r) applyBillRead(r); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const handleCreateBill = (e: React.FormEvent) => {
    e.preventDefault();
    if (!billNumber.trim() || !vendorName.trim() || !shipmentId) {
      showToast('error', 'Validation Error', 'Vendor Invoice No, vendor from Party Master, and shipment job are required.');
      return;
    }
    if (baseInr <= 0) {
      showToast('error', 'Invalid Amount', 'Vendor payable base amount must be greater than zero.');
      return;
    }
    // A5: a foreign-currency bill cannot be converted without a rate — block until one is set (no silent 84.25).
    const fxMissing =
      billLines.length > 0
        ? billLines.some(li => li.currency !== 'INR' && Number(li.amount || 0) !== 0 && !(Number(li.fxRate) || billFxResolved))
        : currency !== 'INR' && Number(amount || 0) !== 0 && !(billFxResolved > 0);
    if (fxMissing) {
      showToast('error', `${currency} Rate Not Set`, noRateMessage(currency));
      return;
    }

    const linkedShp = shipments.find(s => s.id === shipmentId);
    // Fix 9 D22: warn (not block) when the container is not one of the job's boxes
    if (!containerCheck.ok) {
      showToast('warning', 'Container not on this job', `${containerNumber} is not a box of ${shipmentId}.${containerCheck.boxes.length ? ` Job boxes: ${containerCheck.boxes.join(', ')}.` : ''} The bill is saved as typed.`);
    }
    const sysDate = getSystemDate();
    const resolvedLines: VendorBillLineItem[] =
      billLines.length > 0
        ? billLines.map(li => {
            const lFx = li.currency === 'INR' ? 1 : (Number(li.fxRate) || billFxResolved);
            return {
              ...li,
              fxRate: lFx,
              amountINR: Math.round((Number(li.amount) || 0) * lFx),
            };
          })
        : [
            {
              id: `vbl-${Date.now()}`,
              description: `${costCategory} charge (${billNumber.trim().toUpperCase()})`,
              costCategory,
              currency,
              amount: Number(amount) || 0,
              fxRate: billFxResolved,
              amountINR: singleLineBaseInr,
            },
          ];

    // Fix 11 F5: the same vendor + bill number is booked once
    const dup = findDuplicateVendorBill(vendorBills as any[], { vendorId: selectedVendorId || undefined, vendorName: vendorName.trim(), vendorGstin: vendorGstin.trim(), billNumber: billNumber.trim().toUpperCase() });
    if (dup) {
      showToast('error', 'Bill already booked', `${vendorName.trim()} bill ${billNumber.trim().toUpperCase()} is already booked${dup.shipmentId ? ` on ${dup.shipmentId}` : ''}.`);
      return;
    }
    const newBill: VendorBill = {
      id: newRecordId('vb'), // Fix 11 B6: a UUID (made here so the reading below can name the bill)
      billNumber: billNumber.trim().toUpperCase(),
      vendorName: vendorName.trim(),
      vendorGstin: vendorGstin.trim() || undefined,
      costCategory: resolvedLines[0]?.costCategory || costCategory,
      shipmentId,
      hblNumber: linkedShp?.hblNo,
      containerNumber: containerNumber.trim() || undefined,
      billDate: billDate ? formatDateStandard(billDate) : formatDateStandard(sysDate),
      dueDate: dueDate ? formatDateStandard(dueDate) : addDaysFormatted(sysDate, 15),
      currency,
      amount: billLines.length > 0 ? baseInr : (Number(amount) || 0),
      fxRate: billFxResolved,
      amountINR: baseInr,
      lineItems: resolvedLines,
      gstRate: Number(gstRate) || 0,
      gstAmountINR,
      totalAmountINR,
      tdsSection,
      tdsDeducteeType: tdsSelected.deducteeType,
      tdsRate: tdsRatePct,
      tdsAmountINR,
      netPayableINR,
      status: 'Pending Approval',
      paidAmountINR: 0,
      ...(selectedVendorId ? { vendorId: selectedVendorId } : {}),
    };

    if (!addVendorBill(newBill)) return;
    if (billRead) addAiRead(billRead.lib.buildReadRecord('vendor_invoice', billRead.fields, { method: billRead.method, source: billRead.source, billId: newBill.id, shipmentId }));
    setBillRead(null); setBillNotes([]); setJobHints([]);
    setShowAddModal(false);
    setBillNumber('');
    setSelectedVendorId('');
    setVendorName('');
    setVendorGstin('');
    setAmount(0);
    setBillLines([]);
    setTdsKey(TDS_DEFAULT_KEY);
    setTdsRatePct(0);
    setBillDate(getSystemDateISO());
    setDueDate(getSystemDateISO(addDays(getSystemDate(), 15)));
  };

  // Fix 9 D20: one basis for every card: Net payable (Gross with GST - TDS)
  const apTotals = payablesTotals(vendorBills as any);
  const totalPayablesBooked = apTotals.netINR;
  const totalUnpaidINR = apTotals.unpaidINR;
  const totalPaidINR = apTotals.paidINR;

  useOpenRecord(id => { // Fix 14 N1: one bill, from the search window or the job history
    const b = vendorBills.find(x => x.id === id); if (!b) return false;
    setActiveTab('bills'); setCategoryFilter('ALL'); setSearchTerm(b.billNumber || b.vendorName); setPrintBill(b); return true;
  });

  const filteredBills = vendorBills.filter(b => {
    const term = searchTerm.toLowerCase();
    const matchSearch =
      b.billNumber.toLowerCase().includes(term) ||
      b.vendorName.toLowerCase().includes(term) ||
      b.shipmentId.toLowerCase().includes(term) ||
      (b.containerNumber || '').toLowerCase().includes(term);
    const matchCat = categoryFilter === 'ALL' || b.costCategory === categoryFilter;
    return matchSearch && matchCat;
  });

  // Live Shipment Margin Summary via single canonical computeJobPnl engine (Per-Head Actual vs Estimate)
  const payRateFor = makeRateFor(invoices as any[], exchangeRates as any[]);
  const jobMarginRows = shipments.map(shp => {
    const billsForJob = vendorBills.filter(b => b.shipmentId === shp.id && isApprovedVendorBill(b));
    const pnl = computeJobPnl(shp, invoices, vendorBills, payRateFor, { agentTx: agentTransactions as any[] });
    // C3 / Fix 11 C8: real bills of this job (the revenue side), not Drafts, Proformas or the planned figure
    const jobInvoiceCount = billableInvoicesOfJob(shp as any, invoices as any[]).length;
    const basis = marginBasis(pnl, jobInvoiceCount);
    return {
      invoiceCount: jobInvoiceCount,
      basis,
      check: marginNeedsCheck(pnl),
      shipment: shp,
      billsCount: billsForJob.length,
      bookedCost: pnl.actualBilledCostINR,
      effectiveCost: pnl.effectiveCostINR,
      rev: pnl.totalRevenueINR,
      margin: pnl.marginINR,
      marginPct: pnl.marginPercent,
      awaitingRebill: pnl.awaitingRebill,
      costSource: pnl.costSourceSummary,
      heads: pnl.heads,
      roe: pnl.roe,
    };
  });

  return (
    <div className="space-y-4 text-xs">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
              <Wallet className="w-6 h-6 text-[#E88B2A]" />
              Vendor Payables &amp; Job Profitability Ledger
            </h1>
            <span className="px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-400 font-mono text-[10px] font-bold border border-emerald-800">
              TRUE JOB MARGINS
            </span>
          </div>
          <p className="text-xs text-[#A8A299] mt-0.5">
            Capture liner freight, THC, CFS, trucking, CHA &amp; co-load vendor bills per shipment to compute real gross margin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            data-tally-export
            onClick={() => setTallyOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] transition-colors"
            title="Download TallyPrime import XML (purchase, payments, sales, receipts)"
          >
            <Download className="w-3.5 h-3.5 text-[#E88B2A]" />
            Export for Tally
          </button>
          <button
            onClick={() => setShowAddModal(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md shadow-[#E88B2A]/20"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            Book Vendor Bill
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase block">Total Cost Booked (Net)</span>
            <span className="text-lg font-bold font-mono text-[#F4EFE6]" data-ap-net>{formatINR(totalPayablesBooked)}</span>
            <span className="text-[10px] text-[#A8A299] block font-mono" data-ap-gross-tds>
              Gross {formatINR(apTotals.grossINR)} − TDS {formatINR(apTotals.tdsINR)} = Net
            </span>
          </div>
          <Wallet className="w-5 h-5 text-[#E88B2A]" />
        </div>
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase block">Unpaid AP Exposure (Net)</span>
            <span className="text-lg font-bold font-mono text-rose-400">{formatINR(totalUnpaidINR)}</span>
          </div>
          <AlertCircle className="w-5 h-5 text-rose-400" />
        </div>
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase block">Settled / Remitted (Net)</span>
            <span className="text-lg font-bold font-mono text-emerald-400">{formatINR(totalPaidINR)}</span>
          </div>
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
        </div>
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase block">Bills Logged</span>
            <span className="text-lg font-bold font-mono text-sky-400">{vendorBills.length} Vouchers</span>
          </div>
          <TrendingUp className="w-5 h-5 text-sky-400" />
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#1C2D4A] pb-1">
        <button
          onClick={() => setActiveTab('bills')}
          className={`px-3 py-1.5 rounded-t-lg font-bold transition-colors ${activeTab === 'bills' ? 'bg-[#16263F] text-[#E88B2A] border-b-2 border-[#E88B2A]' : 'text-[#A8A299] hover:text-[#F4EFE6]'}`}
        >
          Vendor Bills Ledger ({vendorBills.length})
        </button>
        <button
          onClick={() => setActiveTab('margins')}
          className={`px-3 py-1.5 rounded-t-lg font-bold transition-colors ${activeTab === 'margins' ? 'bg-[#16263F] text-[#E88B2A] border-b-2 border-[#E88B2A]' : 'text-[#A8A299] hover:text-[#F4EFE6]'}`}
        >
          True Job Margin Analysis (Revenue vs Vendor Cost)
        </button>
      </div>

      {activeTab === 'bills' && (
        <>
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex flex-col sm:flex-row gap-3 justify-between">
            <div className="relative flex-1 sm:max-w-md">
              <Search className="w-4 h-4 text-[#A8A299] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder="Search bill no, vendor, shipment ID, container..."
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg pl-9 pr-3 py-1.5 text-[#F4EFE6]"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={e => setCategoryFilter(e.target.value)}
              className="bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-1.5 text-[#F4EFE6] font-semibold"
            >
              <option value="ALL">All Cost Categories</option>
              {VENDOR_COST_HEADS.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>

          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left min-w-[960px]">
                <thead className="bg-[#16263F] text-[#A8A299] border-b border-[#26395A] font-semibold uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="p-3">Bill No / Date</th>
                    <th className="p-3">Vendor &amp; Category</th>
                    <th className="p-3">Linked Job / Box</th>
                    <th className="p-3 text-right">Amount (Orig Curr)</th>
                    <th className="p-3 text-right">Total Cost (INR)</th>
                    <th className="p-3 text-right">Net After TDS</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1C2D4A] font-mono">
                  <EmptyRow show={filteredBills.length === 0} colSpan={8} total={(vendorBills || []).length} none="No vendor bills yet. Enter the bills you receive and they show here." />
                  <Shown list={filteredBills} colSpan={8}>{b => (
                    <tr key={b.id} className="hover:bg-[#16263F]/50 transition-colors">
                      <td className="p-3">
                        <span className="font-bold text-[#E88B2A] block">{b.billNumber}</span>
                        <span className="text-[10px] text-[#A8A299] font-sans">Due: {formatDateStandard(b.dueDate)}</span>
                      </td>
                      <td className="p-3 font-sans">
                        <span className="font-bold text-[#F4EFE6] block">{b.vendorName}</span>
                        <div className="flex flex-wrap gap-1 mt-0.5">
                          {(b.lineItems && b.lineItems.length > 0
                            ? Array.from(new Set(b.lineItems.map(li => li.costCategory)))
                            : [b.costCategory]
                          ).map(cat => (
                            <span key={cat} className="px-1.5 py-0.2 rounded bg-[#16263F] border border-[#26395A] text-[10px] text-sky-400 font-semibold">
                              {cat}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="p-3">
                        <button
                          onClick={() => { setViewParam(b.shipmentId); setActiveView('shipments'); }}
                          className="font-bold text-sky-400 hover:underline flex items-center gap-1"
                        >
                          <span>{b.shipmentId}</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                        <span className="text-[10px] text-[#A8A299] block">{b.containerNumber || b.hblNumber || 'Job Level'}</span>
                      </td>
                      <td className="p-3 text-right text-[#F4EFE6]">
                        {b.currency} {b.amount.toLocaleString()}
                        {b.currency !== 'INR' && (
                          <span className="block text-[10px] text-amber-300">
                            Bill ROE ₹{b.fxRate} → {formatINR(getVendorBillBaseINR(b))}
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-right font-bold text-rose-300">
                        {formatINR(b.totalAmountINR)}
                        {b.gstAmountINR > 0 && <span className="block text-[10px] text-[#A8A299]">incl {b.gstRate}% GST</span>}
                      </td>
                      <td className="p-3 text-right font-bold text-[#F4EFE6]">
                        {formatINR(b.netPayableINR)}
                        {b.tdsAmountINR ? <span className="block text-[10px] text-[#A8A299]">TDS {b.tdsSection}: -{formatINR(b.tdsAmountINR)}</span> : null}
                      </td>
                      <td className="p-3 font-sans">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                          b.status === 'Paid'
                            ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                            : b.status === 'Approved'
                            ? 'bg-blue-950 text-blue-300 border-blue-800'
                            : 'bg-amber-950 text-amber-300 border-amber-800'
                        }`}>
                          {b.status}
                        </span>
                      </td>
                      <td className="p-3 text-right font-sans">
                        <div className="flex items-center justify-end gap-1.5">
                          {(b.status === 'Pending Approval' || b.status === 'Draft' || b.status === 'Disputed') && (() => {
                            // Fix 11 F5: vendorBill.approve, and not the person who booked it (unless the only approver)
                            const why = vendorApproveProblem(b, currentUser, approverCount);
                            return (
                              <button
                                onClick={() => approveVendorBill(b.id)}
                                disabled={Boolean(why)}
                                data-vb-approve
                                className="flex items-center gap-1 px-2 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold text-[11px] disabled:opacity-40 disabled:cursor-not-allowed"
                                title={why || 'Approve Vendor Bill for P&L Actual Cost'}
                              >
                                <Check className="w-3 h-3" /> Approve
                              </button>
                            );
                          })()}
                          {(b.status === 'Pending Approval' || b.status === 'Draft') && (
                            <button
                              {...perm.btn('vendorBill.approve')}
                              onClick={() => { setReasonFor({ billId: b.id, kind: 'dispute' }); setReasonText(''); }}
                              data-vb-dispute
                              className="px-2 py-1 rounded bg-rose-900 hover:bg-rose-800 text-rose-100 font-bold text-[11px] disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              Dispute
                            </button>
                          )}
                          {/* B4: Pay is offered only AFTER approval (Approved / Partially Paid), never while Pending Approval or Draft. */}
                          {(b.status === 'Approved' || b.status === 'Partially Paid') && (
                            <button
                              {...perm.btn('vendorBill.pay')}
                              onClick={() => openPay(b)}
                              className="flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold text-[11px] disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <CreditCard className="w-3 h-3" /> Pay
                            </button>
                          )}
                          <button
                            onClick={() => setPrintBill(b)}
                            className="p-1.5 rounded bg-[#16263F] hover:bg-[#1D3251] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A]"
                            title="View / Print Vendor Bill Voucher (shows Bill ROE)"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          {b.status !== 'Cancelled' && vendorDeleteProblem(b) && (
                            <button
                              {...perm.btn('vendorBill.approve')}
                              onClick={() => { setReasonFor({ billId: b.id, kind: 'cancel' }); setReasonText(''); }}
                              data-vb-cancel
                              className="px-2 py-1 rounded bg-[#16263F] text-rose-300 border border-rose-800 text-[11px] font-bold disabled:opacity-40 disabled:cursor-not-allowed"
                              title={vendorBillMoney(b).paid > 0 ? 'Reverse the payments first, then cancel' : perm.why('vendorBill.approve') || 'Cancel this bill (reason needed)'}
                              disabled={!perm.can('vendorBill.approve') || vendorBillMoney(b).paid > 0}
                            >
                              Cancel
                            </button>
                          )}
                          {(() => {
                            // Fix 11 F5: an approved or paid bill is cancelled with a reason, never deleted
                            const why = perm.why('vendorBill.delete') || vendorDeleteProblem(b);
                            return (
                              <button
                                onClick={() => deleteVendorBill(b.id)}
                                disabled={Boolean(why)}
                                data-vb-delete
                                className="p-1.5 rounded bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-800 disabled:opacity-40 disabled:cursor-not-allowed"
                                title={why || 'Delete Bill'}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            );
                          })()}
                        </div>
                      </td>
                    </tr>
                  )}</Shown>
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {activeTab === 'margins' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left min-w-[850px]">
              <thead className="bg-[#16263F] text-[#A8A299] border-b border-[#26395A] font-semibold uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="p-3">Shipment Job</th>
                  <th className="p-3">Shipper / Lane</th>
                  <th className="p-3 text-center">Booked Bills</th>
                  <th className="p-3 text-right">Billed Revenue</th>
                  <th className="p-3 text-right">Booked Costs</th>
                  <th className="p-3 text-right">True Gross Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A] font-mono">
                <EmptyRow show={jobMarginRows.length === 0} colSpan={6} total={0} none="No jobs to show yet." />
                <Shown list={jobMarginRows} colSpan={6}>{row => (
                  <tr key={row.shipment.id} className="hover:bg-[#16263F]/50">
                    <td className="p-3 font-bold text-[#E88B2A]">
                      <button
                        onClick={() => { setViewParam(row.shipment.id); setActiveView('shipments'); }}
                        className="hover:underline"
                      >
                        {row.shipment.id}
                      </button>
                    </td>
                    <td className="p-3 font-sans">
                      <span className="font-bold text-[#F4EFE6] block">{row.shipment.shipperName}</span>
                      <span className="text-[10px] text-[#A8A299]">{row.shipment.polName} &rarr; {row.shipment.podName}</span>
                    </td>
                    <td className="p-3 text-center">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        row.costSource === 'Actual'
                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                          : row.costSource === 'Mixed'
                          ? 'bg-sky-950 text-sky-300 border border-sky-800'
                          : 'bg-[#16263F] text-[#A8A299]'
                      }`}>
                        {row.costSource === 'Actual' ? `${row.billsCount} Bills (Actual)` : row.costSource === 'Mixed' ? `${row.billsCount} Actual + Est.` : 'Estimate'}
                      </span>
                      <div className="mt-1 flex flex-wrap justify-center gap-1">
                        {row.heads.filter(h => h.effectiveCostINR > 0).map(h => (
                          <span key={h.head} className={`text-[9px] px-1 rounded ${h.costSource === 'Actual' ? 'text-emerald-300 bg-emerald-950/40' : 'text-[#A8A299] bg-[#16263F]'}`}>
                            {h.head}: {h.costSource}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="p-3 text-right text-[#F4EFE6]">
                      {formatINR(row.rev)}
                      <span className="block text-[9px] text-[#A8A299] font-sans">{row.invoiceCount > 0 ? `${row.invoiceCount} invoice${row.invoiceCount === 1 ? '' : 's'}` : 'Estimate (no invoice yet)'}</span>
                    </td>
                    <td className="p-3 text-right text-rose-300">{formatINR(row.effectiveCost)}</td>
                    <td className={`p-3 text-right font-bold ${row.margin >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {row.awaitingRebill ? <span className="font-sans text-[10px] text-amber-300">Invoice credited — re-bill needed</span> : `${formatINR(row.margin)} (${row.marginPct}%)`}
                      <span className="block text-[9px] font-sans font-semibold text-[#A8A299]">{row.basis === 'Actual' ? 'Actual' : row.basis === 'Mixed' ? 'Part estimate' : 'Estimate'}</span>
                      {row.check && <span className="block text-[9px] font-sans font-bold text-amber-300" data-check-margin>check margin</span>}
                      {isLossMargin(row.margin, row.awaitingRebill) && <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-rose-950 border border-rose-800 text-[9px] font-sans font-bold text-rose-300" data-loss-badge>Loss</span>}
                    </td>
                  </tr>
                )}</Shown>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add Vendor Bill Modal */}
      <Modal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        title="Book Vendor Payable Invoice"
        subtitle="The cost goes to the job and its profit is worked out again"
        maxWidth="4xl"
      >
        <form onSubmit={handleCreateBill} className="space-y-4 text-xs">
          <div className="p-3 rounded-lg border border-[#26395A] bg-[#16263F]/60 space-y-1.5" data-bill-read>
            <AiReadButton docKind="vendor_invoice" label="Read the bill" module="vendor-bills" onAccepted={applyBillRead} />
            {billNotes.map(n => <p key={n} className="text-[11px] text-amber-300">{n}</p>)}
            {jobHints.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]"><span className="text-[#A8A299]">Named on the bill:</span>
                {jobHints.map(h => <button key={h.jobId} type="button" onClick={() => setShipmentId(h.jobId)} className={`px-2 py-1 rounded border font-semibold ${shipmentId === h.jobId ? 'bg-emerald-950 text-emerald-300 border-emerald-700' : 'bg-[#16263F] text-sky-300 border-[#26395A]'}`}>{h.jobId} ({h.why}){shipmentId === h.jobId ? ' ✓' : ''}</button>)}
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Vendor Invoice No *</label>
              <input
                type="text"
                required
                placeholder="e.g. MSC/26-27/00891"
                value={billNumber}
                onChange={e => setBillNumber(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono font-bold text-[#E88B2A]"
              />
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Vendor (Party Master) *</label>
              <select
                value={selectedVendorId}
                onChange={e => handleSelectVendor(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] mb-1.5"
              >
                <option value="">-- Select Vendor / Shipping Line / CFS --</option>
                {parties.filter(p => !p.deleted_at && !p.isSelf).map(p => (
                  <option key={p.id} value={p.id}>{p.name} ({p.type})</option>
                ))}
              </select>
              <input
                type="text"
                required
                placeholder="Vendor Legal Name"
                value={vendorName}
                onChange={e => setVendorName(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
              />
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Cost Head *</label>
              <select
                value={costCategory}
                onChange={e => setCostCategory(e.target.value as any)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
              >
                {VENDOR_COST_HEADS.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Link Shipment Job *</label>
              <select
                value={shipmentId}
                onChange={e => {
                  setShipmentId(e.target.value);
                  const shp = shipments.find(s => s.id === e.target.value);
                  if (shp?.containers?.[0]) setContainerNumber(shp.containers[0].containerNumber);
                }}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
              >
                <option value="">-- Select Shipment Job --</option>
                {shipments.map(s => (
                  <option key={s.id} value={s.id}>{s.id} — {s.shipperName}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Container No (Optional)</label>
              <input
                type="text"
                value={containerNumber}
                onChange={e => setContainerNumber(e.target.value.toUpperCase())}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-[#F4EFE6]"
              />
              {!containerCheck.ok && (
                <p className="text-[10px] text-amber-300 mt-0.5" data-bill-container-warning>
                  Not a box of this job. {containerCheck.boxes.length > 0 ? `Job boxes: ${containerCheck.boxes.join(', ')}` : 'The job has no container numbers yet.'}
                </p>
              )}
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Vendor GSTIN (Optional)</label>
              <input
                type="text"
                value={vendorGstin}
                onChange={e => setVendorGstin(e.target.value.toUpperCase())}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-[#F4EFE6]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 p-3 bg-[#16263F] rounded-lg border border-[#26395A]">
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Currency</label>
              <select
                value={currency}
                onChange={e => handleCurrencyChange(e.target.value as any)}
                className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6]"
              >
                <option value="INR">INR</option>
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
                <option value="AED">AED</option>
              </select>
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Base Amount</label>
              <input
                type="number"
                value={amount}
                onChange={e => setAmount(Number(e.target.value))}
                disabled={billLines.length > 0}
                className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 font-mono font-bold text-[#F4EFE6] disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">
                Bill ROE {selectedJob && currency === 'USD' ? `(Job ROE: ₹${selectedJobRoe})` : ''}
              </label>
              <input
                type="number"
                step="0.05"
                disabled={currency === 'INR'}
                value={fxRate}
                onChange={e => setFxRate(Number(e.target.value))}
                className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 font-mono text-[#F4EFE6] disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">GST Rate</label>
              <select
                value={gstRate}
                onChange={e => setGstRate(Number(e.target.value))}
                className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6]"
              >
                <option value={0}>0% (Ocean Export)</option>
                <option value={5}>5% (GTA / Freight)</option>
                <option value={12}>12%</option>
                <option value={18}>18% (CFS / THC / CHA)</option>
              </select>
              {foreignBill && <p className="text-[10px] text-amber-300 mt-0.5" data-foreign-gst-hint>Foreign vendor / currency: {FOREIGN_GST_HINT}.</p>}
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">TDS Deduction</label>
              <select
                value={tdsKey}
                onChange={e => { const o = tdsOption(e.target.value); setTdsKey(o.key); setTdsRatePct(o.rate); }}
                className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6]"
              >
                {TDS_OPTIONS.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
              {tdsSection !== 'None' && tdsSection !== '194C(6)' && (
                <div className="flex items-center gap-2 mt-1">
                  <label className="text-[10px] text-[#A8A299]">Rate %</label>
                  <input
                    type="number" step="0.01" min={0} max={100}
                    value={tdsRatePct}
                    onChange={e => setTdsRatePct(Number(e.target.value))}
                    className="w-20 bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 text-[#F4EFE6] text-xs"
                  />
                  <span className="text-[10px] text-[#A8A299]">TDS: -{formatINR(tdsAmountINR)}</span>
                </div>
              )}
              <p className="text-[10px] text-amber-300 mt-0.5" data-tds-draft>{TDS_DRAFT_NOTE}</p>
            </div>
          </div>

          {/* B4: bill date and due date are pickers (not auto today / today+15) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Bill Date</label>
              <input
                type="date"
                value={billDate}
                onChange={e => setBillDate(e.target.value)}
                className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6]"
              />
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Due Date</label>
              <input
                type="date"
                value={dueDate}
                min={billDate || undefined}
                onChange={e => setDueDate(e.target.value)}
                className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6]"
              />
            </div>
          </div>

          {/* Multi-Line Charge Head Split (optional) */}
          <div className="p-3 bg-[#16263F]/60 rounded-lg border border-[#26395A] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#E88B2A] uppercase tracking-wider">
                Per-Head Vendor Bill Lines (each line credits only its charge head)
              </span>
              <button
                type="button"
                onClick={() =>
                  setBillLines(prev => [
                    ...prev,
                    {
                      id: `vbl-${Date.now()}-${prev.length}`,
                      description: '',
                      costCategory,
                      currency,
                      amount: prev.length === 0 ? Number(amount) || 0 : 0,
                      fxRate: billFxResolved,
                      amountINR: prev.length === 0 ? singleLineBaseInr : 0,
                    },
                  ])
                }
                className="px-2 py-1 rounded bg-[#0F1D33] border border-[#26395A] text-sky-400 font-semibold text-[10px] hover:text-white"
              >
                + Split / Add Bill Line
              </button>
            </div>
            {billLines.length > 0 && (
              <div className="space-y-1.5">
                {billLines.map((li, idx) => (
                  <div key={li.id} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      value={li.costCategory}
                      onChange={e =>
                        setBillLines(prev => prev.map((r, i) => (i === idx ? { ...r, costCategory: e.target.value as any } : r)))
                      }
                      className="col-span-3 bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 text-[11px] text-[#F4EFE6]"
                    >
                      {VENDOR_COST_HEADS.map(c => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                    <input
                      type="text"
                      placeholder="Line description"
                      value={li.description}
                      onChange={e =>
                        setBillLines(prev => prev.map((r, i) => (i === idx ? { ...r, description: e.target.value } : r)))
                      }
                      className="col-span-4 bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 text-[11px] text-[#F4EFE6]"
                    />
                    <input
                      type="number"
                      placeholder="Amt"
                      value={li.amount || ''}
                      onChange={e =>
                        setBillLines(prev =>
                          prev.map((r, i) => {
                            if (i !== idx) return r;
                            const amt = Number(e.target.value) || 0;
                            const rFx = r.currency === 'INR' ? 1 : Number(r.fxRate) || billFxResolved;
                            return { ...r, amount: amt, amountINR: Math.round(amt * rFx) };
                          })
                        )
                      }
                      className="col-span-2 bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 font-mono text-[11px] text-[#F4EFE6]"
                    />
                    <span className="col-span-2 text-right font-mono text-[11px] text-emerald-300">
                      {formatINR(li.currency === 'INR' ? li.amount : Math.round((li.amount || 0) * (li.fxRate || billFxResolved)))}
                    </span>
                    <button
                      type="button"
                      onClick={() => setBillLines(prev => prev.filter((_, i) => i !== idx))}
                      className="col-span-1 text-rose-400 text-xs font-bold text-center"
                      title="Remove line"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-3 bg-[#0F1D33] rounded-xl border border-[#26395A] flex flex-wrap items-center justify-between gap-2 font-mono">
            <div>
              <span className="text-[10px] text-[#A8A299] font-sans block">
                Computed Voucher Totals · Base = {currency !== 'INR' ? `${currency} ${billLines.length > 0 ? baseInr : amount} × Bill ROE ₹${billFxResolved} = ` : ''}{formatINR(baseInr)}
              </span>
              <span className="text-sm font-bold text-[#F4EFE6]">
                Total Cost: <strong className="text-rose-300">{formatINR(totalAmountINR)}</strong> • Net Payable (after TDS): <strong className="text-emerald-400">{formatINR(netPayableINR)}</strong>
              </span>
            </div>
            <button
              type="submit"
              className="px-5 py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold font-sans cursor-pointer"
            >
              Book Vendor Bill &amp; Update Margin
            </button>
          </div>
        </form>
      </Modal>

      {/* Print Vendor Bill Voucher Modal (shows stored Bill ROE & Job ROE) */}
      {printBill && (() => {
        const linked = shipments.find(s => s.id === printBill.shipmentId);
        // A saved bill keeps its own rate; the fallback is the company rate (0 when none), never a silent 84.25.
        const jobRoe = getEffectiveJobRoe(linked, companyUsdRate);
        const billBaseINR = getVendorBillBaseINR(printBill, jobRoe);
        return (
          <Modal
            isOpen={true}
            onClose={() => setPrintBill(null)}
            title={`Vendor Payable Voucher · ${printBill.billNumber}`}
            subtitle={`${printBill.vendorName} (${printBill.shipmentId})`}
            maxWidth="2xl"
          >
            <div className="space-y-3 text-xs font-mono bg-white text-zinc-900 p-5 rounded-lg">
              <div className="flex justify-between border-b border-zinc-300 pb-3">
                <div>
                  <strong className="text-sm font-sans block">{printBill.vendorName}</strong>
                  <span className="text-[11px] text-zinc-600">GSTIN: {printBill.vendorGstin || '—'} • Job: {printBill.shipmentId}</span>
                </div>
                <div className="text-right">
                  <span className="font-bold text-amber-700 block">{printBill.billNumber}</span>
                  <span className="text-[11px] text-zinc-600">Bill Date: {printBill.billDate} · Status: {printBill.status}</span>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 p-2.5 bg-zinc-100 rounded text-[11px]">
                <div><span className="text-zinc-500 block">Bill ROE (Stored):</span><strong>{printBill.currency === 'INR' ? '1.00 (INR)' : `₹${printBill.fxRate} / ${printBill.currency}`}</strong></div>
                <div><span className="text-zinc-500 block">Job ROE (Planned USD):</span><strong>₹{jobRoe.toFixed(2)} / USD</strong></div>
                <div className="text-right"><span className="text-zinc-500 block">INR (Amt × Bill ROE):</span><strong>{formatINR(billBaseINR)}</strong></div>
              </div>
              <table className="w-full text-left border border-zinc-300 text-[11px]">
                <thead className="bg-zinc-100 font-sans text-zinc-700">
                  <tr>
                    <th className="p-2">Charge Head</th>
                    <th className="p-2">Description</th>
                    <th className="p-2 text-right">Amount</th>
                    <th className="p-2 text-right">ROE</th>
                    <th className="p-2 text-right">INR (Amt × ROE)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {(printBill.lineItems && printBill.lineItems.length > 0
                    ? printBill.lineItems
                    : [{ id: printBill.id, description: printBill.costCategory, costCategory: printBill.costCategory, currency: printBill.currency, amount: printBill.amount, fxRate: printBill.fxRate, amountINR: billBaseINR }]
                  ).map(li => {
                    const r = li.currency === 'INR' ? 1 : (li.fxRate || printBill.fxRate);
                    const inr = li.currency === 'INR' ? li.amount : Math.round(li.amount * r);
                    return (
                      <tr key={li.id}>
                        <td className="p-2 font-sans font-semibold">{li.costCategory}</td>
                        <td className="p-2 font-sans">{li.description}</td>
                        <td className="p-2 text-right">{li.currency} {li.amount.toLocaleString()}</td>
                        <td className="p-2 text-right">₹{r}</td>
                        <td className="p-2 text-right font-bold">{formatINR(inr)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="flex justify-between pt-2 border-t border-zinc-300 text-xs">
                <span>GST ({printBill.gstRate}%): {formatINR(printBill.gstAmountINR)} • TDS: -{formatINR(printBill.tdsAmountINR || 0)}</span>
                <strong className="text-sm">Total Bill INR: {formatINR(printBill.totalAmountINR)}</strong>
              </div>
            </div>
          </Modal>
        );
      })()}

      {/* Fix 11 F5: dispute / cancel a vendor bill (reason kept in the audit log) */}
      {reasonFor && (
        <Modal isOpen={true} onClose={() => setReasonFor(null)} title={reasonFor.kind === 'dispute' ? 'Dispute vendor bill' : 'Cancel vendor bill'} maxWidth="md">
          <div className="space-y-3 text-xs" data-vb-reason-modal>
            <p className="text-[#A8A299]">{reasonFor.kind === 'dispute' ? 'A disputed bill is not counted as a cost until it is approved.' : 'A cancelled bill stays in the list, marked Cancelled, and no longer counts as a cost.'}</p>
            <input value={reasonText} onChange={e => setReasonText(e.target.value)} placeholder="Reason (required)" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" />
            <div className="flex justify-end">
              <button
                disabled={!reasonText.trim()}
                onClick={() => { const ok = reasonFor.kind === 'dispute' ? disputeVendorBill(reasonFor.billId, reasonText) : cancelVendorBill(reasonFor.billId, reasonText); if (ok) setReasonFor(null); }}
                className="px-4 py-2 rounded-lg bg-rose-700 hover:bg-rose-600 text-white font-bold disabled:opacity-40"
              >
                {reasonFor.kind === 'dispute' ? 'Mark disputed' : 'Cancel bill'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Release Payment Modal */}
      {payBill && (
        <Modal
          isOpen={!!payBill}
          onClose={() => setPayBill(null)}
          title={`Release Vendor Remittance (${payBill.billNumber})`}
          subtitle={payBill.vendorName}
          maxWidth="md"
        >
          <div className="space-y-4 text-xs">
            <div className="p-3 rounded-lg bg-[#16263F] border border-[#26395A] font-mono space-y-1">
              <div className="flex justify-between">
                <span className="text-[#A8A299] font-sans">Invoice Total:</span>
                <span className="text-[#F4EFE6]">{formatINR(payBill.totalAmountINR)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#A8A299] font-sans">TDS Withheld ({payBill.tdsSection}):</span>
                <span className="text-amber-400">-{formatINR(payBill.tdsAmountINR || 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#A8A299] font-sans">Paid so far:</span>
                <span className="text-[#F4EFE6]">{formatINRFull(vendorBillMoney(payBill).paid)}</span>
              </div>
              <div className="flex justify-between border-t border-[#26395A] pt-1 font-bold">
                <span className="text-[#F4EFE6] font-sans">Balance to Remit:</span>
                <span className="text-emerald-400 text-sm">{formatINRFull(vendorBillMoney(payBill).balance)}</span>
              </div>
            </div>
            {/* Fix 11 F5: payments made so far (reversible; nothing is deleted) */}
            {vendorPaymentsOf(payBill).length > 0 && (
              <div className="rounded-lg border border-[#26395A] divide-y divide-[#1C2D4A]" data-vb-payments>
                {vendorPaymentsOf(payBill).map(p => (
                  <div key={p.id} className={`p-2 flex flex-wrap items-center justify-between gap-2 ${p.reversed ? 'opacity-60 line-through' : ''}`}>
                    <span className="font-mono">{p.legacy ? 'Old payment' : displayDate(p.date)} · {formatINRFull(p.amount)} · {p.mode || '—'} · UTR {p.utr || '—'}{p.bankLabel ? ` · ${p.bankLabel}` : ''}</span>
                    {p.reversed ? <span className="text-rose-300 no-underline">Reversed: {p.reversed.reason}</span> : !p.legacy && (
                      reverseFor?.paymentId === p.id ? (
                        <span className="flex items-center gap-1">
                          <input value={reverseText} onChange={e => setReverseText(e.target.value)} placeholder="Reason" className="bg-[#0F1D33] border border-[#26395A] rounded px-1.5 py-0.5 text-[11px] text-[#F4EFE6]" />
                          <button type="button" disabled={!reverseText.trim()} onClick={() => { if (reverseVendorPayment(payBill.id, p.id, reverseText)) { setReverseFor(null); setPayBill(null); } }} className="px-2 py-0.5 rounded bg-rose-800 text-white text-[10px] font-bold disabled:opacity-40">Reverse</button>
                        </span>
                      ) : (
                        <button type="button" {...perm.btn('vendorBill.pay')} onClick={() => { setReverseFor({ billId: payBill.id, paymentId: p.id }); setReverseText(''); }} className="px-2 py-0.5 rounded border border-rose-800 text-rose-300 text-[10px] font-bold disabled:opacity-40">Reverse…</button>
                      )
                    )}
                  </div>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-[#A8A299] font-semibold">Amount paid (₹)
                <input type="number" min={0} step="0.01" data-vb-pay-amount value={payAmt || ''} onChange={e => setPayAmt(Math.max(0, Number(e.target.value) || 0))} className="mt-1 w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-[#F4EFE6]" />
              </label>
              <label className="block text-[#A8A299] font-semibold">Payment date
                <input type="date" data-vb-pay-date value={payDate} onChange={e => setPayDate(e.target.value)} className="mt-1 w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" />
              </label>
              <label className="block text-[#A8A299] font-semibold">Mode
                <select value={payMode} onChange={e => setPayMode(e.target.value)} className="mt-1 w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]">
                  {PAYMENT_MODES.map(m => <option key={m} value={m}>{m}</option>)}
                </select>
              </label>
              <label className="block text-[#A8A299] font-semibold">Paid from (bank)
                <select value={payBankId} onChange={e => setPayBankId(e.target.value)} className="mt-1 w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]">
                  <option value="">Not set</option>
                  {(firmDetails?.bankAccounts || []).map(b => <option key={b.id} value={b.id}>{bankLabelOf(b)}</option>)}
                </select>
              </label>
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Bank Payment UTR / Reference</label>
              <input
                type="text"
                value={payRef}
                onChange={e => setPayRef(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-[#F4EFE6]"
              />
            </div>
            {(() => {
              const problems = vendorPaymentProblems({ bill: payBill, amount: payAmt, date: payDate, mode: payMode, utr: payRef, todayIso: getSystemDateISO() });
              return (
                <>
                  {problems.length > 0 && (
                    <ul className="text-rose-300 bg-rose-950/40 border border-rose-700/40 rounded-lg p-2 space-y-0.5 list-disc pl-5" data-vb-pay-problems>
                      {problems.map(pr => <li key={pr}>{pr}</li>)}
                    </ul>
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      {...perm.btn('vendorBill.pay')}
                      disabled={!perm.can('vendorBill.pay') || problems.length > 0}
                      onClick={() => {
                        if (recordVendorPayment(payBill.id, payAmt, payRef.trim(), { dateIso: payDate, mode: payMode, bankAccountId: payBankId || undefined })) setPayBill(null);
                      }}
                      className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Confirm Remittance
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </Modal>
      )}

      {/* Fix 10 D3: Export for Tally */}
      {tallyOpen && (
        <Modal isOpen={true} onClose={() => setTallyOpen(false)} title="Export for Tally" subtitle="TallyPrime import XML — purchase, payments, sales, receipts" maxWidth="md">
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
