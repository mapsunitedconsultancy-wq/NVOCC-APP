/**
 * Fix 14 S10: a brand-new company. Every screen's working-out is run with nothing in it, with a fresh company profile and
 * with one bare job (only what the booking form insists on). Nothing may stop, and nothing may read NaN, undefined, null
 * or Invalid Date. The click-through of every page of an empty company is scripts/e2e/walk.mjs (seed "fresh").
 * Run: npx tsx src/lib/fix14-s10.test.ts
 */
import * as dash from './dashboardView'; import * as metrics from './dashboardMetrics'; import * as fleet from './containerFleet';
import { computeMyTasks, openTaskLines } from './myTasks'; import { buildCutoffBoard, jobsDueWithin, buildChaseMessages, filterBoard } from './cutoffBoard';
import { buildDsrRows, buildDsrWorkbook, dsrCustomers, dsrShortText } from './customerDsr'; import { chipsFor, runAskTool, owedByParty } from './askTools'; import { ASK_TOOLS } from '../../supabase/functions/_shared/askTools';
import { computeKpiRows, kpiCsvRows } from './kpiReport'; import { buildAlerts } from './alertsView'; import { payablesTotals } from './payablesTotals';
import * as quotes from './quoteAnalytics'; import { buildTallyVouchersXml, tallySalesTotal } from './tallyExport'; import { ageingOf, buildPartyLedgers, buildStatement, fyIsoRange } from './customerStatement';
import { getOverdueInvoices, summarizeReceivables } from './invoiceOverdue'; import { creditPosition } from './creditHold'; import { buildEmptyStock, emptyStockTotals } from './emptyStock'; import { buildEmptyPlanner } from './emptyPlanner';
import * as tdr from './tdrView'; import { exportVoyageRows } from './egmVoyages'; import { ledgerTotalsByCurrency, runningBalances } from './agentLedger'; import { buildTimeline } from './timelineView'; import { laneResults } from './rateDesk';
import { filterVaultDocs } from './vaultDocs'; import { computeJobPnl } from './jobPnl'; import { fillMissingFields } from './recordShape'; import { setTestNow } from './time';

const now = new Date('2026-12-28T10:00:00+05:30'); setTestNow(now); const today = new Date(2026, 11, 28);
let passed = 0; let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => { if (cond) { passed++; console.log(`ok - ${name}`); } else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); } };
/** the first bad value anywhere in a result: a number that is NaN / infinite, or a text a person would see as broken */
const broken = (v: any, at = '', depth = 0): string => {
  if (typeof v === 'number') return Number.isFinite(v) ? '' : `${at}=${v}`;
  if (typeof v === 'string') return /\bNaN\b|\bundefined\b|\bnull\b|Invalid Date|\[object /.test(v) ? `${at}="${v.slice(0, 80)}"` : '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? `${at}=Invalid Date` : '';
  if (v instanceof Uint8Array || !v || typeof v !== 'object' || depth > 6) return '';
  for (const [k, x] of v instanceof Map ? v.entries() : Object.entries(v)) { const hit = broken(x, `${at}.${String(k)}`, depth + 1); if (hit) return hit; }
  return '';
};

const LISTS = ['shipments', 'hbls', 'mbls', 'invoices', 'vendorBills', 'salesQuotations', 'oldQuotes', 'parties', 'managedContainers', 'vgmDeclarations', 'dgShipments', 'chaJobs', 'igmRecords', 'shippingInstructions', 'deliveryOrders', 'arrivalNotices', 'approvalRequests', 'sailings', 'documents', 'communications', 'truckingTrips', 'agentTransactions', 'egmFilings', 'openingBalances', 'repositioningMoves', 'ddTariffs', 'auditLogs', 'exchangeRates'] as const;
const empty = () => Object.fromEntries(LISTS.map(k => [k, []])) as Record<string, any[]>;
const bare = (jobType: string) => fillMissingFields({ ...empty(), shipments: [{ id: `B-${jobType}`, jobType, mode: 'FCL', status: 'booking_confirmed', shipperId: 'p1', consigneeId: 'p1' }], parties: [{ id: 'p1', name: 'Bare Customer' }], hbls: [{ id: 'h1', shipmentId: `B-${jobType}` }], mbls: [{ id: 'm1' }], invoices: [{ id: 'i1', status: 'Issued', billToPartyId: 'p1' }], sailings: [{ id: 's1' }], managedContainers: [{ id: 'c1' }], vendorBills: [{ id: 'v1' }], salesQuotations: [{ id: 'q1' }], shippingInstructions: [{ id: 'si1' }], deliveryOrders: [{ id: 'd1' }], documents: [{ id: 'doc1' }], communications: [{ id: 'cm1' }] }) as Record<string, any[]>;

function builders(st: Record<string, any[]>): Array<[string, () => any]> {
  const x = st as any; const boxes = () => fleet.buildActiveFleetContainers(x.shipments, x.managedContainers, x.ddTariffs, x.mbls, x.hbls, x.sailings, { today }); const party = x.parties[0] || { id: 'none', name: '' };
  const cut = { shipments: x.shipments, sailings: x.sailings, hbls: x.hbls, shippingInstructions: x.shippingInstructions, vgms: x.vgmDeclarations, chaJobs: x.chaJobs, dgShipments: x.dgShipments, managedContainers: x.managedContainers, communications: x.communications, cutoffSettings: {} };
  const ask = { ...x, vgms: x.vgmDeclarations, user: { role: 'super_admin' }, cutoff: cut, docMatch: { ...x, vgms: x.vgmDeclarations }, searchRates: async () => ({ ok: true, data: [] }), expiringRates: async () => ({ ok: true, data: [] }) } as any;
  const kpi = (groupBy: any) => computeKpiRows(x.shipments, x.invoices, x.oldQuotes, x.vendorBills, { groupBy, rateFor: () => 0 } as any);
  return [
    ['dashboard: what to do today', () => dash.buildTodaysPriority({ shipments: x.shipments, invoices: x.invoices, now, today })], ['dashboard: vessels', () => dash.buildVesselTracker(x.shipments, today)], ['dashboard: last 24 hours', () => dash.buildLast24h({ auditLogs: x.auditLogs, invoices: x.invoices, shipments: x.shipments, now, cutoffsMetPercent: metrics.cutoffsMetPercent(x.shipments, now) })],
    ['dashboard: documents', () => x.shipments.map((j: any) => dash.docCompleteness(j, x))], ['dashboard: sailings', () => [dash.activeSailingCount(x.shipments), dash.hubActiveSailingCount(x.sailings)]],
    ['dashboard: growth and TEU', () => [metrics.bookingsGrowth7d(x.shipments, today), metrics.formatPercentChange(metrics.bookingsGrowth7d(x.shipments, today)), metrics.teuThisMonth(x.shipments, today), metrics.teuGrowthMonthOnMonth(x.shipments, today), metrics.newBookingsToday(x.shipments, today)]],
    ['dashboard: revenue', () => [metrics.monthlyRevenueTrend(x.shipments, x.invoices, x.vendorBills, today), metrics.formatLakhShort(metrics.currentMonthRevenue(x.shipments, x.invoices, x.vendorBills, today))]], ['dashboard: lanes and ports', () => [metrics.topLanesThisMonth(x.shipments, x.invoices, x.vendorBills, today), metrics.tradeLanes(x.shipments, { today }), metrics.portThroughput(x.shipments), metrics.shipmentStatusMix(x.shipments), metrics.voyageRangeLabel(x.shipments)]],
    ['dashboard: top customers', () => metrics.topShippersByRevenue(x.shipments, x.invoices, x.vendorBills)], ['my tasks', () => openTaskLines(computeMyTasks({ ...x, fleet: boxes(), now }))], ['alerts', () => buildAlerts({ shipments: x.shipments, invoices: x.invoices, auditLogs: x.auditLogs, now, today })],
    ['cut-off board', () => { const b = buildCutoffBoard(cut, now); return [b, jobsDueWithin(b, now, 48), filterBoard(b, {} as any), buildChaseMessages(b, x.parties, [], 'New Company')]; }],
    ['customer DSR', () => { const rows = buildDsrRows(party, x, now); return [rows, dsrCustomers(x.parties, x, now), dsrShortText(rows, now), buildDsrWorkbook(rows, { name: 'New Company' }, { name: party.name }, now).length]; }],
    ['profit by month, salesperson, customer', () => ['month', 'salesperson', 'customer'].map(g => kpiCsvRows(kpi(g)))], ['job profit', () => x.shipments.map((j: any) => computeJobPnl(j, x.invoices, x.vendorBills, () => 0))],
    ['container fleet and D&D', () => { const f = boxes(); return [f, fleet.countContainerRisk(f, x.shipments), fleet.sumContainerExposureINR(f, x.shipments), fleet.summarizeFleetRisk(f, x.shipments), fleet.cfsDwellStats(f), x.shipments.map((j: any) => fleet.jobBoxClocks(j, x.managedContainers, []))]; }],
    ['statement and ageing', () => [buildStatement(x.invoices, party, fyIsoRange(today), today, []), ageingOf(x.invoices, today), buildPartyLedgers(x.invoices, x.parties, today, [])]], ['outstanding', () => [owedByParty(x, today), summarizeReceivables(x.invoices, today), getOverdueInvoices(x.invoices, today), creditPosition(party, x.invoices, 0, today)]],
    ['payables', () => payablesTotals(x.vendorBills)], ['quotes', () => [quotes.corridorStats(x.salesQuotations), quotes.salespersonStats(x.salesQuotations), quotes.lostReasonBreakdown(x.salesQuotations), quotes.avgQuoteToCloseDays(x.salesQuotations), quotes.carrierMarginStats(x.salesQuotations), quotes.containerMixStats(x.salesQuotations), quotes.winRateLast30Days(x.salesQuotations, today)]],
    ['tally export', () => [buildTallyVouchersXml(x.invoices, x.vendorBills), tallySalesTotal(x.invoices)]], ['empty stock and planner', () => { const r = buildEmptyStock(x.managedContainers, today); return [r, emptyStockTotals(r), buildEmptyPlanner(boxes(), x.shipments, x.repositioningMoves, today)]; }],
    ['TDR, manifests, EGM', () => [tdr.tdrVoyages(x.sailings, x.shipments, x.hbls), tdr.cargoManifestVoyages(tdr.tdrVoyages(x.sailings, x.shipments, x.hbls), x.shipments), tdr.tdrVoyagesWithContainers(x.sailings, x.shipments, x.hbls, x.mbls), exportVoyageRows(x.shipments, x.hbls, x.chaJobs)]],
    ['agent ledger', () => [ledgerTotalsByCurrency(x.agentTransactions), runningBalances(x.agentTransactions)]], ['job timeline', () => buildTimeline(x.shipments, today)], ['vault', () => filterVaultDocs(x.documents, { search: 'a' } as any)], ['rate search', () => laneResults([], { polCode: 'INMUN', podCode: 'AEJEA', equipment: "20'GP", date: '2026-12-28' } as any, () => 0)],
    ['Ask: buttons', () => chipsFor({ role: 'super_admin' })], ...ASK_TOOLS.map(t => [`Ask: ${t.name}`, () => runAskTool(t.name, { carrier: 'MSC', port: 'Jebel Ali', pol: 'INMUN', pod: 'AEJEA', customer: 'nobody', party: 'nobody', job: x.shipments[0]?.id || 'none', job_no: x.shipments[0]?.id || 'none', number: x.shipments[0]?.id || 'none', container: 'none' }, ask, now)] as [string, () => any]),
  ];
}
const sets: Array<[string, Record<string, any[]>]> = [['empty company', empty()], ['one bare export job', bare('Export')], ['one bare import job', bare('Import')], ['one bare cross-trade job', bare('Cross-trade')]];
for (const [label, st] of sets) for (const [name, run] of builders(st)) {
  try { const r = await run(); const bad = broken(r); ok(`${label}: ${name}`, !bad, bad); } catch (e) { ok(`${label}: ${name}`, false, String((e as Error)?.stack || e).split('\n').slice(0, 3).join(' | ')); }
}
{ // an empty company owes nothing and shows zero, not a dash made of nothing
  const r = summarizeReceivables([], today) as any; ok('an empty company: receivables are zero', Object.values(r).every(v => typeof v !== 'number' || v === 0), r);
}
console.log(`\n${passed} passed, ${failed} failed`); if (failed) process.exit(1);
