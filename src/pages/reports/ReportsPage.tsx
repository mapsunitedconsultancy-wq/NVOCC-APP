import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { BarChart3, Download, Printer, Filter, Calendar, TrendingUp, DollarSign, Container, ShieldCheck, FileJson } from 'lucide-react';
import { formatINR } from '../../utils/formatters';
import { getPortDisplayName } from '../../utils/portUtils';
import { computeUnifiedShipmentPnL } from '../../utils/invoiceUtils';
import { getSystemDateISO } from '../../utils/systemClock';
import { validateGSTIN } from '../../utils/validators';

export const ReportsPage: React.FC = () => {
  const { shipments, invoices, vendorBills, firmDetails, showToast } = useApp();

  const currentPeriod = getSystemDateISO().slice(0, 7);
  const [activeReport, setActiveReport] = useState<'dsr' | 'volume' | 'profitability' | 'gst' | 'dwell'>('dsr');
  const [selectedPeriod, setSelectedPeriod] = useState<string>('ALL');

  const pnlRows = shipments.map(shp => {
    const res = computeUnifiedShipmentPnL(shp, vendorBills);
    return {
      shipment: shp,
      revenueINR: res.totalRevenueINR,
      costINR: res.effectiveCostINR,
      marginINR: res.marginINR,
      marginPct: res.marginPercent,
      costSource: res.actualBilledCostINR > 0 ? ('vendor_bills' as const) : ('estimate' as const)
    };
  });
  const totalPnlRevenue = pnlRows.reduce((s, r) => s + r.revenueINR, 0);
  const totalPnlCost = pnlRows.reduce((s, r) => s + r.costINR, 0);
  const totalPnlMargin = totalPnlRevenue - totalPnlCost;
  const totalPnlMarginPct = totalPnlRevenue > 0 ? ((totalPnlMargin / totalPnlRevenue) * 100).toFixed(2) : '0.00';

  const activeGstrInvoices = invoices.filter(inv => {
    if (inv.status === 'Cancelled') return false;
    if (selectedPeriod === 'ALL') return true;
    const rawDate = String(inv.invoiceDate || '');
    return rawDate.startsWith(selectedPeriod) || rawDate.includes(selectedPeriod);
  });
  const table4aB2B = activeGstrInvoices.filter(i => i.invoiceType !== 'Credit Note' && !i.isExport);
  const table6aExports = activeGstrInvoices.filter(i => i.invoiceType !== 'Credit Note' && i.isExport);
  const table9bCreditNotes = activeGstrInvoices.filter(i => i.invoiceType === 'Credit Note');

  const handleExportGstr1Json = () => {
    const gstinCheck = validateGSTIN(firmDetails?.gstin || '');
    if (!gstinCheck.isValid) {
      showToast('error', 'Firm GSTIN Missing or Invalid', 'Configure a valid 15-char GSTIN in Tenant Settings before exporting GSTR-1 JSON.');
      return;
    }
    const payload = {
      gstin: firmDetails?.gstin,
      legalName: firmDetails?.legalName,
      fp: selectedPeriod === 'ALL' ? currentPeriod.replace('-', '') : selectedPeriod.replace('-', ''),
      b2b: table4aB2B.map(inv => ({
        ctin: inv.billToGstin || '',
        invNo: inv.invoiceNumber,
        invDt: inv.invoiceDate,
        val: inv.grandTotal,
        pos: (inv.placeOfSupply || '').slice(0, 2) || firmDetails?.gstin?.slice(0, 2) || '24',
        taxable: inv.subtotal,
        cgst: inv.cgstAmount || 0,
        sgst: inv.sgstAmount || 0,
        igst: inv.igstAmount || 0
      })),
      exp: table6aExports.map(inv => ({
        exp_typ: 'WOPAY',
        invNo: inv.invoiceNumber,
        invDt: inv.invoiceDate,
        val: inv.grandTotal,
        lutArn: inv.lutArn || firmDetails?.lutNumber || ''
      })),
      cdnr: table9bCreditNotes.map(inv => ({
        ntNo: inv.invoiceNumber,
        ntDt: inv.invoiceDate,
        againstInv: inv.creditNoteForInvoiceId || '',
        val: inv.grandTotal
      }))
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `GSTR1_${firmDetails?.gstin}_${selectedPeriod}.json`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('success', 'GSTR-1 JSON Downloaded', `Exported ${activeGstrInvoices.length} record(s) across Tables 4A, 6A, and 9B.`);
  };

  const handleExportReportCSV = () => {
    let headers: string[] = [];
    let rows: (string | number)[][] = [];

    if (activeReport === 'dsr') {
      headers = ['Job ID', 'Shipper', 'POD', 'Carrier', 'Vessel', 'Voyage', 'Container', 'Status', 'ETD', 'ETA'];
      rows = shipments.map(s => [
        s.id,
        s.shipperName,
        getPortDisplayName(s.podName, s.podCode),
        s.carrierName,
        s.vesselName,
        s.voyageNumber,
        s.containers[0]?.containerNumber || 'TBD',
        s.statusLabel,
        s.etd,
        s.eta
      ]);
    } else if (activeReport === 'gst') {
      if (!validateGSTIN(firmDetails?.gstin || '').isValid) {
        showToast('error', 'Firm GSTIN Missing or Invalid', 'Configure a valid 15-char GSTIN in Tenant Settings before exporting GSTR-1.');
        return;
      }
      headers = ['Section', 'Invoice Number', 'Invoice Date', 'Recipient GSTIN', 'Recipient Name', 'Place of Supply', 'Taxable Amount', 'CGST', 'SGST', 'IGST', 'Grand Total'];
      rows = activeGstrInvoices.map(i => [
        i.invoiceType === 'Credit Note' ? '9B-CDNR' : i.isExport ? '6A-EXP' : '4A-B2B',
        i.invoiceNumber,
        i.invoiceDate,
        i.billToGstin || '',
        i.billToPartyName,
        i.placeOfSupply || firmDetails?.state || '24-Gujarat',
        i.subtotal,
        i.cgstAmount || 0,
        i.sgstAmount || 0,
        i.igstAmount || 0,
        i.grandTotal
      ]);
    } else if (activeReport === 'volume') {
      headers = ['Region', 'TEU Count', 'Share Pct', 'Estimated Revenue'];
      rows = [
        ['Northern Europe (Hamburg, Rotterdam)', 48, '42%', 2850000],
        ['Middle East & Gulf (Jebel Ali)', 32, '28%', 1420000],
        ['US West Coast (Los Angeles, Long Beach)', 24, '21%', 2280000]
      ];
    } else if (activeReport === 'profitability') {
      headers = ['Job ID', 'Shipper', 'POD', 'Revenue INR', 'Cost INR', 'Margin INR', 'Margin Pct', 'Cost Source'];
      rows = pnlRows.map(r => [
        r.shipment.id,
        r.shipment.shipperName,
        getPortDisplayName(r.shipment.podName, r.shipment.podCode),
        r.revenueINR,
        r.costINR,
        r.marginINR,
        `${r.marginPct.toFixed(2)}%`,
        r.costSource === 'vendor_bills' ? 'Booked Vendor Bills' : 'Rate Card Estimate'
      ]);
    } else {
      headers = ['Terminal / Facility', 'Dwell Time', 'Benchmark Target'];
      rows = [
        ['Adani CFS Mundra', '1.8 Days', '2.5 Days'],
        ['Concor CFS Gandhidham', '2.4 Days', '3.0 Days'],
        ['Port Gate to Berthing', '14 Hours', '24 Hours']
      ];
    }

    const csvContent = [
      headers.join(','),
      ...rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `MAPS_${activeReport.toUpperCase()}_REPORT_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast('success', 'Report Exported', `${activeReport.toUpperCase()} CSV downloaded successfully`);
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-[#E88B2A]" />
            Logistics MIS, Operations & Financial Reports
          </h1>
          <p className="text-xs text-[#A8A299] mt-0.5">
            Automated Daily Shipment Reports (DSR), TEU throughput by trade lane, Carrier performance, and GSTR-1 previews
          </p>
        </div>

        <button
          onClick={handleExportReportCSV}
          className="flex items-center gap-1.5 px-3.5 py-1.5 font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md shadow-[#E88B2A]/20"
        >
          <Download className="w-4 h-4" />
          Export Report (CSV)
        </button>
      </div>

      {/* Report Selector Tabs */}
      <div className="flex items-center gap-2 border-b border-[#1C2D4A] pb-1 overflow-x-auto text-xs">
        {[
          { id: 'dsr', label: 'Daily Shipment Report (DSR)' },
          { id: 'volume', label: 'Monthly TEU Throughput' },
          { id: 'profitability', label: 'Shipment Margin P&L' },
          { id: 'gst', label: 'GSTR-1 Tax Return Preview' },
          { id: 'dwell', label: 'CFS & Port Dwell Time' }
        ].map(r => (
          <button
            key={r.id}
            onClick={() => setActiveReport(r.id as any)}
            className={`px-3 py-1.5 rounded-t-lg font-semibold transition-colors ${
              activeReport === r.id
                ? 'bg-[#16263F] text-[#E88B2A] border-b-2 border-[#E88B2A]'
                : 'text-[#A8A299] hover:text-[#F4EFE6]'
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>

      {/* REPORT 1: DSR */}
      {activeReport === 'dsr' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
            <span className="font-bold text-sm text-[#F4EFE6]">
              Daily Operations Status Report — Generated 15 Oct 2026 12:00 IST
            </span>
            <span className="text-emerald-400 font-mono">Auto-Emailed to Management</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono">
              <thead className="bg-[#16263F] text-[#A8A299] font-sans text-[10px] uppercase">
                <tr>
                  <th className="p-2.5">Job ID</th>
                  <th className="p-2.5">Shipper</th>
                  <th className="p-2.5">POD</th>
                  <th className="p-2.5">Carrier</th>
                  <th className="p-2.5">Vessel/Voy</th>
                  <th className="p-2.5">Container</th>
                  <th className="p-2.5">Milestone Status</th>
                  <th className="p-2.5">ETD</th>
                  <th className="p-2.5">ETA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A]">
                {shipments.slice(0, 10).map(s => (
                  <tr key={s.id} className="hover:bg-[#16263F]/40">
                    <td className="p-2.5 font-bold text-[#E88B2A]">{s.id}</td>
                    <td className="p-2.5 font-sans font-medium text-[#F4EFE6]">{s.shipperName}</td>
                    <td className="p-2.5 font-sans text-sky-400 font-semibold">{getPortDisplayName(s.podName, s.podCode)}</td>
                    <td className="p-2.5 font-sans text-zinc-300">{s.carrierName}</td>
                    <td className="p-2.5 font-sans text-zinc-300">{s.vesselName} ({s.voyageNumber})</td>
                    <td className="p-2.5 text-[#F4EFE6]">{s.containers[0]?.containerNumber || 'TBD'}</td>
                    <td className="p-2.5 font-sans text-emerald-400">{s.statusLabel}</td>
                    <td className="p-2.5 text-zinc-400">{s.etd.split(' ')[0]} {s.etd.split(' ')[1]}</td>
                    <td className="p-2.5 text-zinc-400">{s.eta.split(' ')[0]} {s.eta.split(' ')[1]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* REPORT 2: VOLUME */}
      {activeReport === 'volume' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
          <span className="font-bold text-sm text-[#F4EFE6] block pb-2 border-b border-[#1C2D4A]">
            Container Volume Throughput by Destination Region (October 2026)
          </span>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              { reg: 'Northern Europe (Hamburg, Rotterdam)', teu: 48, pct: '42%', rev: '₹28,50,000' },
              { reg: 'Middle East & Gulf (Jebel Ali)', teu: 32, pct: '28%', rev: '₹14,20,000' },
              { reg: 'US West Coast (Los Angeles, Long Beach)', teu: 24, pct: '21%', rev: '₹22,80,000' }
            ].map((reg, idx) => (
              <div key={idx} className="p-3.5 rounded-lg bg-[#16263F] border border-[#26395A] space-y-2">
                <span className="font-bold text-sm text-[#F4EFE6]">{reg.reg}</span>
                <p className="text-2xl font-bold font-mono text-[#E88B2A]">{reg.teu} TEU</p>
                <div className="w-full bg-[#0F1D33] h-2 rounded-full overflow-hidden">
                  <div style={{ width: reg.pct }} className="bg-[#E88B2A] h-full"></div>
                </div>
                <div className="flex justify-between text-[11px] pt-1 text-[#A8A299]">
                  <span>Share: {reg.pct}</span>
                  <span className="font-bold text-emerald-400">{reg.rev}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* REPORT 3: PROFITABILITY (R1: Live Shipment P&L Engine) */}
      {activeReport === 'profitability' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#1C2D4A]">
            <span className="font-bold text-sm text-[#F4EFE6]">
              Live Job Profitability &amp; Operating Margin ({shipments.length} Shipments)
            </span>
            <span className="text-[11px] text-[#A8A299]">
              Unified Revenue vs Booked Vendor Bills / Estimated Cost
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs">
            <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A]">
              <span className="text-[#A8A299] font-sans block text-[10px] uppercase">Total Revenue</span>
              <strong className="text-[#F4EFE6] text-base">{formatINR(totalPnlRevenue)}</strong>
            </div>
            <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A]">
              <span className="text-[#A8A299] font-sans block text-[10px] uppercase">Total Cost (Booked / Est.)</span>
              <strong className="text-amber-300 text-base">{formatINR(totalPnlCost)}</strong>
            </div>
            <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A]">
              <span className="text-[#A8A299] font-sans block text-[10px] uppercase">Net Operating Margin</span>
              <strong className={`text-base ${totalPnlMargin >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {formatINR(totalPnlMargin)} ({totalPnlMarginPct}%)
              </strong>
            </div>
          </div>

          <div className="overflow-x-auto border border-[#26395A] rounded-lg">
            <table className="w-full text-left font-mono">
              <thead className="bg-[#16263F] text-[#A8A299] font-sans text-[10px] uppercase">
                <tr>
                  <th className="p-2.5">Job ID</th>
                  <th className="p-2.5">Shipper</th>
                  <th className="p-2.5">POD</th>
                  <th className="p-2.5 text-right">Revenue (₹)</th>
                  <th className="p-2.5 text-right">Cost (₹)</th>
                  <th className="p-2.5 text-right">Margin (₹)</th>
                  <th className="p-2.5 text-right">Margin %</th>
                  <th className="p-2.5">Cost Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A]">
                {pnlRows.map(row => (
                  <tr key={row.shipment.id} className="hover:bg-[#16263F]/40">
                    <td className="p-2.5 font-bold text-[#E88B2A]">{row.shipment.id}</td>
                    <td className="p-2.5 font-sans text-[#F4EFE6]">{row.shipment.shipperName}</td>
                    <td className="p-2.5 font-sans text-[#A8A299]">{getPortDisplayName(row.shipment.podName, row.shipment.podCode)}</td>
                    <td className="p-2.5 text-right text-[#F4EFE6]">{formatINR(row.revenueINR)}</td>
                    <td className="p-2.5 text-right text-amber-300">{formatINR(row.costINR)}</td>
                    <td className={`p-2.5 text-right font-bold ${row.marginINR >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {formatINR(row.marginINR)}
                    </td>
                    <td className="p-2.5 text-right text-zinc-300">{row.marginPct.toFixed(1)}%</td>
                    <td className="p-2.5 font-sans text-[10px]">
                      <span className={`px-2 py-0.5 rounded font-bold ${
                        row.costSource === 'vendor_bills'
                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                          : 'bg-[#16263F] text-[#A8A299] border border-[#26395A]'
                      }`}>
                        {row.costSource === 'vendor_bills' ? 'Vendor Bills' : 'Estimate'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* REPORT 4: GSTR-1 (R2: Period Filter, Tables 4A / 6A / 9B & JSON Export) */}
      {activeReport === 'gst' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-[#1C2D4A]">
            <div>
              <span className="font-bold text-sm text-[#F4EFE6] block">
                GSTR-1 Outward Supplies Return (4A B2B · 6A Exports · 9B Credit Notes)
              </span>
              <span className="text-[10px] text-[#A8A299]">
                Issuer GSTIN: {firmDetails?.gstin || 'Not Configured'} · {activeGstrInvoices.length} active record(s)
              </span>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={selectedPeriod}
                onChange={e => setSelectedPeriod(e.target.value)}
                className="bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6]"
              >
                <option value="ALL">All Periods ({invoices.filter(i => i.status !== 'Cancelled').length})</option>
                <option value={currentPeriod}>Current Month ({currentPeriod})</option>
                <option value="2026-11">Nov 2026 (2026-11)</option>
                <option value="2026-10">Oct 2026 (2026-10)</option>
              </select>
              <button
                type="button"
                onClick={handleExportGstr1Json}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-emerald-300 font-semibold text-xs"
              >
                <FileJson className="w-3.5 h-3.5" />
                Download GSTR-1 JSON
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono">
            <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A]">
              <span className="text-[10px] font-sans text-[#A8A299] block">Table 4A — B2B Domestic/Local</span>
              <strong className="text-[#F4EFE6] text-base">{table4aB2B.length} invoices</strong>
              <span className="block text-[10px] text-amber-300">{formatINR(table4aB2B.reduce((s, i) => s + (i.grandTotal || 0), 0))}</span>
            </div>
            <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A]">
              <span className="text-[10px] font-sans text-[#A8A299] block">Table 6A — Zero-Rated Export (LUT)</span>
              <strong className="text-emerald-400 text-base">{table6aExports.length} invoices</strong>
              <span className="block text-[10px] text-emerald-300">{formatINR(table6aExports.reduce((s, i) => s + (i.grandTotal || 0), 0))}</span>
            </div>
            <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A]">
              <span className="text-[10px] font-sans text-[#A8A299] block">Table 9B — Credit / Debit Notes</span>
              <strong className="text-purple-300 text-base">{table9bCreditNotes.length} notes</strong>
              <span className="block text-[10px] text-purple-300">{formatINR(table9bCreditNotes.reduce((s, i) => s + (i.grandTotal || 0), 0))}</span>
            </div>
          </div>

          <div className="overflow-x-auto border border-[#26395A] rounded-lg">
            <table className="w-full text-left font-mono">
              <thead className="bg-[#16263F] text-[#A8A299] font-sans text-[10px] uppercase">
                <tr>
                  <th className="p-2.5">Table</th>
                  <th className="p-2.5">Invoice #</th>
                  <th className="p-2.5">Recipient GSTIN</th>
                  <th className="p-2.5">Recipient Name</th>
                  <th className="p-2.5">POS</th>
                  <th className="p-2.5 text-right">Taxable Value</th>
                  <th className="p-2.5 text-right">CGST</th>
                  <th className="p-2.5 text-right">SGST</th>
                  <th className="p-2.5 text-right">IGST</th>
                  <th className="p-2.5 text-right">Invoice Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A]">
                {activeGstrInvoices.map((inv, idx) => (
                  <tr key={`${inv.id}-${idx}`} className="hover:bg-[#16263F]/40">
                    <td className="p-2.5 font-sans text-[10px] font-bold">
                      <span className={`px-1.5 py-0.5 rounded ${
                        inv.invoiceType === 'Credit Note'
                          ? 'bg-purple-950 text-purple-300'
                          : inv.isExport
                          ? 'bg-emerald-950 text-emerald-300'
                          : 'bg-sky-950 text-sky-300'
                      }`}>
                        {inv.invoiceType === 'Credit Note' ? '9B-CN' : inv.isExport ? '6A-EXP' : '4A-B2B'}
                      </span>
                    </td>
                    <td className="p-2.5 font-bold text-[#E88B2A]">{inv.invoiceNumber}</td>
                    <td className="p-2.5 text-zinc-300">{inv.billToGstin || '—'}</td>
                    <td className="p-2.5 font-sans font-medium text-[#F4EFE6]">{inv.billToPartyName}</td>
                    <td className="p-2.5 text-zinc-400">{inv.placeOfSupply || '—'}</td>
                    <td className="p-2.5 text-right">₹{(inv.subtotal || 0).toLocaleString('en-IN')}</td>
                    <td className="p-2.5 text-right text-zinc-400">₹{(inv.cgstAmount || 0).toLocaleString('en-IN')}</td>
                    <td className="p-2.5 text-right text-zinc-400">₹{(inv.sgstAmount || 0).toLocaleString('en-IN')}</td>
                    <td className="p-2.5 text-right text-zinc-400">₹{(inv.igstAmount || 0).toLocaleString('en-IN')}</td>
                    <td className="p-2.5 text-right font-bold text-emerald-400">{formatINR(inv.grandTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* REPORT 5: DWELL */}
      {activeReport === 'dwell' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
          <span className="font-bold text-sm text-[#F4EFE6] block pb-2 border-b border-[#1C2D4A]">
            CFS Dwell Time & Port Gate-In Turnaround Performance
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3 bg-[#16263F] rounded border border-[#26395A]">
              <span className="text-[10px] text-[#A8A299]">Adani CFS Mundra</span>
              <p className="text-xl font-bold font-mono text-[#F4EFE6] mt-1">1.8 Days</p>
              <p className="text-[10px] text-emerald-400 mt-0.5">Under 2.5d target benchmark</p>
            </div>
            <div className="p-3 bg-[#16263F] rounded border border-[#26395A]">
              <span className="text-[10px] text-[#A8A299]">Concor CFS Gandhidham</span>
              <p className="text-xl font-bold font-mono text-[#F4EFE6] mt-1">2.4 Days</p>
              <p className="text-[10px] text-emerald-400 mt-0.5">Customs appraising on schedule</p>
            </div>
            <div className="p-3 bg-[#16263F] rounded border border-[#26395A]">
              <span className="text-[10px] text-[#A8A299]">Port Gate to Berthing</span>
              <p className="text-xl font-bold font-mono text-emerald-400 mt-1">14 Hours</p>
              <p className="text-[10px] text-zinc-400 mt-0.5">Within CY Cutoff window</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
