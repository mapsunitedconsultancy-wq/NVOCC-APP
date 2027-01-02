/** Fix 16 1.2 / 1.3: tariff rows and customer rates (checks, overlap, copy lane, Excel preview, export). Run: npx tsx src/lib/fix16-1.2.test.ts */
import { rateRowProblems, cleanRateRow, overlappingRow, isRateLive, copyLaneRows, previewRateImport, rateTemplateAoa, rateExportAoa, laneText, dateText, isoDateOf, type TariffRate, type CustomerRate } from './tariff';
import { CHARGE_BASES, quantityForBasis } from './chargeBasis';

let pass = 0, fail = 0; const ok = (n: string, c: unknown, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };

const heads = [{ code: 'OFR', name: 'Ocean Freight' }, { code: 'THC', name: 'THC' }, { code: 'DOC', name: 'Doc' }];
const base: TariffRate = { id: 't1', chargeCode: 'OFR', direction: 'Export', serviceType: 'FCL', pol: 'INMUN', pod: 'AEJEA', containerType: "40'HC", cargoCategory: 'General', basis: 'Per container (any)', currency: 'USD', sellRate: 850, validFrom: '2027-01-01', validTo: '2027-03-31' };
const ctx = { heads, rows: [] as TariffRate[] };

ok('a full row has no problems', rateRowProblems(base, ctx).length === 0, rateRowProblems(base, ctx));
ok('charge must be a live Charge Master head', rateRowProblems({ ...base, chargeCode: 'XYZ' }, ctx)[0]?.includes('not a live head'));
ok('basis must be from the list', rateRowProblems({ ...base, basis: 'Per banana' as any }, ctx).some(p => /basis/.test(p)));
ok('currency must be from the one list', rateRowProblems({ ...base, currency: 'XXX' as any }, ctx).some(p => /Currency/.test(p)));
ok('box type must be from CONTAINER_TYPES or Any', rateRowProblems({ ...base, containerType: "53'XX" }, ctx).some(p => /Box type/.test(p)) && rateRowProblems({ ...base, containerType: 'Any' }, ctx).length === 0);
ok('valid to before valid from is refused', rateRowProblems({ ...base, validTo: '2026-12-01' }, ctx).some(p => /before/.test(p)));
ok('negative sell rate refused', rateRowProblems({ ...base, sellRate: -1 }, ctx).length > 0);
ok('customer rate needs a customer', rateRowProblems({ ...base }, { ...ctx, customer: true }).some(p => /customer/.test(p)));
ok('Per TEU is on the basis list', (CHARGE_BASES as readonly string[]).includes('Per TEU'));
ok('Per TEU counts a 45-foot box as 2 TEU', quantityForBasis('Per TEU', { boxes: ["20'GP", "40'HC", "45'HC"], hblCount: 1, cbm: 0, weightKg: 0 }) === 5);

// overlap: same charge, direction, service, lane, line, box, cargo and overlapping dates
const other: TariffRate = { ...base, id: 't2', validFrom: '2027-03-01', validTo: '2027-06-30', createdBy: 'Asha' };
const msg = rateRowProblems(other, { heads, rows: [base] });
ok('an overlapping live row is refused, naming the other row', msg.length === 1 && msg[0].includes('OFR Export INMUN → AEJEA') && msg[0].includes('01-Jan-2027 to 31-Mar-2027'), msg);
ok('back-to-back dates do not overlap', rateRowProblems({ ...other, validFrom: '2027-04-01' }, { heads, rows: [base] }).length === 0);
ok('an open row overlaps anything after it', overlappingRow({ ...other, validFrom: '2030-01-01', validTo: undefined }, [{ ...base, validTo: undefined }]) !== null);
ok('an archived row never blocks', rateRowProblems(other, { heads, rows: [{ ...base, deletedAt: '2027-01-02' }] }).length === 0);
ok('another box type is another slot', rateRowProblems({ ...other, containerType: "20'GP" }, { heads, rows: [base] }).length === 0);
ok('another customer is another slot', overlappingRow({ ...other, partyId: 'p2' } as CustomerRate, [{ ...base, partyId: 'p1' } as CustomerRate]) === null);
ok('the row being edited never clashes with itself', rateRowProblems({ ...base, sellRate: 900 }, { heads, rows: [base] }).length === 0);

// live on a date
ok('live inside the dates', isRateLive(base, '2027-02-10') && isRateLive(base, '2027-01-01') && isRateLive(base, '2027-03-31'));
ok('not live before or after, or when archived', !isRateLive(base, '2026-12-31') && !isRateLive(base, '2027-04-01') && !isRateLive({ ...base, deletedAt: 'x' }, '2027-02-01'));

// clean
const c = cleanRateRow({ ...base, pol: 'inmun', pod: ' any ', containerType: '', cargoCategory: undefined as any, sellRate: '850.555' as any, validFrom: '01-Jan-2027', remarks: '  ' });
ok('clean: codes upper case, Any in one form, 2 decimals, ISO date, no empty remark', c.pol === 'INMUN' && c.pod === undefined && c.containerType === 'Any' && c.cargoCategory === 'Any' && c.sellRate === 850.56 && c.validFrom === '2027-01-01' && !('remarks' in c), c);
ok('lane text', laneText(c) === 'INMUN → Any' && laneText({ pol: 'INMUN', pod: 'AEJEA', fpod: 'AEAUH' }) === 'INMUN → AEJEA → AEAUH');
ok('Indian date text', dateText('2027-01-02') === '02-Jan-2027' && dateText(undefined) === '—' && isoDateOf('31/01/2027') === '2027-01-31');

// copy lane
let k = 0; const id = () => `n${++k}`;
const rows: TariffRate[] = [base, { ...base, id: 't3', chargeCode: 'THC', currency: 'INR', sellRate: 15500, basis: 'Per container (any)' }, { ...base, id: 't4', pod: 'NLRTM' }];
const cp = copyLaneRows(rows, { pol: 'INMUN', pod: 'AEJEA' }, { pol: 'INNSA', pod: 'AEJEA' }, id, { by: 'Asha', at: '2027-01-02T10:00:00Z' });
ok('copy lane: both rows of the lane copied, with new ids and the new lane', cp.made.length === 2 && cp.made.every(r => r.pol === 'INNSA' && r.id.startsWith('n')) && cp.skipped.length === 0);
const cp2 = copyLaneRows([...rows, ...cp.made], { pol: 'INMUN', pod: 'AEJEA' }, { pol: 'INNSA', pod: 'AEJEA' }, id, { by: 'Asha', at: 'x' });
ok('copy again: each row that would overlap is skipped with the reason', cp2.made.length === 0 && cp2.skipped.length === 2 && /already prices/.test(cp2.skipped[0].reason));
ok('copy never changes the source rows', rows[0].pol === 'INMUN' && rows.length === 3);

// Excel preview
const tpl = rateTemplateAoa(false);
ok('template: header row and an example without a price', tpl.length === 2 && tpl[0][0] === 'Charge code' && tpl[1][tpl[0].indexOf('Sell rate')] === '');
const sheet = [tpl[0],
  ['OFR', 'Export', 'FCL', 'INMUN', 'AEJEA', '', '', "40'HC", 'General', 'Per container (any)', 'USD', '900', '700', '', '01-Jan-2027', '31-Mar-2027', 'changed'],
  ['THC', 'Export', 'FCL', 'INMUN', 'AEJEA', '', '', '40HC', 'General', 'per container (any)', 'INR', '15,500', '', '', '2027-01-01', '', ''],
  ['ZZZ', 'Export', 'FCL', 'INMUN', 'AEJEA', '', '', "40'HC", 'General', 'Per B/L', 'INR', '10', '', '', '01-Jan-2027', '', ''],
  ['DOC', 'Export', 'FCL', 'INMUN', 'AEJEA', '', '', 'Any', 'Any', 'Per B/L', 'INR', '', '', '', '01-Jan-2027', '', ''],
  ['OFR', 'Export', 'FCL', 'INMUN', 'AEJEA', '', '', "40'HC", 'General', 'Per container (any)', 'USD', '950', '', '', '01-Feb-2027', '', ''],
  ['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
];
const pv = previewRateImport(sheet, { heads, rows: [base], existing: [base as CustomerRate], newId: id, stamp: { by: 'Asha', at: '2027-01-02' } });
ok('preview: same slot + same start date changes the row', pv.change.length === 1 && pv.change[0].id === 't1' && pv.change[0].after.sellRate === 900 && pv.change[0].before.sellRate === 850);
ok('preview: a new slot is added (40HC read as 40\'HC, 15,500 read as 15500)', pv.add.length === 1 && pv.add[0].chargeCode === 'THC' && pv.add[0].containerType === "40'HC" && pv.add[0].sellRate === 15500, pv.add);
ok('preview: unknown head, empty price and an overlap are rejected with the line and why', pv.reject.length === 3 && pv.reject.map(r => r.line).join(',') === '4,5,6' && /not a live head/.test(pv.reject[0].reason) && /sell rate/.test(pv.reject[1].reason) && /already prices/.test(pv.reject[2].reason), pv.reject);
ok('preview saves nothing (existing list unchanged)', base.sellRate === 850);
const bad = previewRateImport([['Code', 'Something']], { heads, rows: [], existing: [], newId: id, stamp: { by: 'a', at: 'b' } });
ok('a sheet without the needed columns is refused once, naming them', bad.reject.length === 1 && /no column/.test(bad.reject[0].reason));
const cust = previewRateImport([rateTemplateAoa(true)[0], ['Acme Exports', 'OFR', 'Export', 'FCL', 'INMUN', 'AEJEA', '', '', "40'HC", 'General', 'Per container (any)', 'USD', '800', '', '', '01-Jan-2027', '', ''], ['Nobody', 'OFR', 'Export', 'FCL', 'INMUN', 'AEJEA', '', '', "40'HC", 'General', 'Per container (any)', 'USD', '800', '', '', '01-Jan-2027', '', '']],
  { heads, rows: [], existing: [] as CustomerRate[], customer: true, parties: [{ id: 'p1', name: 'Acme Exports' }], newId: id, stamp: { by: 'a', at: 'b' } });
ok('customer import: customer found by name, source Typed; an unknown name rejected', cust.add.length === 1 && cust.add[0].partyId === 'p1' && cust.add[0].source === 'Typed' && cust.reject.length === 1 && /No party/.test(cust.reject[0].reason));

// export
const ex = rateExportAoa([{ ...base, buyRate: 700 } as CustomerRate], { customer: false, withBuy: false });
ok('export without buy rate for people who may not see it', !ex[0].includes('Buy rate') && ex[1].includes(850) && ex[1].includes('01-Jan-2027'));
ok('export with buy rate for finance', rateExportAoa([{ ...base, buyRate: 700 } as CustomerRate], { customer: false, withBuy: true })[1].includes(700));

console.log(`\nFix 16 1.2: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
