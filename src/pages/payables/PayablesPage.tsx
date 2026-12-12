import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { VendorBill } from '../../types';
import { Modal } from '../../components/common/Modal';
import { formatINR } from '../../utils/formatters';
import { formatDateStandard, getSystemDate, addDaysFormatted } from '../../utils/systemClock';
import { computeJobPnl } from '../../lib/jobPnl';
import {
  Wallet,
  Plus,
  Search,
  CheckCircle2,
  TrendingUp,
  Trash2,
  CreditCard,
  AlertCircle,
  ArrowUpRight
} from 'lucide-react';

export const PayablesPage: React.FC = () => {
  const {
    vendorBills,
    addVendorBill,
    updateVendorBill,
    recordVendorPayment,
    deleteVendorBill,
    shipments,
    invoices,
    parties,
    setActiveView,
    setViewParam,
    showToast
  } = useApp();

  const [activeTab, setActiveTab] = useState<'bills' | 'margins'>('bills');
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [showAddModal, setShowAddModal] = useState(false);

  // Payment modal
  const [payBill, setPayBill] = useState<VendorBill | null>(null);
  const [payRef, setPayRef] = useState('HDFC-NEFT-' + Math.floor(100000 + Math.random() * 899999));

  // New Vendor Bill state (G6, A1: clean form + CRM vendor selection + Pending Approval default)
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
  const [gstRate, setGstRate] = useState<number>(18);
  const [tdsSection, setTdsSection] = useState<VendorBill['tdsSection']>('194C');

  const handleSelectVendor = (partyId: string) => {
    setSelectedVendorId(partyId);
    const vendor = parties.find(p => p.id === partyId);
    if (!vendor) return;
    setVendorName(vendor.name);
    setVendorGstin(vendor.gstin || '');
  };

  const baseInr = Math.round((Number(amount) || 0) * (currency === 'INR' ? 1 : Number(fxRate) || 84.5));
  const gstAmountINR = Math.round(baseInr * ((Number(gstRate) || 0) / 100));
  const totalAmountINR = baseInr + gstAmountINR;
  const tdsPct = tdsSection === '194C' ? 0.02 : tdsSection === '194J' || tdsSection === '194I' ? 0.1 : 0;
  const tdsAmountINR = Math.round(baseInr * tdsPct);
  const netPayableINR = totalAmountINR - tdsAmountINR;

  const handleCurrencyChange = (curr: VendorBill['currency']) => {
    setCurrency(curr);
    if (curr === 'INR') {
      setFxRate(1);
      setGstRate(costCategory === 'Ocean Freight' ? 5 : 18);
    } else if (curr === 'USD') {
      setFxRate(84.5);
      setGstRate(0);
    } else if (curr === 'EUR') {
      setFxRate(91.2);
      setGstRate(0);
    } else if (curr === 'AED') {
      setFxRate(23.0);
      setGstRate(0);
    }
  };

  const handleCreateBill = (e: React.FormEvent) => {
    e.preventDefault();
    if (!billNumber.trim() || !vendorName.trim() || !shipmentId) {
      showToast('error', 'Validation Error', 'Vendor Invoice No, vendor from Party Master, and shipment job are required.');
      return;
    }
    if ((Number(amount) || 0) <= 0) {
      showToast('error', 'Invalid Amount', 'Vendor payable base amount must be greater than zero.');
      return;
    }

    const linkedShp = shipments.find(s => s.id === shipmentId);
    const sysDate = getSystemDate();

    const newBill: VendorBill = {
      id: `VB-${Date.now().toString().slice(-6)}`,
      billNumber: billNumber.trim().toUpperCase(),
      vendorName: vendorName.trim(),
      vendorGstin: vendorGstin.trim() || undefined,
      costCategory,
      shipmentId,
      hblNumber: linkedShp?.hblNo,
      containerNumber: containerNumber.trim() || undefined,
      billDate: formatDateStandard(sysDate),
      dueDate: addDaysFormatted(sysDate, 15),
      currency,
      amount: Number(amount) || 0,
      fxRate: currency === 'INR' ? 1 : Number(fxRate) || 84.5,
      gstRate: Number(gstRate) || 0,
      gstAmountINR,
      totalAmountINR,
      tdsSection,
      tdsAmountINR,
      netPayableINR,
      status: 'Pending Approval',
      paidAmountINR: 0
    };

    addVendorBill(newBill);
    setShowAddModal(false);
    setBillNumber('');
    setSelectedVendorId('');
    setVendorName('');
    setVendorGstin('');
    setAmount(0);
  };

  const totalPayablesBooked = vendorBills.reduce((s, b) => s + b.totalAmountINR, 0);
  const totalUnpaidINR = vendorBills
    .filter(b => b.status !== 'Paid')
    .reduce((s, b) => s + Math.max(0, b.netPayableINR - (b.paidAmountINR || 0)), 0);
  const totalPaidINR = vendorBills.reduce((s, b) => s + (b.paidAmountINR || 0), 0);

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

  // Live Shipment Margin Summary via single canonical computeJobPnl engine (S4, S5, Q3, R1)
  const jobMarginRows = shipments.map(shp => {
    const billsForJob = vendorBills.filter(b => b.shipmentId === shp.id && b.status !== 'Disputed' && b.status !== 'Draft');
    const pnl = computeJobPnl(shp, invoices, vendorBills);
    return {
      shipment: shp,
      billsCount: billsForJob.length,
      bookedCost: pnl.actualBilledCostINR,
      effectiveCost: pnl.effectiveCostINR,
      rev: pnl.totalRevenueINR,
      margin: pnl.marginINR,
      marginPct: pnl.marginPercent,
      costSource: pnl.costSourceSummary,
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

        <button
          onClick={() => setShowAddModal(true)}
          className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md shadow-[#E88B2A]/20"
        >
          <Plus className="w-4 h-4 stroke-[3]" />
          Book Vendor Bill
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase block">Total Cost Booked</span>
            <span className="text-lg font-bold font-mono text-[#F4EFE6]">{formatINR(totalPayablesBooked)}</span>
          </div>
          <Wallet className="w-5 h-5 text-[#E88B2A]" />
        </div>
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase block">Unpaid AP Exposure</span>
            <span className="text-lg font-bold font-mono text-rose-400">{formatINR(totalUnpaidINR)}</span>
          </div>
          <AlertCircle className="w-5 h-5 text-rose-400" />
        </div>
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase block">Settled / Remitted</span>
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
              {['Ocean Freight', 'THC', 'CFS', 'Transport', 'CHA', 'Detention', 'Agent FX', 'Co-Load', 'Documentation', 'Misc'].map(cat => (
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
                  {filteredBills.map(b => (
                    <tr key={b.id} className="hover:bg-[#16263F]/50 transition-colors">
                      <td className="p-3">
                        <span className="font-bold text-[#E88B2A] block">{b.billNumber}</span>
                        <span className="text-[10px] text-[#A8A299] font-sans">Due: {b.dueDate}</span>
                      </td>
                      <td className="p-3 font-sans">
                        <span className="font-bold text-[#F4EFE6] block">{b.vendorName}</span>
                        <span className="px-1.5 py-0.2 rounded bg-[#16263F] border border-[#26395A] text-[10px] text-sky-400 font-semibold">
                          {b.costCategory}
                        </span>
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
                        {b.currency !== 'INR' && <span className="block text-[10px] text-[#A8A299]">@{b.fxRate}</span>}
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
                          {b.status !== 'Paid' && (
                            <button
                              onClick={() => setPayBill(b)}
                              className="flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold text-[11px]"
                            >
                              <CreditCard className="w-3 h-3" /> Pay
                            </button>
                          )}
                          <button
                            onClick={() => deleteVendorBill(b.id)}
                            className="p-1.5 rounded bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-800"
                            title="Delete Bill"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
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
                {jobMarginRows.map(row => (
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
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${row.billsCount > 0 ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' : 'bg-[#16263F] text-[#A8A299]'}`}>
                        {row.billsCount > 0 ? `${row.billsCount} Bills Linked` : 'Est. Cost'}
                      </span>
                    </td>
                    <td className="p-3 text-right text-[#F4EFE6]">{formatINR(row.rev)}</td>
                    <td className="p-3 text-right text-rose-300">{formatINR(row.effectiveCost)}</td>
                    <td className={`p-3 text-right font-bold ${row.margin >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {formatINR(row.margin)} ({row.marginPct}%)
                    </td>
                  </tr>
                ))}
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
        subtitle="Automatically allocates vendor cost against job P&L and recalculates shipment gross margin"
        maxWidth="4xl"
      >
        <form onSubmit={handleCreateBill} className="space-y-4 text-xs">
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
                {['Ocean Freight', 'THC', 'CFS', 'Transport', 'CHA', 'Detention', 'Agent FX', 'Co-Load', 'Documentation', 'Misc'].map(c => (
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
                className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 font-mono font-bold text-[#F4EFE6]"
              />
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">FX Rate</label>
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
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">TDS Deduction</label>
              <select
                value={tdsSection}
                onChange={e => setTdsSection(e.target.value as any)}
                className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6]"
              >
                <option value="None">No TDS</option>
                <option value="194C">194C (2%)</option>
                <option value="194J">194J (10%)</option>
                <option value="194I">194I (10%)</option>
              </select>
            </div>
          </div>

          <div className="p-3 bg-[#0F1D33] rounded-xl border border-[#26395A] flex flex-wrap items-center justify-between gap-2 font-mono">
            <div>
              <span className="text-[10px] text-[#A8A299] font-sans block">Computed Voucher Totals</span>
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
              <div className="flex justify-between border-t border-[#26395A] pt-1 font-bold">
                <span className="text-[#F4EFE6] font-sans">Net Amount to Remit:</span>
                <span className="text-emerald-400 text-sm">{formatINR(payBill.netPayableINR - (payBill.paidAmountINR || 0))}</span>
              </div>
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
            <div className="flex justify-end gap-2">
              <button
                onClick={() => {
                  recordVendorPayment(payBill.id, payBill.netPayableINR - (payBill.paidAmountINR || 0), payRef);
                  setPayBill(null);
                }}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold"
              >
                Confirm Remittance
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
