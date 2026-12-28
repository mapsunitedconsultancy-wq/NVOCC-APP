import { canViewFinancialMetrics } from '../../utils/rbac';
import { jobTeu } from '../../utils/equipmentMaster';
import React, { Suspense, lazy, useState, useMemo } from 'react';
import { carrierMasterName } from '../../lib/carrierOptions';
import { cfsDwellStats } from '../../lib/containerFleet';
import { computeKpiRows, kpiCsvRows, KPI_CSV_HEADERS, KpiGroupBy, KpiRow } from '../../lib/kpiReport';
import { isGstReportable, makeRateFor, revenueForPeriod, monthRangeIso } from '../../lib/moneyFacts';
import { kpiQuoteRows } from '../../lib/quoteBooking';
import { useApp } from '../../context/AppContext';
import { BarChart3, Download, Printer, Filter, Calendar, TrendingUp, DollarSign, Container, ShieldCheck, FileJson, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { formatINR, formatINRFull } from '../../utils/formatters';
import { getPortDisplayName } from '../../utils/portUtils';
import { computeJobPnl, getActiveTelemetry } from '../../lib/jobPnl';
import {
  classifyGstr1Invoice,
  validateGstr1Invoices,
  resolveInvoiceBillTo,
  computeGstr1HsnSummary,
  computeGstr1DocSummary,
  firmStateCodeOf,
} from '../../lib/gstCompliance';
import { invoiceRateRows, posPortalText, exportInfoFor, exportSectionViolations, invoiceReverseCharge } from '../../lib/gstr1Rows';
import { normalizeCreditNotes } from '../../lib/creditNotes';
import { formatSystemTimestamp, getSystemDateISO, parseStandardDate, formatDateStandard } from '../../utils/systemClock';
import { getNow } from '../../lib/time';
import { useJobTracking } from '../../lib/useJobTracking';
import { jobCarrierName, jobCarrierScac } from '../../lib/trackingMilestones';
import { buildCsv } from '../../lib/csvCell';
import { validateGSTIN } from '../../utils/validators';

/** Fix 13 F: the customers' daily status report loads only when its tab is opened. */
const CustomerDsrPanel = lazy(() => import('./CustomerDsrPanel'));
const ProfitReportPanel = lazy(() => import('./ProfitReportPanel'));
/** Fix 14 N2 / X8: these need the right to see money (a custom role can have Reports without it). */
const MONEY_REPORTS = ['profitability', 'profit', 'gst', 'kpi'];

/** GSTR-1 amounts always show 2 decimals with Indian grouping. */
const inr2 = (n: number | undefined | null): string =>
  `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** GSTN portal date format (the only place a numeric date is kept): DD-MM-YYYY. */
const govDate = (iso?: string): string => {
  const d = parseStandardDate(String(iso || ''));
  if (isNaN(d.getTime())) return String(iso || '');
  const f = formatDateStandard(d).split('-');
  const monthIndex = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].indexOf(f[1]);
  return `${f[0]}-${String(monthIndex + 1).padStart(2, '0')}-${f[2]}`;
};
const num2 = (n: number | undefined | null): string =>
  (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const ReportsPage: React.FC = () => {
  const { shipments, invoices, vendorBills, firmDetails, showToast, managedContainers, parties, mbls, hbls, sailings, chaJobs, salesQuotations, exchangeRates, agentTransactions, currentUser } = useApp();
  const seesMoney = canViewFinancialMetrics(currentUser?.role);
  const { trackingOf, carrierOf } = useJobTracking();
  const dwellRows = cfsDwellStats(managedContainers || []);

  const currentPeriod = getSystemDateISO().slice(0, 7);
  const [activeReport, setActiveReport] = useState<'dsr' | 'volume' | 'profitability' | 'profit' | 'gst' | 'dwell' | 'kpi' | 'customer_dsr'>('dsr');
  // D18: KPI tab controls
  const [kpiGroupBy, setKpiGroupBy] = useState<KpiGroupBy>('month');
  const [kpiFrom, setKpiFrom] = useState<string>('');
  const [kpiTo, setKpiTo] = useState<string>('');
  // Fix 11 C8 / F1: one company rate function for every conversion here (no built-in rate)
  const rateFor = useMemo(() => makeRateFor(invoices as any[], exchangeRates as any[]), [invoices, exchangeRates]);
  // Fix 11 D1: the win rate reads the quote pipeline (salesQuotations), where quotes are really kept
  const kpiQuotes = useMemo(() => kpiQuoteRows(salesQuotations as any[], shipments as any[]), [salesQuotations, shipments]);
  const kpiRows = useMemo(
    () => computeKpiRows(shipments, invoices, kpiQuotes as any, vendorBills, { groupBy: kpiGroupBy, from: kpiFrom || undefined, to: kpiTo || undefined, rateFor, agentTx: agentTransactions as any[] }),
    [shipments, invoices, kpiQuotes, vendorBills, kpiGroupBy, kpiFrom, kpiTo, rateFor, agentTransactions],
  );
  const [selectedPeriod, setSelectedPeriod] = useState<string>('ALL');

  const {
    activeShipments,
    activeShipmentsCount,
    activeContainersCount,
  } = getActiveTelemetry(shipments);

  // DSR built strictly from canonical active shipments (v_active_shipments mirror)
  const dsrShipments = activeShipments;

  // Live regional throughput derived dynamically from shipments & P&L
  const volumeByRegion = (() => {
    const buckets: Record<string, { reg: string; teu: number; rev: number }> = {
      europe: { reg: 'Europe & UK', teu: 0, rev: 0 },
      middleEast: { reg: 'Middle East & Gulf', teu: 0, rev: 0 },
      americas: { reg: 'Americas & Transpacific', teu: 0, rev: 0 },
      asiaOther: { reg: 'Asia / Africa / Oceania', teu: 0, rev: 0 },
    };
    dsrShipments.forEach(s => {
      const pod = `${s.podCode || ''} ${s.podName || ''}`.toUpperCase();
      const teu = jobTeu(s as any); // Fix 11 C5
      const rev = computeJobPnl(s, invoices, vendorBills, rateFor).invoicedRevenueINR;
      const key =
        /(DEHAM|NLRTM|GB|ESBCN|ITGOA|FRFOS|HAMBURG|ROTTERDAM|GENOA|BARCELONA)/.test(pod)
          ? 'europe'
          : /(AE|OM|SA|KW|BH|QA|JEBEL|KHOR|SOHAR|DAMMAM|DUBAI)/.test(pod)
          ? 'middleEast'
          : /(US|CA|LAX|SFO|TOR|NYC|HOUSTON|LOS ANGELES)/.test(pod)
          ? 'americas'
          : 'asiaOther';
      buckets[key].teu += teu;
      buckets[key].rev += rev;
    });
    const totalTeuAll = Object.values(buckets).reduce((s, b) => s + b.teu, 0);
    return Object.values(buckets)
      .filter(b => b.teu > 0 || dsrShipments.length === 0)
      .map(b => ({
        reg: b.reg,
        teu: b.teu,
        pct: totalTeuAll > 0 ? `${Math.round((b.teu / totalTeuAll) * 100)}%` : '0%',
        revINR: b.rev,
      }));
  })();

  // Fix 11 C8: every live job that is not cancelled (a delivered job keeps its P&L), by its ETD month
  const pnlShipments = shipments.filter(shp => !shp.deleted_at && !(shp as any).deletedAt && shp.status !== 'cancelled').filter(shp => {
    if (selectedPeriod === 'ALL') return true;
    const refDate = parseStandardDate(shp.etd || shp.createdDate);
    if (!refDate) return true;
    const ym = `${refDate.getFullYear()}-${String(refDate.getMonth() + 1).padStart(2, '0')}`;
    return ym === selectedPeriod;
  });

  const pnlRows = pnlShipments.map(shp => {
    const res = computeJobPnl(shp, invoices, vendorBills, rateFor, { agentTx: agentTransactions as any[] });
    return {
      shipment: shp,
      revenueINR: res.totalRevenueINR,
      costINR: res.effectiveCostINR,
      marginINR: res.marginINR,
      marginPct: res.marginPercent,
      awaitingRebill: res.awaitingRebill,
      costSource: res.costSourceSummary,
      heads: res.heads,
      rateMissing: res.rateMissing,
    };
  });
  // D7: a job whose invoices are all credited and not billed again is left out of the portfolio margin totals
  const rebillJobs = pnlRows.filter(r => r.awaitingRebill);
  const marginRows = pnlRows.filter(r => !r.awaitingRebill);
  const totalPnlRevenue = marginRows.reduce((s, r) => s + r.revenueINR, 0);
  const totalPnlCost = marginRows.reduce((s, r) => s + r.costINR, 0);
  const totalPnlMargin = totalPnlRevenue - totalPnlCost;
  const totalPnlMarginPct = totalPnlRevenue > 0 ? ((totalPnlMargin / totalPnlRevenue) * 100).toFixed(2) : '0.00';
  // Fix 11 C8: the period's revenue by invoice date: the same figure as the Dashboard and the KPI report
  const periodRevenue = (() => {
    if (selectedPeriod === 'ALL') return revenueForPeriod(invoices as any[], '', '', rateFor);
    const [y, m] = selectedPeriod.split('-').map(Number);
    const [from, to] = monthRangeIso(y, m - 1);
    return revenueForPeriod(invoices as any[], from, to, rateFor);
  })();
  const pnlRateMissing = pnlRows.some(r => r.rateMissing);

  // D4: an old credit note is shown with the same taxable value and tax heads as the invoice it reverses
  const gstInvoices = normalizeCreditNotes(invoices);
  const periodFilteredInvoices = gstInvoices.filter(inv => {
    if (selectedPeriod === 'ALL') return true;
    const d = parseStandardDate(inv.invoiceDate);
    if (!isNaN(d.getTime())) {
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      return ym === selectedPeriod;
    }
    const rawDate = String(inv.invoiceDate || '');
    return rawDate.startsWith(selectedPeriod) || rawDate.includes(selectedPeriod);
  });
  const availablePeriods = Array.from(
    new Set([
      currentPeriod,
      ...gstInvoices
        .map(inv => {
          const d = parseStandardDate(inv.invoiceDate);
          return !isNaN(d.getTime()) ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` : '';
        })
        .filter(Boolean),
    ])
  ).sort().reverse();

  // Fix 11 F3: Drafts and Proformas never go into GSTR-1 (only issued invoices, debit notes and live credit notes)
  const activeGstrInvoices = periodFilteredInvoices.filter(inv => isGstReportable(inv as any));
  // D6: an export-section invoice with CGST / SGST is listed in the validation banner and kept out of the sections and totals until fixed
  const exportViolations = exportSectionViolations(activeGstrInvoices, parties);
  const violationIds = new Set(exportViolations.map(v => v.id));
  const reportableInvoices = activeGstrInvoices.filter(inv => !violationIds.has(inv.id));
  const classifiedGstr = reportableInvoices.map(inv => {
    const cls = classifyGstr1Invoice(inv, parties);
    return { inv, cls, rateRows: invoiceRateRows(inv) };
  });
  // D1: one row per invoice per GST rate
  const gstrRateRows = classifiedGstr.flatMap(({ inv, cls, rateRows }) => rateRows.map((rr, i) => ({ inv, cls, rr, first: i === 0 })));

  const table4aB2B = classifiedGstr.filter(r => r.cls.table === '4A');
  const table6aExports = classifiedGstr.filter(r => r.cls.table === '6A');
  const table9bCreditNotes = classifiedGstr.filter(r => r.cls.table === '9B');
  const tableB2c = classifiedGstr.filter(r => r.cls.table === '5A' || r.cls.table === '7');
  const hsnSummaryRows = computeGstr1HsnSummary(reportableInvoices, firmStateCodeOf(firmDetails), parties);
  const docSummaryRows = computeGstr1DocSummary(periodFilteredInvoices);
  const gstrIssues = validateGstr1Invoices(activeGstrInvoices, firmDetails, parties);
  const gstrErrors = gstrIssues.filter(i => i.severity === 'error');

  const handleExportGstr1Json = () => {
    const gstinCheck = validateGSTIN(firmDetails?.gstin || '');
    if (!gstinCheck.isValid) {
      showToast('error', 'Firm GSTIN Missing or Invalid', 'Configure a valid 15-char GSTIN in Tenant Settings before exporting GSTR-1 JSON.');
      return;
    }
    if (gstrErrors.length > 0) {
      showToast('error', `GSTR-1 Blocked (${gstrErrors.length} Error${gstrErrors.length === 1 ? '' : 's'})`, gstrErrors[0].message);
      return;
    }
    const payload = {
      gstin: firmDetails?.gstin,
      legalName: firmDetails?.legalName,
      fp: selectedPeriod === 'ALL' ? currentPeriod.replace('-', '') : selectedPeriod.replace('-', ''),
      b2b: table4aB2B.flatMap(({ inv, cls, rateRows }) => rateRows.map(rr => ({
        ctin: inv.billToGstin || '',
        invNo: inv.invoiceNumber,
        invDt: govDate(inv.invoiceDate),
        val: Number((inv.grandTotal || 0).toFixed(2)),
        pos: cls.posCode,
        rchrg: invoiceReverseCharge(inv),
        rate: rr.rate,
        taxable: rr.taxable,
        cgst: rr.cgst,
        sgst: rr.sgst,
        igst: rr.igst,
      }))),
      b2cl: classifiedGstr.filter(r => r.cls.table === '5A').flatMap(({ inv, cls, rateRows }) => rateRows.map(rr => ({
        invNo: inv.invoiceNumber,
        invDt: govDate(inv.invoiceDate),
        val: Number((inv.grandTotal || 0).toFixed(2)),
        pos: cls.posCode,
        rate: rr.rate,
        taxable: rr.taxable,
        igst: rr.igst,
      }))),
      b2cs: classifiedGstr.filter(r => r.cls.table === '7').flatMap(({ inv, cls, rateRows }) => rateRows.map(rr => ({
        invNo: inv.invoiceNumber,
        pos: cls.posCode,
        rate: rr.rate,
        taxable: rr.taxable,
        cgst: rr.cgst,
        sgst: rr.sgst,
        igst: rr.igst,
      }))),
      // D3: EXP - invoices to a party outside India (WPAY when IGST was charged, WOPAY under LUT / 0%)
      exp: table6aExports.flatMap(({ inv, cls, rateRows }) => {
        const x = exportInfoFor(inv, shipments, chaJobs, hbls);
        return rateRows.map(rr => ({
          exp_typ: cls.exportType || 'WOPAY',
          invNo: inv.invoiceNumber,
          invDt: govDate(inv.invoiceDate),
          val: Number((inv.grandTotal || 0).toFixed(2)),
          portCode: x.portCode,
          sbNo: x.sbNo,
          sbDt: x.sbDate ? govDate(x.sbDate) : '',
          rate: rr.rate,
          taxable: rr.taxable,
          igst: rr.igst,
          lutArn: inv.lutArn || firmDetails?.lutNumber || '',
        }));
      }),
      cdnr: table9bCreditNotes.flatMap(({ inv, cls, rateRows }) => rateRows.map(rr => ({
        ctin: inv.billToGstin || '',
        ntNo: inv.invoiceNumber,
        ntDt: govDate(inv.invoiceDate),
        ntty: inv.invoiceType === 'Debit Note' ? 'D' : 'C',
        againstInv: inv.creditNoteForInvoiceId || '',
        pos: cls.posCode,
        rate: rr.rate,
        taxable: rr.taxable,
        cgst: rr.cgst,
        sgst: rr.sgst,
        igst: rr.igst,
        val: Number((inv.grandTotal || 0).toFixed(2)),
      }))),
      hsn: hsnSummaryRows,
      doc_issue: docSummaryRows,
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
    showToast('success', 'GSTR-1 JSON Downloaded', `Exported ${reportableInvoices.length} record(s) across Tables 4A, 5A/7, EXP, 9B, 12 (HSN) & 13 (Docs).`);
  };

  const handleExportReportCSV = () => {
    let headers: string[] = [];
    let rows: (string | number)[][] = [];

    if (activeReport === 'dsr') {
      headers = ['Job ID', 'Shipper', 'POD', 'Carrier', 'Vessel', 'Voyage', 'Container', 'Status', 'ETD', 'ETA'];
      rows = dsrShipments.map(s => [
        s.id,
        s.shipperName,
        getPortDisplayName(s.podName, s.podCode),
        carrierMasterName(jobCarrierName(s, mbls, hbls, sailings), jobCarrierScac(s, mbls, hbls, sailings), parties as any[]),
        s.vesselName,
        s.voyageNumber,
        s.containers[0]?.containerNumber || '',
        trackingOf(s).statusLabel,
        formatDateStandard(s.etd),
        formatDateStandard(s.eta)
      ]);
    } else if (activeReport === 'gst') {
      if (!validateGSTIN(firmDetails?.gstin || '').isValid) {
        showToast('error', 'Firm GSTIN Missing or Invalid', 'Configure a valid 15-char GSTIN in Tenant Settings before exporting GSTR-1.');
        return;
      }
      headers = ['Section', 'Invoice Number', 'Invoice Date', 'Recipient GSTIN', 'Recipient Name', 'Place of Supply', 'Rate (%)', 'Taxable Amount (INR)', 'CGST (INR)', 'SGST (INR)', 'IGST (INR)', 'Invoice Value (INR)', 'Export Type', 'Port Code', 'Shipping Bill No', 'Shipping Bill Date', 'Against Invoice'];
      // One row per invoice per GST rate; export invoices go in the EXP section
      rows = gstrRateRows.map(({ inv, cls, rr }) => {
        const isExp = cls.table === '6A';
        const x = isExp ? exportInfoFor(inv, shipments, chaJobs, hbls) : null;
        return [
          isExp ? `EXP (${cls.exportType || 'WOPAY'})` : `${cls.table} (${cls.reason})`,
          inv.invoiceNumber,
          formatDateStandard(inv.invoiceDate),
          resolveInvoiceBillTo(inv, parties).foreign ? '' : (inv.billToGstin || ''),
          inv.billToPartyName,
          posPortalText(cls.posCode || cls.formattedPos) || '—',
          rr.rate,
          rr.taxable.toFixed(2),
          rr.cgst.toFixed(2),
          rr.sgst.toFixed(2),
          rr.igst.toFixed(2),
          (Number(inv.grandTotal) || 0).toFixed(2),
          isExp ? (cls.exportType || 'WOPAY') : '',
          x?.portCode || '',
          x?.sbNo || '',
          x?.sbDate ? formatDateStandard(x.sbDate) : '',
          cls.table === '9B' ? (inv.creditNoteForInvoiceId || '') : '',
        ];
      });
    } else if (activeReport === 'volume') {
      headers = ['Region', 'TEU Count', 'Share Pct', ...(seesMoney ? ['Revenue INR'] : [])];
      rows = volumeByRegion.map(v => [v.reg, v.teu, v.pct, ...(seesMoney ? [v.revINR] : [])]);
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
        r.costSource === 'Actual' ? 'Actual (Vendor Bills)' : r.costSource === 'Mixed' ? 'Actual + Est. Heads' : 'Rate Card Estimate'
      ]);
    } else if (activeReport === 'kpi') {
      headers = KPI_CSV_HEADERS;
      rows = kpiCsvRows(kpiRows) as (string | number)[][];
    } else {
      headers = ['CFS / Facility', 'Containers', 'Average Days at CFS', 'Longest Stay (Days)'];
      rows = dwellRows.map(d => [d.cfsName, d.boxes, d.avgDays, d.maxDays]);
    }

    const csvContent = buildCsv(headers, rows);

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${activeReport.toUpperCase()}_REPORT_${formatDateStandard(getSystemDateISO())}.csv`);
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
            Daily Shipment Report (DSR), TEU throughput by trade lane, Carrier performance, and GSTR-1 previews
          </p>
        </div>

        {activeReport !== 'customer_dsr' && activeReport !== 'profit' && <button
          onClick={handleExportReportCSV}
          className="flex items-center gap-1.5 px-3.5 py-1.5 font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md shadow-[#E88B2A]/20"
        >
          <Download className="w-4 h-4" />
          Export Report (CSV)
        </button>}
      </div>

      {/* Report Selector Tabs */}
      <div className="flex items-center gap-2 border-b border-[#1C2D4A] pb-1 overflow-x-auto text-xs">
        {[
          { id: 'dsr', label: 'Daily Shipment Report (DSR)' },
          { id: 'volume', label: 'Monthly TEU Throughput' },
          { id: 'profitability', label: 'Shipment Margin P&L' },
          { id: 'profit', label: 'Profit' },
          { id: 'gst', label: 'GSTR-1 Tax Return Preview' },
          { id: 'dwell', label: 'CFS & Port Dwell Time' },
          { id: 'kpi', label: 'KPIs' },
          { id: 'customer_dsr', label: 'Customer DSR' }
        ].filter(r => seesMoney || !MONEY_REPORTS.includes(r.id)).map(r => (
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

      {activeReport === 'customer_dsr' && <Suspense fallback={<div className="p-6 text-center text-[#A8A299]">Opening the customer reports…</div>}><CustomerDsrPanel /></Suspense>}

      {activeReport === 'profit' && seesMoney && <Suspense fallback={<div className="p-6 text-center text-[#A8A299]">Opening the profit report…</div>}><ProfitReportPanel /></Suspense>}

      {/* REPORT 1: DSR */}
      {activeReport === 'dsr' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
            <span className="font-bold text-sm text-[#F4EFE6]">
              Daily Operations Status Report — Generated {formatSystemTimestamp(getNow())}
            </span>
            <span className="text-sky-400 font-mono text-[11px]">
              Live Snapshot ({activeShipmentsCount} Active Jobs · {activeContainersCount} Containers)
            </span>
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
                {dsrShipments.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-6 text-center text-[#A8A299] font-sans">
                      No live shipments found in database. Create a booking to populate DSR.
                    </td>
                  </tr>
                ) : (
                  dsrShipments.map(s => (
                    <tr key={s.id} className="hover:bg-[#16263F]/40">
                      <td className="p-2.5 font-bold text-[#E88B2A]">{s.id}</td>
                      <td className="p-2.5 font-sans font-medium text-[#F4EFE6]">{s.shipperName}</td>
                      <td className="p-2.5 font-sans text-sky-400 font-semibold">{getPortDisplayName(s.podName, s.podCode)}</td>
                      <td className="p-2.5 font-sans text-zinc-300">{carrierMasterName(carrierOf(s) || jobCarrierName(s, mbls, hbls, sailings), jobCarrierScac(s, mbls, hbls, sailings), parties as any[]) || '—'}</td>
                      <td className="p-2.5 font-sans text-zinc-300">{s.vesselName} ({s.voyageNumber})</td>
                      <td className="p-2.5 text-[#F4EFE6]">{s.containers[0]?.containerNumber || '—'}</td>
                      <td className="p-2.5 font-sans text-emerald-400">{trackingOf(s).statusLabel}</td>
                      <td className="p-2.5 text-zinc-400">{formatDateStandard(s.etd) || '—'}</td>
                      <td className="p-2.5 text-zinc-400">{formatDateStandard(s.eta) || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* REPORT 2: VOLUME */}
      {activeReport === 'volume' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
          <span className="font-bold text-sm text-[#F4EFE6] block pb-2 border-b border-[#1C2D4A]">
            Live Container Volume Throughput by Destination Region ({activeShipmentsCount} Active Jobs · {activeContainersCount} Containers)
          </span>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {volumeByRegion.map((reg, idx) => (
              <div key={idx} className="p-3.5 rounded-lg bg-[#16263F] border border-[#26395A] space-y-2">
                <span className="font-bold text-sm text-[#F4EFE6]">{reg.reg}</span>
                <p className="text-2xl font-bold font-mono text-[#E88B2A]">{reg.teu} TEU</p>
                <div className="w-full bg-[#0F1D33] h-2 rounded-full overflow-hidden">
                  <div style={{ width: reg.pct }} className="bg-[#E88B2A] h-full"></div>
                </div>
                <div className="flex justify-between text-[11px] pt-1 text-[#A8A299]">
                  <span>Share: {reg.pct}</span>
                  {seesMoney && <span className="font-bold text-emerald-400">{formatINR(reg.revINR)}</span>}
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
            <div>
              <span className="font-bold text-sm text-[#F4EFE6] block">
                Live Job Profitability &amp; Operating Margin ({activeShipmentsCount} Active Jobs · {activeContainersCount} Containers · {pnlShipments.length} Recognized)
              </span>
              <span className="text-[11px] text-[#A8A299]">
                Unified Revenue vs Booked Vendor Bills / Estimated Cost (Excludes Cancelled)
              </span>
            </div>
            <select
              value={selectedPeriod}
              onChange={e => setSelectedPeriod(e.target.value)}
              className="bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6]"
            >
              <option value="ALL">All Periods ({activeShipmentsCount})</option>
              {availablePeriods.map(p => (
                <option key={p} value={p}>{p === currentPeriod ? `Current Month (${p})` : p}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs">
            <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A]">
              <span className="text-[#A8A299] font-sans block text-[10px] uppercase">Total Revenue</span>
              <strong className="text-[#F4EFE6] text-base" data-period-revenue>{formatINRFull(periodRevenue.revenueINR)}</strong>
              <span className="block text-[10px] font-sans text-[#A8A299]">Invoices dated in this period, before GST, after credit notes. Jobs in this period: {formatINRFull(totalPnlRevenue)}.</span>
              {(periodRevenue.rateMissing > 0 || pnlRateMissing) && (
                <span className="block text-[10px] font-sans text-amber-300">Rate not set for some amounts: add the rate in Settings &gt; Exchange Rates.</span>
              )}
            </div>
            <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A]">
              <span className="text-[#A8A299] font-sans block text-[10px] uppercase">Total Cost (Booked / Est.)</span>
              <strong className="text-amber-300 text-base">{formatINR(totalPnlCost)}</strong>
              {pnlRows.some(r => r.costSource !== 'Actual') && (
                <span className="ml-1.5 px-1 rounded text-[9px] font-sans font-bold uppercase bg-[#0F1D33] border border-[#26395A] text-[#A8A299]" data-est-tag title="Some of this cost is an estimate, not a booked vendor bill">est.</span>
              )}
            </div>
            <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A]">
              <span className="text-[#A8A299] font-sans block text-[10px] uppercase">Net Operating Margin</span>
              <strong className={`text-base ${totalPnlMargin >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {formatINR(totalPnlMargin)} ({totalPnlMarginPct}%)
              </strong>
              {rebillJobs.length > 0 && (
                <span className="block text-[10px] font-sans text-amber-300" data-rebill-note>{rebillJobs.length} job{rebillJobs.length === 1 ? '' : 's'} awaiting re-bill</span>
              )}
              {pnlRows.some(r => r.costSource !== 'Actual') && (
                <span className="ml-1.5 px-1 rounded text-[9px] font-sans font-bold uppercase bg-[#0F1D33] border border-[#26395A] text-[#A8A299]" data-est-tag title="The margin uses estimated cost on some jobs">est.</span>
              )}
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
                    <td className={`p-2.5 text-right ${row.costSource === 'Actual' ? 'text-amber-300' : 'text-amber-300/60 italic'}`}>
                      {formatINR(row.costINR)}
                      {row.costSource !== 'Actual' && (
                        <span className="ml-1 px-1 rounded text-[9px] font-sans not-italic font-bold uppercase bg-[#16263F] border border-[#26395A] text-[#A8A299]" data-est-tag title={row.costSource === 'Mixed' ? 'Part of this cost is an estimate' : 'This cost is an estimate, not a booked vendor bill'}>est.</span>
                      )}
                    </td>
                    <td className={`p-2.5 text-right font-bold ${row.marginINR >= 0 ? 'text-emerald-400' : 'text-rose-400'} ${row.costSource === 'Actual' ? '' : 'opacity-70'}`}>
                      {row.awaitingRebill ? <span className="font-sans text-[10px] text-amber-300">Invoice credited — re-bill needed</span> : formatINR(row.marginINR)}
                    </td>
                    <td className={`p-2.5 text-right text-zinc-300 ${row.costSource === 'Actual' ? '' : 'opacity-70'}`}>{row.awaitingRebill ? '—' : `${row.marginPct.toFixed(1)}%`}</td>
                    <td className="p-2.5 font-sans text-[10px]">
                      <span className={`px-2 py-0.5 rounded font-bold ${
                        row.costSource === 'Actual'
                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                          : row.costSource === 'Mixed'
                          ? 'bg-sky-950 text-sky-300 border border-sky-800'
                          : 'bg-[#16263F] text-[#A8A299] border border-[#26395A]'
                      }`}>
                        {row.costSource === 'Actual'
                          ? 'Actual'
                          : row.costSource === 'Mixed'
                          ? `${row.heads.filter(h => h.costSource === 'Actual').length} Actual / ${row.heads.filter(h => h.costSource === 'Estimate').length} Est`
                          : 'Estimate'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* REPORT 4: GSTR-1 (R2: Period Filter, Strict Classification, Saved Line Tax, HSN 12, Docs 13 & Pre-Export Validation) */}
      {activeReport === 'gst' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-[#1C2D4A]">
            <div>
              <span className="font-bold text-sm text-[#F4EFE6] block">
                GSTR-1 Outward Supplies Return (4A B2B · 5A/7 B2C · EXP Exports · 9B CDNR · 12 HSN · 13 Docs)
              </span>
              <span className="text-[10px] text-[#A8A299]">
                Issuer GSTIN: {firmDetails?.gstin || 'Not Configured'} · {reportableInvoices.length} record(s) in the sections{exportViolations.length > 0 ? ` · ${exportViolations.length} held back until fixed` : ''}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={selectedPeriod}
                onChange={e => setSelectedPeriod(e.target.value)}
                className="bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6]"
              >
                <option value="ALL">All Periods ({invoices.filter(i => i.status !== 'Cancelled').length})</option>
                {availablePeriods.map(p => (
                  <option key={p} value={p}>{p === currentPeriod ? `Current Month (${p})` : p}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleExportGstr1Json}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-semibold text-xs ${
                  gstrErrors.length > 0
                    ? 'bg-rose-950/60 border-rose-700 text-rose-300'
                    : 'bg-[#16263F] hover:bg-[#1D3251] border-[#26395A] text-emerald-300'
                }`}
              >
                <FileJson className="w-3.5 h-3.5" />
                {gstrErrors.length > 0 ? `Blocked (${gstrErrors.length} Errors)` : 'Download GSTR-1 JSON'}
              </button>
            </div>
          </div>

          {/* Pre-Export Validation Checklist */}
          <div className={`p-3 rounded-lg border text-xs ${
            gstrErrors.length > 0
              ? 'bg-rose-950/40 border-rose-700/60 text-rose-200'
              : gstrIssues.length > 0
              ? 'bg-amber-950/40 border-amber-700/60 text-amber-200'
              : 'bg-emerald-950/40 border-emerald-700/60 text-emerald-200'
          }`}>
            <div className="flex items-center gap-2 font-bold">
              {gstrErrors.length > 0 ? (
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <span>
                Pre-Export Validation:{' '}
                {gstrErrors.length > 0
                  ? `${gstrErrors.length} blocking error(s) — JSON export locked until fixed`
                  : gstrIssues.length > 0
                  ? `0 blocking errors (${gstrIssues.length} warning)`
                  : 'Verified — all checks passed: GSTIN format and state code, place of supply, B2B GSTIN, unique invoice numbers, CGST/SGST vs IGST, line and invoice totals.'}
              </span>
            </div>
            {gstrIssues.length > 0 && (
              <ul className="mt-2 space-y-1 pl-6 list-disc text-[11px] font-mono">
                {gstrIssues.slice(0, 40).map((iss, idx) => (
                  <li key={`${iss.code}-${idx}`} className={iss.severity === 'error' ? 'text-rose-300' : 'text-amber-300'}>
                    [{iss.code}] {iss.message}
                  </li>
                ))}
                {gstrIssues.length > 40 && <li>...and {gstrIssues.length - 40} more issues</li>}
              </ul>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs font-mono">
            <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A]">
              <span className="text-[10px] font-sans text-[#A8A299] block">Table 4A — B2B Domestic</span>
              <strong className="text-[#F4EFE6] text-base">{table4aB2B.length} invoices</strong>
              <span className="block text-[10px] text-amber-300">{inr2(table4aB2B.reduce((s, r) => s + (r.inv.grandTotal || 0), 0))}</span>
            </div>
            <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A]">
              <span className="text-[10px] font-sans text-[#A8A299] block">Table 5A / 7 — B2CL &amp; B2CS</span>
              <strong className="text-sky-300 text-base">{tableB2c.length} invoices</strong>
              <span className="block text-[10px] text-sky-300">{inr2(tableB2c.reduce((s, r) => s + (r.inv.grandTotal || 0), 0))}</span>
            </div>
            <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A]">
              <span className="text-[10px] font-sans text-[#A8A299] block">Table EXP — Exports (6A)</span>
              <strong className="text-emerald-400 text-base">{table6aExports.length} invoices</strong>
              <span className="block text-[10px] text-emerald-300">{inr2(table6aExports.reduce((s, r) => s + (r.inv.grandTotal || 0), 0))}</span>
            </div>
            <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A]">
              <span className="text-[10px] font-sans text-[#A8A299] block">Table 9B — Credit / Debit Notes</span>
              <strong className="text-purple-300 text-base">{table9bCreditNotes.length} notes</strong>
              <span className="block text-[10px] text-purple-300">{inr2(table9bCreditNotes.reduce((s, r) => s + (r.inv.grandTotal || 0), 0))}</span>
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
                  <th className="p-2.5 text-right">Rate</th>
                  <th className="p-2.5 text-right">Taxable Value</th>
                  <th className="p-2.5 text-right">CGST</th>
                  <th className="p-2.5 text-right">SGST</th>
                  <th className="p-2.5 text-right">IGST</th>
                  <th className="p-2.5 text-right">Invoice Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A]">
                {gstrRateRows.map(({ inv, cls, rr }, idx) => (
                  <tr key={`${inv.id}-${rr.rate}-${idx}`} className="hover:bg-[#16263F]/40">
                    <td className="p-2.5 font-sans text-[10px] font-bold">
                      <span className={`px-1.5 py-0.5 rounded ${
                        cls.table === '9B'
                          ? 'bg-purple-950 text-purple-300'
                          : cls.table === '6A'
                          ? 'bg-emerald-950 text-emerald-300'
                          : cls.table === '4A'
                          ? 'bg-sky-950 text-sky-300'
                          : 'bg-amber-950 text-amber-300'
                      }`}>
                        {cls.table === '6A' ? `EXP ${cls.exportType || ''}`.trim() : cls.table}
                      </span>
                    </td>
                    <td className="p-2.5 font-bold text-[#E88B2A]">{inv.invoiceNumber}</td>
                    <td className="p-2.5 text-zinc-300">{resolveInvoiceBillTo(inv, parties).foreign ? '—' : (inv.billToGstin || '—')}</td>
                    <td className="p-2.5 font-sans font-medium text-[#F4EFE6]">{inv.billToPartyName}</td>
                    <td className="p-2.5 text-zinc-400">{posPortalText(cls.posCode || cls.formattedPos) || '—'}</td>
                    <td className="p-2.5 text-right text-zinc-400">{rr.rate}%</td>
                    <td className="p-2.5 text-right">{inr2(rr.taxable)}</td>
                    <td className="p-2.5 text-right text-zinc-400">{inr2(rr.cgst)}</td>
                    <td className="p-2.5 text-right text-zinc-400">{inr2(rr.sgst)}</td>
                    <td className="p-2.5 text-right text-zinc-400">{inr2(rr.igst)}</td>
                    <td className="p-2.5 text-right font-bold text-emerald-400">{inr2(inv.grandTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Table 12 (HSN/SAC Summary) & Table 13 (Document Summary) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
            <div className="overflow-x-auto border border-[#26395A] rounded-lg">
              <div className="bg-[#16263F] px-3 py-2 border-b border-[#26395A] font-sans font-bold text-xs text-[#E88B2A]">
                Table 12 — HSN / SAC Summary (Saved Line Totals)
              </div>
              <table className="w-full text-left font-mono text-[11px]">
                <thead className="bg-[#16263F]/70 text-[#A8A299] font-sans text-[10px] uppercase">
                  <tr>
                    <th className="p-2">SAC</th>
                    <th className="p-2 text-right">Rate</th>
                    <th className="p-2 text-right">Taxable (₹)</th>
                    <th className="p-2 text-right">Total Tax (₹)</th>
                    <th className="p-2 text-right">Value (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1C2D4A]">
                  {hsnSummaryRows.map(h => (
                    <tr key={`${h.sacCode}-${h.gstRate}`}>
                      <td className="p-2 font-bold text-[#F4EFE6]">{h.sacCode}</td>
                      <td className="p-2 text-right text-[#A8A299]">{h.gstRate}%</td>
                      <td className="p-2 text-right">{num2(h.taxableValueINR)}</td>
                      <td className="p-2 text-right text-amber-300">{num2(h.totalTaxINR)}</td>
                      <td className="p-2 text-right font-bold text-emerald-400">{num2(h.totalValueINR)}</td>
                    </tr>
                  ))}
                  {hsnSummaryRows.length === 0 && (
                    <tr><td colSpan={5} className="p-3 text-center font-sans text-[#6E6A64]">No active line items in selected period.</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="overflow-x-auto border border-[#26395A] rounded-lg">
              <div className="bg-[#16263F] px-3 py-2 border-b border-[#26395A] font-sans font-bold text-xs text-[#E88B2A]">
                Table 13 — Summary of Documents Issued
              </div>
              <table className="w-full text-left font-mono text-[11px]">
                <thead className="bg-[#16263F]/70 text-[#A8A299] font-sans text-[10px] uppercase">
                  <tr>
                    <th className="p-2">Nature of Document</th>
                    <th className="p-2">Sr. No. From → To</th>
                    <th className="p-2 text-right">Total</th>
                    <th className="p-2 text-right">Canc.</th>
                    <th className="p-2 text-right">Net Issued</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1C2D4A]">
                  {docSummaryRows.map(d => (
                    <tr key={d.nature}>
                      <td className="p-2 font-sans text-[#F4EFE6]">{d.nature}</td>
                      <td className="p-2 text-[#A8A299]">{d.srNoFrom} → {d.srNoTo}</td>
                      <td className="p-2 text-right">{d.totalIssued}</td>
                      <td className="p-2 text-right text-rose-400">{d.cancelled}</td>
                      <td className="p-2 text-right font-bold text-emerald-400">{d.netIssued}</td>
                    </tr>
                  ))}
                  {docSummaryRows.length === 0 && (
                    <tr><td colSpan={5} className="p-3 text-center font-sans text-[#6E6A64]">No documents issued in selected period.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* REPORT 5: DWELL */}
      {activeReport === 'dwell' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
          <span className="font-bold text-sm text-[#F4EFE6] block pb-2 border-b border-[#1C2D4A]">
            CFS Dwell Time & Port Gate-In Turnaround Performance
          </span>
          {dwellRows.length === 0 && <p className="text-[11px] text-[#6E6A64]">No data yet. Dwell time appears here once containers are recorded at a CFS.</p>}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {dwellRows.map(d => (
              <div key={d.cfsName} className="p-3 bg-[#16263F] rounded border border-[#26395A]">
                <span className="text-[10px] text-[#A8A299]">{d.cfsName}</span>
                <p className="text-xl font-bold font-mono text-[#F4EFE6] mt-1">{d.avgDays} Days</p>
                <p className="text-[10px] text-zinc-400 mt-0.5">{d.boxes} {d.boxes === 1 ? 'container' : 'containers'} • longest {d.maxDays} days</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* D18: KPI dashboard */}
      {activeReport === 'kpi' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3" data-kpi-report>
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#1C2D4A]">
            <span className="font-bold text-sm text-[#F4EFE6]">Key Performance Indicators</span>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <div className="flex items-center gap-1">
                {([['month', 'By Month'], ['salesperson', 'By Salesperson'], ['customer', 'By Customer']] as [KpiGroupBy, string][]).map(([v, lbl]) => (
                  <button
                    key={v}
                    data-kpi-group={v}
                    onClick={() => setKpiGroupBy(v)}
                    className={`px-2.5 py-1 rounded font-semibold border ${kpiGroupBy === v ? 'bg-[#16263F] text-[#E88B2A] border-[#E88B2A]' : 'bg-[#0F1D33] text-[#A8A299] border-[#26395A]'}`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <label className="text-[#A8A299]">From <input type="date" value={kpiFrom} onChange={e => setKpiFrom(e.target.value)} className="bg-[#16263F] border border-[#26395A] rounded p-1 text-[#F4EFE6]" /></label>
              <label className="text-[#A8A299]">To <input type="date" value={kpiTo} onChange={e => setKpiTo(e.target.value)} className="bg-[#16263F] border border-[#26395A] rounded p-1 text-[#F4EFE6]" /></label>
            </div>
          </div>

          {kpiRows.length === 0 ? (
            <p className="text-[11px] text-[#6E6A64]">No data for this range yet. KPIs appear here once jobs, invoices and quotes exist.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] font-mono">
                <thead>
                  <tr className="text-[#A8A299] text-left border-b border-[#1C2D4A]">
                    <th className="p-2 font-sans">{kpiGroupBy === 'month' ? 'Month' : kpiGroupBy === 'salesperson' ? 'Salesperson' : 'Customer'}</th>
                    <th className="p-2 text-right font-sans">Jobs</th>
                    <th className="p-2 text-right font-sans">TEU</th>
                    <th className="p-2 text-right font-sans">Revenue</th>
                    <th className="p-2 text-right font-sans">Gross Margin</th>
                    <th className="p-2 text-right font-sans">D&amp;D Billed</th>
                    <th className="p-2 text-right font-sans">D&amp;D Collected</th>
                    <th className="p-2 text-right font-sans">Overdue</th>
                    <th className="p-2 text-right font-sans">Avg Days to Collect</th>
                    <th className="p-2 text-right font-sans">Quote Win %</th>
                  </tr>
                </thead>
                <tbody>
                  {kpiRows.map(row => (
                    <tr key={row.key} className="border-b border-[#16263F]">
                      <td className="p-2 text-[#F4EFE6] font-sans">{row.label}</td>
                      <td className="p-2 text-right text-[#F4EFE6]">{row.jobs}</td>
                      <td className="p-2 text-right text-[#F4EFE6]">{row.teu}</td>
                      <td className="p-2 text-right text-[#F4EFE6]">{formatINR(row.revenueINR)}</td>
                      <td className={`p-2 text-right ${row.grossMarginINR >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{formatINR(row.grossMarginINR)}</td>
                      <td className="p-2 text-right text-[#F4EFE6]">{formatINR(row.ddBilledINR)}</td>
                      <td className="p-2 text-right text-[#F4EFE6]">{formatINR(row.ddCollectedINR)}</td>
                      <td className={`p-2 text-right ${row.overdueReceivableINR > 0 ? 'text-amber-300' : 'text-[#A8A299]'}`}>{formatINR(row.overdueReceivableINR)}</td>
                      <td className="p-2 text-right text-[#F4EFE6]">{row.avgDaysToCollect === null ? '—' : `${row.avgDaysToCollect}d`}</td>
                      <td className="p-2 text-right text-[#F4EFE6]">{row.quoteWinRate === null ? '—' : `${row.quoteWinRate}% (${row.quotesWon}/${row.quotesTotal})`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-[10px] text-[#6E6A64]">Figures use the same calculations as the modules: TEU from containers, gross margin from the job P&amp;L, and only issued invoices as revenue. Use the Export button above for a CSV.</p>
        </div>
      )}
    </div>
  );
};
