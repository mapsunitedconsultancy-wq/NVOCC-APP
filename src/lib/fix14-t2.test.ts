/**
 * Fix 14 T2: what the full export and import click-through turned up.   Run: npx tsx src/lib/fix14-t2.test.ts
 */
import fs from 'node:fs';
import { findLine, lineOptions, realLineCode, STANDARD_LINES } from './mblCarriers';
import { computeJobPnl } from './jobPnl';
import { noRateMessage } from './exchangeRates'; import { can, canAccessModule } from '../utils/rbac';
let passed = 0; let failed = 0; const ok = (n: string, c: unknown, x?: unknown) => { if (c) { passed++; console.log(`ok - ${n}`); } else { failed++; console.log(`NOT OK - ${n}`, x ?? ''); } };
const src = (f: string) => fs.readFileSync(f, 'utf8');

const parties = [{ name: 'Sample Line', code: 'SAMP-MUM', type: 'Carrier' }, { name: 'Maersk', code: 'MAER-MUM', type: 'Carrier' }, { name: 'Old Line', type: 'Carrier', deleted_at: 'x' }, { name: 'A Shipper', type: 'Shipper' }];
const opts = lineOptions(parties);
ok("the MBL form offers the company's own line", opts.some(o => o.name === 'Sample Line'));
ok('a line already on the list is not offered twice', opts.length === STANDARD_LINES.length + 1, opts.length);
ok('an archived line and a shipper are not offered', !opts.some(o => /Old Line|Shipper/.test(o.name)));
ok('our own party code is never shown as a line code', opts.find(o => o.name === 'Sample Line')!.scac === '' && realLineCode('Sample Line', 'SAMP-MUM') === '' && realLineCode('Maersk', 'MAER-MUM') === 'MAEU');
ok("a job's line is found by name or by code", findLine(opts, 'Maersk', 'MAER-MUM')?.scac === 'MAEU' && findLine(opts, 'sample line')?.name === 'Sample Line' && findLine(opts, '', 'HLCU')?.scac === 'HLCU');
ok('an unknown line is not replaced by the first of the list', findLine(opts, 'Nobody Line') === undefined && findLine(opts, '', '') === undefined);
ok('editing a BL of a line that is on no list keeps that line', lineOptions([], { name: 'Removed Line', scac: 'RMVD' }).some(o => o.name === 'Removed Line' && o.scac === 'RMVD'));
ok('no line is chosen for the person on a new BL', /useState<LineOption>\(NO_LINE\)/.test(src('src/pages/mbl/RecordMblModal.tsx')));

ok('Finance may set rates, map Tally and import, and has no Settings page', can({ role: 'finance' } as any, 'exchangeRate.edit') && can({ role: 'finance' } as any, 'tally.edit') && can({ role: 'finance' } as any, 'data.import') && !canAccessModule('finance', 'settings'));
const inv = src('src/pages/invoicing/InvoicingPage.tsx');
ok('so those three open in Invoicing for them, each by its own right', /perm\.can\('exchangeRate\.edit'\) && <ExchangeRatesPanel/.test(inv) && /perm\.can\('tally\.edit'\) && <TallyLedgerPanel/.test(inv) && /perm\.can\('data\.import'\) && <ImportPanel/.test(inv));
ok('the "no rate" message says where, for both', /Settings > Exchange Rates/.test(noRateMessage()) && /Invoicing > Rates, Tally & Import/.test(noRateMessage()));
ok('a missing USD rate is said on the Charges step', /<UsdRateNeeded \/>/.test(src('src/pages/shipments/CreateShipmentModal.tsx')));
ok('no test buttons on the job form', !/Bad Checksum|MSKU2345610/.test(src('src/pages/shipments/CreateShipmentModal.tsx')));
const job = src('src/pages/shipments/CreateShipmentModal.tsx');
ok('a new job keeps the USD rate it was booked at', /roe: FX_USD_INR, roeDate/.test(job));
const j: any = { id: 'J1', roe: 91, containers: [], charges: [{ id: 'c', chargeName: 'Freight', currency: 'USD', amount: 1800, buyAmount: 1400, basis: 'Per shipment', quantity: 1, unitRate: 1800 }] };
ok('so its profit does not move when the company rate changes', computeJobPnl(j, [], [], () => 91).marginINR === computeJobPnl(j, [], [], () => 99).marginINR && computeJobPnl(j, [], [], () => 99).totalRevenueINR === 163800, computeJobPnl(j, [], [], () => 99));
ok('transit days are counted, never a fixed 30', !/transitDays: 30/.test(job));
ok('the invoice form shows the VGM the invoice prints', /readOnly value=\{selectedShipmentId \? invoiceVgmWeightText\(/.test(src('src/pages/invoicing/CreateInvoiceModal.tsx')));
console.log(`\n${passed} passed, ${failed} failed`); if (failed) process.exit(1);
