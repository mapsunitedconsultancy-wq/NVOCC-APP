/** Fix 14 T6: the quick look-ups give exactly the answers of reading whole lists, and a big company's figures are worked out fast. */
import { candidates, rememberText } from './listIndex';
import { fixtureCompany, BIG } from '../../scripts/e2e/fixtureCompany';
import { buildJobTracking, resolveJobCarrier } from './trackingMilestones';
import { buildActiveFleetContainers, fleetRowDnD } from './containerFleet';
import { ddInvoicesFor, ddBillingClocks, ddBoxBilling } from './ddInvoice';
import { creditedTotalINR } from './creditNotes';
import { findJobSailing } from './sailingKey';
import { vgmKgForContainer } from './printFacts';
import { formatSystemTime, getSystemDateISO, formatFullDate } from '../utils/systemClock';
import { formatINR } from '../utils/formatters';
let pass = 0, fail = 0;
const ok = (name: string, c: unknown, extra?: unknown) => { if (c) pass++; else { fail++; console.error('FAIL', name, extra ?? ''); } };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ---- the clock: the sum against the calendar of the browser, over 80 years, every hour and the day edges
const slow = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
let clockBad = '';
for (let t = Date.UTC(1946, 0, 2); t < Date.UTC(2060, 0, 1); t += 3_599_917 * 113) {
  const d = new Date(t); const p = Object.fromEntries(slow.formatToParts(d).map(x => [x.type, x.value]));
  if (`${getSystemDateISO(d)} ${formatSystemTime(d, true)}` !== `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`) { clockBad = d.toISOString(); break; }
}
ok('IST date and time equal the browser calendar', !clockBad, clockBad);
ok('11:59 PM and 12:00 AM IST fall on their own days', getSystemDateISO(new Date('2026-12-28T18:29:59Z')) === '2026-12-28' && getSystemDateISO(new Date('2026-12-28T18:30:00Z')) === '2026-12-29');
ok('the weekday is right', formatFullDate(new Date('2026-12-28T06:00:00Z')).startsWith('Monday'));
ok('money text is unchanged', formatINR(-1234567.5) === '-₹12,34,567.50' && formatINR(NaN) === '₹0.00' && formatINR(0) === '₹0.00');

// ---- look-ups: same records, same order; short list, new list, longer list
const list = Array.from({ length: 200 }, (_, i) => ({ id: i, k: `k${i % 7}`, j: `j${i % 5}` }));
const viaIndex = candidates(list, 'kj', x => [x.k, x.j], ['k3', 'j2']).filter(x => x.k === 'k3' || x.j === 'j2');
ok('two keys: same records in the same order', same(viaIndex, list.filter(x => x.k === 'k3' || x.j === 'j2')));
ok('nothing found is an empty list', candidates(list, 'kj', x => [x.k, x.j], ['', 'zz']).length === 0 && candidates(null, 'x', () => [], ['a']).length === 0);
list.push({ id: 200, k: 'k3', j: 'j9' });
ok('a list that grew is read again', candidates(list, 'kj', x => [x.k, x.j], ['k3']).some(x => x.id === 200));
let runs = 0; const r = rememberText(s => { runs++; return s.toUpperCase(); });
ok('remembered text', r('ab') === 'AB' && r('ab') === 'AB' && r('') === '' && runs === 2);

// ---- a big company: every answer equals the answer from a short list holding only that job's own neighbours (never indexed)
const today = new Date(2026, 11, 28); const c = fixtureCompany('2026-12-28', BIG) as Record<string, any[]>;
const ctx = { hbls: c.hbls, vgms: c.vgmDeclarations, sailings: c.sailings, containers: c.managedContainers || [], deliveryOrders: c.deliveryOrders || [], today };
/** the same list, cut into pieces too short to be indexed, answers put together by "reading everything" */
const fullRead = <T,>(xs: T[], keep: (x: T) => boolean) => (xs || []).filter(keep);
const jobs = c.shipments!; let bad = '';
for (let i = 0; i < jobs.length && !bad; i += 9) {
  const job = jobs[i]!; const nos = new Set((job.containers || []).map((b: any) => b.containerNumber));
  const near = { hbls: fullRead(ctx.hbls!, (h: any) => h.shipmentId === job.id || h.hblNumber === job.hblNo), vgms: fullRead(ctx.vgms!, (v: any) => v.shipmentId === job.id), sailings: fullRead(ctx.sailings!, (s: any) => s.vesselName === job.vesselName || s.id === job.sailingId),
    containers: fullRead(ctx.containers, (b: any) => b.shipmentId === job.id || nos.has(b.containerNumber)), deliveryOrders: fullRead(ctx.deliveryOrders, (d: any) => d.shipmentId === job.id || d.blNumber === job.hblNo), today };
  if (!same(buildJobTracking(job, ctx), buildJobTracking(job, near))) bad = `tracking ${job.id}`;
  if (findJobSailing(job, ctx.sailings) !== findJobSailing(job, near.sailings)) bad = `sailing ${job.id}`;
  const nearMbls = fullRead(c.mbls!, (m: any) => m.shipmentId === job.id || m.mblNumber === job.mblNo || (m.linkedHbls || []).some((h: string) => near.hbls.some((x: any) => x.hblNumber === h)) || (m.containerNumbers || []).some((n: string) => nos.has(n)));
  if (!same(resolveJobCarrier(job, c.mbls, c.hbls, c.sailings), resolveJobCarrier(job, nearMbls, near.hbls, near.sailings))) bad = `carrier ${job.id}`;
  for (const b of job.containers || []) if (vgmKgForContainer(c.vgmDeclarations, b.containerNumber, job.id) !== vgmKgForContainer(near.vgms, b.containerNumber, job.id)) bad = `vgm ${b.containerNumber}`;
}
ok('steps, sailing, line and VGM of a job are the same', !bad, bad);
const credits = c.invoices!.filter(x => x.invoiceType === 'Credit Note');
ok('credited total is the same', c.invoices!.every(v => creditedTotalINR(v as any, c.invoices as any) === (v.invoiceType === 'Credit Note' ? 0 : credits.filter(x => x.status !== 'Cancelled' && (x.creditNoteForInvoiceId === v.invoiceNumber || x.creditNoteForInvoiceId === v.id)).reduce((s, x) => s + Number(x.grandTotal || 0), 0))));

const t0 = performance.now();
const fleet = buildActiveFleetContainers(jobs as any, (c.managedContainers || []) as any, c.ddTariffs as any, c.mbls, c.hbls, c.sailings, { today, vgms: c.vgmDeclarations });
const t1 = performance.now();
for (const row of fleet) { fleetRowDnD(row, jobs as any, c.ddTariffs as any, { sailings: c.sailings, today }); ddBoxBilling(row as any, ddBillingClocks(row as any, jobs, c.ddTariffs as any, { sailings: c.sailings, today } as any), c.invoices!); }
const t2 = performance.now(); for (const j of jobs) buildJobTracking(j, ctx); const t3 = performance.now();
ok('every box is in the fleet once', fleet.length > 1500 && new Set(fleet.map(f => f.id)).size === fleet.length, fleet.length);
const dd = c.invoices!.filter(i => i.ddContainerNumber);
ok('D&D bills of a box are the same', dd.every(i => same(ddInvoicesFor(c.invoices!, i.ddContainerNumber), dd.filter(x => x.status !== 'Cancelled' && x.invoiceType !== 'Credit Note' && x.ddTo && x.ddContainerNumber === i.ddContainerNumber))));
console.log(`fleet of ${fleet.length} boxes ${Math.round(t1 - t0)} ms, D&D and billing ${Math.round(t2 - t1)} ms, steps of ${jobs.length} jobs ${Math.round(t3 - t2)} ms`);
ok('the fleet is built in under 1.5 s', t1 - t0 < 1500, t1 - t0); ok('D&D of the fleet in under 1.5 s', t2 - t1 < 1500, t2 - t1); ok('steps of 500 jobs in under 0.5 s', t3 - t2 < 500, t3 - t2);
console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
