/**
 * Round 11c fix 4: the last fix round before the sales demo.
 * Pure rules are tested directly; screen wiring that cannot run without a browser is checked as source text,
 * in the same style as the earlier round tests.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const gst = await import('./gstCompliance.ts');
const num = await import('./invoiceNumbering.ts');
const ipv = await import('./invoicePrintView.ts');
const irules = await import('./invoiceRules.ts');
const md = await import('./manifestDocs.ts');
const anv = await import('./arrivalNoticeView.ts');
const pfacts = await import('./printFacts.ts');
const iroute = await import('./importRoute.ts');
const igmh = await import('./igmHeader.ts');
const igml = await import('./igmLine.ts');
const ijs = await import('./importJobStatus.ts');
const sysclock = await import('../utils/systemClock.ts');
const uadm = await import('./userAdmin.ts');
const rbacMod = await import('../utils/rbac.ts');
const tid = await import('./trustedIdentity.ts');
const vonly = await import('./viewOnly.ts');
const wsSync = await import('./workspaceSync.ts');
const qsign = await import('./quoteSigner.ts');
const qterms = await import('./quoteTerms.ts');
const zfocus = await import('./zeroFocus.ts');

const GUJ = '24AAKCK4521P1Z7'; // valid, Gujarat
const MAH = '27AAPFU0939F1ZV'; // valid, Maharashtra
const FIRM = { gstin: GUJ, legalName: 'Test Freight Pvt Ltd', lutNumber: 'AD240000000001A' };

const party = (over: any) => ({ id: 'p1', name: 'Party', country: 'India', city: '', state: '', address: '', ...over });
const inv = (over: any) => ({
  id: 'MT/26-27/0001', invoiceNumber: 'MT/26-27/0001', invoiceType: 'Tax Invoice', status: 'Issued',
  invoiceDate: '10-Dec-2026', dueDate: '24-Dec-2026',
  billToPartyId: 'p1', billToPartyName: 'Party', billToGstin: '', billToState: '', billToStateCode: '', placeOfSupply: '',
  isExport: false, isReverseCharge: false,
  lineItems: [{ id: 'l1', hsnSacCode: '996511', description: 'Freight', quantity: 1, unit: 'JOB', rate: 1000, currency: 'INR', amount: 1000, gstRate: 18, gstAmount: 180, totalAmount: 1180 }],
  subtotal: 1000, cgstAmount: 90, sgstAmount: 90, igstAmount: 0, totalTax: 180, roundOff: 0, grandTotal: 1180,
  amountPaid: 0, balanceDue: 1180, paymentTerms: '14 Days', ...over,
});

// ─── A1: place of supply for foreign parties ───────────────────────────────────────────────
test('A1: a party whose country is not India gets place of supply 96 and no Indian state code', () => {
  const belgian = party({ id: 'be', name: 'Schelde Chemie NV', country: 'Belgium', city: 'Antwerp' });
  // the old invoice: state code 24 and "Antwerp" as the state, CGST + SGST charged
  const old = inv({ billToPartyId: 'be', billToPartyName: 'Schelde Chemie NV', billToState: 'Antwerp', billToStateCode: '24', placeOfSupply: '24 — Gujarat' });
  const r = gst.resolveInvoiceBillTo(old, [belgian] as any);
  assert.equal(r.foreign, true);
  assert.equal(r.posCode, '96');
  assert.equal(r.stateCode, '');
  assert.equal(r.country, 'Belgium');
});

test('A1: an Indian party takes its state from its GSTIN, else its address state', () => {
  const withGstin = gst.resolveInvoiceBillTo(inv({ billToGstin: MAH, billToStateCode: '24', placeOfSupply: '24 — Gujarat' }), []);
  assert.equal(withGstin.foreign, false);
  assert.equal(withGstin.posCode, '27', 'the GSTIN wins over a stored default of 24');
  const noGstin = gst.resolveInvoiceBillTo(inv({ billToPartyId: 'x', billToPartyName: 'Surat Trader' }), [party({ id: 'x', name: 'Surat Trader', state: 'Maharashtra' })] as any);
  assert.equal(noGstin.posCode, '27');
});

test('A1: foreign and other-state supplies are IGST; only the company\'s own state is CGST + SGST', () => {
  assert.equal(gst.taxSplitFor({ foreign: true, posCode: '96', firmStateCode: '24' }), 'IGST');
  assert.equal(gst.taxSplitFor({ foreign: false, posCode: '27', firmStateCode: '24' }), 'IGST');
  assert.equal(gst.taxSplitFor({ foreign: false, posCode: '24', firmStateCode: '24' }), 'CGST_SGST');
});

// ─── A2: GSTR-1 grouping and validation ────────────────────────────────────────────────────
test('A2: registered Indian -> B2B, unregistered Indian -> B2C by state, foreign -> export with POS 96', () => {
  const b2b = gst.classifyGstr1Invoice(inv({ billToGstin: MAH, igstAmount: 180, cgstAmount: 0, sgstAmount: 0 }) as any, []);
  assert.equal(b2b.table, '4A');
  assert.equal(b2b.posCode, '27');
  const b2c = gst.classifyGstr1Invoice(inv({ billToPartyId: 'u', billToPartyName: 'Retail Co' }) as any, [party({ id: 'u', name: 'Retail Co', state: 'Gujarat' })] as any);
  assert.equal(b2c.table, '7');
  assert.equal(b2c.posCode, '24');
  const belgian = party({ id: 'be', name: 'Schelde Chemie NV', country: 'Belgium' });
  const foreign = gst.classifyGstr1Invoice(inv({ billToPartyId: 'be', billToPartyName: 'Schelde Chemie NV', billToStateCode: '24', placeOfSupply: '24 — Gujarat' }) as any, [belgian] as any);
  assert.equal(foreign.table, '6A', 'never B2C local');
  assert.equal(foreign.posCode, '96');
});

test('A2: the validation lists every failure by invoice number and is clean only when every check passes', () => {
  const clean = inv({ billToGstin: GUJ });
  assert.deepEqual(gst.validateGstr1Invoices([clean] as any, FIRM, []), []);

  const belgian = party({ id: 'be', name: 'Schelde Chemie NV', country: 'Belgium' });
  const bad = inv({ id: 'MT/26-27/0002', invoiceNumber: 'MT/26-27/0002', billToPartyId: 'be', billToPartyName: 'Schelde Chemie NV', isExport: true });
  const codes = (list: any[]) => gst.validateGstr1Invoices(list as any, FIRM, [belgian] as any).map(i => `${i.invoiceNumber}:${i.code}`);
  assert.ok(codes([bad]).includes('MT/26-27/0002:CGST_ON_FOREIGN'), 'CGST/SGST on a foreign invoice is an error that names the invoice');

  const dup = codes([inv({ billToGstin: GUJ }), inv({ billToGstin: GUJ })]);
  assert.ok(dup.some(c => c.endsWith(':DUPLICATE_INVOICE_NUMBER')));

  const badGstin = codes([inv({ billToGstin: '24AAKCK4521P1Z9' })]);
  assert.ok(badGstin.some(c => c.endsWith(':BUYER_GSTIN_INVALID')));
  const badState = codes([inv({ billToGstin: '99AAKCK4521P1Z7' })]);
  assert.ok(badState.some(c => /BUYER_GSTIN/.test(c)), 'a GSTIN with an unknown state code fails');

  const wrongTotal = codes([inv({ billToGstin: GUJ, grandTotal: 5000 })]);
  assert.ok(wrongTotal.some(c => c.endsWith(':TOTAL_MISMATCH')));

  const interWithCgst = codes([inv({ billToGstin: MAH })]);
  assert.ok(interWithCgst.some(c => c.endsWith(':CGST_ON_INTERSTATE')));

  const noPos = codes([inv({ billToPartyId: 'zz', billToPartyName: 'Nowhere Ltd' })]);
  // an unregistered party with no state at all has no place of supply
  assert.ok(noPos.some(c => c.endsWith(':POS_MISSING')));
});

test('A2: a cancelled invoice is left out of the GSTR-1 checks and counted as cancelled', () => {
  const cancelled = inv({ status: 'Cancelled', billToGstin: '', grandTotal: 1 });
  assert.deepEqual(gst.validateGstr1Invoices([cancelled] as any, FIRM, []), []);
  const doc = gst.computeGstr1DocSummary([inv({ billToGstin: GUJ }), cancelled] as any);
  assert.equal(doc[0].cancelled, 1);
  assert.equal(doc[0].netIssued, 1);
});

// ─── A3: one invoice series per company per financial year ─────────────────────────────────
test('A3: the next number looks at every invoice of the year whatever prefix the older rows used', () => {
  const used = ['MAP/26-27/0001', 'MAPS/26-27/0001', 'MAP/26-27/0002', 'MAPS/26-27/0002', 'MAPS/25-26/0099'];
  assert.equal(num.nextSeriesSeq(used, 'MT', '26-27', false, 1, '26-27'), 3);
  assert.equal(num.nextSeriesSeq(used, 'MT', '27-28', false, 50, '26-27'), 1, 'a new financial year restarts at 0001');
  assert.equal(num.highestUsedSeqAnyPrefix(used, '26-27', false), 2);
});

test('A3: a running number already used in the year is refused, whatever its prefix', () => {
  const used = ['MAP/26-27/0001', 'MAPS/26-27/0002'];
  const ok = { prefix: 'MT', fy: '26-27', isCreditNote: false };
  assert.equal(num.validateSeriesNumber('MT/26-27/0003', ok, used), null);
  assert.match(num.validateSeriesNumber('MT/26-27/0002', ok, used) || '', /Running number 0002/);
  assert.match(num.validateSeriesNumber('MT/26-27/0001', ok, used) || '', /already used/);
});

test('A3: the 16-character GST limit is kept (PREFIX/FY/NNNN)', () => {
  assert.equal(num.buildSeriesNumber('MT', '26-27', 3, false), 'MT/26-27/0003');
  assert.ok(num.buildSeriesNumber('ABCD', '26-27', 1234, false).length <= 16);
});

test('A3: only a Super Admin or Finance user can cancel an unpaid invoice', () => {
  assert.equal(irules.canCancelInvoiceRole('super_admin'), true);
  assert.equal(irules.canCancelInvoiceRole('finance'), true);
  assert.equal(irules.canCancelInvoiceRole('operations'), false);
  assert.equal(irules.cancelBlockReason({ status: 'Issued', amountPaid: 0 }, 'finance'), null);
  assert.match(irules.cancelBlockReason({ status: 'Issued', amountPaid: 0 }, 'sales') || '', /Super Admin or Finance/);
  assert.match(irules.cancelBlockReason({ status: 'Partially Paid', amountPaid: 500 }, 'super_admin') || '', /unpaid/);
  assert.match(irules.cancelBlockReason({ status: 'Cancelled' }, 'super_admin') || '', /already cancelled/);
});

test('A3: cancelInvoice checks the role and the unpaid rule and logs who did it', () => {
  const ctx = read('../context/AppContext.tsx');
  assert.match(ctx, /cancelBlockReason\(target, currentUser\.role\)/);
  assert.match(ctx, /Cancelled by \$\{currentUser\.name\}/);
  const page = read('../pages/invoicing/InvoicingPage.tsx');
  // Fix 11 G2: the state alone decides if it shows (invoiceCancelProblem, no stand-in role), the role disables it
  assert.match(page, /invoiceCancelProblem\(inv\)[\s\S]*perm\.btn\('invoice\.cancel'\)/);
  const pm = read('../components/common/PrintModal.tsx');
  assert.match(pm, /data-cancelled-banner/);
  assert.match(pm, /data\.status === 'Cancelled'/);
});

// ─── A4: numbering for a new company ───────────────────────────────────────────────────────
test('A4: the company prefix is 2 to 4 letters and MAP / MAPS are blocked for any other company', () => {
  assert.equal(num.cleanTypedPrefix('mt'), 'MT');
  assert.equal(num.cleanTypedPrefix('M'), '');
  assert.equal(num.cleanTypedPrefix('ABCDE'), '');
  assert.equal(num.validateCompanyPrefix('MT', false).ok, true);
  assert.equal(num.validateCompanyPrefix('MAP', false).ok, false);
  assert.equal(num.validateCompanyPrefix('maps', false).ok, false);
  assert.equal(num.validateCompanyPrefix('MAPS', true).ok, true, 'the original MAPS company keeps its prefix');
  assert.equal(num.validateCompanyPrefix('TOOLONG', false).ok, false);
  assert.equal(md.isReservedDemoPrefix('MAP'), true);
});

test('A4: job, quote, HBL, invoice, DO and the document series use the one prefix; the first job asks for it', () => {
  const ctx = read('../context/AppContext.tsx');
  assert.match(ctx, /docPrefix: \(prev\.docPrefix \|\| ''\)\.trim\(\) \? prev\.docPrefix : typed/);
  const job = read('../pages/shipments/CreateShipmentModal.tsx');
  // Fix 11 B6: the first booking asks for the prefix; the job number then comes from the server on save
  assert.match(job, /if \(!\(await ensureNumberingPrefix\(\)\)\) return;/);
  assert.match(read('../context/AppContext.tsx'), /requestDocNumber\('JOB'/);
  const settings = read('../pages/settings/SettingsPage.tsx');
  assert.doesNotMatch(settings, /demoSample\('MUNJEA', 'POLPOD'\)/, 'the HBL preview shows real port codes');
  assert.match(settings, /generateIndustryHblNumber\(\{/);
});

// ─── A5: invoice print details ─────────────────────────────────────────────────────────────
test('A5: an all-INR invoice prints no USD rate and no "freight in USD" term; GST % shows on every line', () => {
  assert.equal(ipv.invoiceHasForeignCurrencyLine([{ currency: 'INR' }]), false);
  assert.equal(ipv.invoiceHasForeignCurrencyLine([{ currency: 'INR' }, { currency: 'USD' }]), true);
  const terms = ['1. Payment is due.', '3. Freight in USD settled at RBI reference rate on invoice date.'];
  assert.deepEqual(ipv.termsWithoutFxLine(terms, false), ['1. Payment is due.']);
  assert.deepEqual(ipv.termsWithoutFxLine(terms, true), terms);
  assert.equal(ipv.lineGstPercent({ gstRate: 18 }), 18);
  assert.equal(ipv.lineGstPercent({ gstRate: 0 }), 0);
  assert.equal(ipv.lineGstPercent({ amount: 1000, gstAmount: 90 } as any), 9);
  const pm = read('../components/common/PrintModal.tsx');
  assert.match(pm, /\{hasUsd && \(\s*<div>\s*<p className="text-\[8px\] font-bold tracking-\[0\.16em\] text-\[#C2640A\] uppercase mb-1">\s*EXCHANGE RATE/);
  assert.match(pm, /termsWithoutFxLine\(termsList/);
});

test('A5: collections never exceed the invoice total; the extra is shown as advance / excess received', () => {
  assert.deepEqual(ipv.splitCollected({ amountPaid: 130000, grandTotal: 127401 }), { collected: 127401, excess: 2599 });
  assert.deepEqual(ipv.splitCollected({ amountPaid: 500, grandTotal: 1000 }), { collected: 500, excess: 0 });
  const page = read('../pages/invoicing/InvoicingPage.tsx');
  assert.match(page, /Advance \/ excess received/);
});

test('H4/A1: no placeholder "Attn", rates on the tax rows, a Country row for a foreign bill-to', () => {
  assert.equal(ipv.cleanAttn('Authorized Representative'), '');
  assert.equal(ipv.cleanAttn('  Rohan Mehta '), 'Rohan Mehta');
  assert.equal(ipv.taxRowRateText([{ gstRate: 18 }], 'CGST'), '9%');
  assert.equal(ipv.taxRowRateText([{ gstRate: 18 }], 'IGST'), '18%');
  assert.equal(ipv.taxRowRateText([{ gstRate: 5 }, { gstRate: 18 }], 'SGST'), '2.5% / 9%');
  assert.equal(ipv.taxRowRateText([{ gstRate: 0 }], 'IGST'), '');
  const pm = read('../components/common/PrintModal.tsx');
  assert.match(pm, /billToInfo\.foreign \? 'TAX ID \/ VAT' : 'GSTIN'/);
  assert.match(pm, /COUNTRY<\/span>\s*\n\s*<span className="font-semibold text-\[#111111\]">\{billToInfo\.country/);
});

test('H4: the LUT Export button looks selected only while no GST is charged', () => {
  const modal = read('../pages/invoicing/CreateInvoiceModal.tsx');
  assert.match(modal, /shownRegime === 'EXPORT_LUT' \? 'bg-emerald-500/);
  assert.match(modal, /const isInterStateSupply = billToForeign \|\|/);
  assert.match(modal, /billToForeign \? 'Tax ID \/ VAT' : 'GSTIN'/);
});

// ─── PART B: export documents ─────────────────────────────────────────────────────────────
const sg = await import('../utils/sailingGenerators.ts');
const vr = await import('./voyageReadiness.ts');
const uop = await import('./usesOfProduct.ts');
const tdrv = await import('./tdrView.ts');
const dof = await import('./doForm.ts');
const egml = await import('../egm-filing/utils/egmLines.ts');
const siTypedMod = await import('./siTyped.ts');

const sailing: any = { id: 's1', vesselName: 'MAERSK KUTCH', voyageNo: '652W', polCode: 'INMUN', polName: 'Mundra', podCode: 'AEJEA', podName: 'Jebel Ali', etd: '2026-12-20', hblIds: [], status: 'OPEN', carrierName: 'Maersk' };
const hblB: any = {
  id: 'h1', hblNumber: 'MTMUNJEA260001', shipmentId: 'J1', mblNumber: 'MBL1', oceanVessel: 'MAERSK KUTCH', voyageNo: '652W',
  polCode: 'INMUN', portOfLoading: 'Mundra', portOfDischarge: 'Jebel Ali', fpodName: 'Jebel Ali',
  shipperName: 'Navlakhi Foods', shipperAddress: 'Mundra', consigneeText: 'Gulf Foods LLC', notifyPartyText: 'SAME AS CONSIGNEE',
  cargoDescription: 'CERAMIC TILES', packageCountAndType: '100 CARTONS', grossWeightKg: 18000, netWeightKg: 17640,
  hsCodes: [], containers: [
    { containerNumber: 'MSKU1234565', containerType: "40'HC", sealNumber: 'SL12345', grossWeightKg: 18000, netWeightKg: 17640, packageCount: 100, hsCode: '69072100' },
  ],
};
const jobB: any = { id: 'J1', status: 'booked', vesselName: 'MAERSK KUTCH', voyageNumber: '652W', hsCode: '', containers: [{ containerNumber: 'MSKU1234565' }] };

test('B1: Uses of Product is prefilled from the HS code description and stays editable', () => {
  // Fix 11 I2: there is no built-in sample HS list any more (the full HS file is the source); a given master still works
  const M = [{ code: '69072100', desc: 'Porcelain Polished Tiles with Water Absorption <= 0.5%' }];
  assert.equal(uop.hsDescription('69072100'), '', 'no sample list: nothing until the full HS file is loaded');
  assert.equal(uop.hsDescription('69072100', M), 'Porcelain Polished Tiles with Water Absorption <= 0.5%');
  assert.equal(uop.hsDescription('1234', M), '', 'a short or unknown code gives nothing, not a guess');
  assert.equal(uop.hsDescription('99999999', M), '');
  assert.equal(uop.resolveUsesOfProduct('', '69072100, 25081010', M), 'Porcelain Polished Tiles with Water Absorption <= 0.5%');
  assert.equal(uop.resolveUsesOfProduct('FLOORING', '69072100'), 'FLOORING', 'a typed value is never replaced');
  assert.equal(uop.resolveUsesOfProduct('', ''), '');
  const hbl = read('../pages/hbl/CreateHblModal.tsx');
  assert.match(hbl, /resolveUsesOfProduct\('', hsList\)/);
  const si = read('../pages/customs-cha/ShippingInstructionsPage.tsx');
  assert.match(si, /data-si-uses-of-product/);
  assert.match(si, /data-si-review-uses/);
  const ctx = read('../context/AppContext.tsx');
  assert.match(ctx, /usesOfProduct: \(overrides\?\.usesOfProduct \|\| si\.parsedData\.usesOfProduct/);
  const typed = siTypedMod.buildTypedSi({ ...siTypedMod.blankTypedSi(), hsCode: '69072100' });
  // Fix 11 I2: with no full HS file loaded (this test) and no sample list, nothing is prefilled (never a guess)
  assert.equal(typed.parsedData.usesOfProduct, undefined);
});

test('B1: a missing Uses of Product is a warning on the Cargo Manifest, never a block', () => {
  const v = sg.validateCargoManifestExport(sailing, [hblB], { requireVgm: true, requireCustomsClearance: false, state: { shipments: [jobB], vgmDeclarations: [] } });
  assert.ok(v.warnings!.some(w => /Missing Uses of Product/.test(w)));
  assert.ok(!v.errors.some(e => /Uses of Product/.test(e)));
  // the warning names the B/L so the "Open B/L" link opens that exact HBL
  const rows = vr.classifyVoyageErrors(v.warnings!, [hblB]);
  const u = rows.find(r => r.field === 'Uses of product')!;
  assert.equal(u.hblNumber, 'MTMUNJEA260001');
  assert.equal(u.fix.view, 'hbl');
  assert.equal(u.fix.param, 'MTMUNJEA260001#uses-of-product');
  const page = read('../pages/manifests/CargoManifestPage.tsx');
  assert.match(page, /tone="warning"/);
});

test('B2: a VGM never blocks the TDR or the Cargo Manifest; a missing one is one warning per container', () => {
  const noVgm = vr.checkVoyage(sailing, { hbls: [hblB], shipments: [jobB], vgmDeclarations: [] }, { requireVgm: true });
  assert.ok(!noVgm.errors.some(e => /VGM/i.test(e)), 'no VGM error');
  assert.equal(noVgm.warnings.filter(w => /VGM/.test(w)).length, 1);
  for (const status of ['Verified', 'Submitted to Line', 'Acknowledged']) {
    const r = vr.checkVoyage(sailing, { hbls: [hblB], shipments: [jobB], vgmDeclarations: [{ id: 'V1', containerNumber: 'MSKU1234565', hblNumber: hblB.hblNumber, shipmentId: 'J1', status, vgmWeightKg: 22000 } as any] }, { requireVgm: true });
    assert.ok(!r.errors.some(e => /VGM/i.test(e)), status);
    assert.ok(!r.warnings.some(w => /VGM/.test(w)), `${status} passes without even a warning`);
  }
  const terminal = vr.checkVoyage(sailing, { hbls: [hblB], shipments: [jobB], vgmDeclarations: [{ id: 'V1', containerNumber: 'MSKU1234565', hblNumber: hblB.hblNumber, status: 'Draft', terminalAcceptedAt: '2026-12-15', vgmWeightKg: 22000 } as any] }, { requireVgm: true });
  assert.ok(!terminal.warnings.some(w => /VGM/.test(w)));
  const draft = vr.checkVoyage(sailing, { hbls: [hblB], shipments: [jobB], vgmDeclarations: [{ id: 'V9', containerNumber: 'MSKU1234565', hblNumber: hblB.hblNumber, status: 'Draft', vgmWeightKg: 22000 } as any] }, { requireVgm: true });
  assert.ok(draft.warnings.some(w => /V9.*Draft/.test(w)));
  // the TDR check uses the same rules
  const tdr = sg.validateTdrExport(sailing, [hblB], { requireVgm: true, requireSeal: true, state: { shipments: [jobB], vgmDeclarations: [] } });
  assert.ok(!tdr.errors.some(e => /VGM/i.test(e)));
  assert.ok(tdr.warnings!.some(w => /VGM/.test(w)));
  const vgmPage = read('../pages/vgm/VgmPage.tsx');
  assert.match(vgmPage, /Marked VGM Carrier Acknowledged/, 'the optional carrier-acknowledged action stays');
  assert.match(vgmPage, /terminalAcceptedAt/, 'the optional accepted-by-terminal action stays');
});

test('B3: a net weight that is 98% of the gross is never printed; a real one is', () => {
  const fake = sg.assembleCargoDescriptionBlock(hblB, hblB.containers[0], undefined, jobB);
  assert.ok(!/NET WT/.test(fake), 'the 17640 (98% of 18000) is not printed');
  assert.ok(/GROSS WT: 18000 KGS/.test(fake));
  const real = sg.assembleCargoDescriptionBlock({ ...hblB, netWeightKg: 17500 }, { ...hblB.containers[0], netWeightKg: 17500 }, undefined, jobB);
  assert.ok(/NET WT: 17500 KGS/.test(real));
  // DO: "21.560 MT" is 98% of "22.000 MT"
  assert.equal(dof.printableNetWt('22.000 MT', '21.560 MT'), '');
  assert.equal(dof.printableNetWt('22.000 MT', '21.400 MT'), '21.400 MT');
  assert.equal(dof.printableNetWt('22.000 MT', ''), '');
  assert.equal(dof.buildDoPrintView({ totalGrossWt: '22.000 MT', totalNetWt: '21.560 MT' }).netWt, '');
  assert.equal(dof.buildDoPrintView({ totalGrossWt: '22.000 MT', totalNetWt: '21.400 MT' }).netWt, '21.400 MT');
  // a box size that was not entered prints blank (no "40HC" guess) and counts no TEU
  assert.deepEqual(sg.equipmentSpecOrBlank(''), { tradeShorthand: '', teu: 0 });
  assert.equal(sg.equipmentSpecOrBlank("40'HC").teu, 2);
  const legacy = vr.getNormalizedHblContainers({ containerAndSeals: 'MSKU1234565 / SEAL 123456', grossWeightKg: 1000 } as any);
  assert.equal(legacy[0].containerType, '');
  const legacyTyped = vr.getNormalizedHblContainers({ containerAndSeals: "MSKU1234565 (20'GP) / SEAL 123456" } as any);
  assert.equal(legacyTyped[0].containerType, "20'GP");
});

test('B4: the HS code column reads the HBL cargo lines; free days read the job and the quote; pickers need containers', () => {
  const rows = sg.buildCargoManifestRows(sailing, [hblB], {}, [], [], { shipments: [jobB] });
  assert.equal(rows[0].hsCode, '69072100', 'the 8-digit HS on the container line, not blank');
  const st = sg.cargoBlockSectionStatus(hblB, hblB.containers[0], jobB);
  assert.ok(!st.missing.includes('HS code'));
  // TDR free days: HBL empty -> job -> quote
  const fromJob = sg.buildTdrRows(sailing, [hblB], { shipments: [{ ...jobB, freeDaysQty: 14 }] }).rows[0].freeDaysText;
  assert.equal(fromJob, '14 DAYS FREE DETENTION AT DESTINATION');
  const fromQuote = sg.buildTdrRows(sailing, [hblB], { shipments: [jobB], salesQuotations: [{ bookingCreatedId: 'J1', freeDaysPod: 21 }] }).rows[0].freeDaysText;
  assert.equal(fromQuote, '21 DAYS FREE DETENTION AT DESTINATION');
  assert.equal(sg.buildTdrRows(sailing, [hblB], { shipments: [jobB] }).rows[0].freeDaysText, '', 'nothing entered, nothing invented');
  assert.equal(vr.resolveHblFreeDaysClause({ ...hblB, freeDaysText: '07 DAYS FREE COMBINED DEM/DET' }, jobB), '07 DAYS FREE COMBINED DEM/DET');
  // pickers
  const empty: any = { ...sailing, id: 's2', vesselName: 'EMPTY VSL', voyageNo: '1E' };
  const list = tdrv.tdrVoyagesWithContainers([sailing, empty], [jobB], [hblB], []);
  assert.deepEqual(list.map(v => v.vesselName), ['MAERSK KUTCH']);
  const importOnly = tdrv.tdrVoyagesWithContainers([{ ...sailing, polCode: 'AEJEA' }], [], [], []);
  assert.equal(importOnly.length, 0, 'an inbound voyage is not an outbound voyage');
  assert.match(read('../pages/tdr/TdrPage.tsx'), /tdrVoyagesWithContainers/);
  assert.match(read('../pages/manifests/CargoManifestPage.tsx'), /tdrVoyagesWithContainers/);
  assert.doesNotMatch(read('../pages/sailing-hub/SailingHubPage.tsx'), /freeDaysQty \|\| 14/);
});

test('B5: an EGM line is VALIDATED only when the Shipping Bill number and LEO date are both entered', () => {
  const base: any = { hblNumber: 'MTMUNJEA260001', shipmentId: 'J1', shipperName: 'Navlakhi Foods', consigneeText: 'Gulf Foods', cargoDescription: 'TILES', grossWeightKg: 18000, hsCodes: ['69072100'], containers: [{ containerNumber: 'MSKU1234565', containerType: "40'HC", sealNumber: 'SL12345' }], shippingBills: [] };
  const src: any = { hbls: [base], shipments: [jobB], vgmDeclarations: [], chaJobs: [] };
  const open = egml.resolveEgmLine('MTMUNJEA260001', undefined, src);
  assert.equal(open.pendingSbLeo, true);
  assert.equal(open.validated, false);
  const done = egml.resolveEgmLine('MTMUNJEA260001', undefined, { ...src, hbls: [{ ...base, shippingBills: [{ sbNo: '7612345', sbDate: '2026-12-10', leoDate: '2026-12-12' }] }] });
  assert.equal(done.pendingSbLeo, false);
  assert.equal(done.validated, true);
  const onlySb = egml.resolveEgmLine('MTMUNJEA260001', undefined, { ...src, hbls: [{ ...base, shippingBills: [{ sbNo: '7612345', sbDate: '2026-12-10', leoDate: '' }] }] });
  assert.equal(onlySb.validated, false);
  assert.match(read('../egm-filing/components/EgmDetailView.tsx'), /Pending SB\/LEO/);
});


// ─── PART C: import documents ───────────────────────────────────────────────────────────────
const importJob: any = { id: 'J-IMP1', jobType: 'Import', direction: 'import', status: 'booked', hblNo: 'MTHBL001', mblNo: 'HLCUANR261187401', overseasAgentName: 'Scheldt Freight Partners NV', shipperName: 'Schelde Chemie NV', originPortName: 'Antwerp', podName: 'Mundra' };

test('C1: an arrival notice charge line works out amount, GST and total; a blank row is dropped', () => {
  const l = anv.buildNoticeChargeLine({ description: 'THC-D', currency: 'INR', rate: 5000, quantity: 2, gstRate: 18 });
  assert.equal(l.amountINR, 10000);
  assert.equal(l.gstAmountINR, 1800);
  assert.equal(l.totalINR, 11800);
  const usd = anv.buildNoticeChargeLine({ description: 'Ocean freight', currency: 'USD', rate: 100, quantity: 1, roe: 84, gstRate: 0 });
  assert.equal(usd.amountINR, 8400);
  assert.equal(usd.gstAmountINR, 0);
  const rows = anv.cleanNoticeCharges([{ description: 'DO fee', rate: 2500 }, { description: '', rate: 0 }, { description: 'Cleaning', rate: 0 }]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].description, 'DO fee');
  assert.deepEqual(anv.sumNoticeCharges([l, rows[0]]), { amount: 12500, gst: 2250, total: 14750 });
});

test('C1: the charges the person edited are kept, even when they removed every row', () => {
  const ctx: any = { shipments: [{ ...importJob, charges: [{ chargeName: 'THC-D', amount: 5000, rate: 1, amountInINR: 5000, billedTo: 'consignee', paymentTerm: 'Collect' }] }], hbls: [], mbls: [] };
  const fresh = anv.enrichArrivalNotice({ hblNumber: 'MTHBL001' }, ctx);
  assert.ok(fresh.charges.length >= 1, 'prefilled from the job charges');
  const kept = anv.enrichArrivalNotice({ hblNumber: 'MTHBL001', chargesEdited: true, charges: [] }, ctx);
  assert.equal(kept.charges.length, 0, 'removed rows stay removed');
  const edited = anv.enrichArrivalNotice({ hblNumber: 'MTHBL001', chargesEdited: true, charges: [anv.buildNoticeChargeLine({ description: 'DO fee', rate: 1000 })] }, ctx);
  assert.equal(edited.charges.length, 1);
  assert.equal(edited.totalPayableINR, 1180);
  const src = read('../components/common/PrintModal.tsx');
  assert.match(src, /data-notice-charges-table/);
  assert.match(src, /GRAND TOTAL PAYABLE/);
  assert.match(src, /data-notice-upi-qr/);
  assert.match(read('../pages/arrival-notices/ArrivalNoticePage.tsx'), /data-notice-charges/);
});

test('C2: import MBL shipper is the overseas agent and the consignee is the company; export is the other way round', () => {
  const firm = { legalName: 'Test Freight Pvt Ltd', registeredAddress: 'Plot 1, Gandhidham', gstin: GUJ };
  const imp = pfacts.mblParties({ shipperName: 'MAPSTESTING' , consigneeName: '-' }, importJob, { ...firm, legalName: 'MAPSTESTING' }, []);
  assert.equal(imp.isImport, true);
  assert.equal(imp.shipper.name, 'Scheldt Freight Partners NV', 'the own company is never the import shipper');
  assert.equal(imp.consignee.name, 'MAPSTESTING');
  assert.equal(imp.consignee.gstin, GUJ);
  const exp = pfacts.mblParties({}, { id: 'J1', jobType: 'Export', agentName: 'Gulf Agents LLC' }, firm, []);
  assert.equal(exp.isImport, false);
  assert.equal(exp.shipper.name, 'Test Freight Pvt Ltd');
  assert.equal(exp.consignee.name, 'Gulf Agents LLC');
  const none = pfacts.mblParties({}, { id: 'J2', jobType: 'Export', agentName: '' }, firm, []);
  assert.equal(none.consignee.name, '');
  assert.ok(none.warnings.length > 0, 'a blank consignee warns on screen');
  const placeholder = pfacts.mblParties({}, { id: 'J3', jobType: 'Export', agentName: 'Jebel Ali Destination Agent (United Arab Emirates)' }, firm, []);
  assert.equal(placeholder.consignee.name, '', 'a placeholder agent is never printed');
  const modal = read('../pages/mbl/RecordMblModal.tsx');
  // fix 9 C4: the edit form also refills it from the saved MBL's own carrier reference (not from our booking number)
  // fix 14: the person may pick the reference typed on the job with one click; linking a job never fills it by itself
  assert.doesNotMatch(modal.slice(modal.indexOf('const handleLinkBooking'), modal.indexOf('const handleCarrierFileUploaded')), /setBookingRef\(/);
  assert.match(modal, /data-mbl-use-job-ref onClick/);
  assert.equal((modal.replace(/data-mbl-use-job-ref onClick=\{\(\) => setBookingRef\(/, '').replace(/setBookingRef\(editMbl\.carrierBookingRef \|\| ''\)/g, '').match(/setBookingRef\(/g) || []).length, 1, 'our booking number is never copied into the carrier booking reference (only the typing box sets it)');
  assert.match(modal, /data-mbl-parties/);
});

test('C3: an import MBL loads at the origin port; the same port twice is refused', () => {
  assert.equal(iroute.isSamePort('Mundra', 'Mundra (INMUN)'), true);
  assert.equal(iroute.isSamePort('INMUN', 'Mundra'), false, 'a bare code is not matched against a name');
  assert.equal(iroute.isSamePort('INMUN', 'Mundra (INMUN)'), true);
  assert.equal(iroute.isSamePort('Antwerp', 'Mundra'), false);
  const r = iroute.resolveJobRoute({ jobType: 'Import', polName: 'Mundra', podName: 'Mundra', podCode: 'INMUN', originPortName: '' });
  assert.notEqual(r.polName, 'Mundra', 'no Mundra -> Mundra on an import');
  assert.equal(r.originMissing, true);
  const ok = iroute.resolveJobRoute({ jobType: 'Import', originPortName: 'Antwerp', originPortCode: 'BEANR', podName: 'Mundra', podCode: 'INMUN' });
  assert.equal(ok.polName, 'Antwerp');
  assert.equal(ok.podName, 'Mundra');
  assert.match(iroute.samePortMessage('Mundra'), /Mundra/);
  const ctx = read('../context/AppContext.tsx');
  assert.match(ctx, /samePortMessage/);
  assert.match(ctx, /Same Port of Loading and Discharge/);
  assert.match(read('../pages/mbl/RecordMblModal.tsx'), /samePortMessage/);
});

test('C4: a pasted vessel line is split into vessel, voyage and ETA; a placeholder agent is never stored', () => {
  const line = { ...igml.blankIgmLine(), vesselName: 'MAERSK MC-KINNEY MOLLER V.650W - ETA MUNDRA 19-DEC-2026', agentOrigin: 'Overseas Agent (Verified Entry)', hblNumber: 'H1', consignee: 'Test Importer' };
  const rec: any = igml.buildIgmRecordFromLine(line, { id: 'igm1', lineMatched: false });
  assert.equal(rec.vesselName, 'MAERSK MC-KINNEY MOLLER');
  assert.equal(rec.voyageNumber, '650W');
  assert.equal(rec.eta, '19-Dec-2026');
  assert.match(String(rec.etaDate), /2026-12-19/);
  assert.equal(rec.agentOrigin, '');
  const shown = igmh.cleanIgmRecordText({ vesselName: 'MAERSK MC-KINNEY MOLLER V.650W - ETA MUNDRA 19-DEC-2026', agentOrigin: 'Overseas Agent (Verified Entry)' });
  assert.equal(shown.vesselName, 'MAERSK MC-KINNEY MOLLER');
  assert.equal(shown.voyageNumber, '650W');
  assert.equal(shown.agentOrigin, '');
  assert.equal(shown.agentMissing, true);
  const clean = igmh.cleanIgmRecordText({ vesselName: 'MSC JADE', voyageNumber: '439W', eta: '2026-12-20', agentOrigin: 'Scheldt Freight Partners NV' });
  assert.equal(clean.vesselName, 'MSC JADE');
  assert.equal(clean.voyageNumber, '439W');
  assert.equal(clean.agentOrigin, 'Scheldt Freight Partners NV');
  assert.equal(clean.agentMissing, false);
  assert.equal(igmh.cleanIgmAgent('MUNDRA DESTINATION AGENT'), '' );
  assert.match(read('../pages/manifests/ImportManifestPage.tsx'), /data-igm-agent-warning/);
});

test('C5: issuing a DO and marking it delivered moves the import job', () => {
  const doIssued: any = { id: 'DO1', doNumber: 'MTDO1', blNumber: 'MTHBL001', status: 'Issued' };
  const toIssued = ijs.reconcileImportJobStatus(importJob, [doIssued]);
  assert.ok(toIssued);
  assert.equal(toIssued!.status, 'destination_cfs');
  assert.equal(toIssued!.statusLabel, 'DO issued'); // Fix 11 C2 label
  const afterIssue = { ...importJob, ...toIssued };
  assert.equal(ijs.reconcileImportJobStatus(afterIssue, [doIssued]), null, 'nothing more to change');
  // Fix 11 E4: a DO marked Delivered does not close the job; it is delivered only when every box is EMPTY RETURNED
  assert.equal(ijs.reconcileImportJobStatus(afterIssue, [{ ...doIssued, status: 'Delivered' }]), null);
  assert.equal(ijs.reconcileImportJobStatus({ ...afterIssue, status: 'delivered' }, [doIssued]), null, 'a job never moves backwards');
  assert.equal(ijs.reconcileImportJobStatus({ ...importJob, jobType: 'Export', direction: 'export' }, [doIssued]), null);
  assert.equal(ijs.reconcileImportJobStatus(importJob, [{ ...doIssued, blNumber: 'OTHER' }]), null, 'another job DO is not used');
  const byJobId = ijs.reconcileImportJobStatus(importJob, [{ id: 'DO2', doNumber: 'MTDO2', blNumber: 'X', shipmentId: 'J-IMP1', status: 'Issued' }]);
  assert.equal(byJobId!.status, 'destination_cfs');
  assert.match(read('../context/AppContext.tsx'), /reconcileImportJobStatus/);
});

test('C6: arrival notice, IGM, DO and EGM dates read DD-MMM-YYYY', () => {
  assert.equal(anv.noticeDate('2026-12-15'), '15-Dec-2026');
  assert.equal(anv.noticeDate('22-12-2026'), '22-Dec-2026');
  assert.equal(anv.noticeDate('01-01-2027'), '01-Jan-2027');
  assert.equal(sysclock.formatDateStandard('01-01-2027'), '01-Jan-2027');
  assert.equal(anv.noticeDate(''), '');
  assert.match(read('../pages/delivery-orders/DeliveryOrderPage.tsx'), /Valid Till: \{formatDateStandard\(doItem\.validTillDate\)/);
  assert.match(read('../egm-filing/components/EgmManifestList.tsx'), /noticeDate\(filing\.sailedDate\)/);
  assert.match(read('../egm-filing/components/EgmManifestList.tsx'), /noticeDate\(filing\.filingDeadline\)/);
  assert.match(read('../components/common/PrintModal.tsx'), /noticeDate\(linkedIgmRecord\?\.lineIgmDate/);
  assert.match(read('../pages/arrival-notices/ArrivalNoticePage.tsx'), /noticeDate\(liveIgm\?\.lineIgmDate/);
});


// ─── PART D: users, roles and logins ────────────────────────────────────────────────────────
const U = (id: string, role: string, status: 'active' | 'inactive' = 'active') => ({ id, role, status });

test('D1: role names are checked (length, built-in names, duplicates) and become a safe id', () => {
  assert.equal(uadm.customRoleIdFromName('Chief Surveyor'), 'custom_chief_surveyor');
  const roles: any[] = [{ id: 'custom_chief_surveyor', name: 'Chief Surveyor', view: ['dashboard'], edit: [] }];
  assert.equal(uadm.validateRoleName('Docs Executive', roles).valid, true);
  assert.equal(uadm.validateRoleName('x', roles).valid, false);
  assert.equal(uadm.validateRoleName('Finance', roles).valid, false, 'a built-in name is taken');
  assert.equal(uadm.validateRoleName('Super Admin', roles).valid, false);
  assert.equal(uadm.validateRoleName('chief surveyor', roles).valid, false, 'a duplicate (any case) is refused');
  assert.equal(uadm.validateRoleName('Chief Surveyor', roles, 'custom_chief_surveyor').valid, true, 'renaming a role to its own name is fine');
});

test('D1: edit permission can never be wider than view, and unknown modules are dropped', () => {
  const p = uadm.sanitizeRolePermissions(['dashboard', 'shipments', 'made_up'], ['shipments', 'invoicing']);
  assert.deepEqual(p.view, ['dashboard', 'shipments']);
  assert.deepEqual(p.edit, ['shipments']);
});

test('D1: the built-in Super Admin role cannot be renamed or deleted; a role with users needs a move first', () => {
  assert.equal(uadm.canRenameRole('super_admin').allowed, false);
  assert.equal(uadm.canRenameRole('custom_docs').allowed, true);
  const roles: any[] = [{ id: 'custom_docs', name: 'Docs', view: ['hbl'], edit: [] }, { id: 'custom_other', name: 'Other', view: ['hbl'], edit: [] }];
  const users = [U('a', 'super_admin'), U('b', 'custom_docs'), U('c', 'custom_docs')];
  assert.equal(uadm.planRoleDelete(users, 'super_admin', roles).allowed, false);
  assert.equal(uadm.planRoleDelete(users, 'operations', roles).allowed, false);
  const needs = uadm.planRoleDelete(users, 'custom_docs', roles);
  assert.equal(needs.allowed, false);
  assert.equal(needs.needsMove, true);
  assert.equal(needs.holders.length, 2);
  assert.equal(uadm.planRoleDelete(users, 'custom_docs', roles, 'custom_docs').allowed, false, 'cannot move to the role being deleted');
  assert.equal(uadm.planRoleDelete(users, 'custom_docs', roles, 'custom_gone').allowed, false, 'cannot move to a role that does not exist');
  assert.equal(uadm.planRoleDelete(users, 'custom_docs', roles, 'operations').allowed, true);
  assert.equal(uadm.planRoleDelete(users, 'custom_docs', roles, 'custom_other').allowed, true);
  assert.equal(uadm.planRoleDelete([U('a', 'super_admin')], 'custom_docs', roles).allowed, true, 'nobody holds it: delete');
});

test('D2: nobody deletes or deactivates themselves, or the last active Super Admin', () => {
  const users = [U('boss', 'super_admin'), U('ops', 'operations'), U('fin', 'finance', 'inactive')];
  assert.equal(uadm.canDeleteUserBy(users, 'boss', 'boss').allowed, false, 'self');
  assert.equal(uadm.canDeleteUserBy(users, 'boss', 'someone-else').allowed, false, 'last active Super Admin');
  assert.equal(uadm.canDeleteUserBy(users, 'ops', 'boss').allowed, true);
  assert.equal(uadm.canDeleteUserBy(users, 'fin', 'boss').allowed, true, 'a deactivated user can be deleted');
  assert.equal(uadm.canDeleteUserBy(users, 'nobody', 'boss').allowed, false);
  assert.equal(uadm.canDeactivateUserBy(users, 'boss', 'boss').allowed, false);
  assert.equal(uadm.canDeactivateUserBy(users, 'ops', 'boss').allowed, true);
  const two = [U('boss', 'super_admin'), U('boss2', 'super_admin'), U('ops', 'operations')];
  assert.equal(uadm.canDeleteUserBy(two, 'boss2', 'boss').allowed, true, 'a second Super Admin can be deleted');
  assert.equal(uadm.canDeleteUserBy([...two.slice(0, 2).map(u => ({ ...u, status: 'inactive' as const })), U('ops', 'operations')], 'boss2', 'ops').allowed, true, 'an inactive Super Admin is not the last active one');
});

test('D1: a custom role opens only what it was given and never becomes a Super Admin', () => {
  rbacMod.setCustomRoleRegistry([{ id: 'custom_docs', name: 'Docs', view: ['dashboard', 'hbl', 'mbl'], edit: ['hbl'] }]);
  assert.equal(rbacMod.canAccessModule('custom_docs', 'hbl'), true);
  assert.equal(rbacMod.canAccessModule('custom_docs', 'mbl'), true);
  assert.equal(rbacMod.canAccessModule('custom_docs', 'invoicing'), false);
  assert.equal(rbacMod.canAccessModule('custom_docs', 'settings'), false);
  assert.equal(rbacMod.canEditModule('custom_docs', 'hbl'), true);
  assert.equal(rbacMod.canEditModule('custom_docs', 'mbl'), false, 'view without edit');
  assert.equal(rbacMod.canAccessModule('custom_deleted', 'dashboard'), false, 'an unknown role opens nothing');
  assert.equal(rbacMod.canAccessModule('finance', 'invoicing'), true, 'fixed roles are unchanged');
  assert.equal(rbacMod.canEditModule('finance', 'invoicing'), true);
  assert.equal(rbacMod.getDefaultViewForRole('custom_docs'), 'dashboard');
  rbacMod.setCustomRoleRegistry([{ id: 'custom_mb', name: 'MB', view: ['mbl'], edit: [] }]);
  assert.equal(rbacMod.getDefaultViewForRole('custom_mb'), 'mbl');
  rbacMod.setCustomRoleRegistry([]);
  // identity: a role saved by the Edge Function is kept, and is never turned into the owner role
  assert.equal(tid.resolveTrustedRole({ email: 'a@b.com', app_metadata: { role: 'custom_docs' } }), 'custom_docs');
  assert.notEqual(tid.resolveTrustedRole({ email: 'a@b.com', app_metadata: { role: 'custom_docs' } }), 'super_admin');
  // Fix 12 C1: no trusted role = Customer (least access); user_metadata is still never trusted
  assert.equal(tid.resolveTrustedRole({ email: 'a@b.com', app_metadata: {}, user_metadata: { role: 'custom_docs' } }), 'customer', 'user_metadata is still never trusted');
  assert.equal(tid.mergeTrustedProfile({ app_metadata: {} } as any, { role: 'custom_docs', tenant_id: 'T1' }).app_metadata.role, 'custom_docs');
  assert.ok((wsSync.WORKSPACE_COLLECTION_KEYS as readonly string[]).includes('customRoles'), 'roles are saved with the company workspace');
});

test('D1: view-only screens stop buttons that change data and let the looking buttons through', () => {
  for (const t of ['Save', '+ Add User', 'New Shipment', 'Delete', 'Issue Final', 'Approve', 'Create Invoice', 'Cancel invoice', 'Record payment']) assert.equal(vonly.isMutatingLabel(t), true, t);
  for (const t of ['Print', 'Download PDF', 'Export CSV', 'Close', 'Back', 'Search', 'Cancel', 'Filter', 'Overview', 'View details', '']) assert.equal(vonly.isMutatingLabel(t), false, t);
});

test('D2/D3: delete and deactivate are checked on the server, names are the person\'s own, and the roster is read for every company', () => {
  const fn = read('../../supabase/functions/admin-users/index.ts');
  assert.match(fn, /action === 'delete_user'/);
  assert.match(fn, /You cannot delete your own login/);
  assert.match(fn, /You cannot deactivate your own login/);
  assert.match(fn, /last active Super Admin/);
  assert.match(fn, /callerRole !== 'super_admin'/, 'the caller role is checked on the server');
  assert.match(fn, /CUSTOM_ROLE_PATTERN/);
  const page = read('../pages/settings/SettingsPage.tsx');
  assert.match(page, /data-user-delete/);
  assert.match(page, /data-user-deactivate/);
  assert.match(page, /data-user-reactivate/);
  assert.match(page, /<ConfirmDialog/);
  assert.match(page, /<RolesPanel/);
  const ctx = read('../context/AppContext.tsx');
  assert.match(ctx, /Deleted User/);
  assert.match(ctx, /Added Role/);
  assert.match(ctx, /Renamed Role/);
  assert.match(ctx, /Changed Role Permissions/);
  assert.match(ctx, /Deleted Role/);
  assert.match(read('../services/supabaseSyncService.ts'), /if \(isUuid\(tenantKey\)\) query = query\.eq\('tenant_id', tenantKey\)/);
  // a non-Super-Admin never shows as "Super Admin"
  assert.equal(uadm.displayUserName('Super Admin', 'operations', 'rahul.k@acme.com'), 'Rahul K');
  assert.equal(uadm.displayUserName('Super Admin', 'super_admin', 'boss@acme.com'), 'Super Admin');
  assert.equal(uadm.displayUserName('RAHUL', 'operations', 'rahul@acme.com'), 'RAHUL');
  assert.equal(uadm.displayUserName('', 'finance', 'meera_shah@acme.com'), 'Meera Shah');
  assert.equal(uadm.roleText('custom_docs', [{ id: 'custom_docs', name: 'Docs Executive', view: [], edit: [] }]), 'Docs Executive');
  assert.equal(uadm.roleText('super_admin'), 'super admin');
});


// ─── PART E: branding and quote print ────────────────────────────────────────────────────────
test('E1: logo, seal and signature print only when the company uploaded them (no seal-as-logo, no sample tile)', () => {
  const pm = read('../components/common/PrintModal.tsx');
  assert.doesNotMatch(pm, /effectiveLogoUrl \|\| effectiveSealUrl/, 'the seal is not used as a logo');
  assert.doesNotMatch(pm, /bg-\[#D96B0C\]/, 'no sample logo tile on the tax invoice');
  const st = read('../pages/settings/SettingsPage.tsx');
  for (const kind of ['logo', 'seal', 'letterhead', 'signature']) assert.match(st, new RegExp(`data-upload-hint="${kind}"`));
  assert.match(st, /PNG with transparent background, at least 400 px wide/);
  // every printed brand image is fitted inside its box, never stretched
  assert.doesNotMatch(pm, /<img[^>]*src=\{effective(Logo|Seal|Signature|Letterhead)Url\}[^>]*object-(fill|cover)/);
  // issued-only: HBL and invoice gate the signature; the DO now does too
  assert.match(pm, /!isInvoiceDraft && effectiveSignatureUrl/);
  assert.match(pm, /doSigned && effectiveSignatureUrl/);
});

test('E2/E3: HBL company name wraps instead of being cut; DO prints the seal OR the computer-generated line', () => {
  const pm = read('../components/common/PrintModal.tsx');
  assert.match(pm, /data-hbl-firm-name/);
  assert.doesNotMatch(pm, /w-28 text-right text-\[7px\] font-bold uppercase text-black truncate/);
  assert.match(pm, /doSigned && effectiveSealUrl/);
  assert.match(pm, /!\(doSigned && \(effectiveSealUrl \|\| effectiveSignatureUrl\)\)/);
  assert.match(pm, /data-do-computer-generated/);
  const hp = read('../pages/hbl/HblPage.tsx');
  assert.match(hp, /const totalHblsCount = hbls\.filter\(h => h\.status !== 'Draft' && h\.status !== 'Cancelled'\)\.length/);
  assert.match(hp, /data-hbl-drafts-count/);
});

test('E4: a quote is signed by a real name and designation; GST extra and free-time wording follow the quote', () => {
  assert.deepEqual(qsign.quoteSigner({ signatoryName: 'Super Admin', signatoryRole: 'Managing Director / Super Admin' }, { name: 'Rahul Mehta', title: 'Director' }), { name: 'Rahul Mehta', designation: 'Director' });
  assert.deepEqual(qsign.quoteSigner({}, { name: 'Super Admin', title: 'Managing Director / Super Admin' }), { name: '', designation: '' }, 'a role label is not a name');
  assert.deepEqual(qsign.quoteSigner({ signatoryName: 'Priya Nair', signatoryRole: 'Sales Head' }, { name: 'Other', title: 'x' }), { name: 'Priya Nair', designation: 'Sales Head' });
  const std = '1. Quote valid for 14 days.\n2. Standard Credit: 15 Days.\n3. Detention / demurrage beyond the free time stated on this quotation is charged at actuals.\n4. Marine Insurance excluded.';
  const withFree = qterms.quoteTermsText(std, 14);
  assert.match(withFree, /14 calendar days free time at POD on this quotation/);
  const none = qterms.quoteTermsText(std, 0);
  assert.doesNotMatch(none, /stated on this quotation/i);
  assert.match(none, /3\. Detention \/ demurrage is charged at actuals\./);
  const lc = '1. Freight payable.\n2. Switch charges.\n3. Free time at POD as stated on this quotation, subject to L/C issuing bank endorsement.\n4. Quote subject to space.';
  const lcNone = qterms.quoteTermsText(lc, undefined);
  assert.doesNotMatch(lcNone, /free time/i);
  assert.match(lcNone, /3\. Quote subject to space\./, 'numbering stays continuous');
  assert.match(qterms.quoteTermsText(lc, 7), /3\. Free time at POD: 7 calendar days, subject to L\/C/);
  assert.equal(qterms.quoteSaysTaxIncluded('Rates are inclusive of GST'), true);
  assert.equal(qterms.quoteSaysTaxIncluded('Rates are exclusive of taxes', '15 Days Credit'), false);
  assert.equal(qterms.GST_EXTRA_LINE, 'GST extra as applicable.');
  const pm = read('../components/common/PrintModal.tsx');
  assert.match(pm, /data-quote-gst-extra/);
  assert.match(pm, /quoteTermsText\(/);
  assert.doesNotMatch(read('../pages/rates-quotes/QuoteRateBuilder.tsx'), /users\[0\]\?\.name/, 'the signer is not the first user in the list');
});

test('E5: neutral VAT hint, a 0 is selected on focus, Offered Freight explains itself', () => {
  for (const f of ['../pages/rates-quotes/QuotationPipelinePage.tsx', '../pages/rates-quotes/QuickTradePartyModal.tsx', '../pages/parties/PartyMasterPage.tsx']) {
    assert.doesNotMatch(read(f), /DE298451209/, f);
  }
  assert.match(read('../pages/rates-quotes/QuotationPipelinePage.tsx'), /data-offered-freight-hint/);
  assert.equal(zfocus.isZeroValue('0'), true);
  assert.equal(zfocus.isZeroValue('0.00'), true);
  assert.equal(zfocus.isZeroValue('00'), true);
  assert.equal(zfocus.isZeroValue('0.5'), false);
  assert.equal(zfocus.isZeroValue('1250'), false);
  assert.equal(zfocus.isZeroValue(''), false);
  assert.match(read('../App.tsx'), /selectZeroOnFocus/);
  // a focused number box showing 0 is selected (select() is called); another value is left alone
  let selected = 0;
  const box = (value: string) => ({ tagName: 'INPUT', type: 'number', value, readOnly: false, disabled: false, select: () => { selected++; } });
  zfocus.selectZeroOnFocus(box('0') as any);
  zfocus.selectZeroOnFocus(box('42') as any);
  assert.equal(selected, 1);
});

test('E6: no destination agent is invented on a job or printed on an HBL', () => {
  const cs = read('../pages/shipments/CreateShipmentModal.tsx');
  assert.doesNotMatch(cs, /Destination Agent \(\$\{/);
  assert.match(cs, /const resolvedAgentName = matchedAgent\?\.name \|\| ''/);
  assert.match(cs, /Destination Agent Not Set/);
  assert.match(read('../pages/shipments/ShipmentDetailPage.tsx'), /data-agent-missing/);
  assert.equal(pfacts.printable('Jebel Ali Destination Agent (United Arab Emirates)'), '');
  assert.equal(pfacts.printable('Overseas Agent'), '');
  assert.equal(pfacts.printable('Gulf Agents LLC'), 'Gulf Agents LLC');
  assert.doesNotMatch(read('../components/common/PrintModal.tsx'), /Hamburg Shipping Services GmbH/);
});

// ─── Part F: smaller polish ────────────────────────────────────────────────────────────────
test('F1/F2: calm arrival notice banner; estimated costs are marked on the margin report', () => {
  const an = read('../pages/arrival-notices/ArrivalNoticePage.tsx');
  assert.doesNotMatch(an, /Dispatch now to avoid port demurrage/);
  assert.match(an, /Send the arrival notice to the consignee/);
  const rp = read('../pages/reports/ReportsPage.tsx');
  assert.match(rp, /data-est-tag/);
  assert.match(rp, /costSource !== 'Actual'/);
});

test('F3: an older HBL with no parent MBL shows the one its job or an MBL already holds', () => {
  const hbl = { hblNumber: 'H1', shipmentId: 'J1', mblNumber: '' };
  assert.equal(pfacts.parentMblNumber(hbl, [{ mblNumber: 'M-LIST', linkedHbls: ['H1'] }], []), 'M-LIST');
  assert.equal(pfacts.parentMblNumber(hbl, [], [{ id: 'J1', mblNo: 'M-JOB' }]), 'M-JOB');
  assert.equal(pfacts.parentMblNumber(hbl, [{ mblNumber: 'M-SHIP', shipmentId: 'J1', linkedHbls: [] }], []), 'M-SHIP');
  assert.equal(pfacts.parentMblNumber({ ...hbl, mblNumber: 'OWN' }, [{ mblNumber: 'M-LIST', linkedHbls: ['H1'] }], []), 'OWN');
  assert.equal(pfacts.parentMblNumber(hbl, [], []), '');
  assert.match(read('../pages/hbl/HblPage.tsx'), /parentMblNumber\(h, mbls, shipments\)/);
});

test('F4: an import voyage never asks for an export Shipping Bill or LEO; Slot Operator shows when the carrier is known', () => {
  const sailingF = { id: 'S1', vesselName: 'MAERSK KUTCH', voyageNo: '652W', status: 'OPEN', hblIds: ['HF'] } as any;
  const base = { hblNumber: 'MTHF', shipmentId: 'JF', status: 'Issued', cargoDescription: 'Machine parts', shipperName: 'A', consigneeText: 'B', notifyPartyText: 'C', oceanVessel: 'MAERSK KUTCH', voyageNo: '652W', hsCode: '84099100', containers: [] } as any;
  const imp = vr.checkVoyage(sailingF, { hbls: [base], shipments: [{ id: 'JF', jobType: 'Import', direction: 'Import', vesselName: 'MAERSK KUTCH', voyageNumber: '652W' } as any], vgmDeclarations: [] }, { requireCustomsClearance: true });
  assert.ok(!imp.errors.some(e => /Shipping Bill|LEO/i.test(e)), 'import: no Shipping Bill / LEO error');
  const exp = vr.checkVoyage(sailingF, { hbls: [base], shipments: [{ id: 'JF', jobType: 'Export', direction: 'Export', vesselName: 'MAERSK KUTCH', voyageNumber: '652W' } as any], vgmDeclarations: [] }, { requireCustomsClearance: true });
  assert.ok(exp.errors.some(e => /Shipping Bill/i.test(e)), 'export still needs its Shipping Bill');
  const hub = read('../pages/sailing-hub/SailingHubPage.tsx');
  assert.match(hub, /data-slot-operator/);
  assert.match(hub, /s\.slotOperatorName \|\| s\.carrierName/);
});

test('F6: the route edit works on older jobs that carry only a direction, and moves a stale FPOD with the POD', () => {
  assert.equal(iroute.isImportJob({ jobType: undefined, direction: 'IMPORT' }), true);
  assert.equal(iroute.isImportJob({ jobType: 'Export', direction: 'Export' }), false);
  const sd = read('../pages/shipments/ShipmentDetailPage.tsx');
  assert.doesNotMatch(sd, /shipment\.jobType === 'Import';\s*\n\s*setRouteEdit|const imp = shipment\.jobType === 'Import';\s*\n\s*const before/);
  assert.match(sd, /const imp = isImportJob\(shipment\)/);
  assert.match(sd, /fpodName: podLabel/);
});

// ─── Part H ────────────────────────────────────────────────────────────────────────────────
const creq = await import('./containerRequired.ts');
const vnum = await import('./vgmNumbering.ts');
const iwiz = await import('./importWizard.ts');
const hic = await import('./hblIssueChecks.ts');
const pmod = await import('./manifestPrintModels.ts');
const steps = await import('./hblStepChecks.ts');

test('H1: a booking saves without a container number; it is needed only at gate-in, VGM and HBL issue', () => {
  const blank = creq.bookingContainerCheck('');
  assert.equal(blank.isValid, true);
  assert.equal(blank.blank, true);
  assert.equal(creq.bookingContainerCheck('   ').isValid, true);
  assert.equal(creq.bookingContainerCheck('MSKU2345619').isValid, true);
  assert.equal(creq.bookingContainerCheck('MSKU2345610').isValid, false, 'a typed number is still checked');
  assert.equal(creq.bookingContainerCheck('ABC').isValid, false);
  assert.equal(creq.blankContainerCount([{ containerNumber: '' }, { containerNumber: 'MSKU2345619' }, {}]), 2);
  assert.match(creq.containerNeededMessage('gate-in', 2), /2 containers have no number yet/);
  assert.match(creq.containerNeededMessage('VGM'), /Enter the container number first/);
  assert.match(creq.containerNeededMessage('HBL issue'), /before issuing the HBL/);
  const cs = read('../pages/shipments/CreateShipmentModal.tsx');
  assert.doesNotMatch(cs, /Missing Container Number/);
  assert.match(cs, /data-container-optional/);
  const ctx = read('../context/AppContext.tsx');
  // Fix 11 C3 / D4: the gate-in check lives in the one status mover (applyJobStatus), with the same message
  assert.match(read('./jobStatusMove.ts'), /containerNeededMessage\('gate-in'/);
  assert.match(ctx, /containerNeededMessage\('VGM'\)/);
  assert.match(ctx, /containerNeededMessage\('HBL issue'/);
  // a draft HBL may have blank numbers; the final issue may not
  const hbl = read('../pages/hbl/CreateHblModal.tsx');
  assert.match(hbl, /!asDraft && blankContainers\.length > 0/);
  const facts: any = { shipperName: 'A', consigneeText: 'B', polCode: 'INMUN', podCode: 'AEJEA', fpodCode: 'AEJEA', vesselName: 'V', voyageNumber: '1', containerCount: 1, invalidContainerNumbers: [], totalCbm: 20, cargoDescription: 'x', hasDestinationAgent: true, placeOfDelivery: 'Jebel Ali' };
  assert.equal(steps.hblStepProblem(2, { ...facts, blankContainerCount: 1 }), null, 'draft can go on');
  assert.match(steps.hblIssueProblem({ ...facts, blankContainerCount: 1 }) || '', /container/i, 'final issue is stopped');
  assert.equal(steps.hblIssueProblem({ ...facts, blankContainerCount: 0 }), null);
});

const vgmCtx: any = { firm: { companyName: 'Acme Logistics', vgmOfficerName: 'Rohan Mehta', vgmOfficerDesignation: 'VGM Officer' }, logoUrl: '', docPrefix: 'MT', fy: '26-27', seqs: {}, now: new Date('2026-12-16') };

test('H2: the VGM prints the shipper\'s own signatory in the shipper boxes, never the company\'s VGM officer', () => {
  const none = pmod.buildVgmPrintModel({ containerNumber: 'MSKU2345619', shipperName: 'Navlakhi Foods' }, vgmCtx);
  assert.equal(none.shipperSignatoryName, '', 'blank by default');
  assert.equal(none.officerName, 'Rohan Mehta', 'the company officer is kept for the "submitted on behalf" line');
  const set = pmod.buildVgmPrintModel({ containerNumber: 'MSKU2345619', shipperName: 'Navlakhi Foods', shipperSignatoryName: 'Anita Rao', shipperSignatoryDesignation: 'Export Manager' }, vgmCtx);
  assert.equal(set.shipperSignatoryName, 'Anita Rao');
  assert.equal(set.shipperSignatoryDesignation, 'Export Manager');
  const print = read('../components/common/prints/VgmPrint.tsx');
  const box6 = print.slice(print.indexOf('BOX 6'), print.indexOf('BOX 7'));
  const box9 = print.slice(print.indexOf('BOX 9 ·'), print.indexOf('BOX 10 ·'));
  assert.doesNotMatch(box6, /officerName/);
  assert.doesNotMatch(box9, /officerName/);
  assert.match(box6, /shipperSignatoryName/);
  assert.match(box9, /shipperSignatoryName/);
  assert.match(print, /Submitted on behalf of the shipper by/);
  assert.match(print, /data-shipper-signatory-warning/);
  const page = read('../pages/vgm/VgmPage.tsx');
  assert.match(page, /data-shipper-signatory-fields/);
  assert.match(page, /shipperSignatoryName: shipperSigName\.trim\(\)/);
});

test('H3: one VGM number (the company series) everywhere; "transmitted" only when it was really sent', () => {
  assert.equal(vnum.parseVgmSeq('MT/VGM/26-27/0007', '26-27'), 7);
  assert.equal(vnum.parseVgmSeq('MT/VGM/25-26/0007', '26-27'), null);
  assert.equal(vnum.parseVgmSeq('VGM-2026-003', '26-27'), null);
  const recs = [{ id: 'VGM-2026-001' }, { id: 'a', vgmNumber: 'MT/VGM/26-27/0001' }, { id: 'b', vgmNumber: 'MAPS/VGM/26-27/0002' }];
  assert.equal(vnum.nextVgmSeq(recs, '26-27'), 3, 'one series per year, whatever the prefix of older rows');
  assert.equal(vnum.allocateVgmNumber(recs, 'MT', '26-27'), 'MT/VGM/26-27/0003');
  assert.equal(vnum.allocateVgmNumber([], 'MT', '26-27'), 'MT/VGM/26-27/0001');
  assert.equal(vnum.allocateVgmNumber([], '', '26-27'), '', 'no prefix, no number');
  assert.equal(vnum.vgmNumberOf({ id: 'VGM-2026-003' }), 'VGM-2026-003', 'an older record keeps its own number');
  assert.equal(vnum.vgmNumberOf({ id: 'x', vgmNumber: 'MT/VGM/26-27/0001' }), 'MT/VGM/26-27/0001');
  // the certificate uses the number given to it
  const m = pmod.buildVgmPrintModel({ containerNumber: 'MSKU2345619', vgmNumber: 'MT/VGM/26-27/0004' }, vgmCtx);
  assert.equal(m.vgmNumber, 'MT/VGM/26-27/0004');
  // stage wording
  assert.equal(pmod.vgmStage({ status: 'Draft' }), 'draft');
  assert.equal(pmod.vgmStage({ status: 'Verified' }), 'verified');
  assert.equal(pmod.vgmStage({ status: 'Acknowledged', carrierAckMarkedBy: 'Asha', submittedToLineAt: '10-Dec-2026' }), 'carrier');
  assert.equal(pmod.vgmStage({ status: 'Acknowledged', submittedToLineAt: '10-Dec-2026' }), 'sent');
  assert.equal(pmod.vgmStage({ status: 'Verified', terminalAcceptedAt: '11-Dec-2026' }), 'terminal');
  assert.equal(pmod.buildVgmPrintModel({ containerNumber: 'MSKU2345619', status: 'Verified' }, vgmCtx).stage, 'verified');
  const print = read('../components/common/prints/VgmPrint.tsx');
  assert.match(print, /VGM VERIFIED/);
  assert.match(print, /m\.stage === 'sent'/);
  assert.doesNotMatch(print, /m\.isAcknowledged \? \(\s*<DocBanner\s+tone="green"\s+title="✓ VGM TRANSMITTED/);
  assert.match(read('../pages/vgm/VgmPage.tsx'), /vgmNumberOf\(ackAsk\.vgm\)/);
  // Fix 11 B6: the VGM number comes from the server series when the VGM is saved
  assert.match(read('../context/AppContext.tsx'), /requestDocNumber\('VGM'/);
});

test('H7: an import only sees inbound sailings, no export cutoffs and import charge lines; no same-port sailing is listed', () => {
  const mundraMundra = { polCode: 'INMUN', polName: 'Mundra, India', podCode: 'INMUN', podName: 'Mundra, India', status: 'OPEN' };
  const inbound = { polCode: 'BEANR', polName: 'Antwerp, Belgium', podCode: 'INMUN', podName: 'Mundra, India', status: 'OPEN' };
  const outbound = { polCode: 'INMUN', polName: 'Mundra, India', podCode: 'AEJEA', podName: 'Jebel Ali, UAE', status: 'OPEN' };
  const closedInbound = { ...inbound, status: 'CLOSED' };
  assert.equal(iwiz.isSameLegSailing(mundraMundra), true);
  assert.equal(iwiz.isSameLegSailing(inbound), false);
  assert.equal(iwiz.sailingDirection(inbound), 'inbound');
  assert.equal(iwiz.sailingDirection(outbound), 'outbound');
  const all = [mundraMundra, inbound, outbound, closedInbound];
  assert.deepEqual(iwiz.visibleSailings(all), [inbound, outbound, closedInbound]);
  assert.deepEqual(iwiz.sailingsForJob(all, 'Import'), [inbound]);
  assert.deepEqual(iwiz.sailingsForJob(all, 'Export'), [outbound]);
  for (const preset of ['europe_fcl', 'gulf_fcl', 'lcl_cfs'] as const) {
    const lines = iwiz.importPresetLines(preset, 'BEANR', 'INMUN');
    assert.ok(lines.length >= 3, preset);
    assert.ok(!lines.some(l => /origin|vgm|seal & gate|b\/l|hbl|egm/i.test(l.chargeName)), `${preset}: no export lines`);
  }
  assert.ok(iwiz.importPresetLines('europe_fcl', 'BEANR', 'INMUN').some(l => l.chargeCode === 'THC-D'));
  const cs = read('../pages/shipments/CreateShipmentModal.tsx');
  // Fix 16 1.5: the presets are replaced by "Fill from tariff", priced for the job's own direction (an import gets import heads)
  assert.match(cs, /direction: jobType === 'Import' \? 'IMPORT' : 'EXPORT'/);
  assert.match(cs, /sailingsForJob\(sailings, jobType\)/);
  assert.match(cs, /jobType !== 'Import' && \(\s*<div className="p-3\.5 bg-\[#16263F\] rounded-xl border border-\[#26395A\] space-y-3" data-export-cutoffs>/);
  assert.match(cs, /cyCutoff: jobType === 'Import' \? '' : cyCutoff/);
  assert.match(read('../pages/sailing-hub/SailingHubPage.tsx'), /visibleSailings\(allSailings\)/);
  assert.match(read('../context/AppContext.tsx'), /isSameLegSailing\(s\)/);
  // a suggested import voyage loads at the overseas origin, not at the Indian discharge port (Fix 11 B12: suggested, not auto-made)
  assert.match(read('./autoSuggestions.ts'), /legRoute\.isImport \? \(legRoute\.originMissing/);
});

test('H8: issuing an HBL uses the app\'s own dialog and warns (never blocks) on a missing MBL or VGM', () => {
  const hbl: any = { hblNumber: 'MTMUNJEA260001', shipmentId: 'J1', shipperName: 'A', consigneeText: 'B', containers: [{ containerNumber: 'MSKU2345619' }] };
  assert.deepEqual(hic.hblIssueBlocks(hbl), []);
  assert.ok(hic.hblIssueBlocks({ ...hbl, shipperName: '' })[0].includes('shipper'));
  assert.ok(hic.hblIssueBlocks({ ...hbl, containers: [{ containerNumber: '' }] }).some(m => /container/i.test(m)));
  const w = hic.hblIssueWarnings(hbl, [], [{ id: 'J1' }], []);
  // Fix 11 D9: an export job with no LEO is also a warning at issue (still never a block)
  assert.deepEqual(w, ['No MBL is linked to this HBL yet.', 'No accepted VGM yet for MSKU2345619.', 'No LEO (Let Export Order) recorded for this job yet.']);
  assert.deepEqual(hic.hblIssueWarnings(hbl, [{ mblNumber: 'M1', linkedHbls: ['MTMUNJEA260001'] }], [], [{ shipmentId: 'J1', containerNumber: 'msku2345619', status: 'Acknowledged' }]), []); // Fix 11 C7: an accepted VGM of this job and box
  const page = read('../pages/hbl/HblPage.tsx');
  assert.doesNotMatch(page, /window\.confirm/);
  assert.match(page, /<ConfirmDialog/);
  assert.match(page, /data-hbl-issue-warnings/);
  // the draft prints its containers in page 1 column 1 like the final
  const pm = read('../components/common/PrintModal.tsx');
  assert.match(pm, /data-hbl-containers/);
});

// ─── Part G ────────────────────────────────────────────────────────────────────────────────
const chold = await import('./creditHold.ts');
const csvc = await import('./csvCell.ts');
const cnedit = await import('./containerNumberEdit.ts');

test('G1: a party over its credit limit is held from its real open invoices; overdue is a warning; Super Admin / Finance release', () => {
  const party: any = { id: 'p1', name: 'Navlakhi Foods', creditLimitINR: 100000, outstandingBalanceINR: 0 };
  const invs: any[] = [
    { id: 'i1', billToPartyId: 'p1', billToPartyName: 'Navlakhi Foods', status: 'Issued', invoiceType: 'Tax Invoice', balanceDue: 80000, dueDate: '01-Dec-2026' },
    { id: 'i2', billToPartyId: 'p1', billToPartyName: 'Navlakhi Foods', status: 'Cancelled', invoiceType: 'Tax Invoice', balanceDue: 50000, dueDate: '01-Dec-2026' },
    { id: 'i3', billToPartyId: 'p9', billToPartyName: 'Other Co', status: 'Issued', invoiceType: 'Tax Invoice', balanceDue: 90000, dueDate: '01-Dec-2026' },
    { id: 'i4', billToPartyId: 'p1', billToPartyName: 'Navlakhi Foods', status: 'Paid', invoiceType: 'Tax Invoice', balanceDue: 0, dueDate: '01-Nov-2026' },
  ];
  assert.equal(chold.partyOutstandingINR(party, invs), 80000, 'cancelled, paid and other parties are left out');
  const today = new Date('2026-12-16T00:00:00');
  const within = chold.creditPosition(party, invs, 10000, today);
  assert.equal(within.overLimit, false);
  assert.equal(within.available, 20000);
  const over = chold.creditPosition(party, invs, 30000, today);
  assert.equal(over.overLimit, true, 'outstanding + this booking is over the limit');
  assert.equal(over.overdueCount, 1);
  assert.equal(over.overdueDays, 15);
  assert.equal(chold.creditPosition({ ...party, creditLimitINR: 0 }, invs, 99999999, today).overLimit, false, 'no limit set means never blocked');
  assert.equal(chold.creditPosition(party, [], 0, today).outstanding, 0);
  // Fix 11 F5 / G2: who releases a hold comes from can(user, 'credit.release'), never a role-name list
  assert.equal(rbacMod.can({ role: 'super_admin' } as any, 'credit.release'), true);
  assert.equal(rbacMod.can({ role: 'finance' } as any, 'credit.release'), true);
  assert.equal(rbacMod.can({ role: 'operations' } as any, 'credit.release'), false);
  const cs = read('../pages/shipments/CreateShipmentModal.tsx');
  assert.match(cs, /creditPosition\(activeShipper, invoices, bookingEstINR, undefined, openingBalances\)/);
  assert.match(cs, /can\(currentUser, 'credit\.release'\)/, 'only a role with credit.release (Super Admin, Finance) releases the hold');
  assert.match(cs, /data-credit-overdue-warning/);
  assert.match(read('../pages/invoicing/CreateInvoiceModal.tsx'), /data-credit-hold-warning/);
});

test('G2: a complete export day passes every gate with warnings only', () => {
  const sailingG: any = { id: 'S1', vesselName: 'MAERSK KUTCH', voyageNo: '652W', status: 'OPEN', hblIds: ['H1'] };
  const hblG: any = { id: 'H1', hblNumber: 'MTINMUNAEJEA260001', shipmentId: 'J1', status: 'Issued', shipperName: 'A Foods', consigneeText: 'B LLC', notifyPartyText: 'C', cargoDescription: 'Rice', oceanVessel: 'MAERSK KUTCH', voyageNo: '652W', hsCode: '10063020', fpodName: 'Jebel Ali', placeOfDelivery: 'Jebel Ali', containers: [{ containerNumber: 'MSKU2345619', sealNumber: 'SL123456', grossWeightKg: 18000, volumeCbm: 60, packageCount: '100', containerType: "40'HC" }], shippingBills: [{ sbNo: '1234567', leoDate: '10-Dec-2026' }], grossWeightKg: 18000 };
  const jobG: any = { id: 'J1', jobType: 'Export', direction: 'EXPORT', vesselName: 'MAERSK KUTCH', voyageNumber: '652W', containers: [{ containerNumber: 'MSKU2345619', sealNumber: 'SL123456' }] };
  const r = vr.checkVoyage(sailingG, { hbls: [hblG], shipments: [jobG], vgmDeclarations: [], mbls: [], chaJobs: [], dgShipments: [], approvalRequests: [], parties: [] } as any, { requireVgm: true, requireCustomsClearance: true, requireSeal: true, requireCleanGoods: true });
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.some(w => /VGM/.test(w)), 'a missing VGM is a warning');
  // a booking with no container number saves; the HBL draft too; the final issue is stopped with a clear message until the number is entered
  const draft: any = { ...hblG, status: 'Draft', containers: [{ containerNumber: '' }] };
  assert.ok(hic.hblIssueBlocks(draft).some(m => /container/i.test(m)));
  const filled = cnedit.fillHblContainers(draft.containers, [{ containerNumber: 'MSKU2345619', sealNumber: 'SL1' }]);
  assert.equal(filled![0].containerNumber, 'MSKU2345619');
  assert.deepEqual(hic.hblIssueBlocks({ ...draft, containers: filled }), []);
});

test('G2/H1: entering container numbers on the job fills only blank HBL fields', () => {
  const boxes = [{ id: 'c1', containerNumber: '', sealNumber: '' }, { id: 'c2', containerNumber: 'TCNU1234567', sealNumber: 'S2' }];
  const updated = cnedit.applyContainerEdits(boxes, [{ containerNumber: ' msku2345619 ', sealNumber: 'sl1' }, { containerNumber: 'TCNU1234567', sealNumber: 'S2' }]);
  assert.equal(updated[0].containerNumber, 'MSKU2345619');
  assert.equal(updated[0].sealNumber, 'SL1');
  const hblRows = [{ containerNumber: '', sealNumber: '' }, { containerNumber: 'TYPED0000001', sealNumber: 'KEEP' }];
  const next = cnedit.fillHblContainers(hblRows, updated)!;
  assert.equal(next[0].containerNumber, 'MSKU2345619');
  assert.equal(next[1].containerNumber, 'TYPED0000001', 'a number typed on the HBL is never overwritten');
  assert.equal(next[1].sealNumber, 'KEEP');
  assert.equal(cnedit.fillHblContainers([{ containerNumber: 'MSKU2345619', sealNumber: 'SL1' }], updated), null, 'nothing to change');
  assert.equal(cnedit.containerAndSealsText(next), 'MSKU2345619 / Seal: SL1\nTYPED0000001 / Seal: KEEP');
  assert.match(read('../pages/shipments/ShipmentDetailPage.tsx'), /data-container-edit-btn/);
});

test('G4: downloads have no "undefined" or "NaN", safe quotes, DD-MMM-YYYY dates and only the company\'s rows', () => {
  assert.equal(csvc.csvCell(undefined), '""');
  assert.equal(csvc.csvCell(null), '""');
  assert.equal(csvc.csvCell(NaN), '""');
  assert.equal(csvc.csvCell('NaN'), '""');
  assert.equal(csvc.csvCell(0), '"0"');
  assert.equal(csvc.csvCell('He said "hi" #1 100%'), '"He said ""hi"" #1 100%"');
  const csv = csvc.buildCsv(['A', 'B'], [[undefined, 'x'], [Number.NaN, 3]]);
  assert.ok(csv.startsWith('﻿'), 'BOM so Excel opens accents and the rupee sign');
  assert.doesNotMatch(csv, /undefined|NaN|null/);
  assert.equal(csv.split('\r\n').length, 3);
  for (const f of ['../pages/shipments/ShipmentsPage.tsx', '../pages/mbl/MblPage.tsx', '../pages/reports/ReportsPage.tsx']) {
    const src = read(f);
    assert.match(src, /buildCsv\(/, f);
    assert.doesNotMatch(src, /data:text\/csv/, `${f}: a "#" in a value must not cut a data-URI download short`);
  }
  const mblSrc = read('../pages/mbl/MblPage.tsx');
  assert.doesNotMatch(mblSrc, /\$\{m\.carrierBookingRef\}|\$\{m\.freightAmountUSD\}/);
  assert.match(read('../pages/shipments/ShipmentsPage.tsx'), /resolveJobRoute\(s\)/);
  assert.match(read('../pages/reports/ReportsPage.tsx'), /formatDateStandard\(inv\.invoiceDate\)/, 'the GSTR-1 CSV prints DD-MMM-YYYY');
  assert.match(read('../pages/reports/ReportsPage.tsx'), /const govDate/, 'ISO / government dates are only in the GSTR-1 JSON');
});
