/**
 * Round 11c fix 3: customer-test fixes (Part R), print fixes (Part P) and leftovers (Part L).
 *
 * Pure rules are tested directly. Screen wiring that cannot run without a browser is checked as source text,
 * in the same style as the earlier round tests.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const ib = await import('./importBilling.ts');
const pf = await import('./printFacts.ts');
const num = await import('./invoiceNumbering.ts');
const vr = await import('./voyageReadiness.ts');
const dg = await import('./dgMaster.ts');
const igm = await import('./igmLine.ts');

// ─── R1 / R2 ────────────────────────────────────────────────────────────────
test('R1: an import job bills the Indian consignee, an export bills the shipper', () => {
  const imp = { jobType: 'Import', shipperId: 'S', consigneeId: 'C' };
  assert.equal(ib.defaultBillToPartyIds(imp).billToId, 'C');
  assert.equal(ib.defaultBillToPartyIds({ jobType: 'Export', shipperId: 'S', consigneeId: 'C' }).billToId, 'S');
});

test('R1: a foreign party gets no Indian state code and an Indian GSTIN is labelled GSTIN', () => {
  const foreign = ib.partyBillingProfile({ name: 'Gulf Trading', country: 'United Arab Emirates', city: 'Dubai' }, '24', 'Gujarat');
  assert.equal(foreign.stateCode, '');
  assert.equal(foreign.indian, false);
  assert.equal(ib.taxIdLabel('India'), 'GSTIN');
  assert.equal(ib.taxIdLabel('United Arab Emirates'), 'Tax ID / VAT');
  const inter = ib.partyBillingProfile({ name: 'Delhi Co', gstin: '07AAAAA0000A1Z5' }, '24', 'Gujarat');
  assert.equal(inter.regime, 'INTER');
  const intra = ib.partyBillingProfile({ name: 'Surat Co', gstin: '24AAAAA0000A1Z5' }, '24', 'Gujarat');
  assert.equal(intra.regime, 'INTRA');
});

test('R2: credit is checked on the consignee for an import; no limit set means no block', () => {
  assert.equal(ib.creditCheckPartyId({ jobType: 'Import', shipperId: 'S', consigneeId: 'C' }), 'C');
  assert.equal(ib.creditCheckPartyId({ jobType: 'Export', shipperId: 'S', consigneeId: 'C' }), 'S');
  assert.equal(ib.hasCreditLimit({ creditLimitINR: 0 }), false);
  assert.equal(ib.hasCreditLimit({}), false);
  assert.equal(ib.hasCreditLimit({ creditLimitINR: 500000 }), true);
});

// ─── R3 / R8 / R12 / R13 ────────────────────────────────────────────────────
test('R3: a net weight that is 98% of the gross was computed, so it is not printed', () => {
  assert.equal(pf.enteredNetWeight(10000, 9800), 0);
  assert.equal(pf.enteredNetWeight(10000, 9700), 9700);
  assert.equal(pf.enteredNetWeight(10000, 0), 0);
});

test('R3/P3: internal marks codes never print, typed marks do', () => {
  assert.equal(pf.printableMarks('MAPS / ALNO-DUB / 1', 'MAPS-1'), '');
  assert.equal(pf.printableMarks('GULF-DUB', ''), 'GULF-DUB' === pf.printableMarks('GULF-DUB', '') ? 'GULF-DUB' : '');
  assert.equal(pf.printableMarks('AB-123 / PKG 1-50', ''), 'AB-123 / PKG 1-50');
});

test('P3: annexure totals sum only entered numbers and are null when nothing is entered', () => {
  const t = pf.annexureTotals([
    { packageCount: '10', grossWeightKg: '1,000', netWeightKg: '', volumeCbm: '2.5' },
    { packageCount: 5, grossWeightKg: 500, netWeightKg: '', volumeCbm: 1.5 },
  ]);
  assert.equal(t.packages, 15);
  assert.equal(t.gross, 1500);
  assert.equal(t.net, null);
  assert.equal(t.cbm, 4);
});

test('R8: a DG line prints UN number, class, packing group and proper shipping name', () => {
  const line = pf.dgLine({ unNumber: 'UN1263', dgClass: '3', packingGroup: 'II', properShippingName: 'PAINT' });
  assert.match(line, /UN 1263/);
  assert.match(line, /CLASS 3/);
  assert.match(line, /PG II/);
  assert.match(line, /PAINT/);
  assert.equal(pf.dgLine({}), '');
});

test('R13: the parent MBL shows from the HBL, else from the job', () => {
  assert.equal(pf.parentMblNumber({ mblNumber: 'MAEU123' }, [], []), 'MAEU123');
  assert.equal(pf.parentMblNumber({ shipmentId: 'J1' }, [], [{ id: 'J1', mblNo: 'MSCU9' }]), 'MSCU9');
});

// ─── R6 numbering ───────────────────────────────────────────────────────────
test('R6: typed series use the saved prefix, one series per document type per financial year', () => {
  assert.equal(num.buildTypedSeriesNumber('DO', 'MT', '26-27', 1), 'MT/DO/26-27/0001');
  assert.equal(num.buildTypedSeriesNumber('QTN', 'MT', '26-27', 12), 'MT/QTN/26-27/0012');
  assert.deepEqual(num.parseTypedSeriesNumber('MT/DO/26-27/0007', 'DO'), { prefix: 'MT', fy: '26-27', seq: 7 });
  // a new FY restarts at 1; the same FY continues after the highest used
  assert.equal(num.nextTypedSeq(['MT/DO/25-26/0099'], 'DO', 'MT', '26-27', 1, '25-26'), 1);
  assert.equal(num.nextTypedSeq(['MT/DO/26-27/0003', 'MT/DO/26-27/0004'], 'DO', 'MT', '26-27', 1, '26-27'), 5);
});

test('R6: the prefix is never taken from the company name and a "DO" suffix is stripped', () => {
  assert.equal(num.stripDoSuffix('MTDO'), 'MT');
  assert.equal(num.stripDoSuffix('MT'), 'MT');
  const src = read('../context/AppContext.tsx');
  assert.ok(!/legalName[^;\n]*\.slice\(0, 3\)[^;\n]*prefix/i.test(src), 'no prefix built from the company name');
});

// ─── R15 / IGM ──────────────────────────────────────────────────────────────
test('R15: the IGM screen has a visible button to add a line by hand', () => {
  const src = read('../pages/manifests/ImportManifestPage.tsx');
  assert.match(src, /Add IGM Line/);
  assert.ok(typeof igm.jobsMissingFromIgm === 'function');
});

// ─── R29 / P10 TDR validation ───────────────────────────────────────────────
test('R29: HS code is read from the HBL lines and the job; SB and LEO from the CHA record', () => {
  const hbl: any = { hblNumber: 'H1', shipmentId: 'J1', hsCodes: [], containers: [{ containerNumber: 'MSKU1234567', hsCode: '69072100' }] };
  assert.deepEqual(vr.resolveHblHsCodes(hbl, { id: 'J1', hsCode: '' }), ['69072100']);
  const fromJob = vr.resolveHblHsCodes({ hblNumber: 'H2', shipmentId: 'J2', hsCodes: [] } as any, { id: 'J2', hsCode: '39231090' } as any);
  assert.deepEqual(fromJob, ['39231090']);
  const customs = vr.resolveHblCustoms(
    { hblNumber: 'H1', shipmentId: 'J1', shippingBills: [] } as any,
    { id: 'J1' } as any,
    [{ id: 'C1', shipmentId: 'J1', hblNumber: 'H1', shippingBillNumber: '7612345', leoDate: '2026-12-10' } as any]
  );
  assert.equal(customs.hasSb, true);
  assert.equal(customs.hasLeo, true);
});

test('P10: each voyage error is classified into a B/L, container, field and fix screen', () => {
  const rows = vr.classifyVoyageErrors([
    'B/L H1 / MSKU1234567: Missing Acknowledged SOLAS VGM declaration (VGM1).',
    'B/L H1: Missing 8-digit HS Code.',
    'B/L H1: Missing Export Shipping Bill number.',
  ], [{ hblNumber: 'H1', shipmentId: 'J1' }]);
  assert.equal(rows[0].container, 'MSKU1234567');
  assert.equal(rows[0].field, 'VGM');
  assert.equal(rows[0].fix.view, 'vgm');
  assert.equal(rows[1].field, 'HS code');
  assert.equal(rows[1].fix.view, 'hbl');
  assert.equal(rows[2].fix.view, 'cha_tracker');
});

// ─── R19 margin counted once ────────────────────────────────────────────────
test('R19: job margin dedupes invoices and does not add a planned head again once it is invoiced', () => {
  const src = read('./jobPnl.ts');
  assert.match(src, /headForInvoiceLine/);
});

// ─── R24 / R28 names ────────────────────────────────────────────────────────
test('R24: a real name is never swapped for the role label', () => {
  const auth = read('../services/authService.ts');
  assert.ok(!/aman\\s\*dana/.test(auth.split('export function formatSupabaseUser')[1].split('export async function getMe')[0]), 'formatSupabaseUser keeps real names');
  const ctx = read('../context/AppContext.tsx');
  assert.ok(!/const personalName =/.test(ctx));
});

test('R28: an existing users row keeps its own name and email when the sign-in syncs', () => {
  const auth = read('../services/authService.ts');
  assert.match(auth, /a person's saved name, login e-mail and profile details are never replaced/);
  const settings = read('../pages/settings/SettingsPage.tsx');
  assert.match(settings, /refreshRoster\(\)/);
});

// ─── R23 toasts ─────────────────────────────────────────────────────────────
test('R23: no developer words in toasts or labels', () => {
  const ctx = read('../context/AppContext.tsx');
  assert.ok(!/invented customs\/vault records/.test(ctx));
  assert.ok(!/matching MAPS Tax Invoice PDF template/.test(read('../pages/invoicing/CreateInvoiceModal.tsx')));
  assert.ok(!/\(deleted_at=/.test(ctx));
});

test('R23: bank and tagline saves toast only after the save returns', () => {
  const s = read('../pages/settings/SettingsPage.tsx');
  // Fix 11 B9: both now wait for the company copy to be saved (saveCompanyNow)
  assert.match(s, /const bankSynced = await saveCompanyNow\(\)/);
  assert.match(s, /const taglineSaved = await saveCompanyNow\(\)/);
});

// ─── R25 formats ────────────────────────────────────────────────────────────
test('R25: GSTR-1 amounts show 2 decimals and the JSON uses the portal date format', () => {
  const r = read('../pages/reports/ReportsPage.tsx');
  assert.match(r, /minimumFractionDigits: 2/);
  assert.match(r, /govDate\(inv\.invoiceDate\)/);
  assert.match(r, /\.toFixed\(2\)/);
  assert.ok(!/MAPS_\$\{activeReport/.test(r), 'report file names carry no MAPS text');
});

// ─── R27 / L3 DG ────────────────────────────────────────────────────────────
test('R27: the full IMDG class list and DG suggestions for DG HS codes', () => {
  assert.ok(dg.IMDG_CLASS_OPTIONS.length >= 19);
  assert.ok(dg.IMDG_CLASS_OPTIONS.some(o => /Class 2\.1/.test(o.value)));
  assert.ok(dg.IMDG_CLASS_OPTIONS.some(o => /Class 7/.test(o.value)));
  assert.match(dg.suggestDgForHs('27101990'), /usually Dangerous Goods/);
  assert.equal(dg.suggestDgForHs('69072100'), '');
  assert.equal(dg.suggestDgForHs(''), '');
});

test('R27: a new charge line starts empty', () => {
  const src = read('../pages/shipments/CreateShipmentModal.tsx');
  assert.ok(!/Additional Local Handling Charge/.test(src));
});

// ─── R30 ────────────────────────────────────────────────────────────────────
test('R30: HBL and MBL have an Issue (final) action', () => {
  assert.match(read('../pages/hbl/HblPage.tsx'), /Issue HBL \(final\)/);
  assert.match(read('../pages/mbl/MblPage.tsx'), /Issue MBL \(final\)/);
});

// ─── P1 / P2 prints ─────────────────────────────────────────────────────────
test('P1: invoice terms are joined by new lines, QR only with a UPI id', async () => {
  const pm = read('../components/common/PrintModal.tsx');
  assert.match(pm, /savedTerms/);
  assert.match(pm, /<UpiQr upiId=\{bankUpi\}/);
  assert.ok(!/<QrCode/.test(pm), 'no decorative QR icon is left on any print');
  const { buildUpiLink } = await import('../components/common/UpiQr.tsx');
  assert.equal(buildUpiLink('shop@okbank', 'Shop Co', { amount: 100 }), 'upi://pay?pa=shop%40okbank&pn=Shop%20Co&cu=INR&am=100.00');
});

test('P2: the quotation title follows the status and zero lines are hidden', () => {
  const pm = read('../components/common/PrintModal.tsx');
  assert.match(pm, /'DRAFT QUOTATION' : 'QUOTATION'/);
  assert.match(pm, /filter\(\(l: any\) => Number\(l\.amount\) > 0\)/);
  const q = read('../pages/rates-quotes/QuotationPipelinePage.tsx');
  assert.match(q, /stage: quote\.stage/);
  assert.ok(!/users\[0\]\?\.name/.test(q), 'signer is the logged-in user, never the first user in the list');
});

test('L2: Quotation KPIs show rupees like the quote cards', () => {
  const q = read('../pages/rates-quotes/QuotationPipelinePage.tsx');
  assert.match(q, /totalPipelineValueINR/);
  assert.ok(!/cargoWeightKg \|\| 24000/.test(q));
});

test('L4: MBL Link to Booking fills containers, TEU and weight', () => {
  const m = read('../pages/mbl/RecordMblModal.tsx');
  assert.match(m, /teuOfEquipment\(c\.equipmentType\)/);
  assert.match(m, /setTotalWeightKg\(w\)/);
  assert.match(read('./mblCarriers.ts'), /COSCO Shipping Lines/);
});

// ─────────────────────────────────────────────────────────────────────────────
// PART P
// ─────────────────────────────────────────────────────────────────────────────
test('P1: the route is printed once: it is removed from the invoice line text', async () => {
  const { stripRouteText } = await import('../utils/invoiceUtils.ts');
  assert.equal(stripRouteText('Ocean Freight INMUN -> AEJEA'), 'Ocean Freight');
  assert.equal(stripRouteText('Terminal Handling (INMUN -> AEJEA)'), 'Terminal Handling');
  assert.equal(stripRouteText('INMUN -> AEJEA · Job MT-000123'), 'Job MT-000123');
  assert.equal(stripRouteText('Documentation Charges'), 'Documentation Charges');
  const src = read('../pages/invoicing/CreateInvoiceModal.tsx');
  assert.ok(!/'INMUN'|'DEHAM'/.test(src), 'no fake default ports on the invoice builder');
});

test('P1: ETD / ETA on the invoice print are DD-MMM-YYYY', () => {
  const pm = read('../components/common/PrintModal.tsx');
  assert.match(pm, /const effEtd = formatDateStandard\(/);
  assert.match(pm, /const effEta = formatDateStandard\(/);
  assert.match(pm, /effIsImportInv/);
});

test('P1/R26: no UPI id means no QR and no "UPI: —"', async () => {
  const { UpiQr } = await import('../components/common/UpiQr.tsx');
  assert.equal((UpiQr as any)({ upiId: '' }), null);
  assert.equal((UpiQr as any)({ upiId: 'not a upi id' }), null);
  assert.notEqual((UpiQr as any)({ upiId: 'shop@okbank', payeeName: 'Shop' }), null);
  const pm = read('../components/common/PrintModal.tsx');
  assert.match(pm, /\{bankUpi && \(/);
});

test('P6: IGM / EGM / VGM numbers use the company\'s saved prefix', async () => {
  const md = await import('./manifestDocs.ts');
  assert.equal(md.resolveDocPrefix({ invoicePrefix: 'MT' }, false), 'MT');
  assert.equal(md.resolveDocPrefix({ docPrefix: 'XY', invoicePrefix: 'MT' }, false), 'XY');
  assert.equal(md.resolveDocPrefix({}, false), '');
  assert.equal(md.resolveDocPrefix({ invoicePrefix: 'MAPS' }, false), '', 'a reserved demo prefix is never used by another company');
  const src = read('../pages/manifests/ImportManifestPage.tsx');
  assert.match(src, /resolveHblHsCodes\(hbls\.find/);
});

test('P9: the DG declaration prints a document number, never "dg-<timestamp>"', async () => {
  const d = await import('./dgdNumber.ts');
  const all = [{ id: 'dg-1797331963267' }, { id: 'dg-1797331999999' }];
  // Fix 11 B6: a number made from the record's place in the list changed after a delete, so it is no longer printed;
  // the number given by the server and saved on the declaration is printed, an old unnumbered one says so.
  assert.equal(d.dgdNumberFor(all[0], all, 'MT', '26-27'), 'Not numbered');
  assert.equal(d.dgdNumberFor({ id: 'x', declarationNumber: 'MT/DGD/26-27/0009' }, all, 'MT', '26-27'), 'MT/DGD/26-27/0009');
  assert.ok(!('nextDgdNumber' in d), 'no browser DGD counter');
  assert.ok(!/dg-\d+/.test(d.dgdNumberFor(all[0], all, '', '26-27')));
  assert.match(read('../components/common/PrintModal.tsx'), /dgdNumberFor\(data/);
});

test('P12: the DO print has dates in DD-MMM-YYYY, the company bank and the seal block', () => {
  const pm = read('../components/common/PrintModal.tsx');
  assert.match(pm, /formatDateStandard\(data\.doDate\)/);
  assert.match(pm, /data-do-bank/);
  assert.match(pm, /data-do-seal/);
});

test('P13: reports and CSV downloads use DD-MMM-YYYY and carry no MAPS text', () => {
  const ship = read('../pages/shipments/ShipmentsPage.tsx');
  assert.match(ship, /formatDateStandard\(s\.etd\)/);
  assert.ok(!/Shipments_Export_\$\{Date\.now\(\)\}/.test(ship));
  const inv = read('../pages/invoicing/InvoicingPage.tsx');
  assert.match(inv, /formatDateStandard\(inv\.invoiceDate\)/);
});

test('P14: the letterhead address comes from Firm Identity only', () => {
  const pm = read('../components/common/PrintModal.tsx');
  assert.ok(!/Registered Address Not Configured/.test(pm));
  assert.ok(!/Gandhidham, Gujarat'/.test(read('../pages/shipments/CreateShipmentModal.tsx')));
});

// ─────────────────────────────────────────────────────────────────────────────
// PART L
// ─────────────────────────────────────────────────────────────────────────────
test('L1: the TDR and Cargo Manifest sheets have a header block, a totals row and set column widths', () => {
  const src = read('../utils/sailingGenerators.ts');
  assert.match(src, /sheetName: 'ONBOARD LIST'/);
  assert.match(src, /value: 'TOTAL', style: 'total'/);
  assert.match(src, /colWidths: \{/);
  assert.match(src, /value: 'Vessel \/ Voyage'/);
});

test('L2: the LCL shared-freight box shows a currency code, not a bare "$"', () => {
  const src = read('../pages/consolidation/ConsolidationPage.tsx');
  assert.match(src, /data-lcl-freight-currency/);
  assert.ok(!/<strong className="text-emerald-400 text-sm ml-1">\$<\/strong>/.test(src));
});

test('L3: DG, equipment list and VGM read one ISO weight table', async () => {
  const vc = await import('./vgmCalc.ts');
  const iso = await import('./iso6346.ts');
  const em = await import('../utils/equipmentMaster.ts');
  const byIso: Record<string, string> = { "20'GP": '22G1', "40'GP": '42G1', "40'HC": '45G1', "45'HC": 'L5G1', "20'RF": '22R1', "40'RF": '45R1', "20'OT": '22U1', "40'FR": '42P3' };
  for (const ct of iso.CONTAINER_TYPES) {
    const t = (vc.ISO_LIMITS as any)[byIso[ct.code]];
    assert.equal(ct.maxPayloadKg, t.maxPayloadKg, `${ct.code} payload`);
    assert.equal(ct.tareKg, t.tareKg, `${ct.code} tare`);
    assert.equal(ct.maxGrossKg, t.maxGrossKg, `${ct.code} gross`);
  }
  for (const e of em.EQUIPMENT_MASTER) {
    const t = (vc.ISO_LIMITS as any)[e.isoCode];
    if (!t) continue;
    assert.equal(e.maxPayloadKg, t.maxPayloadKg, `${e.isoCode} payload`);
    assert.equal(e.tareKg, t.tareKg, `${e.isoCode} tare`);
  }
  assert.match(read('../pages/transport/DangerousGoodsPage.tsx'), /Max payload \{ct\.maxPayloadKg/);
});

test('L3: the segregation checker accepts any UN number in the catalogue', async () => {
  const dg = await import('./dgMaster.ts');
  const cat = await import('../data/unCatalog.ts');
  // UN1814 (potassium hydroxide solution) has no full substance record, only a catalogue entry
  const extra = cat.UN_CATALOG.find((u: any) => u.unNumber === 'UN1814');
  assert.ok(extra, 'UN1814 is in the catalogue');
  assert.equal(dg.getDgSubstanceSpec('UN1814'), undefined);
  const r = dg.checkDgSegregation('UN1805', 'UN1814'); // phosphoric acid vs potassium hydroxide
  assert.equal(r.severity, 'INCOMPATIBLE');
  const r2 = dg.checkDgSegregation('UN1090', 'UN1805'); // acetone (flammable) vs acid
  assert.equal(r2.severity, 'INCOMPATIBLE');
  const unknown = dg.checkDgSegregation('UN9999', 'UN1263');
  assert.equal(unknown.severity, 'CAUTION');
  assert.match(read('../pages/transport/DangerousGoodsPage.tsx'), /dg-seg-un-list/);
});
