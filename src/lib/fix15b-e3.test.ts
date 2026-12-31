/** Fix 15b E3: lane charges. Run: npx tsx src/lib/fix15b-e3.test.ts */
import { laneChargesFor, laneNote, templateForLane } from './laneCharges';

let pass = 0, fail = 0; const ok = (n: string, c: boolean, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };

const sell = (code: string, rate: number, over: Record<string, unknown> = {}) => ({ chargeCode: code, chargeName: `${code} charge`, currency: code === 'OFT' ? 'USD' : 'INR', unitRate: rate, amount: rate, quantity: 1, basis: code === 'OFT' ? 'Per container (any)' : 'Per shipment', paymentTerm: 'Prepaid', ...over });
const cost = (code: string, rate: number) => ({ ...sell(code, rate), isCost: true });
const job = (i: number, charges: any[], over: Record<string, unknown> = {}) => ({ id: `J${i}`, createdDate: `${String(i).padStart(2, '0')}-Dec-2026`, polCode: 'INMUN', podCode: 'AEJEA', shipperId: 'P1', containers: [{ equipmentType: "40'HC" }], charges, ...over });

const shipments: any[] = [
  job(1, [sell('OFT', 900), sell('THC', 14000), sell('BL', 3000)]),
  job(2, [sell('OFT', 950), sell('THC', 14500), sell('SEAL', 500)]),
  job(3, [sell('OFT', 1000, { basis: 'Per shipment' }), sell('THC', 15000), cost('OFT', 820)], { shipperId: 'P9' }),
  job(4, [sell('OFT', 1000), sell('THC', 15500), cost('OFT', 850)]),
  job(5, [sell('OFT', 5000)], { podCode: 'DEHAM' }),
  job(6, [sell('OFT', 9999), sell('XXX', 1)], { deleted_at: '2026-12-29' }),
  job(7, [sell('OFT', 1200), sell('THC', 16000), sell('OLD', 1)], { containers: [{ equipmentType: "20'GP" }] }),
];
const chargeMaster: any[] = [{ code: 'OFT', name: 'Ocean Freight' }, { code: 'THC', name: 'THC' }, { code: 'BL', name: 'BL fee' }, { code: 'SEAL', name: 'Seal' }, { code: 'OLD', name: 'Old', deletedAt: '2026-12-01' }];
const st = { shipments, quotes: [], templates: [], chargeMaster };

const r = laneChargesFor('INMUN', 'AEJEA', "40'HC", undefined, st, { withBuy: true })!;
ok('lines come back for a lane with history', r && r.lines.length > 0);
ok('only this lane and this box type (DEHAM and the 20\' job are left out)', r.count === 4, r?.count);
ok('the usual heads: on at least half of the jobs (BL and SEAL once in 4 are left out)', r.lines.map(l => l.code).join(',') === 'OFT,THC', r.lines.map(l => l.code));
ok('the latest rate per head', r.lines.find(l => l.code === 'OFT')?.rate === 1000 && r.lines.find(l => l.code === 'THC')?.rate === 15500, r.lines);
ok('the most common basis per head', r.lines.find(l => l.code === 'OFT')?.basis === 'Per container (any)');
ok('buy rate from the latest cost line of the head', r.lines.find(l => l.code === 'OFT')?.buyRate === 850);
ok('a soft-deleted job never counts', !r.lines.some(l => l.code === 'XXX') && r.lines.find(l => l.code === 'OFT')?.rate !== 9999);
ok('the note names how many jobs', laneNote(r) === "Filled from this lane's last 4 jobs");
const noBuy = laneChargesFor('INMUN', 'AEJEA', "40'HC", undefined, st, { withBuy: false })!;
ok('no buy rates for a role that cannot see margins', noBuy.lines.every(l => l.buyRate === 0));
// party-specific beats general
const p9 = laneChargesFor('INMUN', 'AEJEA', "40'HC", 'P9', st, { withBuy: true })!;
ok('the party\'s own jobs on the lane win over the general lane', p9.count === 1 && p9.lines.find(l => l.code === 'OFT')?.rate === 1000 && p9.from.includes('this customer'), p9);
ok('a party with no job on the lane gets the general lane', laneChargesFor('INMUN', 'AEJEA', "40'HC", 'P5', st, { withBuy: true })?.count === 4);
// a box type with no history on the lane falls back to the whole lane
ok('a box type never seen on the lane uses the whole lane', laneChargesFor('INMUN', 'AEJEA', "45'HC", undefined, st, { withBuy: true })?.count === 5);
// an archived charge head is never filled
ok('an archived charge head is never filled', !laneChargesFor('INMUN', 'AEJEA', "20'GP", undefined, st, { withBuy: true })!.lines.some(l => l.code === 'OLD'));
// no history = nothing filled, never invented
ok('no history = nothing (no rate is invented)', laneChargesFor('INNSA', 'USNYC', "40'HC", undefined, st, { withBuy: true }) === null);
ok('no POL / POD = nothing', laneChargesFor('', 'AEJEA', "40'HC", undefined, st, { withBuy: true }) === null);
// quotes count too
const q = { id: 'Q1', createdAt: '2026-12-31', polCode: 'INNSA', podCode: 'USNYC', containerType: "40'HC", customerId: 'P1', stage: 'Sent', chargeLines: [{ code: 'OFT', description: 'Ocean', basis: 'Per Container', qty: 1, currency: 'USD', buyRate: 1500, rate: 1800 }] };
const rq = laneChargesFor('INNSA', 'USNYC', "40'HC", undefined, { ...st, quotes: [q, { ...q, id: 'Q2', stage: 'Lost', chargeLines: [{ ...q.chargeLines[0], rate: 1 }] }] }, { withBuy: true })!;
ok('a quote on the lane counts (a lost quote does not)', rq.count === 1 && rq.lines[0].rate === 1800 && rq.lines[0].basis === 'Per container (any)', rq);
// a saved lane set wins
const tpl = { id: 'T1', name: 'Mundra → Jebel Ali', polCode: 'INMUN', podCode: 'AEJEA', lines: [{ code: 'OFT', description: 'Ocean', basis: 'Per Container', qty: 1, currency: 'USD', buyRate: 700, rate: 777, paymentTerm: 'Prepaid' }] };
const rt = laneChargesFor('INMUN', 'AEJEA', "40'HC", undefined, { ...st, templates: [tpl] }, { withBuy: true })!;
ok('a saved lane set wins over learned lines', rt.lines.length === 1 && rt.lines[0].rate === 777 && rt.from === 'saved lane set Mundra → Jebel Ali', rt);
ok('a template without a lane is never used automatically', templateForLane([{ ...tpl, polCode: undefined, podCode: undefined }], 'INMUN', 'AEJEA', "40'HC") === null);

console.log(`\nFix 15b E3: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
