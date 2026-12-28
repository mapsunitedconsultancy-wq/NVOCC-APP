/** Fix 14 N4: the free-time countdown. Same days and same money as the fleet table, the job page and the D&D invoice. Run: npx tsx src/lib/fix14-n4.test.ts */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildFreeTime, buildFreeTimeWarnings, filterFreeTime, nearFreeTimeEnd, nextRateText } from './freeTime';
import { buildActiveFleetContainers, fleetRowDnD, jobBoxClocks, summarizeFleetRisk } from './containerFleet';
import { getFleetShipments } from './jobPnl';
import { computeDnD, setDdExchangeRate } from './ddTariffs';
import { ddBillingClocks, ddBoxBilling } from './ddInvoice';
import { chaseLogRow } from './cutoffBoard';
import { effectiveTemplates, resetTemplate, withTemplate, DEFAULT_WA_TEMPLATES } from './waTemplates';
import { teuOf } from './slotPurchases';
import { canAccessModule } from '../utils/rbac';
import { setTestNow } from '../utils/systemClock';
import { getToday } from './time';

const read = (rel: string) => readFileSync(join(import.meta.dirname, '..', '..', rel), 'utf8');
setTestNow(new Date('2026-12-28T10:00:00+05:30')); const TODAY = getToday();
let passed = 0, failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => { if (cond) { passed++; console.log(`ok - ${name}`); } else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); } };

const tariff = (id: string, line: string, direction: string, more: any = {}): any => ({ id, line, port: 'INMUN', size: '40', direction, currency: 'INR', freeDays: 7, slabs: [{ fromDay: 1, toDay: 7, ratePerDay: 2000 }, { fromDay: 8, toDay: null, ratePerDay: 4000 }], ...more });
const tariffs = [tariff('t1', 'MAEU', 'Import Demurrage'), tariff('t2', 'MAEU', 'Export Detention'), tariff('t3', 'HLCU', 'Import Demurrage', { currency: 'USD', slabs: [{ fromDay: 1, toDay: null, ratePerDay: 50 }] })];
const imp = (id: string, box: string, arrived: string, more: any = {}): any => ({ id, jobType: 'Import', status: 'discharged', carrierName: 'Maersk', carrierScac: 'MAEU', polCode: 'CNSHA', podCode: 'INMUN', podName: 'Mundra', shipperId: 'S1', shipperName: 'Overseas Shipper', consigneeId: 'C1', consigneeName: 'Navlakhi Foods', actualArrival: arrived, eta: arrived, containers: [{ id: `${id}-c`, containerNumber: box, equipmentType: "40'HC" }], ...more });
const jobs: any[] = [
  imp('J-1', 'MSKU1000001', '2026-12-28'),                    // arrived today: day 1
  imp('J-2', 'MSKU1000002', '2026-12-22'),                    // last free day today
  imp('J-3', 'MSKU1000003', '2026-12-21'),                    // free time over since today
  imp('J-4', 'MSKU1000004', '2026-12-18'),                    // 3 full days over at 2,000
  imp('J-5', 'MSKU1000005', '2026-12-11'),                    // 10 over: 7 x 2,000 + 3 x 4,000
  imp('J-6', 'MSKU1000006', '2026-12-10', { carrierName: 'Other Line', carrierScac: 'OTHR', consigneeId: 'C2', consigneeName: 'Rann Traders' }), // no rate
  imp('J-7', 'HLXU1000007', '2026-12-19', { carrierName: 'Hapag-Lloyd', carrierScac: 'HLCU', consigneeId: 'C2', consigneeName: 'Rann Traders' }), // USD rate, 2 days over
  imp('J-8', 'MSKU1000008', '', { actualArrival: '', eta: '2027-01-10', status: 'sailed' }), // not arrived
  { id: 'J-9', jobType: 'Export', status: 'pickup_scheduled', carrierName: 'Maersk', carrierScac: 'MAEU', polCode: 'INMUN', podCode: 'AEJEA', shipperId: 'S9', shipperName: 'Asha Exports', consigneeName: 'Gulf Foods', emptyPickupDate: '2026-12-24', containers: [{ id: 'J-9-c', containerNumber: 'MSKU1000009', equipmentType: "45'HC" }] },
  imp('J-10', 'MSKU1000010', '2026-12-01', { deletedAt: '2026-12-20' }),
];
// the box of J-5 went out; a second one on J-4's job came back empty
const managed: any[] = [
  { id: 'J-11-c', containerNumber: 'MSKU1000011', shipmentId: 'J-11', direction: 'Import', currentStage: 'EMPTY RETURNED', carrierScac: 'MAEU', carrierName: 'Maersk', equipmentType: "40'HC", stageHistory: [{ stage: 'EMPTY RETURNED', timestamp: '2026-12-20 10:00' }], alertsSent: [] },
];
jobs.push(imp('J-11', 'MSKU1000011', '2026-12-05'));
setDdExchangeRate(90, '27-Dec-2026');
const fleet = buildActiveFleetContainers(getFleetShipments(jobs, managed), managed, tariffs, [], [], [], { today: TODAY });
const rows = buildFreeTime(fleet, jobs, tariffs, { today: TODAY }); const row = (n: number) => rows.find(r => r.box.endsWith(String(1000000 + n)))!;

// ── days
ok('arrival day is day 1: arrived today, 7 free days, free until 03-Jan', row(1).daysLeft === 7 && row(1).daysUsed === 0 && /^03-Jan-2027$/i.test(row(1).lastFreeDay) && row(1).group === 'Safe', row(1));
ok('the last free day is Critical and says so', row(2).group === 'Critical' && row(2).leftText === 'Last free day today' && /^28-Dec-2026$/i.test(row(2).lastFreeDay), row(2));
ok('the day after is Overdue, nothing charged for a day that is not over', row(3).group === 'Overdue' && row(3).leftText === 'Free time over' && row(3).chargeINR === 0, row(3));
ok('3 days over at the first rate', row(4).leftText === '3 days over' && row(4).chargeINR === 6000 && row(4).chargeText === '₹6,000', row(4));
ok('10 days over runs into the second rate', row(5).chargeINR === 7 * 2000 + 3 * 4000, row(5).chargeINR);
ok('a box not arrived yet is not in the list', !row(8)); ok('a box that came back is not in the list (the clock stopped)', !row(11)); ok('a deleted job is not in the list', !row(10));
ok('an export box counts from the empty pick-up', row(9)?.direction === 'Export' && row(9).clock === 'Export detention' && row(9).customer === 'Asha Exports', row(9));
ok('a 45-foot box is 2 TEU and has a normal countdown', teuOf("45'HC") === 2 && typeof row(9)?.daysLeft === 'number');

// ── next rate
ok('still free: the first rate and the day it starts', /^₹2,000 a day from 04-Jan-2027$/i.test(row(1).nextRate), row(1).nextRate);
ok('free time over: the first rate starts today', /^₹2,000 a day from 28-Dec-2026$/i.test(row(3).nextRate), row(3).nextRate);
ok('in the first rate: when the higher one starts', /^₹4,000 a day from 01-Jan-2027$/i.test(row(4).nextRate), row(4).nextRate);
ok('in the last rate: the rate of today', row(5).nextRate === '₹4,000 a day now', row(5).nextRate);
ok('the change days are the days the charge itself changes', (() => { const on = (d: string) => fleetRowDnD(fleet.find(c => c.containerNumber.endsWith('1000004'))!, jobs, tariffs, { today: new Date(`${d}T00:00:00`) }).accruedChargesINR; return on('2027-01-01') - on('2026-12-31') === 2000 && on('2027-01-02') - on('2027-01-01') === 4000; })());

// ── money in the rate's own currency; no rate is never zero
ok('a USD rate shows dollars and rupees', row(7).chargeText === 'USD 100 (₹9,000)' && row(7).chargeINR === 9000, row(7));
ok('no rate: said in words, no zero, last in the list', row(6).group === 'No rate' && row(6).problem === 'No D&D rate for this line' && row(6).chargeText === '—' && row(6).daysLeft === null && rows[rows.length - 1] === row(6), row(6));
setDdExchangeRate(0, ''); const noFx = buildFreeTime(buildActiveFleetContainers(getFleetShipments(jobs, managed), managed, tariffs, [], [], [], { today: TODAY }), jobs, tariffs, { today: TODAY }).find(r => r.box === 'HLXU1000007')!;
ok('USD rate but no exchange rate: a dash and what to do, never ₹0', noFx.chargeText === '—' && /USD rate/.test(noFx.problem) && noFx.nextRate === '—', noFx); setDdExchangeRate(90, '27-Dec-2026');

// ── order, counts, filters
const left = rows.filter(r => r.daysLeft !== null).map(r => r.daysLeft!);
ok('closest to running out first, the most overdue on top', left.every((n, i) => !i || left[i - 1]! <= n) && rows[0] === row(5), left);
const sum = summarizeFleetRisk(fleet, jobs, tariffs, { today: TODAY });
ok('the same Overdue and Critical counts as the cards on top and the Dashboard', nearFreeTimeEnd(rows).length === sum.overdue + sum.critical && sum.overdue === 4 && sum.critical === 1, [nearFreeTimeEnd(rows).length, sum.overdue, sum.critical]);
ok('and the same money as the exposure card', rows.reduce((n, r) => n + r.chargeINR, 0) === sum.exposureINR && sum.exposureINR > 0, sum.exposureINR);
ok('filters: group, line, customer, direction, box typed with a space', filterFreeTime(rows, { group: 'Overdue' }).length === 4 && filterFreeTime(rows, { line: row(7).line }).length === 1 && filterFreeTime(rows, { customer: 'Rann Traders' }).length === 2 && filterFreeTime(rows, { direction: 'Export' }).length === 1 && filterFreeTime(rows, { search: 'msku 1000004' }).length === 1);

// ── the job page and the D&D invoice say the same
for (const r of rows) {
  const job = jobs.find(j => j.id === r.jobId); const page = jobBoxClocks(job, managed, tariffs, [], [], [], { today: TODAY }).boxes[0]!; const box = fleet.find(c => c.id === r.id)!;
  ok(`${r.box}: job page has the same days and charge`, page.dd.accruedChargesINR === r.chargeINR && page.dd.daysUsed === r.daysUsed && page.dd.freeDays === r.freeDays && page.group === r.group);
  const bill = ddBoxBilling(box as any, ddBillingClocks(box as any, jobs, tariffs, { today: TODAY }), []);
  ok(`${r.box}: D&D invoice has the same charge (${r.chargeText})`, Math.round(bill.toBill) === r.chargeINR, [bill.toBill, r.chargeINR]);
}
ok('that comparison was made with real money in it', rows.filter(r => r.chargeINR > 0).length === 3);

// ── the warning
{
  const parties = [{ id: 'C1', name: 'Navlakhi Foods', primaryContactName: 'Contact One', phone: '9800000001', email: 'one@example.test' }, { id: 'C2', name: 'Rann Traders', phone: '9800000002' }, { id: 'S9', name: 'Asha Exports', deleted_at: '2026-12-01', phone: '9800000003' }] as any[];
  const all = buildFreeTimeWarnings(rows, parties, effectiveTemplates(null), 'Demo Line'); const one = all.find(m => m.partyName === 'Navlakhi Foods')!;
  ok('one message per customer', all.length === 3 && new Set(all.map(m => m.key)).size === 3, all.map(m => m.partyName));
  ok('with all their boxes, days and charge', ['MSKU1000001', 'MSKU1000002', 'MSKU1000003', 'MSKU1000004', 'MSKU1000005'].every(b => one.text.includes(b)) && one.text.includes('₹26,000') && one.text.includes('Demo Line') && one.text.startsWith('Dear Contact One'), one.text);
  ok('no other customer\'s box in it', !one.text.includes('1000007') && !one.text.includes('1000009')); ok('no holes in the text', all.every(m => !/undefined|NaN|\[missing|—/.test(m.text)));
  ok('a box without a rate is not put to the customer', !all.some(m => m.text.includes('1000006')));
  ok('drafts only: links to open, logged as Draft with its template', one.waLink.startsWith('https://wa.me/919800000001') && one.mailLink.startsWith('mailto:one@example.test') && chaseLogRow(one, 'WhatsApp').status === 'Draft' && chaseLogRow(one, 'WhatsApp').templateKey === 'free_time_warning');
  ok('only the customers asked for', buildFreeTimeWarnings(rows, parties, effectiveTemplates(null), 'X', new Set(['C1'])).length === 1);
  ok('a removed party gives no phone number', all.find(m => m.partyName === 'Asha Exports')!.phone === '');
  const saved = DEFAULT_WA_TEMPLATES.map(t => ({ ...t })); ok('a company with its own saved messages gets the new one too', effectiveTemplates(saved).some(t => t.id === 'free_time_warning') && effectiveTemplates(null).some(t => t.id === 'free_time_warning'));
  const mine = withTemplate(saved, { ...effectiveTemplates(null).find(t => t.id === 'free_time_warning')!, text: 'Hello {contact}: {items}' }); ok('the company can change its wording, and reset it', buildFreeTimeWarnings(rows, parties, effectiveTemplates(mine), 'X')[0]!.text.startsWith('Hello ') && resetTemplate(mine, 'free_time_warning').find(t => t.id === 'free_time_warning')!.text.startsWith('Dear '));
}

// ── empty company, roles, wiring
ok('empty company: empty list, no crash', buildFreeTime([], [], []).length === 0 && buildFreeTimeWarnings([], [], [], '').length === 0);
ok('a clock with no slabs has no next rate', nextRateText(computeDnD('none', {})) === '—');
ok('Operations, Finance and Super Admin have the page as before; Sales and Customer do not', ['operations', 'super_admin'].every(r => canAccessModule(r as any, 'container_control')) && ['sales', 'customer'].every(r => !canAccessModule(r as any, 'container_control')));
{
  const lib = read('src/lib/freeTime.ts'), page = read('src/pages/container-control/ContainerControlPage.tsx');
  ok('no second clock: the library only reads the shared one', !/daysBetween|chargeForDays|getTime\(\)/.test(lib)); ok('the page passes the clocks of the fleet table', /buildFreeTime\(activeFleetContainers, shipments, ddTariffs, \{[^}]*byRowId: dndByContainerId/.test(page));
  ok('no made-up counts on the tabs or cards', !/10 Carriers|12 CFS (yards|Tariffs|tariff)|5 Buckets\)?:|LIVE MODULE|[Aa]utomated WhatsApp/.test(page)); ok('no division by a missing dollar rate', /ddFx\.rate > 0 \?/.test(page));
}
console.log(`\n${passed} passed, ${failed} failed`); if (failed) process.exit(1);
