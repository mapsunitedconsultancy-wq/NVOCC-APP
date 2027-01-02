/** Fix 16 1.4: the ONE price finder. Run: npx tsx src/lib/fix16-1.4.test.ts */
import { priceLinesFor, priceContextOfJob, priceTotals, toJobCharge, toQuoteLine, toBookingLine, toInvoiceLine, toArrivalNoticeCharge, fillEmptyLines, type PriceContext, type PriceState } from './priceFinder';
import type { TariffRate, CustomerRate } from './tariff';

let pass = 0, fail = 0; const ok = (n: string, c: unknown, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };

const cm = [
  { id: 'h1', code: 'OFR', name: 'Ocean Freight', category: 'Ocean Freight', sacCode: '996521', gstRate: 5, defaultCurrency: 'USD', defaultRate: 0, exportZeroRatedUnderLut: true },
  { id: 'h2', code: 'THC', name: 'THC', category: 'THC', sacCode: '996711', gstRate: 18, defaultCurrency: 'INR', defaultRate: 0, exportZeroRatedUnderLut: false },
  { id: 'h3', code: 'DOC', name: 'BL fee', category: 'Documentation', sacCode: '996799', gstRate: 18, defaultCurrency: 'INR', defaultRate: 0, exportZeroRatedUnderLut: false },
  { id: 'h4', code: 'HAZ', name: 'Haz surcharge', category: 'Ocean Freight', sacCode: '', gstRate: 18, defaultCurrency: 'USD', defaultRate: 0, exportZeroRatedUnderLut: false },
  { id: 'h5', code: 'REBATE', name: 'Rebate', category: 'Misc', sacCode: '', gstRate: 18, defaultCurrency: 'INR', defaultRate: 0, exportZeroRatedUnderLut: false, isCost: true },
] as any[];
const T = (o: Partial<TariffRate>): TariffRate => ({ id: Math.random().toString(36).slice(2), chargeCode: 'OFR', direction: 'Export', serviceType: 'Any', containerType: 'Any', cargoCategory: 'Any', basis: 'Per container (any)', currency: 'USD', sellRate: 0, validFrom: '2027-01-01', ...o });
const tariffRates: TariffRate[] = [
  T({ id: 'any', sellRate: 1000 }),                                                     // any lane
  T({ id: 'lane', pol: 'INMUN', pod: 'AEJEA', sellRate: 900, buyRate: 700 }),             // lane
  T({ id: 'lane40', pol: 'INMUN', pod: 'AEJEA', containerType: "40'HC", sellRate: 1500, buyRate: 1200 }), // lane + box
  T({ id: 'old', pol: 'INMUN', pod: 'AEJEA', containerType: "40'HC", sellRate: 1400, validFrom: '2026-01-01', validTo: '2026-12-31' }), // expired
  T({ id: 'gone', pol: 'INMUN', pod: 'AEJEA', containerType: "20'GP", sellRate: 1, deletedAt: '2027-01-01' }), // archived
  T({ id: 'thc', chargeCode: 'THC', currency: 'INR', pol: 'INMUN', sellRate: 15500, minAmount: 20000 }),
  T({ id: 'doc', chargeCode: 'DOC', currency: 'INR', basis: 'Per B/L', sellRate: 4500 }),
  T({ id: 'haz', chargeCode: 'HAZ', cargoCategory: 'Hazardous', basis: 'Per TEU', sellRate: 100 }),
  T({ id: 'imp', chargeCode: 'THC', direction: 'Import', currency: 'INR', sellRate: 9000 }),
];
const C = (o: Partial<CustomerRate>): CustomerRate => ({ ...T(o), partyId: 'p1', source: 'Typed', ...o } as CustomerRate);
const customerRates: CustomerRate[] = [
  C({ id: 'c1', pol: 'INMUN', pod: 'AEJEA', containerType: "40'HC", sellRate: 1300 }),
  C({ id: 'rr', pol: 'INMUN', pod: 'AEJEA', containerType: "40'HC", sellRate: 1250, source: 'Rate request', rateRequestId: 'srr1' }),
  C({ id: 'c2', partyId: 'p2', pol: 'INMUN', pod: 'AEJEA', sellRate: 1 }),
];
const srrs = [{ id: 'srr1', srrNumber: 'RR-0004', status: 'Approved' }];
const st: PriceState = { tariffRates, customerRates, chargeMaster: cm, srrs };
const ctx = (o: Partial<PriceContext> = {}): PriceContext => ({ direction: 'Export', serviceType: 'FCL', pol: 'INMUN', pod: 'AEJEA', containers: [{ type: "40'HC", count: 2 }], blCount: 1, date: '2027-02-01', ...o });
const line = (lines: any[], code: string, type?: string) => lines.find(l => l.chargeCode === code && (!type || l.containerType === type));

// priority
let L = priceLinesFor(ctx({ partyId: 'p1', rateRequestId: 'srr1' }), st);
ok('(a) a rate request of this job wins', line(L, 'OFR')?.rate === 1250 && line(L, 'OFR')?.source === 'rateRequest' && line(L, 'OFR')?.sourceLabel === 'Rate request RR-0004', line(L, 'OFR'));
L = priceLinesFor(ctx({ partyId: 'p1' }), st);
ok('(a) the customer\'s approved request for the lane wins over a typed customer rate', line(L, 'OFR')?.rate === 1250);
L = priceLinesFor(ctx({ partyId: 'p1' }), { ...st, srrs: [{ id: 'srr1', srrNumber: 'RR-0004', status: 'Rejected' }] });
ok('(b) a live customer rate wins over the tariff (a rejected request is not used)', line(L, 'OFR')?.rate === 1300 && line(L, 'OFR')?.source === 'customerRate');
L = priceLinesFor(ctx({ partyId: 'p9' }), st);
ok('customer rate only for that customer', line(L, 'OFR')?.rate === 1500 && line(L, 'OFR')?.source === 'tariff');
ok('(c) the most specific tariff row: lane + box beats lane beats any', line(L, 'OFR')?.sourceId === 'lane40');
L = priceLinesFor(ctx({ containers: [{ type: "20'GP", count: 1 }] }), st);
ok('"Any" box matches a box type with no row of its own; the archived 20GP row is ignored', line(L, 'OFR')?.sourceId === 'lane' && line(L, 'OFR')?.rate === 900);
L = priceLinesFor(ctx({ pod: 'NLRTM' }), st);
ok('any-lane row used for another lane', line(L, 'OFR')?.sourceId === 'any');
L = priceLinesFor(ctx({ date: '2026-06-01' }), st);
ok('expired rows are not used on dates outside them; a row not yet valid is not used', line(L, 'OFR')?.sourceId === 'old' && !line(L, 'THC'));
const tie = priceLinesFor(ctx(), { ...st, tariffRates: [...tariffRates, T({ id: 'newer', pol: 'INMUN', pod: 'AEJEA', containerType: "40'HC", sellRate: 1550, validFrom: '2027-01-15' })] });
ok('ties: the newest valid-from wins (overlaps are refused when saving; this only breaks a tie)', line(tie, 'OFR')?.sourceId === 'newer');

// quantities
L = priceLinesFor(ctx({ containers: [{ type: "20'GP", count: 2 }, { type: "40'HC", count: 1 }, { type: "45'HC", count: 1 }] }), st);
const ofr = L.filter(l => l.chargeCode === 'OFR');
ok('per container: 20/40/45 get their own row where one exists', ofr.length === 2 && ofr.find(l => l.sourceId === 'lane40')?.quantity === 1 && ofr.find(l => l.sourceId === 'lane')?.quantity === 3, ofr);
ok('THC per container with a minimum: 4 boxes x 15,500 = 62,000 (over the minimum)', line(L, 'THC')?.amount === 62000);
const one = priceLinesFor(ctx({ containers: [{ type: "20'GP", count: 1 }] }), st);
ok('minimum amount applies after quantity: 1 x 15,500 -> 20,000', line(one, 'THC')?.amount === 20000 && line(one, 'THC')?.minApplied === true);
const haz = priceLinesFor(ctx({ cargoCategory: 'Hazardous', containers: [{ type: "20'GP", count: 1 }, { type: "45'HC", count: 1 }] }), st);
ok('per TEU: a 45-foot box is 2 TEU (1 + 2 = 3 TEU)', line(haz, 'HAZ')?.quantity === 3 && line(haz, 'HAZ')?.amount === 300);
ok('a Hazardous-only row is not used for General cargo', !line(L, 'HAZ'));
const bl = priceLinesFor(ctx({ blCount: 3 }), st);
ok('per B/L with 3 HBLs', line(bl, 'DOC')?.quantity === 3 && line(bl, 'DOC')?.amount === 13500);
ok('currency kept', line(L, 'OFR')?.currency === 'USD' && line(L, 'THC')?.currency === 'INR');
ok('GST copied from the head', line(L, 'OFR')?.gstRate === 5 && line(L, 'OFR')?.sacCode === '996521' && line(L, 'DOC')?.gstRate === 18 && line(L, 'OFR')?.lut === true);
ok('import direction uses import rows only', priceLinesFor(ctx({ direction: 'Import' }), st).map(l => l.sourceId).join() === 'imp');
ok('buy rate only when asked', line(L, 'OFR')?.buyRate === undefined && line(priceLinesFor(ctx({ withBuy: true }), st), 'OFR')?.buyRate === 1200);
ok('label says where the price came from', /^Tariff: INMUN → AEJEA, 40'HC$/.test(line(priceLinesFor(ctx(), st), 'OFR')!.sourceLabel), line(priceLinesFor(ctx(), st), 'OFR')?.sourceLabel);

// (d) lane history and (e) nothing
const hist = { shipments: [{ id: 'j1', polCode: 'INMUN', podCode: 'NLRTM', createdDate: '2026-12-01', containers: [{ equipmentType: "40'HC" }], charges: [{ chargeCode: 'DOC', chargeName: 'BL fee', currency: 'INR', amount: 3000, basis: 'Per B/L', quantity: 1, unitRate: 3000 }] }] };
const noTariff = { ...st, tariffRates: [], customerRates: [], ...hist };
const d = priceLinesFor(ctx({ pod: 'NLRTM' }), noTariff);
ok('(d) no tariff: the lane\'s last jobs fill, marked "From last jobs"', line(d, 'DOC')?.rate === 3000 && line(d, 'DOC')?.source === 'history' && /last job/.test(line(d, 'DOC')!.sourceLabel));
ok('(e) nothing known: no line, no invented price', priceLinesFor(ctx({ pod: 'USNYC' }), { ...st, tariffRates: [], customerRates: [] }).length === 0);
const heads = priceLinesFor(ctx({ pod: 'USNYC', includeUnpriced: true }), { ...st, tariffRates: [], customerRates: [] });
ok('(e) heads without a price only when asked, with rate null', heads.length > 0 && heads.every(l => l.rate === null && l.amount === null && l.source === 'none'));
const archivedHead = priceLinesFor(ctx(), { ...st, chargeMaster: cm.filter(h => h.code !== 'DOC') });
ok('an archived charge head is never priced', !line(archivedHead, 'DOC'));

// adapters: the same lines on quote, booking, job, arrival notice and invoice give the same total
const lines = priceLinesFor(ctx({ partyId: 'p9' }), st);
const totals = priceTotals(lines);
const q = lines.map((l, i) => toQuoteLine(l, `q${i}`));
const b = lines.map((l, i) => toBookingLine(l, `b${i}`));
const j = lines.map((l, i) => toJobCharge(l, { id: `j${i}`, roe: 85 }));
const an = lines.map(l => toArrivalNoticeCharge(l, 85));
const inv = lines.map((l, i) => toInvoiceLine(l, { id: `i${i}`, roe: 85 }));
const sum = (xs: Array<{ currency: string; amount: number }>) => { const o: Record<string, number> = {}; xs.forEach(x => { o[x.currency] = Math.round(((o[x.currency] || 0) + x.amount) * 100) / 100; }); return JSON.stringify(o); };
ok('quote lines = finder total', sum(q) === JSON.stringify(totals.byCurrency), [sum(q), totals.byCurrency]);
ok('booking lines = finder total', sum(b.map(x => ({ currency: x.currency, amount: x.sellAmount }))) === JSON.stringify(totals.byCurrency));
ok('job charges = finder total', sum(j) === JSON.stringify(totals.byCurrency));
ok('arrival notice (INR at the job rate) = finder INR total', Math.round(an.reduce((s, x) => s + x.amountINR, 0)) === Math.round(totals.inr(85)));
ok('invoice lines (INR / USD) = finder INR total at the job rate', Math.round(inv.reduce((s, x) => s + (x.currency === 'USD' ? x.amount * 85 : x.amount), 0)) === Math.round(totals.inr(85)));
ok('job charge carries where it came from, basis, quantity and unit rate', j[0].priceSource?.source === 'tariff' && j[0].basis === lines[0].basis && j[0].quantity === lines[0].quantity && j[0].unitRate === lines[0].rate && j[0].category === 'Ocean Freight');
ok('cost head becomes a cost line', toJobCharge({ ...lines[0], isCost: true }, { id: 'x', roe: 85 }).isCost === true);

// fill only empty lines (R3)
const typed = [{ code: 'OFR', rate: 999 }];
const filled = fillEmptyLines(typed, [{ code: 'OFR', rate: 1 }, { code: 'THC', rate: 2 }], l => l.code);
ok('fill never overwrites a line a person typed; it adds the missing heads', filled.lines.length === 2 && filled.lines[0].rate === 999 && filled.added === 1 && filled.kept === 1);

// context from a job
const job = { jobType: 'Export', serviceType: 'FCL', polCode: 'INMUN', podCode: 'AEJEA', shipperId: 'p1', consigneeId: 'p2', etd: '2027-02-10', isHazardous: true, shippingLine: 'MSC', containers: [{ equipmentType: "40'HC" }, { equipmentType: "40'HC" }, { equipmentType: "20'GP" }], rateRequestId: 'srr1' };
const jc = priceContextOfJob(job, 2, '2027-01-02');
ok('job context: export customer is the shipper, ETD date, boxes counted by type, DG cargo, BLs, request', jc.partyId === 'p1' && jc.date === '2027-02-10' && jc.containers.find(c => c.type === "40'HC")?.count === 2 && jc.cargoCategory === 'Hazardous' && jc.blCount === 2 && jc.rateRequestId === 'srr1' && jc.line === 'MSC');
const ic = priceContextOfJob({ ...job, jobType: 'Import', eta: '2027-03-01', isHazardous: false }, 0, '2027-01-02');
ok('import context: consignee, ETA, at least 1 BL', ic.direction === 'Import' && ic.partyId === 'p2' && ic.date === '2027-03-01' && ic.blCount === 1 && ic.cargoCategory === 'General');

// speed: 500 tariff rows, 200 customer rates, 30 lines -> one index
const big: TariffRate[] = Array.from({ length: 500 }, (_, i) => T({ id: `b${i}`, chargeCode: ['OFR', 'THC', 'DOC'][i % 3], pol: `IN${i % 50}`, pod: `AE${i % 7}`, sellRate: i }));
const bigC: CustomerRate[] = Array.from({ length: 200 }, (_, i) => C({ id: `bc${i}`, partyId: `p${i % 40}`, pol: `IN${i % 50}`, pod: `AE${i % 7}`, sellRate: i }));
const t0 = performance.now();
for (let i = 0; i < 200; i++) priceLinesFor(ctx({ pol: `IN${i % 50}`, pod: `AE${i % 7}`, partyId: `p${i % 40}` }), { ...st, tariffRates: big, customerRates: bigC });
const ms = performance.now() - t0;
ok(`200 price look-ups on 500 + 200 rows stay fast (${ms.toFixed(0)} ms)`, ms < 400, ms);

console.log(`\nFix 16 1.4: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
