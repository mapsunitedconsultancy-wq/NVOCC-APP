/**
 * Fix 14 T2: what the full export and import click-through turned up.   Run: npx tsx src/lib/fix14-t2.test.ts
 */
import fs from 'node:fs';
import { findLine, lineOptions, realLineCode, STANDARD_LINES } from './mblCarriers';
import { computeJobPnl } from './jobPnl';
import { missingFirmFieldsFor, needsCin } from './tenantPrintGate';
import { quoteRatesText, quoteTotal } from './quoteTotal';
import { buildIgmPrintModel } from './manifestPrintModels';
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
ok('only a company is asked for a CIN: proprietor, partnership and LLP print without one', needsCin({ gstin: '24AAACT1234K1ZM' }) && !needsCin({ gstin: '24AAAPT1234K1ZM' }) && !needsCin({ gstin: '24AAAFT1234K1ZM' }) && needsCin({ legalName: 'X Pvt Ltd' }) && !needsCin({ legalName: 'X Shipping LLP' }) && !needsCin({ legalName: 'X Traders' }) && needsCin(null));
ok('a proprietor with everything else on file may print', missingFirmFieldsFor('INVOICE', { legalName: 'X Traders', gstin: '24AAAPT1234K1ZL', email: 'a@x.example', registeredAddress: 'A', bankAccounts: [{ accountNumber: '1', ifsc: 'T', isPrimary: true } as any] }).filter(m => !/GSTIN/.test(m)).length === 0);
const q = { totalPriceINR: 0, chargeLines: [{ currency: 'USD', amount: 1800 }, { currency: 'INR', amount: 9500 }], fxRates: {} };
ok('a quote without a USD rate prints its amounts, never a total of zero rupees', quoteTotal(q).text === 'USD 1,800 + ₹9,500.00' && !quoteTotal(q).inINR, quoteTotal(q));
ok('with a rate it prints rupees', quoteTotal({ ...q, totalPriceINR: 173300, fxRates: { USD: 91 } }).text === '₹1,73,300.00' && quoteRatesText({ USD: 91, EUR: 0, INR: 1 }) === 'Exchange rate: 1 USD = ₹91');
ok('an old quote without saved rates keeps its total; an empty quote prints a dash', quoteTotal({ ...q, totalPriceINR: 5000, fxRates: undefined }).inINR && quoteTotal({}).text === '—' && quoteRatesText(undefined) === '');
const pm = src('src/components/common/PrintModal.tsx'); const css = src('src/index.css');
ok('prints keep their own shape and go over several pages when long', /addPagedSheet\(pdf, canvas, targetEl\)/.test(pm) && !/addImage\(imgData, 'JPEG', 0, position, pdfWidth, pdfHeight\)/.test(pm));
ok('the footer inside the sheet is hidden in the PDF (no second footer)', !/if \(node instanceof HTMLElement\)/.test(pm) && /\(node as HTMLElement\)\.style\.display = 'none'/.test(pm));
ok('the PDF maker measures text with an inline image', /img\[width="1"\]\[height="1"\]\[src\^="data:image\/gif"\] \{ display: inline !important/.test(css));
const igm = buildIgmPrintModel({ vesselName: 'MV X', voyageNumber: '1E', lines: ['A1', 'A2'].map(c => ({ hblNumber: 'H-1', mblNumber: 'M-1', containerNumber: c, grossWeightKg: 1 })) }, { firm: {} } as any);
ok('one House BL with two boxes is one HBL on the IGM', igm.totals.hbls === 1 && igm.totals.lines === 2 && igm.totals.containers === 2, igm.totals);
console.log(`\n${passed} passed, ${failed} failed`); if (failed) process.exit(1);
