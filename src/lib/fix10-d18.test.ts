/**
 * Fix 10 — D18 KPI dashboard: grouping, metrics, CSV. Run: npx tsx src/lib/fix10-d18.test.ts
 */
import { computeKpiRows, kpiCsvRows, KPI_CSV_HEADERS, jobCustomer } from './kpiReport';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const jobs: any[] = [
  { id: 'J1', jobType: 'Export', shipperName: 'Tapi Chem', consigneeName: 'Buyer A', assignedTo: 'Riya', createdDate: '05-Jan-2026', containers: [{ equipmentType: '40HC' }], charges: [{ chargeName: 'Ocean Freight', amount: 100000, currency: 'INR' }], totalRevenueINR: 100000 },
  { id: 'J2', jobType: 'Import', shipperName: 'Seller B', consigneeName: 'Navlakhi Foods', assignedTo: 'Riya', createdDate: '20-Jan-2026', containers: [{ equipmentType: '20GP' }], charges: [], totalRevenueINR: 0 },
  { id: 'J3', jobType: 'Export', shipperName: 'Tapi Chem', consigneeName: 'Buyer C', assignedTo: 'Amit', createdDate: '10-Feb-2026', containers: [{ equipmentType: '40HC' }], charges: [], totalRevenueINR: 0 },
];
const invoices: any[] = [
  { id: 'I1', invoiceNumber: 'MT/1', invoiceType: 'Tax Invoice', invoiceDate: '06-Jan-2026', dueDate: '20-Jan-2026', shipmentId: 'J1', billToPartyName: 'Tapi Chem', grandTotal: 118000, amountPaid: 118000, balanceDue: 0, status: 'Paid', receiptDate: '16-Jan-2026' },
  { id: 'I2', invoiceNumber: 'MT/2', invoiceType: 'Tax Invoice', invoiceDate: '21-Jan-2026', dueDate: '01-Jan-2020', shipmentId: 'J2', billToPartyName: 'Navlakhi Foods', grandTotal: 59000, amountPaid: 0, balanceDue: 59000, status: 'Overdue' },
  { id: 'I3', invoiceNumber: 'MT/3', invoiceType: 'Tax Invoice', invoiceDate: '22-Jan-2026', dueDate: '05-Feb-2026', shipmentId: 'J2', billToPartyName: 'Navlakhi Foods', grandTotal: 11800, amountPaid: 11800, balanceDue: 0, status: 'Paid', receiptDate: '30-Jan-2026', ddContainerNumber: 'ABCU1' },
  { id: 'I4', invoiceNumber: 'MT/4', invoiceType: 'Tax Invoice', invoiceDate: '07-Jan-2026', dueDate: '20-Jan-2026', shipmentId: 'J1', billToPartyName: 'Tapi Chem', grandTotal: 5000, amountPaid: 0, balanceDue: 5000, status: 'Draft' },
];
const quotes: any[] = [
  { id: 'Q1', quoteNumber: 'Q1', customerName: 'Tapi Chem', status: 'Converted', createdDate: '02-Jan-2026' },
  { id: 'Q2', quoteNumber: 'Q2', customerName: 'Tapi Chem', status: 'Declined', createdDate: '03-Jan-2026' },
  { id: 'Q3', quoteNumber: 'Q3', customerName: 'Buyer C', status: 'Accepted', createdDate: '11-Feb-2026' },
];

console.log('D18 — jobCustomer');
ok('export → shipper', jobCustomer(jobs[0]) === 'Tapi Chem');
ok('import → consignee', jobCustomer(jobs[1]) === 'Navlakhi Foods');

console.log('D18 — group by month');
const byMonth = computeKpiRows(jobs, invoices, quotes, [], { groupBy: 'month', rateFor: () => 90 });
const jan = byMonth.find(r => r.label === 'Jan 2026')!;
ok('Jan has 2 jobs', jan.jobs === 2);
ok('Jan TEU = 3 (40HC + 20GP)', jan.teu === 3);
ok('Jan revenue counts issued only (118000+59000+11800, not the draft)', jan.revenueINR === 118000 + 59000 + 11800);
ok('Jan D&D billed = 11800', jan.ddBilledINR === 11800);
ok('Jan D&D collected = 11800', jan.ddCollectedINR === 11800);
ok('Jan overdue = 59000', jan.overdueReceivableINR === 59000);
ok('Jan avg days to collect = (10+8)/2 = 9', jan.avgDaysToCollect === 9);
ok('Jan quote win rate = 50% (1/2)', jan.quoteWinRate === 50);
ok('months sorted ascending', byMonth[0].label === 'Jan 2026' && byMonth[1].label === 'Feb 2026');

console.log('D18 — group by salesperson');
const bySales = computeKpiRows(jobs, invoices, quotes, [], { groupBy: 'salesperson', rateFor: () => 90 });
const riya = bySales.find(r => r.label === 'Riya')!;
ok('Riya has 2 jobs', riya.jobs === 2);
ok('salesperson has no quote win rate (quotes carry no salesperson)', riya.quoteWinRate === null);

console.log('D18 — group by customer + date filter');
const byCust = computeKpiRows(jobs, invoices, quotes, [], { groupBy: 'customer', rateFor: () => 90 });
ok('Tapi Chem row exists', byCust.some(r => r.label === 'Tapi Chem'));
const febOnly = computeKpiRows(jobs, invoices, quotes, [], { groupBy: 'month', from: '2026-02-01', to: '2026-02-28', rateFor: () => 90 });
ok('date filter keeps only Feb', febOnly.length === 1 && febOnly[0].label === 'Feb 2026');

console.log('D18 — csv');
const csv = kpiCsvRows(byMonth);
ok('CSV header count matches a row', KPI_CSV_HEADERS.length === csv[0].length);
ok('blank avg/win shown as empty string', kpiCsvRows([{ ...jan, avgDaysToCollect: null, quoteWinRate: null }])[0].includes(''));

console.log('D18 — wiring');
const page = read('src/pages/reports/ReportsPage.tsx');
ok('Reports has a KPI tab', /data-kpi-report/.test(page) && /label: 'KPIs'/.test(page));
ok('KPI group toggles present', /data-kpi-group/.test(page));

console.log(`\nfix10-d18: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
