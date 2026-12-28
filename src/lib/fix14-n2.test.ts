/** Fix 14 N2: job profit. The strip, the P&L tab, the Profit report and its Excel show the same figure for the same job. Run: npx tsx src/lib/fix14-n2.test.ts */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildProfitReport, buildProfitStrip, buildProfitWorkbook, profitFileName, profitFilterText, profitJobLines, profitNotes, pctText } from './jobProfit';
import { computeJobPnl } from './jobPnl';
import { computeKpiRows, jobLane } from './kpiReport';
import { marginBasis } from './jobMarginView';
import { canViewFinancialMetrics } from '../utils/rbac';
import { formatINR } from '../utils/formatters';
import { setTestNow } from '../utils/systemClock';

const read = (rel: string) => readFileSync(join(import.meta.dirname, '..', '..', rel), 'utf8');
setTestNow(new Date('2026-12-28T10:00:00+05:30'));
let passed = 0, failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => { if (cond) { passed++; console.log(`ok - ${name}`); } else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); } };

const rateFor = (c: string) => (c === 'INR' ? 1 : c === 'USD' ? 90 : 0);
const line = (description: string, amount: number, currency = 'INR') => ({ description, quantity: 1, rate: amount, amount, currency, fxRate: currency === 'USD' ? 90 : 1, gstRate: 18 });
const inv = (id: string, shipmentId: string, lines: any[], more: any = {}) => ({ id, invoiceNumber: id, invoiceType: 'Tax Invoice', invoiceDate: '2026-11-10', dueDate: '2026-12-10', shipmentId, status: 'Sent', lineItems: lines, subtotal: lines.reduce((s, l) => s + l.amount * l.fxRate, 0), grandTotal: lines.reduce((s, l) => s + l.amount * l.fxRate * 1.18, 0), balanceDue: 0, billToPartyName: 'Asha Exports', ...more });
const bill = (id: string, shipmentId: string, head: string, amount: number, status = 'Approved', more: any = {}) => ({ id, billNumber: id, vendorName: 'V', shipmentId, currency: 'INR', amount, fxRate: 1, status, costCategory: head, ...more });
const job = (id: string, more: any = {}) => ({ id, jobType: 'Export', status: 'sailed', shipperName: 'Asha Exports', consigneeName: 'Gulf Foods', assignedTo: 'Riya', polName: 'Mundra', polCode: 'INMUN', podName: 'Jebel Ali', podCode: 'AEJEA', createdDate: '2026-11-05', roe: 90, containers: [{ equipmentType: '40HC' }], charges: [{ chargeName: 'Ocean Freight', category: 'Ocean Freight', amount: 1000, currency: 'USD', amountInINR: 90000 }, { chargeName: 'THC', category: 'THC', amount: 10000, currency: 'INR', amountInINR: 10000 }], ...more });

const st: any = {
  shipments: [
    job('P-1'),                                                              // all invoiced, all bills approved: Actual
    job('P-2'),                                                              // freight invoiced only: part estimate
    job('P-3', { totalCostINR: 60000 }),                                     // nothing yet: estimate
    job('P-4', { podName: 'Hamburg', podCode: 'DEHAM', shipperName: 'Bharat Tiles', assignedTo: 'Amit', createdDate: '2026-12-02', containers: [{ equipmentType: '45HC' }] }), // a loss
    job('P-5'),                                                              // credited, waiting for the new bill
    job('P-6', { jobType: 'Import', polName: 'Mundra', polCode: 'INMUN', originPortName: 'Shanghai', originPortCode: 'CNSHA', podName: 'Mundra', podCode: 'INMUN', consigneeName: 'Navlakhi Foods', charges: [], containers: [{ equipmentType: '20GP' }] }),
    job('P-7', { status: 'cancelled' }), job('P-8', { deleted_at: '2026-12-01' }), job('P-9', { deletedAt: '2026-12-01' }),
    job('P-10', { charges: [{ chargeName: 'Ocean Freight', category: 'Ocean Freight', amount: 500, currency: 'EUR' }], podName: 'Hamburg', podCode: 'DEHAM', createdDate: '2026-12-02' }), // no EUR rate
  ],
  invoices: [
    inv('I-1', 'P-1', [line('Ocean Freight', 1000, 'USD'), line('THC', 10000)]), inv('I-2', 'P-2', [line('Ocean Freight', 1000, 'USD')]),
    inv('I-4', 'P-4', [line('Ocean Freight', 1000, 'USD'), line('THC', 10000)]),
    inv('I-5', 'P-5', [line('Ocean Freight', 1000, 'USD'), line('THC', 10000)]), inv('CN-5', 'P-5', [line('Ocean Freight', 1000, 'USD'), line('THC', 10000)], { invoiceType: 'Credit Note', creditNoteForInvoiceId: 'I-5' }),
    inv('I-6', 'P-6', [line('Delivery Order Fee', 5000)]), inv('I-1D', 'P-1', [line('Ocean Freight', 9999, 'USD')], { status: 'Draft' }),
  ],
  vendorBills: [
    bill('B-1', 'P-1', 'Ocean Freight', 70000), bill('B-1b', 'P-1', 'THC', 8000), bill('B-2', 'P-2', 'Ocean Freight', 70000),
    bill('B-4', 'P-4', 'Ocean Freight', 130000), bill('B-4b', 'P-4', 'THC', 8000), bill('B-5', 'P-5', 'Ocean Freight', 70000), bill('B-6', 'P-6', 'Port Charges', 2000), bill('B-6x', 'P-6', 'Port Charges', 99999, 'Cancelled'),
  ],
  agentTransactions: [{ shipmentId: 'P-1', type: 'Debit', currency: 'USD', amount: 50, fxRate: 90, amountINR: 4500 }],
};
const pnl = (id: string, x = st) => computeJobPnl(x.shipments.find((j: any) => j.id === id), x.invoices, x.vendorBills, rateFor, { agentTx: x.agentTransactions });
const nInv = (id: string, x = st) => x.invoices.filter((i: any) => i.shipmentId === id && i.status !== 'Draft' && i.invoiceType !== 'Credit Note').length;
const strip = (id: string, x = st) => buildProfitStrip(pnl(id, x), nInv(id, x));
const report = (groupBy: any, more: any = {}, x = st) => buildProfitReport(x, { groupBy, rateFor, ...more });

// ── the strip on the job
{
  const p = pnl('P-1'), s = strip('P-1');
  ok('P-1 sell is the two invoice lines in INR (1,000 USD at 90 + 10,000)', p.totalRevenueINR === 100000, p.totalRevenueINR);
  ok('P-1 buy is the approved bills and the agent debit', p.effectiveCostINR === 82500, p.effectiveCostINR);
  ok('the strip shows exactly the P&L tab figures', s.sell === formatINR(p.totalRevenueINR) && s.buy === formatINR(p.effectiveCostINR) && s.profit === formatINR(p.marginINR) && s.pct === `${p.marginPercent}%`, s);
  ok('P-1 reads ₹1,00,000.00 / ₹82,500.00 / ₹17,500.00 / 17.5%', s.sell === '₹1,00,000.00' && s.buy === '₹82,500.00' && s.profit === '₹17,500.00' && s.pct === '17.5%', s);
  ok('everything invoiced and every bill approved: Actual', s.tag === 'Actual' && s.tone === 'good' && s.note === '');
  ok('a charge not invoiced yet: Part estimate', strip('P-2').tag === 'Part estimate');
  ok('nothing invoiced, no bill: Estimate', strip('P-3').tag === 'Estimate' && strip('P-3').profit === '₹40,000.00', strip('P-3'));
  const waiting = { ...st, vendorBills: [...st.vendorBills, bill('B-1c', 'P-1', 'THC', 500, 'Pending Approval')] };
  ok('one bill still waiting for approval: not Actual any more', strip('P-1', waiting).tag === 'Part estimate');
  const cancelled = { ...st, vendorBills: [...st.vendorBills, bill('B-1d', 'P-1', 'THC', 500, 'Cancelled')] };
  ok('a cancelled bill is nothing to wait for', strip('P-1', cancelled).tag === 'Actual');
  const l = strip('P-4');
  ok('a loss is marked, with the biggest cost named', l.tone === 'loss' && l.note === 'Loss. Biggest cost: Ocean Freight ₹1,30,000.00' && l.profit === '-₹38,000.00', l);
  const c = strip('P-5');
  ok('a credited job shows no false loss: it asks for the new invoice', c.tone === 'wait' && c.profit === '—' && c.pct === '—' && /credited/.test(c.note), c);
  const r = strip('P-10');
  ok('a missing rate is said, not guessed', /Rate not set for EUR/.test(r.note) && r.tone === 'wait', r);
  const e = buildProfitStrip(computeJobPnl({ id: 'X', containers: [], charges: [] } as any, [], [], rateFor), 0);
  ok('a job with no charges shows dashes, not zeros', e.empty && e.sell === '—' && e.buy === '—' && e.profit === '—' && e.pct === '—', e);
  ok('the tab and the strip use the same estimate rule', marginBasis(pnl('P-2'), 1) === 'Mixed');
}

// ── the report
{
  const { rows, total } = report('lane');
  ok('lanes are port of loading to port of discharge', rows.some(r => r.label === 'Mundra (INMUN) → Jebel Ali (AEJEA)') && rows.some(r => r.label === 'Mundra (INMUN) → Hamburg (DEHAM)'), rows.map(r => r.label));
  ok('an import lane starts at its origin port abroad', rows.some(r => r.label === 'Shanghai (CNSHA) → Mundra (INMUN)'));
  ok('the lane of a job written in another case is the same lane', (() => { const x = report('lane', {}, { ...st, shipments: [job('A'), job('B', { polName: 'MUNDRA', podName: 'JEBEL ALI' })] }); return x.rows.length === 1 && x.rows[0].jobs === 2; })());
  ok('cancelled and deleted jobs are in no figure', total.jobs === 7, total.jobs);
  ok('TEU: 45-foot counts 2, 20-foot 1', total.teu === 2 * 6 + 1, total.teu);
  for (const g of ['month', 'customer', 'salesperson', 'lane']) { const t = report(g).total; ok(`by ${g}: the same totals`, t.jobs === total.jobs && t.sellINR === total.sellINR && t.buyINR === total.buyINR && t.profitINR === total.profitINR, t); }
  ok('sell less buy is the profit on every line and in total', [...rows, total].every(r => r.sellINR - r.buyINR === r.profitINR));
  const want = ['P-1', 'P-2', 'P-3', 'P-4', 'P-6', 'P-10'].map(id => pnl(id));
  ok('the total is the sum of the job strips (the credited job left out, and said)', total.profitINR === want.reduce((s, p) => s + p.marginINR, 0) && total.rebillJobs === 1 && profitNotes(total).some(t => /1 job waits for a new invoice/.test(t)), [total, profitNotes(total)]);
  ok('best profit first', rows.every((r, i) => i === 0 || rows[i - 1].profitINR >= r.profitINR));
  ok('months in calendar order', report('month').rows.map(r => r.label).join() === 'Nov 2026,Dec 2026');
  const one = report('customer', { from: '2026-11-01', to: '2026-11-30' }, { ...st, shipments: [st.shipments[0]] });
  ok('one job: strip = report line', formatINR(one.rows[0].profitINR) === strip('P-1').profit && one.rows[0].pct === strip('P-1').pct);
  const lines = profitJobLines(one.rows[0].jobIds, st, rateFor);
  ok('one job: strip = the job line behind the report', lines.length === 1 && formatINR(lines[0].sellINR) === strip('P-1').sell && formatINR(lines[0].buyINR) === strip('P-1').buy && lines[0].pct === strip('P-1').pct && lines[0].basis === 'Actual', lines);
  ok('date range is inclusive on both days', report('month', { from: '2026-12-02', to: '2026-12-02' }).total.jobs === 2 && report('month', { from: '2026-12-03' }).total.jobs === 0);
  ok('export / import filter', report('month', { jobType: 'Import' }).total.jobs === 1 && report('month', { jobType: 'Export' }).total.jobs === 6);
  const carrierOf = (s: any) => (s.id === 'P-1' ? 'MSC' : 'CMA CGM');
  ok('line filter', report('month', { carrier: 'MSC', carrierOf }).total.jobs === 1);
  ok('the filter is written out', profitFilterText({ from: '2026-11-01', to: '2026-11-30', jobType: 'Export', carrier: 'MSC' }) === 'Booked 01-Nov-2026 to 30-Nov-2026 · Export jobs · MSC' && profitFilterText({}) === 'All bookings · Export and import · All lines');
  ok('no sell: no percentage', pctText(-500, 0) === '—');
  const kpi = computeKpiRows(st.shipments, st.invoices, [], st.vendorBills, { groupBy: 'customer', rateFor, agentTx: st.agentTransactions });
  ok('the KPI tab margin is the same figure', kpi.reduce((s, r) => s + r.grossMarginINR, 0) === total.profitINR);
  ok('the lane of the job page reads the same', jobLane(st.shipments[0]) === 'Mundra (INMUN) → Jebel Ali (AEJEA)');
}

// ── the Excel
{
  const now = new Date('2026-12-28T10:00:00+05:30'); const o: any = { groupBy: 'lane', rateFor }; const r = report('lane');
  const bytes = buildProfitWorkbook(r, o, 'Alpha Test Lines', now); const text = new TextDecoder().decode(bytes);
  if (process.env.XLSX_OUT) writeFileSync(process.env.XLSX_OUT, bytes);
  const numbers = [...text.matchAll(/<c r="([A-G])(\d+)" s="\d+"><v>([-\d.]+)<\/v>/g)].map(m => [m[1] + m[2], Number(m[3])] as const); const at = (ref: string) => numbers.find(n => n[0] === ref)?.[1];
  const last = 5 + r.rows.length;
  ok('Excel: same columns as the screen', ['Lane', 'Jobs', 'TEU', 'Sell (INR)', 'Buy (INR)', 'Profit (INR)', 'Margin %'].every(h => text.includes(`>${h}<`)));
  ok('Excel: every line equals the screen', r.rows.every((x, i) => at(`B${5 + i}`) === x.jobs && at(`D${5 + i}`) === x.sellINR && at(`E${5 + i}`) === x.buyINR && at(`F${5 + i}`) === x.profitINR));
  ok('Excel: the total line equals the screen', at(`D${last}`) === r.total.sellINR && at(`F${last}`) === r.total.profitINR);
  ok('Excel: amounts are numbers with Indian commas', text.includes('formatCode="[&gt;=10000000]##\\,##\\,##\\,##0.00;[&gt;=100000]##\\,##\\,##0.00;##,##0.00"'));
  ok('Excel: file name', profitFileName('lane', now) === 'Profit_by_lane_2026-12-28.xlsx');
}

// ── empty company, roles, wiring, speed
{
  const e = report('lane', {}, {}); const text = new TextDecoder().decode(buildProfitWorkbook(e, { groupBy: 'lane', rateFor }, '', new Date()));
  ok('empty company: no rows, zero totals, no NaN', e.rows.length === 0 && e.total.jobs === 0 && e.total.pct === '—' && !/NaN|undefined/.test(JSON.stringify(e) + text));
  ok('Super Admin and Finance see profit; Ops, Sales and Customer do not', ['super_admin', 'finance'].every(r => canViewFinancialMetrics(r)) && ['operations', 'sales', 'customer', '', undefined].every(r => !canViewFinancialMetrics(r as any)));
  const page = read('src/pages/shipments/ShipmentDetailPage.tsx');
  ok('the strip is drawn only for roles that may see money, from the P&L object of the tab', /canViewFinancialMetrics\(currentUser\.role\) && <JobProfitStrip strip=\{buildProfitStrip\(unifiedPnl, jobInvoiceCount\)\}/.test(page) && (page.match(/computeJobPnl\(/g) || []).length === 1);
  const rep = read('src/pages/reports/ReportsPage.tsx');
  ok('the money reports are hidden from a role without money rights', /MONEY_REPORTS/.test(rep) && /canViewFinancialMetrics\(currentUser\?\.role\)/.test(rep));
  const jobs = Array.from({ length: 500 }, (_, i) => job(`S-${i}`, { shipperName: `Customer ${i % 60}` })); const invoices = Array.from({ length: 3000 }, (_, i) => inv(`SI-${i}`, `S-${i % 500}`, [line('Ocean Freight', 1000, 'USD'), line('THC', 10000)])); const bills = Array.from({ length: 1000 }, (_, i) => bill(`SB-${i}`, `S-${i % 500}`, 'Ocean Freight', 70000));
  const t0 = performance.now(); const big = report('customer', {}, { shipments: jobs, invoices, vendorBills: bills }); const ms = performance.now() - t0;
  ok(`500 jobs, 3,000 invoices: ${ms.toFixed(0)} ms (under 1 second)`, big.total.jobs === 500 && ms < 1000, ms);
}
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
