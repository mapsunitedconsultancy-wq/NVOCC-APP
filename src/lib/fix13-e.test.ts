/**
 * Fix 13 E: Rate desk. Run: npx tsx src/lib/fix13-e.test.ts
 */
import { readFileSync } from 'node:fs';
import { allInOf, expiringOf, expiryBadge, guessMapping, laneResults, mappingFits, mappingProblem, marginFor, olderRates, parseRateSheet, rateFromDb, rateQuoteDraft, rateQuoteLines, rateStillFits, rateToDb, RATE_DB_COLUMNS, rowsFromOldRates, rowsFromRead, sheetAmount, sheetDate, sheetRange, uploadAuditText, type RateRow } from './rateDesk';
import { computeChargeFinancials } from '../utils/quotationHelpers';
import { getAllPorts } from './portList';
import { companyRateFor } from './companyFx';

let passed = 0; let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => { if (cond) { passed++; console.log(`ok - ${name}`); } else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); } };
const same = (name: string, a: unknown, b: unknown) => ok(name, JSON.stringify(a) === JSON.stringify(b), { got: a, want: b });
const ports = getAllPorts();
const ctx = { ports, sourceFile: 'sample.xlsx' };
const none = () => 0; const fx = (c: string) => (c === 'USD' ? 90 : c === 'EUR' ? 99 : 0);

// ── both sheet shapes ──
const COLS = [['SAMPLE LINE - rates ex India (made-up)'], [], ['POL', 'POD', 'Via', '20GP', '40GP', '40HC', 'BAF', 'Currency', 'Valid From', 'Valid To', 'Transit', 'Free Days POL', 'Free Days POD', 'Service'],
  ['INMUN', 'AEJEA', '', '450', '700', '720', '90', 'USD', '01-Dec-2026', '31-Dec-2026', '5', '5', '14', 'Gulf Express'], ['INMUN', 'SGSIN', '', '300', '', '500', '120', 'USD', '01-Dec-2026', '31-Mar-2027', '12', '5', '10', 'Asia Loop'], ['* subject to space']];
const mc = guessMapping(COLS, 'Sample Line');
same('one column per size: header row, ports and sizes are found', [mc.headerRow, mc.shape, mc.columns.pol, mc.columns.pod, mc.equipmentColumns, mc.surchargeColumns], [2, 'columns', 0, 1, { "20'GP": 3, "40'GP": 4, "40'HC": 5 }, { BAF: 6 }]);
const pc = parseRateSheet(COLS, mc, ctx);
same('... one rate per offered size; an empty size is not offered; the footnote is skipped', [pc.rows.length, pc.errors.length], [5, 0]);
const hc = pc.rows.find(r => r.podCode === 'AEJEA' && r.equipment === "40'HC")!;
same('... every column lands in its field', [hc.polCode, hc.baseFreight, hc.surcharges, hc.allIn, hc.validFrom, hc.validTo, hc.transitDays, hc.freeDaysPol, hc.freeDaysPod, hc.service], ['INMUN', 720, [{ code: 'BAF', amount: 90, currency: 'USD' }], 810, '2026-12-01', '2026-12-31', 5, 5, 14, 'Gulf Express']);
const ROWS = [['Port of Loading', 'Port of Discharge', 'Equipment', 'Ocean Freight', 'BAF', 'PSS', 'Currency', 'Validity', 'Transit Days', 'Free Days Destination', 'Service', 'Contract No'],
  ['Mundra', 'Jebel Ali', "20'GP", '470', '80', '0', 'USD', '01-Dec-2026 to 31-Mar-2027', '4', '10', 'Demo Direct', 'DEMO-Q1'], ['Mundra', 'Jebel Ali', "40'HC", '1,690.00', '80', '25', 'USD', '01-Dec-2026 to 31-Mar-2027', '4', '10', 'Demo Direct', 'DEMO-Q1']];
const mr = guessMapping(ROWS, 'Demo Line'); const pr = parseRateSheet(ROWS, mr, ctx);
same('one row per size: found, port names become codes, the validity cell is split', [mr.shape, pr.errors, pr.rows.map(r => [r.polCode, r.podCode, r.equipment, r.baseFreight, r.allIn, r.validFrom, r.validTo, r.contractRef])], ['rows', [], [['INMUN', 'AEJEA', "20'GP", 470, 550, '2026-12-01', '2027-03-31', 'DEMO-Q1'], ['INMUN', 'AEJEA', "40'HC", 1690, 1795, '2026-12-01', '2027-03-31', 'DEMO-Q1']]]);
ok('a zero surcharge is not a line', pr.rows[0].surcharges.length === 1);
ok('the saved mapping is used again for the same layout, not for another one', mappingFits(COLS, mc) && !mappingFits(ROWS, mc) && !mappingFits(COLS, null));
ok('a mapping without a port column says what is missing', /POL/.test(mappingProblem({ ...mc, columns: {} })) && mappingProblem(mc) === '');
// ── error rows ──
{
  const bad = (edit: (r: string[]) => void) => { const x = ROWS.map(r => [...r]); edit(x[1]); return parseRateSheet(x, mr, ctx); };
  const e = (edit: (r: string[]) => void) => bad(edit).errors[0]?.message || '';
  const p = bad(r => { r[1] = 'Jebal Aly'; });
  ok('an unknown port is an error with near ports; the other line still loads', p.rows.length === 1 && p.errors[0].line === 2 && /not in the port list/.test(p.errors[0].message) && p.errors[0].portText === 'Jebal Aly' && Array.isArray(p.errors[0].suggestions), p.errors);
  const fixed = ROWS.map(r => [...r]); fixed[1][1] = 'Jebal Aly';
  ok('... and loads once the person picks the port', parseRateSheet(fixed, mr, { ...ctx, portFixes: { 'JEBAL ALY': 'AEJEA' } }).rows.length === 2);
  ok('no validity is an error', /Validity is missing/.test(e(r => { r[7] = ''; })));
  ok('words instead of an amount are an error', /"On request" is not a number/.test(e(r => { r[3] = 'On request'; })) && /BAF "TBA" is not a number/.test(e(r => { r[4] = 'TBA'; })));
  ok('no currency is an error unless the person gives one for the sheet', /Currency is missing/.test(e(r => { r[6] = ''; })) && parseRateSheet(ROWS.map((r, i) => (i ? r.map((c, j) => (j === 6 ? '' : c)) : r)), { ...mr, defaults: { currency: 'USD' } }, ctx).rows.length === 2);
  ok('an unknown size and reversed dates are errors', /Container size/.test(e(r => { r[2] = 'big box'; })) && /before/.test(e(r => { r[7] = '31-Mar-2027 to 01-Dec-2026'; })));
  ok('"Included" counts as no extra charge', bad(r => { r[4] = 'Included'; }).rows[0].allIn === 470);
}
same('dates: Indian day first, Excel date cell, not a date', [sheetDate('05/12/2026'), sheetDate('Tue Dec 01 2026 05:30:00 GMT+0530 (India Standard Time)'), sheetDate('1 Dec 26'), sheetDate('31/02/2026'), sheetDate('soon')], ['2026-12-05', '2026-12-01', '2026-12-01', '', '']);
same('validity written other ways', [sheetRange('01/12/2026 - 31/12/2026'), sheetRange('Valid till 31-Dec-2026').to, sheetRange('1 Dec 2026 – 31 Dec 2026')], [{ from: '2026-12-01', to: '2026-12-31' }, '2026-12-31', { from: '2026-12-01', to: '2026-12-31' }]);
ok('amounts', sheetAmount('USD 1,250.50') === 1250.5 && sheetAmount('') === null && Number.isNaN(sheetAmount('1250*') as number));
// ── the AI read goes through the same checks ──
{
  const f = (value: any) => ({ value, confidence: 'high' as const, foundText: '' });
  const r = rowsFromRead({ rows: [{ carrier: f('Sample Line'), pol: f('Mundra (INMUN)'), pod: f('Jebel Ali'), equipment: f('40HC'), currency: f('USD'), baseFreight: f(700), validFrom: f('2026-12-01'), validTo: f('2026-12-31'), transitDays: f(5), surcharges: [{ code: f('THC'), amount: f(9000), currency: f('INR') }] }, { pol: f('Mundra'), pod: f(null) }] } as any, '', ctx);
  ok('a PDF rate: a rupee surcharge stays in rupees and is not added to the dollar total', r.rows.length === 1 && r.rows[0].allIn === 700 && r.rows[0].surcharges[0].currency === 'INR' && r.errors.length === 1, r);
  same('... its whole price needs the dollar rate', [allInOf(r.rows[0], none), allInOf(r.rows[0], fx)], [{ usd: null, inr: null }, { usd: 800, inr: 72000 }]);
}
// ── search ──
{
  const q = { polCode: 'INMUN', podCode: 'AEJEA', equipment: "40'HC", onDate: '2026-12-15' };
  const all: RateRow[] = [{ ...hc, id: 'a', createdAt: '2026-11-30' }, { ...pr.rows[1], id: 'b', createdAt: '2026-11-30' }, { ...hc, id: 'c', baseFreight: 700, allIn: 790, createdAt: '2026-12-10' }, { ...hc, id: 'd', validFrom: '2026-10-01', validTo: '2026-10-31', createdAt: '2026-10-01' }, { ...hc, id: 'e', validFrom: '2026-01-01', validTo: '2026-01-31' }];
  const rate = companyRateFor('USD', [], [{ id: 'x', date: '2026-12-14', currency: 'USD', rate: 90, type: 'Company' } as any], '2026-12-15').rate;
  const res = laneResults(all, q, () => rate);
  same('one row per line and service, the newest sheet wins, cheapest first', res.map(r => r.id), ['c', 'b']);
  same('the whole price in dollars and rupees at the company rate', [res[0].allInUsd, res[0].allInInr], [790, 71100]);
  same('no company rate: dollars shown, rupees "Rate not set"', [laneResults(all, q, none)[0].allInUsd, laneResults(all, q, none)[0].allInInr], [790, null]);
  ok('a rate valid 1 to 31 December is found on the 15th and the 31st, not on 1 January', laneResults([all[0]], q, fx).length === 1 && laneResults([all[0]], { ...q, onDate: '2026-12-31' }, fx).length === 1 && laneResults([all[0]], { ...q, onDate: '2027-01-01' }, fx).length === 0);
  same('expiry badge', [expiryBadge('2026-12-31', '2026-12-28'), expiryBadge('2026-12-31', '2026-12-31'), expiryBadge('2026-12-31', '2026-12-15')], ['expires in 3 days', 'expires today', '']);
  same('older rates: the last six months only', olderRates(all, q, fx).map(r => [r.key, r.allInUsd]), [['d', 810]]);
  same('ending within 7 days, per line; a renewed lane is left out', expiringOf([all[0], { ...pc.rows[0], validTo: '2026-12-30' }, { ...hc, validTo: '2027-02-28' }], '2026-12-28', 7).map(x => [x.count, x.firstValidTo]), [[1, '2026-12-30']]);
  const many: RateRow[] = Array.from({ length: 5000 }, (_, i) => ({ ...hc, id: `r${i}`, carrierName: `Line ${i % 40}`, podCode: i % 3 ? 'AEJEA' : 'SGSIN', createdAt: `2026-12-${String((i % 28) + 1).padStart(2, '0')}` }));
  const t0 = performance.now(); laneResults(many, q, fx); olderRates(many, q, fx); expiringOf(many, '2026-12-28', 7); const ms = performance.now() - t0;
  ok(`5,000 rates are searched in under 200 ms (${Math.round(ms)} ms)`, ms < 200);
  const big = [ROWS[0], ...Array.from({ length: 5000 }, (_, i) => ROWS[(i % 2) + 1])];
  const t1 = performance.now(); const n = parseRateSheet(big, mr, ctx).rows.length; const ms1 = performance.now() - t1;
  ok(`a 5,000-line sheet is checked in under 1.5 s (${Math.round(ms1)} ms)`, n === 5000 && ms1 < 1500);
}
// ── margin and quote ──
{
  const rules = { "default|40'HC": 50, "lane|INMUN|AEJEA|40'HC": 70, "customer|P1|40'HC": 0, "customer|P2|40'HC": null };
  const m = (customerId?: string, podCode = 'AEJEA') => marginFor(rules, { customerId, polCode: 'INMUN', podCode, equipment: "40'HC" });
  same('margin: customer, then lane, then default; a customer margin of 0 counts', [m('P1'), m('P2'), m('P3'), m('P1', 'SGSIN'), m('P3', 'SGSIN')], [{ usd: 0, source: 'customer' }, { usd: 70, source: 'lane' }, { usd: 70, source: 'lane' }, { usd: 0, source: 'customer' }, { usd: 50, source: 'default' }]);
  ok('no rule: nothing is added', marginFor({}, { polCode: 'A', podCode: 'B', equipment: "40'HC" }).usd === null);
  const d = rateQuoteDraft(hc, { count: 2, customerId: 'P3', rules, rateOf: fx, today: '2026-12-28', validityDays: 14 });
  same('the quote is valid until the rate ends, or the company\'s own days when shorter', [d.validUntil, rateQuoteDraft(pr.rows[1], { count: 2, rules, rateOf: fx, today: '2026-12-28', validityDays: 14 }).validUntil], ['2026-12-31', '2027-01-11']);
  const lines = rateQuoteLines(d, 2, fx, (() => { let i = 0; return () => `l${++i}`; })());
  same('each part of the rate is a line: buy = the sheet, sell = buy + margin on the freight', lines.map(l => [l.code, l.basis, l.qty, l.currency, l.buyRate, l.rate, l.amount]), [['OFT', 'Per Container', 2, 'USD', 720, 790, 1580], ['BAF', 'Per Container', 2, 'USD', 90, 90, 180]]);
  const fin = computeChargeFinancials(lines, { INR: 1, USD: 90, EUR: 0, AED: 0 });
  ok('the quote\'s own margin sum is 2 x USD 70', fin.marginINR === 2 * 70 * 90 && !fin.buyMissing, fin);
  ok('carrier, transit, free days and offered freight come along', d.transitDays === 5 && d.freeDaysPod === 14 && d.offeredUsd === 880 && d.marginSource === 'lane');
  const flat = rateQuoteLines(rateQuoteDraft(hc, { count: 1, rules: {}, rateOf: fx, today: '2026-12-28', validityDays: 14 }), 1, fx);
  ok('no margin set: sell equals buy', flat.every(l => l.rate === l.buyRate));
  const eur = { ...hc, currency: 'EUR', surcharges: [], baseFreight: 1000, allIn: 1000 };
  ok('a euro sheet gets the dollar margin in euros, or none with a note when a rate is missing', rateQuoteLines({ rate: eur, marginUsd: 99 }, 1, fx)[0].rate === 1090 && /not added/.test(rateQuoteDraft(eur, { count: 1, rules, rateOf: none, today: '2026-12-28', validityDays: 14 }).marginNote));
  ok('changing the port or the size on the form means the rate no longer fits', rateStillFits(d, { polCode: 'INMUN', podCode: 'AEJEA', equipmentRows: [{ containerType: "40'HC", qty: 3 }] }) && !rateStillFits(d, { polCode: 'INMUN', podCode: 'SGSIN', equipmentRows: [{ containerType: "40'HC", qty: 3 }] }) && !rateStillFits(d, { polCode: 'INMUN', podCode: 'AEJEA', equipmentRows: [{ containerType: "40'HC", qty: 1 }, { containerType: "20'GP", qty: 1 }] }));
}
// ── the old list and the table ──
{
  const old: any = { id: 'o', carrierId: 'c', carrierName: 'Maersk Line', polCode: 'INMUN', polName: 'Mundra', podCode: 'AEJEA', podName: 'Jebel Ali', equipmentType: "40'HC", baseFreightUSD: 600, bafUSD: 50, cafUSD: 0, thcOriginINR: 9000, docFeeINR: 2500, validFrom: '2026-12-01', validTo: '2026-12-31', transitDays: 6, serviceRoute: 'Direct', contractNo: 'C-1', reliabilityScore: 90 };
  const r = rowsFromOldRates([old, { ...old, validTo: '' }], ports);
  same('"Move to the rate library" keeps every field', r.rows.map(x => [x.polCode, x.podCode, x.equipment, x.currency, x.baseFreight, x.surcharges, x.validFrom, x.validTo, x.transitDays, x.service, x.contractRef, x.remarks]), [['INMUN', 'AEJEA', "40'HC", 'USD', 600, [{ code: 'BAF', amount: 50, currency: 'USD' }, { code: 'THC', amount: 9000, currency: 'INR' }, { code: 'DOC', amount: 2500, currency: 'INR' }], '2026-12-01', '2026-12-31', 6, 'Direct', 'C-1', 'Reliability 90%']]);
  ok('... a row without validity is reported, not guessed', r.errors.length === 1);
  const db = rateToDb(hc, 'T1', 'U1');
  same('to the table and back', rateFromDb({ ...db, id: 'i', upload_id: 'U1', created_at: 'now', base_freight: '720.00', all_in: '810.00' }), { surcharges: hc.surcharges, id: 'i', uploadId: 'U1', createdAt: 'now', carrierName: hc.carrierName, polCode: 'INMUN', podCode: 'AEJEA', equipment: "40'HC", currency: 'USD', baseFreight: 720, allIn: 810, validFrom: '2026-12-01', validTo: '2026-12-31', transitDays: 5, freeDaysPol: 5, freeDaysPod: 14, service: 'Gulf Express', sourceFile: 'sample.xlsx' });
  const sql = readFileSync('supabase/migrations/20261228000001_fix13_impress.sql', 'utf8'); const table = sql.slice(sql.indexOf('create table if not exists public.tenant_rate_rows'), sql.indexOf('tenant_rate_rows_all_in_check'));
  ok('front and back agree: every column the app reads or writes is in the table', [...new Set([...Object.keys(db), ...RATE_DB_COLUMNS])].every(c => new RegExp(`^  ${c} `, 'm').test(table)));
  ok('audit words', uploadAuditText('Sample Line', pc.rows) === 'Rate sheet uploaded: Sample Line, 5 rows, valid 01-Dec-2026–31-Mar-2027', uploadAuditText('Sample Line', pc.rows));
}
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
