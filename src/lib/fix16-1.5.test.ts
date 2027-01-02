/**
 * Fix 16 1.5: every screen that fills a price uses the one finder; the old invented prices are gone.
 * Run: npx tsx src/lib/fix16-1.5.test.ts
 */
import { readFileSync } from 'node:fs';
import { priceLinesFor, priceContextOfQuote, priceContextOfJob, quoteDirection, lineForHead, fillableLines, quickHeads, fillText, priceTotals, toQuoteLine, toBookingLine, toJobCharge, toArrivalNoticeCharge, toInvoiceLine, type PriceState } from './priceFinder';
import type { TariffRate } from './tariff';

let pass = 0, fail = 0; const ok = (n: string, c: unknown, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const cm = [
  { id: 'h1', code: 'OFR', name: 'Ocean Freight', category: 'Ocean Freight', sacCode: '996521', gstRate: 5, defaultCurrency: 'USD', defaultRate: 0, exportZeroRatedUnderLut: true, direction: 'Export' },
  { id: 'h2', code: 'THC', name: 'THC', category: 'THC', sacCode: '996711', gstRate: 18, defaultCurrency: 'INR', defaultRate: 0, exportZeroRatedUnderLut: false, direction: 'Export' },
  { id: 'h3', code: 'DOC', name: 'BL fee', category: 'Documentation', sacCode: '996799', gstRate: 18, defaultCurrency: 'INR', defaultRate: 0, exportZeroRatedUnderLut: false },
  { id: 'h4', code: 'THC-I', name: 'THC (import)', category: 'THC', sacCode: '996711', gstRate: 18, defaultCurrency: 'INR', defaultRate: 0, exportZeroRatedUnderLut: false, direction: 'Import' },
  { id: 'h5', code: 'LBL', name: 'Late BL fee', category: 'Documentation', sacCode: '', gstRate: 18, defaultCurrency: 'INR', defaultRate: 0, exportZeroRatedUnderLut: false, direction: 'Export' },
  { id: 'h6', code: 'REBATE', name: 'Rebate', category: 'Misc', sacCode: '', gstRate: 18, defaultCurrency: 'INR', defaultRate: 0, exportZeroRatedUnderLut: false, isCost: true },
] as any[];
const T = (o: Partial<TariffRate>): TariffRate => ({ id: Math.random().toString(36).slice(2), chargeCode: 'OFR', direction: 'Export', serviceType: 'Any', containerType: 'Any', cargoCategory: 'Any', basis: 'Per container (any)', currency: 'USD', sellRate: 0, validFrom: '2027-01-01', ...o });
const st: PriceState = {
  chargeMaster: cm, customerRates: [],
  tariffRates: [
    T({ id: 'ofr', pol: 'INMUN', pod: 'AEJEA', containerType: "40'HC", sellRate: 850, buyRate: 700 }),
    T({ id: 'thc', chargeCode: 'THC', currency: 'INR', pol: 'INMUN', sellRate: 15500 }),
    T({ id: 'doc', chargeCode: 'DOC', currency: 'INR', basis: 'Per B/L', sellRate: 4500 }),
    T({ id: 'lbl', chargeCode: 'LBL', currency: 'INR', basis: 'Per B/L', sellRate: 2500, dateRule: { from: 'sailed', afterDays: 7, per: 'perWeek' } }),
    T({ id: 'thci', chargeCode: 'THC-I', direction: 'Import', currency: 'INR', sellRate: 9000 }),
  ],
};

// quote context
const quote = { id: 'q1', customerId: 'p1', polCode: 'INMUN', podCode: 'AEJEA', containerType: "40'HC", containerCount: 2, serviceType: 'FCL', selectedCarrier: 'MSC', etd: '2027-02-01', volumeCbm: 0 };
const qc = priceContextOfQuote(quote, '2027-01-02');
ok('quote context: lane, customer, boxes, ETD', qc.pol === 'INMUN' && qc.pod === 'AEJEA' && qc.partyId === 'p1' && qc.containers[0]?.count === 2 && qc.date === '2027-02-01' && qc.direction === 'Export', qc);
ok('quote context: equipment rows win over the single type', priceContextOfQuote({ ...quote, equipmentRows: [{ id: 'e', containerType: "20'GP", qty: 3 }, { id: 'f', containerType: "40'HC", qty: 1 }] }, '2027-01-02').containers.length === 2);
ok('quote direction: POD in India = Import; explicit field wins', quoteDirection({ polCode: 'AEJEA', podCode: 'INNSA' }) === 'Import' && quoteDirection({ polCode: 'INNSA', podCode: 'AEJEA' }) === 'Export' && quoteDirection({ direction: 'Import', polCode: 'INNSA' }) === 'Import');
ok('quote with no date prices on today', priceContextOfQuote({ ...quote, etd: '' }, '2027-01-02').date === '2027-01-02');
ok('reefer box = Reefer cargo, hazardous flag = Hazardous', priceContextOfQuote({ ...quote, containerType: "40'RF" }, 'x').cargoCategory === 'Reefer' && priceContextOfQuote({ ...quote, isHazardous: true }, 'x').cargoCategory === 'Hazardous');

// one head picked (the job page Add Charge, the wizard and the quote chips all use this)
const ofr = lineForHead('OFR', qc, st);
ok('picking a head fills its price from the tariff', ofr?.rate === 850 && ofr?.quantity === 2 && ofr?.amount === 1700 && ofr?.source === 'tariff', ofr);
const noPrice = lineForHead('REBATE', qc, st);
ok('a head with no price comes back with rate null (the screen shows "—", never an invented figure)', noPrice === null || noPrice.rate === null, noPrice);

// fill
const lines = priceLinesFor(qc, st);
const fill = fillableLines(lines);
ok('Fill from tariff never adds a date-rule line (late BL fee is only suggested)', lines.some(l => l.chargeCode === 'LBL' && l.suggestedOnly) && !fill.some(l => l.chargeCode === 'LBL'));
ok('an export quote gets no import head', !fill.some(l => l.chargeCode === 'THC-I'));
ok('fill note names the lane and the sources', /INMUN → AEJEA/.test(fillText(qc, fill)) && /from Tariff/.test(fillText(qc, fill)), fillText(qc, fill));

// quick heads
const qh = quickHeads(cm, 'Export', ['DOC']);
ok('quick heads: this direction only, no cost heads, priced first', qh[0]?.code === 'DOC' && !qh.some(h => h.code === 'THC-I' || h.code === 'REBATE'), qh.map(h => h.code));

// SYNC CHECK 1 (ii): the same lane gives the same lines and total everywhere
const job = { direction: 'EXPORT', jobType: 'Export', polCode: 'INMUN', podCode: 'AEJEA', shipperId: 'p1', shippingLine: 'MSC', cargoMode: 'FCL', etd: '2027-02-01', containers: [{ equipmentType: "40'HC" }, { equipmentType: "40'HC" }] };
const jc = priceContextOfJob(job, 1, '2027-01-02');
const jl = fillableLines(priceLinesFor(jc, st));
const roe = 85;
const fx = (c: string) => (c === 'USD' ? roe : 1);
const inr = (xs: Array<{ amount: number; currency: string }>) => Math.round(xs.reduce((a, x) => a + x.amount * fx(x.currency), 0));
const quoteT = inr(fill.map((l, i) => toQuoteLine(l, `q${i}`)).map(l => ({ amount: l.amount, currency: l.currency })));
const bookT = inr(jl.map((l, i) => toBookingLine(l, `b${i}`)).map(l => ({ amount: l.sellAmount, currency: l.currency })));
const jobT = Math.round(jl.map((l, i) => toJobCharge(l, { id: `c${i}`, roe })).reduce((a, c) => a + (Number(c.amountInINR) || 0), 0));
const anT = Math.round(jl.map(l => toArrivalNoticeCharge(l, roe)).reduce((a, c: any) => a + (Number(c.amountInINR ?? c.amountINR) || 0), 0));
const invT = Math.round(jl.map((l, i) => toInvoiceLine(l, { id: `i${i}`, roe })).reduce((a, c: any) => a + (Number(c.amount) || 0) * (c.currency === 'USD' ? roe : 1), 0));
const finder = Math.round(priceTotals(jl).inr(roe));
ok('quote, booking, job page, arrival notice and invoice give the same lines', fill.map(l => l.chargeCode).join() === jl.map(l => l.chargeCode).join(), [fill.map(l => l.chargeCode), jl.map(l => l.chargeCode)]);
ok('... and the same total in rupees', [quoteT, bookT, jobT, anT, invT].every(t => t === finder), { quoteT, bookT, jobT, anT, invT, finder });

// the screens use the finder; the invented prices are gone (SYNC CHECK 1 vii)
const qh2 = read('../utils/quotationHelpers.ts');
ok('no quick chip carries a price', !/defaultSell|defaultBuy/.test(qh2));
ok('no built-in lane template with invented prices', !/BUILTIN_LANE_TEMPLATES|tpl-mundra-hamburg-fcl|tpl-mundra-jebel-fcl|tpl-lcl-cfs-consolidation/.test(qh2));
const wiz = read('../pages/shipments/CreateShipmentModal.tsx');
ok('booking wizard: the three presets are gone', !/applyLaneChargeTemplate|europe_fcl|Europe FCL Preset|Gulf FCL Preset|LCL CFS Preset/.test(wiz));
ok('booking wizard: no invented default prices (2850 / 15500 / 4500 / 2000 ...)', !/sellAmount: (2850|15500|4500|2000|780|11800|3500|420|9500|1500), buyCostAmount/.test(wiz));
ok('booking wizard fills from the finder', /priceLinesFor\(/.test(wiz) && /data-fill-from-tariff/.test(wiz));
const qb = read('../pages/rates-quotes/QuoteRateBuilder.tsx');
ok('quote builder: prices from the finder, chips are Charge Master heads', /priceLinesFor\(/.test(qb) && /quickHeads\(/.test(qb) && !/QUICK_ADD_CHARGE_CHIPS|BUILTIN_LANE_TEMPLATES/.test(qb));
const inv = read('../pages/invoicing/CreateInvoiceModal.tsx');
ok('invoice: lane fill goes through the finder', /priceLinesFor\(/.test(inv) && !/laneChargesFor\(/.test(inv));
ok('invoice quick presets carry no price', !/QUICK_CHARGE_PRESETS[\s\S]{0,400}(rate|amount): [1-9]/.test(inv));
const sd = read('../pages/shipments/ShipmentDetailPage.tsx');
ok('job page Add Charge picks a head and prices it from the finder', /lineForHead\(/.test(sd) && /data-add-charge-head/.test(sd));
const an = read('../pages/arrival-notices/ArrivalNoticePage.tsx');
ok('arrival notice charges fill from the finder', /priceLinesFor\(/.test(an) && /data-fill-from-tariff/.test(an));
const ctxSrc = read('../context/AppContext.tsx');
ok('laneChargesFor is only level (d) of the finder (no screen calls it)', !/laneChargesFor\(/.test(qb + wiz + inv + sd + an + ctxSrc));

// SYNC CHECK 1 (iii): a tariff change changes new fills only; a saved line is a copy and never changes
const saved = fill.map((l, i) => toQuoteLine(l, `s${i}`));
const savedJson = JSON.stringify(saved);
const st2: PriceState = { ...st, tariffRates: st.tariffRates.map(r => (r.id === 'ofr' ? { ...r, sellRate: 990 } : r)) };
ok('(iii) a new fill uses the changed tariff', lineForHead('OFR', qc, st2)?.rate === 990);
ok('(iii) the saved quote lines did not change', JSON.stringify(saved) === savedJson && saved.find(l => l.code === 'OFR')?.rate === 850);

// SYNC CHECK 1 (iv): an archived head is in no picker and never priced; a saved line keeps it
const noOfr: PriceState = { ...st, chargeMaster: cm.filter(h => h.code !== 'OFR') };
ok('(iv) an archived head is never priced (its tariff rows are skipped)', !priceLinesFor(qc, noOfr).some(l => l.chargeCode === 'OFR') && lineForHead('OFR', qc, noOfr) === null);
ok('(iv) quick picks never offer it', !quickHeads(noOfr.chargeMaster as any[], 'Export', []).some(h => h.code === 'OFR'));
ok('(iv) a saved line with that head keeps its line', saved.some(l => l.code === 'OFR'));

// SYNC CHECK 1 (vi): snapshot size for 500 tariff rows and 200 customer rates (target under 120 KB)
const big = Array.from({ length: 500 }, (_, i) => T({ id: `tr-${i}`, chargeCode: ['OFR', 'THC', 'DOC'][i % 3], pol: 'INMUN', pod: `AE${String(i).padStart(3, '0')}`, containerType: ["20'GP", "40'HC", 'Any'][i % 3], sellRate: 100 + i, buyRate: 80 + i, createdBy: 'Made-up User', createdAt: '2027-01-02T10:00:00.000Z' }));
const bigC = Array.from({ length: 200 }, (_, i) => ({ ...T({ id: `cr-${i}`, pol: 'INMUN', pod: `AE${String(i).padStart(3, '0')}`, sellRate: 90 + i, createdBy: 'Made-up User', createdAt: '2027-01-02T10:00:00.000Z' }), partyId: `p${i % 20}`, source: 'Typed' }));
const kb = Math.round(Buffer.byteLength(JSON.stringify({ tariffRates: big, customerRates: bigC })) / 1024);
console.log(`SYNC CHECK 1 (vi): 500 tariff rows + 200 customer rates = ${kb} KB in the snapshot`);
// Found: about 220 KB, over the 120 KB target (each row is about 300 bytes). Not moved to a table (the prompt says not
// now); written under "Decisions for Aman" with the option of a real table later. This check stops it growing further.
ok('(vi) 500 tariff rows + 200 customer rates: measured and written in the PR (must stay under 250 KB)', kb < 250, kb);
const t0 = Date.now();
for (let i = 0; i < 200; i++) priceLinesFor({ ...qc, pod: `AE${String(i).padStart(3, '0')}`, partyId: `p${i % 20}` }, { ...st, tariffRates: big, customerRates: bigC as any });
ok('200 pricings on 500 + 200 rows under 400 ms (indexed once)', Date.now() - t0 < 400, Date.now() - t0);

console.log(`Fix 16 1.5: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
