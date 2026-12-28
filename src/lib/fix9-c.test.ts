/**
 * Fix 9, Part C: features. One section per feature (C1 ... C18).
 * Pure rules are tested directly; screen wiring is checked as source text (same style as fix7.test.ts).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const full = await import('./fullLists.ts');
const portList = await import('./portList.ts');
// Fix 11 E6: these older cases check the split clocks (port demurrage + line detention); the combined default is tested in fix11-e
(await import('./ddTariffs.ts')).setImportFreeTimeMode('split');

const portFile = JSON.parse(read('../data/unlocode-ports.json'));
const hsFile = JSON.parse(read('../data/hs6.json'));
const ports = full.setFullPortFile(portFile);
full.setHsFile(hsFile);

// ───────────────────────────── C2 ─────────────────────────────
test('C2: port file names its source and version; search "jebel" finds AEJEA; INIXY and CATOR are there', () => {
  assert.match(portFile.source, /UN\/LOCODE/);
  assert.ok(portFile.version);
  const jebel = portList.searchPorts('jebel', ports, { limit: 10 });
  assert.ok(jebel.some(p => p.code === 'AEJEA'), 'Jebel Ali found');
  assert.equal(portList.searchPorts('INIXY', ports, { limit: 3 })[0].code, 'INIXY');
  assert.ok(portList.searchPorts('toronto', ports, { limit: 10 }).some(p => p.code === 'CATOR'));
  // Indian ICDs (function 6) are in the list.
  assert.ok(ports.some(p => p.code === 'INAMD'));
});

test('C2: coordinates from UN/LOCODE, else the named second source (map only); the file says which', () => {
  assert.match(portFile.coordinates, /UN\/LOCODE/);
  assert.ok(full.portCoordinates('INIXY', ports));
  assert.ok(full.portCoordinates('AEJEA', ports), 'Jebel Ali drawn from the second source');
  assert.ok(full.portCoordinates('INMUN', ports), 'Mundra drawn from the second source');
  const kandla = full.portCoordinates('INIXY', ports)!;
  assert.ok(Math.abs(kandla[0] - 23.03) < 0.1 && Math.abs(kandla[1] - 70.22) < 0.1);
});

test('C2: company ports come first among equal matches', () => {
  const own = { id: 'c-1', code: '', name: 'Jebel Test Yard', country: 'India', countryCode: 'IN', region: 'India', kind: 'CFS', custom: true } as any;
  const res = portList.searchPorts('jebel', [own, ...ports], { limit: 5 });
  assert.equal(res[0].id, 'c-1');
});

test('C2: HS 39021000 accepted with its heading; 99999999 warned', () => {
  assert.match(hsFile.version, /2022/);
  const ok = full.checkHsCode('39021000');
  assert.equal(ok.state, 'ok');
  assert.match(ok.description!, /polypropylene/i);
  assert.ok(ok.heading);
  const bad = full.checkHsCode('99999999');
  assert.equal(bad.state, 'unknown');
  assert.equal(bad.message, 'HS code not in the HS list, check it');
  assert.ok(full.searchHs('polypropylene').some(r => r.code === '390210'));
  // Codes the company used come first.
  assert.equal(full.searchHs('', undefined, ['39021000'])[0].code, '39021000');
});

test('C2: Notify list has no carrier, CFS, transporter, slot operator, co-loader or own company', async () => {
  const { isNotifyCandidate } = await import('./partyPickers.ts');
  assert.equal(isNotifyCandidate({ type: 'Carrier' }), false);
  assert.equal(isNotifyCandidate({ type: 'CFS Operator' }), false);
  assert.equal(isNotifyCandidate({ type: 'Transporter' }), false);
  assert.equal(isNotifyCandidate({ type: 'Slot Operator' }), false);
  assert.equal(isNotifyCandidate({ type: 'Co-Loader' }), false);
  assert.equal(isNotifyCandidate({ type: 'Consignee', isSelf: true }), false);
  assert.equal(isNotifyCandidate({ type: 'Consignee' }), true);
  assert.equal(isNotifyCandidate({ type: 'Shipper' }), true);
  const wizard = read('../pages/shipments/CreateShipmentModal.tsx');
  assert.match(wizard, /isNotifyCandidate\(p\)/);
});

test('C2: ETD, ETA and cut-offs are date pickers; old text values still load; POD label', async () => {
  const df = await import('./dateField.ts');
  assert.equal(df.toDateInputValue('28-Dec-2026'), '2026-12-28');
  assert.equal(df.fromDateInputValue('2026-12-28'), '28-Dec-2026');
  assert.equal(df.toDateTimeInputValue('25-Dec-2026 18:00'), '2026-12-25T18:00');
  assert.equal(df.fromDateTimeInputValue('2026-12-25T18:00'), '25-Dec-2026 18:00');
  assert.equal(df.fromDateInputValue(''), '');
  assert.equal(df.toDateInputValue(''), '');
  const wizard = read('../pages/shipments/CreateShipmentModal.tsx');
  assert.equal((wizard.match(/<DateTimeField/g) || []).length, 6);
  assert.doesNotMatch(wizard, /POD — Transhipment/);
  assert.doesNotMatch(wizard, /MOCK_HS_CODES\.map/);
});

test('C2: lists are loaded lazily (separate download), not at app start', () => {
  const src = read('./fullLists.ts');
  assert.match(src, /import\('\.\.\/data\/unlocode-ports\.json\?url'\)/);
  assert.match(src, /import\('\.\.\/data\/hs6\.json\?url'\)/);
  const ps = read('../components/common/PortSelect.tsx');
  assert.match(ps, /loadFullPortList\(\)/);
});

test('C2: DG class picker lists every IMDG class and division; the quote uses it', async () => {
  const dg = await import('./dgMaster.ts');
  const nums = dg.IMDG_CLASS_OPTIONS.map(o => dg.imdgClassNumber(o.value));
  for (const c of ['1.1','1.2','1.3','1.4','1.5','1.6','2.1','2.2','2.3','3','4.1','4.2','4.3','5.1','5.2','6.1','6.2','7','8','9']) assert.ok(nums.includes(c), c);
  assert.match(read('../pages/rates-quotes/QuotationPipelinePage.tsx'), /IMDG_CLASS_OPTIONS\.map/);
});

// ───────────────────────────── C1 ─────────────────────────────
test('C1: lanes grouped by port code ("Mundra" and "Mundra Port" are one lane), active jobs only, TEU and next ETD', async () => {
  const dm = await import('./dashboardMetrics.ts');
  const job = (id: string, extra: any) => ({ id, jobType: 'Export', status: 'booked', polCode: 'INMUN', podCode: 'AEJEA', containers: [{ equipmentType: "40'HC" }], ...extra });
  const lanes = dm.tradeLanes([
    job('J1', { polName: 'Mundra', etd: '28-Dec-2026' }),
    job('J2', { polName: 'Mundra Port', etd: '24-Dec-2026' }),
    job('J3', { status: 'delivered' }),
    job('J4', { jobType: 'Import', polCode: 'CNSHA', podCode: 'INIXY', containers: [{ equipmentType: "20'GP" }] }),
  ] as any, { today: new Date(2026, 11, 23), portName: c => ({ INMUN: 'Mundra', AEJEA: 'Jebel Ali' } as any)[c] });
  assert.equal(lanes.length, 2);
  const mun = lanes.find(l => l.key === 'INMUN>AEJEA')!;
  assert.equal(mun.jobs, 2);
  assert.equal(mun.teu, 4);
  assert.equal(mun.polName, 'Mundra');
  assert.equal(mun.nextEtd, '24-Dec-2026');
  assert.equal(lanes.find(l => l.key === 'CNSHA>INIXY')!.direction, 'Import');
  assert.equal(dm.shipmentOnLane({ polCode: 'INMUN', podCode: 'AEJEA' } as any, 'INMUN>AEJEA'), true);
  assert.equal(dm.tradeLanes([], {}).length, 0);
});

test('C1: map drawing helpers (projection, line width by TEU) and the page uses one lane list for cards and map', async () => {
  const lm = await import('./laneMap.ts');
  const [x, y] = lm.project(0, 0);
  assert.equal(x, lm.MAP_W / 2);
  assert.ok(y > 0 && y < lm.MAP_H);
  assert.equal(lm.laneWidth(10, 10), 6);
  assert.equal(lm.laneWidth(0, 10), 1.5);
  assert.match(lm.geometryPath({ type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 0]]] }), /^M.*Z$/);
  const page = read('../pages/shipments/ShipmentsPage.tsx');
  assert.match(page, /tradeLanes\(shipments/);
  assert.match(page, /<LaneMap lanes=\{portRows\}/);
  assert.match(page, /shipmentOnLane\(s, laneFilter\)/);
  const map = read('../pages/shipments/LaneMap.tsx');
  assert.match(map, /No active lanes yet/);
  assert.match(map, /Not on map:/);
  assert.match(map, /import\('world-atlas\/countries-110m\.json\?url'\)/);
});

// ───────────────────────────── C3 ─────────────────────────────
const siFull = await import('./siFull.ts');
const SI_TWO_BOXES = `Booking No: MAPS-241397
Shipper: TAPI CHEM INDUSTRIES PVT LTD,, Morbi,, Gujarat
Consignee: GULF POLYMERS LLC, Dubai
POL: Mundra
POD: Jebel Ali
Cargo: Polypropylene Granules
HS Code: 39021000
Container: MSCU7712343 / SEAL ML123456 / 40HC
Packages: 1,200 Bags
Gross Weight: 21,500 KGS
Container: MSCU7712359 / SEAL ML123457 / 40HC
Packages: 1,200 Bags
Gross Weight: 21,500 KGS
Freight: Prepaid
Marks: TCI/GPL/01
No of Originals: 3`;

test('C3: two-container SI gives 43,000 kg and 2,400 packages, linked to its booking, commas tidied', () => {
  const r = siFull.extractSiFull(SI_TWO_BOXES, [{ id: 'MAPS-241397' }, { id: 'MAPS-999999' }]);
  assert.equal(r.parsedData.grossWeightKg, 43000);
  assert.equal(r.parsedData.packageCount, '2,400 BAGS');
  assert.equal(r.linkedShipmentId, 'MAPS-241397');
  assert.equal(r.parsedData.shipperName, 'TAPI CHEM INDUSTRIES PVT LTD, Morbi, Gujarat');
  assert.equal(r.parsedData.containerLines!.length, 2);
  assert.deepEqual(r.parsedData.containerLines!.map(l => [l.sealNumber, l.packages, l.grossKg, l.sizeType]), [['ML123456', 1200, 21500, "40'HC"], ['ML123457', 1200, 21500, "40'HC"]]);
  assert.equal(r.parsedData.freightTerms, 'Prepaid');
  assert.equal(r.parsedData.marksAndNumbers, 'TCI/GPL/01');
  assert.equal(r.parsedData.originalBls, 3);
  // "2 x 21,500 kg" written on one line also sums.
  const r2 = siFull.extractSiFull('Shipper: A\nWeight: 2 x 21,500 kg\nPackages: 2 x 1,200 bags');
  assert.equal(r2.parsedData.grossWeightKg, 43000);
  assert.equal(r2.parsedData.packageCount, '2,400 BAGS');
  // nothing invented: a field not in the text stays empty
  assert.equal(r2.parsedData.freightTerms, undefined);
  assert.equal(r2.parsedData.originalBls, undefined);
});

test('C3: a CSV / Excel SI is turned into text the same parser reads', async () => {
  const ft = await import('./fileText.ts');
  const csv = 'Shipper,TAPI CHEM INDUSTRIES PVT LTD\nConsignee,GULF POLYMERS LLC\nPOL,Mundra\nPOD,Jebel Ali\nBooking No,MAPS-241397\n' +
    'Container No,Seal,Type,Packages,Kind,Gross Weight\nMSCU7712343,ML123456,40HC,1200,Bags,21500\nMSCU7712359,ML123457,40HC,1200,Bags,21500\n';
  const text = ft.rowsToText(ft.parseCsvRows(csv));
  const r = siFull.extractSiFull(text, [{ id: 'MAPS-241397' }]);
  assert.equal(r.parsedData.shipperName, 'TAPI CHEM INDUSTRIES PVT LTD');
  assert.equal(r.parsedData.grossWeightKg, 43000);
  assert.equal(r.parsedData.packageCount, '2,400 BAGS');
  assert.equal(r.linkedShipmentId, 'MAPS-241397');
  assert.match(ft.emlBody('Subject: SI\nContent-Type: text/plain\n\nShipper: A'), /Shipper: A/);
  assert.equal(ft.SCANNED_PDF_MESSAGE, 'This PDF has no text (scanned). Type the details or paste the text.');
});

test('C3: status words (old Unparsed shows as New), "<n> to review" badge, "Fields found" column', () => {
  assert.equal(siFull.siStatusLabel('Unparsed'), 'New');
  assert.equal(siFull.siStatusLabel('New'), 'New');
  assert.equal(siFull.siStatusLabel('Parsed'), 'Parsed');
  assert.equal(siFull.siStatusLabel('Converted to HBL Draft'), 'Converted');
  assert.equal(siFull.siStatusLabel('Rejected'), 'Rejected');
  assert.equal(siFull.siToReviewCount([{ status: 'Unparsed' }, { status: 'Parsed' }, { status: 'Converted to HBL Draft' }, { status: 'Rejected' }, { status: 'New' }]), 3);
  assert.equal(siFull.siFieldsFound({ shipperName: 'A', grossWeightKg: 10, containers: [] } as any), 2);
  const page = read('../pages/customs-cha/ShippingInstructionsPage.tsx');
  assert.match(page, /<th className="p-3\.5">Fields found<\/th>/);
  assert.doesNotMatch(page, /AI Confidence/);
  assert.doesNotMatch(page, /errors\.join\(' \| '\)/, 'errors are listed on the page, not joined in one toast');
  assert.match(page, /data-si-review-errors/);
  assert.match(page, /<FileUploadField[\s\S]*module="si"/);
  assert.match(read('../components/layout/Sidebar.tsx'), /to review/);
});

test('C3: SI number from the company series; Convert to HBL draft carries the new fields; SIs sync', async () => {
  const page = read('../pages/customs-cha/ShippingInstructionsPage.tsx');
  // Fix 11 B6: the SI number comes from the server when the SI is saved (addShippingInstruction asks for it)
  assert.match(read('../context/AppContext.tsx'), /requestDocNumber\('SI'/);
  assert.match(page, /marksAndNumbers: draftReviewModal\.marksAndNumbers/);
  const ctx = read('../context/AppContext.tsx');
  assert.match(ctx, /marksAndNumbers: overrides\?\.marksAndNumbers \?\? si\.parsedData\.marksAndNumbers/);
  assert.match(ctx, /numberOfOriginals: overrides\?\.numberOfOriginals \|\| si\.parsedData\.originalBls/);
  const { syncProblems } = await import('./syncProof.ts');
  assert.deepEqual(syncProblems({ storageKey: 'maps_shipping_instructions', snapshotKey: 'shippingInstructions', list: true }), []);
});

// ───────────────────────────── C4 ─────────────────────────────
const mblA = await import('./mblActions.ts');

test('C4: edit rules — draft free, Issued needs a reason, Telex Released blocked; changes listed old -> new', () => {
  assert.deepEqual(mblA.mblEditRule({ status: 'Carrier Draft' }), { allowed: true, needsReason: false, blockReason: '' });
  assert.equal(mblA.mblEditRule({ status: 'Issued' }).needsReason, true);
  assert.equal(mblA.mblEditRule({ status: 'Originals Received' }).needsReason, true);
  const telex = mblA.mblEditRule({ status: 'Telex Released' });
  assert.equal(telex.allowed, false);
  assert.match(telex.blockReason, /Telex Released/);
  assert.equal(mblA.mblEditRule({ status: 'Cancelled' }).allowed, false);
  const ch = mblA.mblChanges({ totalWeightKg: 21000, pod: 'Jebel Ali (AEJEA)', notifyParty: '' } as any, { totalWeightKg: 21500, pod: 'Jebel Ali (AEJEA)', notifyParty: 'SAME AS CONSIGNEE' } as any);
  assert.deepEqual(ch, [
    { field: 'Weight (kg)', from: '21000', to: '21500' },
    { field: 'Notify party', from: '—', to: 'SAME AS CONSIGNEE' },
  ]);
  const ctx = read('../context/AppContext.tsx');
  assert.match(ctx, /const editMBL = [\s\S]*?requirePermission\('mbl\.edit'[\s\S]*?rule\.needsReason && !reason\.trim\(\)/);
});

test('C4: cancel is blocked by a live DO on a linked HBL (message names the DO); cancelled MBL leaves counts and frees boxes', async () => {
  const mbl = { mblNumber: 'MEDU1234567', linkedHbls: ['MT/HBL/0001', 'MT/HBL/0002'] };
  const dos = [{ doNumber: 'MT/DO/0007', blNumber: 'MT/HBL/0002', mblNumber: '', status: 'Issued' }] as any;
  assert.match(mblA.mblCancelBlock(mbl, dos), /MT\/DO\/0007/);
  assert.equal(mblA.mblCancelBlock(mbl, [{ ...dos[0], status: 'Cancelled' }]), '');
  assert.equal(mblA.mblCancelBlock(mbl, []), '');
  assert.equal(mblA.isLiveMbl({ status: 'Cancelled' }), false);
  const { findActiveContainerConflicts } = await import('./iso6346.ts');
  const r = findActiveContainerConflicts('MSCU7712359', 'new', [], [{ id: 'm1', mblNumber: 'X', status: 'Cancelled', containerNumbers: ['MSCU7712359'] }]);
  assert.equal(r.mblConflicts.length, 0);
  const page = read('../pages/mbl/MblPage.tsx');
  assert.match(page, /const liveMbls = mbls\.filter\(isLiveMbl\)/);
  assert.match(page, /data-mbl-cancelled-mark/);
  assert.match(page, /perm\.why\('mbl\.cancel'\)/);
  const print = read('../components/common/PrintModal.tsx');
  assert.match(print, /data-mbl-print-cancelled/);
  assert.match(print, /data-mbl-print-notify/);
});

test('C4: HBL picker shows only HBLs of the same vessel/voyage, POL, POD, direction and not on another live MBL', () => {
  const h = (n: string, o: any = {}) => ({ hblNumber: n, oceanVessel: 'MSC ANNA', voyageNo: '652W', portOfLoading: 'Mundra (INMUN)', polCode: 'INMUN', portOfDischarge: 'Jebel Ali (AEJEA)', podCode: 'AEJEA', status: 'Issued', shipmentId: 'j1', ...o });
  const hbls = [h('A'), h('B', { voyageNo: '653W' }), h('C', { podCode: 'AESHJ', portOfDischarge: 'Sharjah (AESHJ)' }), h('D'), h('E', { status: 'Cancelled' }), h('F', { shipmentId: 'j2' })] as any;
  const mbls = [{ mblNumber: 'OTHER', status: 'Issued', linkedHbls: ['D'] }, { mblNumber: 'DEAD', status: 'Cancelled', linkedHbls: ['A'] }] as any;
  const res = mblA.mblHblCandidates(hbls, mbls, {
    vesselVoyage: 'MSC ANNA / 652W', pol: 'Mundra (INMUN)', pod: 'Jebel Ali (AEJEA)', direction: 'Export',
    jobDirection: (x: any) => (x.shipmentId === 'j2' ? 'Import' : 'Export'),
  });
  const by = Object.fromEntries(res.map(r => [r.hbl.hblNumber, r]));
  assert.equal(by.A.fits, true, 'an HBL on a cancelled MBL is free again');
  assert.match(by.B.reasons.join(), /voyage 653W/);
  assert.match(by.C.reasons.join(), /POD/);
  assert.match(by.D.reasons.join(), /already on MBL OTHER/);
  assert.match(by.E.reasons.join(), /cancelled/);
  assert.match(by.F.reasons.join(), /import job/);
  const modal = read('../pages/mbl/RecordMblModal.tsx');
  assert.match(modal, /data-mbl-show-all/);
  assert.match(modal, /Doesn't fit: \{reasons\.join/);
  assert.match(modal, /<FileUploadField[\s\S]*module="mbl"/);
  assert.doesNotMatch(modal, /readAsDataURL/, 'no new base64 files');
});

// ───────────────────────────── C5 ─────────────────────────────
const igmL = await import('./igmLine.ts');
const igmF = await import('./igmFile.ts');
const mpm = await import('./manifestPrintModels.ts');

test('C5: three lines get items 1, 2, 3; one MBL with two HBLs gets sub-lines 1 and 2; containers of one HBL share it', () => {
  assert.deepEqual(igmL.igmLineNumbers([{ mblNumber: 'M1', hblNumber: 'H1' }, { mblNumber: 'M2', hblNumber: 'H2' }, { mblNumber: 'M3', hblNumber: 'H3' }]), [
    { item: 1, subLine: 1 }, { item: 2, subLine: 1 }, { item: 3, subLine: 1 },
  ]);
  assert.deepEqual(igmL.igmLineNumbers([{ mblNumber: 'M1', hblNumber: 'H1' }, { mblNumber: 'm1 ', hblNumber: 'H2' }, { mblNumber: 'M1', hblNumber: 'H1' }]), [
    { item: 1, subLine: 1 }, { item: 1, subLine: 2 }, { item: 1, subLine: 1 },
  ]);
  const rec = igmL.buildIgmRecordFromLine({ ...igmL.blankIgmLine(), vesselName: 'MSC JADE', hblNumber: 'H1', consignee: 'X' }, { id: 'i1', lineMatched: false });
  assert.notEqual(rec.itemNumber, '001', 'no fixed 001');
  assert.doesNotMatch(read('./igmLine.ts'), /itemNumber: '001'/);
});

test('C5: line particulars print and go to the CSV; DRAFT mark and the customs-broker note stay', () => {
  const ctx = { firm: { manifestFormatsApproved: false } as any, logoUrl: '', docPrefix: 'MT', fy: '26-27', seqs: {}, now: new Date('2026-12-23T10:00:00') };
  const m = mpm.buildIgmPrintModel({ igmNumber: 'MT/IGM/26-27/0003', vesselName: 'MSC JADE', voyageNumber: '439W', lines: [
    { mblNumber: 'M1', hblNumber: 'H1', consigneeName: 'A', packageCount: '80 DRUMS', cargoMovement: 'LC', natureOfCargo: 'Containerised', marks: 'KCI/01-80' },
    { mblNumber: 'M1', hblNumber: 'H2', consigneeName: 'B', packagesNumber: 1200, packageKind: 'BAGS', cargoMovement: 'TI', cfsCode: 'INMUN1CFS' },
  ] }, ctx);
  assert.equal(m.igmNumber, 'MT/IGM/26-27/0003');
  assert.equal(m.showDraft, true);
  assert.deepEqual(m.lines.map(l => [l.item, l.subLine, l.cargoMovement, l.packagesNumber, l.packageKind]), [[1, 1, 'LC', 80, 'DRUMS'], [1, 2, 'TI', 1200, 'BAGS']]);
  const rows = mpm.igmCsvRows(m);
  assert.match(rows[0][0], /DRAFT/);
  assert.match(rows[0][0], /check with your customs broker/);
  const head = rows[1];
  const r2 = rows[3];
  assert.equal(r2[head.indexOf('Sub-line no.')], '2');
  assert.equal(r2[head.indexOf('Cargo movement')], 'TI');
  assert.equal(r2[head.indexOf('CFS / ICD code')], 'INMUN1CFS');
  assert.equal(rows[2][head.indexOf('Marks and numbers')], 'KCI/01-80');
  const print = read('../components/common/prints/IgmPrint.tsx');
  assert.match(print, /DocWatermark text="DRAFT/);
  assert.match(print, /data-doc="igm-movement"/);
  assert.match(print, /Codes: check with your customs broker/);
});

test('C5: an IGM CSV / Excel file is read into lines by the paste reader; a PDF is attached only', () => {
  const rows = [
    ['Vessel', 'MSC JADE V.439W'], ['ETA', '30-Dec-2026'], [],
    ['MBL No', 'HBL No', 'Consignee', 'Container No', 'Seal', 'No of Packages', 'Kind of Package', 'Gross Weight', 'Description', 'Cargo Movement'],
    ['MEDUMUN991040', 'LCMUNHAM2600299', 'KUTCH CHEMICAL INDUSTRIES LTD', 'MSCU7710926', 'MSC88192', '80', 'DRUMS', '24500', 'ADHESIVES', 'LC'],
    ['MEDUMUN991040', 'LCMUNHAM2600300', 'TAPI CHEM INDUSTRIES PVT LTD', 'MSCU7712343', 'MSC88193', '1200', 'BAGS', '21,500', 'PVC RESIN', 'XX'],
    ['', '', '', '', '', '', '', '', '', ''],
  ];
  const lines = igmF.igmLinesFromRows(rows);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].line.vesselName, 'MSC JADE');
  assert.equal(lines[0].line.voyageNumber, '439W');
  assert.equal(lines[1].line.grossWeightKg, 21500);
  assert.equal(lines[1].line.packageCount, '1200 BAGS');
  assert.equal(lines[0].extra.cargoMovement, 'LC');
  assert.equal(lines[1].extra.cargoMovement, undefined, 'an unknown code is not stored');
  assert.deepEqual(lines.map(l => l.problems), [[], []]);
  assert.equal(igmF.groupIgmFileLines(lines).length, 1);
  assert.match(read('./igmFile.ts'), /extractIgmDraftFromText\(text\)/, 'same reader as the paste box');
  const page = read('../pages/manifests/ImportManifestPage.tsx');
  assert.match(page, /<FileUploadField[\s\S]*module="igm"/);
  assert.match(page, /data-igm-csv/);
  assert.match(page, /allocateSeriesNumber|igmNumber/);
  // Fix 11 B6: the IGM number comes from the server series
  assert.match(read('../context/AppContext.tsx'), /requestDocNumber\('IGM'/);
});

test('C5: inbound list keeps an ETA-passed vessel with no arrival, labelled; future-only rule stays for the rest', async () => {
  const today = new Date('2026-12-23T00:00:00');
  assert.equal(igmL.igmInboundState('2026-12-30', today, false), 'upcoming');
  assert.equal(igmL.igmInboundState('2026-12-19', today, false), 'eta-passed');
  assert.equal(igmL.igmInboundState('2026-12-19', today, true), 'hidden', 'arrived vessels leave the list');
  assert.equal(igmL.igmInboundState('2027-03-01', today, false), 'hidden', 'beyond 30 days stays out');
  assert.equal(igmL.igmInboundState('', today, false), 'hidden');
  assert.equal(igmL.ETA_PASSED_LABEL, 'ETA passed - arrival not updated');
  assert.match(read('../pages/manifests/ImportManifestPage.tsx'), /data-igm-eta-passed/);
  const { syncProblems } = await import('./syncProof.ts');
  assert.deepEqual(syncProblems({ storageKey: 'maps_igm_records', snapshotKey: 'igmRecords', list: true }), []);
});

// ───────────────────────────── C6 ─────────────────────────────
const sbL = await import('./shippingBill.ts');

test('C6: shippingBillOf picks the CHA record first, then the job, then the B/L', () => {
  const job = { id: 'j1', hblNo: 'MT/HBL/0009', shippingBillNo: '1111111', shippingBillDate: '2026-12-10', leoDate: '' };
  const hbl = { hblNumber: 'MT/HBL/0009', shipmentId: 'j1', shippingBills: [{ sbNo: '2222222', sbDate: '2026-12-09' }] };
  const cha = [{ id: 'c1', direction: 'Export', shipmentId: 'j1', hblNumber: 'MT/HBL/0009', shippingBillNumber: '3333333', shippingBillDate: '2026-12-11', leoDate: '2026-12-12', currentStage: 'LEO' }];
  assert.deepEqual(sbL.shippingBillOf(job, cha, hbl), { sbNo: '3333333', sbDate: '2026-12-11', leoDate: '2026-12-12', hasSb: true, hasLeo: true, source: 'cha' });
  assert.equal(sbL.shippingBillOf(job, [], hbl).sbNo, '1111111');
  assert.equal(sbL.shippingBillOf({ id: 'j1' }, [], hbl).sbNo, '2222222');
  assert.equal(sbL.shippingBillOf({ id: 'j1' }, [{ ...cha[0], direction: 'Import' }], undefined).hasSb, false, 'a Bill of Entry is not a Shipping Bill');
  const vr = read('./voyageReadiness.ts');
  assert.match(vr, /const sb = shippingBillOf\(shipment, chaList, hbl\)/, 'EGM lines and the manifest rows read the same function');
});

test('C6: the Cargo Manifest block for a job with SB + LEO on the CHA record has no "missing: Shipping bill"', async () => {
  const sg = await import('../utils/sailingGenerators.ts');
  const hbl: any = { hblNumber: 'MT/HBL/0010', shipmentId: 'MT-268974', packageCountAndType: '20 PALLETS', grossWeightKg: 18000, cargoDescription: 'CERAMIC TILES', containers: [], shippingBills: [] };
  const cntr: any = { containerNumber: 'TGHU1234567', packageCount: 20, grossWeightKg: 18000 };
  const job: any = { id: 'MT-268974', hsCode: '69072100' };
  const cha = [{ id: 'c9', direction: 'Export', shipmentId: 'MT-268974', hblNumber: 'MT/HBL/0010', shippingBillNumber: '7654321', shippingBillDate: '2026-12-15', leoDate: '2026-12-16', currentStage: 'LEO' }];
  const block = sg.assembleCargoDescriptionBlock(hbl, cntr, undefined, job, cha);
  assert.match(block, /SHIPPING BILL NO : 7654321 DATE : 15-Dec-2026/);
  const st = sg.cargoBlockSectionStatus(hbl, cntr, job, cha);
  assert.ok(!st.missing.includes('Shipping bill'));
  assert.ok(sg.cargoBlockSectionStatus(hbl, cntr, job, []).missing.includes('Shipping bill'));
  const csv = read('../egm-filing/utils/icegateExport.ts');
  assert.match(csv, /'SB_NO',\s*'SB_DATE',\s*'LEO_DATE'/);
  assert.match(read('../utils/sailingGenerators.ts'), /const sbF = shippingBillOf\(/);
});

test('C6: SB date has no default and cannot be in the future; LEO not before SB; 7-digit and duplicate warnings', () => {
  assert.deepEqual(sbL.chaDateProblems('', '', '2026-12-23'), ['Shipping Bill date: pick the date on the Shipping Bill.']);
  assert.deepEqual(sbL.chaDateProblems('2026-12-24', '', '2026-12-23'), ['Shipping Bill date cannot be in the future.']);
  assert.deepEqual(sbL.chaDateProblems('2026-12-20', '2026-12-19', '2026-12-23'), ['LEO date cannot be before the Shipping Bill date.']);
  assert.deepEqual(sbL.chaDateProblems('2026-12-20', '2026-12-25', '2026-12-23'), ['LEO date cannot be in the future.']);
  assert.deepEqual(sbL.chaDateProblems('2026-12-20', '2026-12-21', '2026-12-23'), []);
  assert.equal(sbL.sbNumberWarning('1234567'), '');
  assert.match(sbL.sbNumberWarning('12345'), /7 digits/);
  assert.equal(sbL.duplicateSbOf('1234567', [{ id: 'a', shippingBillNumber: '1234567', shipmentId: 'MT-1' }], 'b')?.shipmentId, 'MT-1');
  const page = read('../pages/customs-cha/ChaTrackerPage.tsx');
  assert.match(page, /useState\(''\);\n  const \[newLeoDate/, 'SB date starts empty');
  assert.doesNotMatch(page, /leoDate: todayIso/, 'LEO is never set to today on a stage change');
  assert.match(page, /type="date"[\s\S]*?data-cha-sb-date/);
  assert.match(page, /data-cha-job-picker/);
  assert.match(page, /data-cha-hbl-picker/);
});

test('C6: details page has documents (Storage), status history from audit rows, related costs, manifest and EGM buttons', () => {
  const hist = sbL.chaStatusHistory([
    { timestamp: '20 Dec 2026 10:00 IST', user: 'Ops', action: 'Updated CHA Job', module: 'Customs / CHA', entityId: '7654321', details: 'x', oldValue: 'SB Filed', newValue: 'LEO' },
    { timestamp: '20 Dec 2026 11:00 IST', user: 'Ops', action: 'Updated HBL', module: 'HBL', entityId: '7654321', details: 'y' },
  ], { id: 'c9', shippingBillNumber: '7654321' });
  assert.equal(hist.length, 1);
  assert.equal(hist[0].to, 'LEO');
  const costs = sbL.chaRelatedCosts([{ shipmentId: 'j1', vendorName: 'Kutch Customs Brokers' }, { shipmentId: 'j1', vendorName: 'Other Transport' }, { shipmentId: 'j2', vendorName: 'Kutch Customs Brokers' }], { shipmentId: 'j1', chaName: 'KUTCH CUSTOMS BROKERS' });
  assert.equal(costs.length, 1);
  const page = read('../pages/customs-cha/ChaTrackerPage.tsx');
  assert.match(page, /<FileUploadField[\s\S]*module="cha"/);
  assert.match(page, /data-cha-open-manifest/);
  assert.match(page, /data-cha-open-egm/);
  assert.match(read('../context/AppContext.tsx'), /addAuditLog\('Created CHA Job'/);
});

// ───────────────────────────── C7 ─────────────────────────────
const dgM = await import('./dgMaster.ts');
const dgdM = await import('./dgdModel.ts');

test('C7: a box with 3 DG lines has every pair checked, with "confirm with a DG specialist" and no hard verdict', () => {
  const lines = [
    { unNumber: 'UN1789', imdgClass: '8', segregationGroup: '1 - Acids' },
    { unNumber: 'UN1824', imdgClass: '8', segregationGroup: '18 - Alkalis' },
    { unNumber: 'UN1263', imdgClass: '3' },
  ];
  const res = dgM.checkContainerSegregation(lines);
  assert.equal(res.length, 3, 'A+B, A+C, B+C');
  assert.deepEqual(res.map(r => `${r.a}+${r.b}`), ['UN1789+UN1824', 'UN1789+UN1263', 'UN1824+UN1263']);
  assert.match(res[0].message, /^Check: class 8 \(UN1789\) and class 8 \(UN1824\) are listed 'separated from' in the segregation table/);
  for (const r of res) {
    assert.match(r.message, /Confirm with a DG specialist\.$/);
    assert.doesNotMatch(r.message, /MUST NOT|INCOMPATIBLE|COMPATIBLE \(/);
  }
  assert.equal(res[1].severity, 'INCOMPATIBLE', 'flammable and acid');
  // a typed segregation group counts for a UN number not in the reference list
  const typed = dgM.compareDgSegregation({ unNumber: 'UN9998', imdgClass: '8', segregationGroup: '18 - Alkalis' }, { unNumber: 'UN1789' });
  assert.equal(typed.severity, 'INCOMPATIBLE');
  const page = read('../pages/transport/DangerousGoodsPage.tsx');
  assert.match(page, /checkContainerSegregation\(lines\)/);
  assert.match(page, /data-dg-reference-note>\{DG_REFERENCE_NOTE\}/);
  assert.equal(dgM.DG_REFERENCE_NOTE, 'Reference list for help only. Check every entry with a DG specialist.');
});

test('C7: reference data — UN1950 has no PG and prints none; UN1263 is PG I/II/III; alkalis are group 18', async () => {
  const demo = await import('../data/v4DemoData.ts');
  const ref = (un: string) => demo.UN_DATABASE_LOOKUP.find((u: any) => u.unNumber === un)!;
  assert.equal(ref('UN1950').packingGroup, '');
  assert.equal(dgM.getDgSubstanceSpec('UN1950')!.packingGroup, '');
  assert.deepEqual(ref('UN1263').packingGroupOptions, ['I', 'II', 'III']);
  assert.equal(dgM.getDgSubstanceSpec('UN1263')!.packingGroup, '', 'the user picks the PG for paint');
  assert.match(ref('UN1824').segregationGroup, /^18 - Alkalis/);
  assert.match(dgM.getDgSubstanceSpec('UN1824')!.segregationGroup, /^18 - Alkalis/);
  assert.equal(dgM.IMDG_SEGREGATION_GROUPS.length, 18);
  const pf = await import('./printFacts.ts');
  const line = pf.dgLine({ commodityClass: 'HAZARDOUS', unNumber: 'UN1950', dgClass: '2.1', properShippingName: 'AEROSOLS' }, (un: string) => demo.UN_DATABASE_LOOKUP.find((u: any) => u.unNumber === 'UN' + un) as any);
  assert.match(line, /CLASS 2.1/);
  assert.doesNotMatch(line, /PG/);
  const m = dgdM.buildDgdPrintModel({ item: { id: 'a1', unNumber: 'UN1950', imdgClass: '2.1', packingGroup: '', properShippingName: 'AEROSOLS, flammable', hblNumber: '' } as any });
  assert.equal(m.pages[0][0].packingGroup, '—');
  assert.doesNotMatch(read('../components/common/PrintModal.tsx'), /PG \{data\.packingGroup \|\| 'II'\}/);
});

test('C7: control / emergency temperature only for 4.1 and 5.2; DGD prints segregation group and temps; lines per box', () => {
  assert.equal(dgM.needsControlTemperature('4.1'), true);
  assert.equal(dgM.needsControlTemperature('5.2'), true);
  assert.equal(dgM.needsControlTemperature('5.1'), false);
  assert.equal(dgM.needsControlTemperature('3'), false);
  const base = { hblNumber: 'H1', containerNumber: 'TGHU1234567', packingGroup: 'II', properShippingName: 'X', netQuantityKg: 10, grossWeightKg: 12, packageType: '1 DRUM' };
  const a = { ...base, id: 'l1', unNumber: 'UN3105', imdgClass: '5.2', segregationGroup: '16 - Peroxides', controlTemperature: '+20', emergencyTemperature: '+25' };
  const b = { ...base, id: 'l2', unNumber: 'UN1263', imdgClass: '3', segregationGroup: 'None' };
  const c = { ...base, id: 'l3', unNumber: 'UN1824', imdgClass: '8', segregationGroup: '18 - Alkalis' };
  const m = dgdM.buildDgdPrintModel({ item: a as any, dgShipments: [a, b, c] });
  assert.equal(m.pages[0].length, 3, 'all three lines of the box on one DGD');
  assert.deepEqual(m.lineDetails, ['UN3105: segregation group 16 - Peroxides · control temp +20 · emergency temp +25', 'UN1824: segregation group 18 - Alkalis']);
  assert.match(read('../components/common/prints/DgdPrint.tsx'), /data-doc="dgd-line-details"/);
  assert.match(read('./dgdPdf.ts'), /lineDetails/);
  const page = read('../pages/transport/DangerousGoodsPage.tsx');
  assert.match(page, /needsControlTemperature\(imdgClass\) && \(/, 'temperature inputs show only for 4.1 / 5.2');
  assert.match(page, /const \[declarantName, setDeclarantName\] = useState\(''\)/, 'declaration names start empty');
  assert.match(page, /data-dg-add-line/);
});

// ───────────────────────────── C8 ─────────────────────────────
const trk = await import('./truckingTrips.ts');
const trip = (over: any = {}) => ({ id: 't1', tripNumber: 'MT/TRIP/26-27/0001', lrNumber: 'MT/LR/26-27/0001', shipmentId: 'J1', containerNumber: 'MSCU7712359', tripType: 'Factory to CFS', origin: 'Morbi', destination: 'Mundra CFS', transporterId: '', transporterName: 'Kutch Roadways', truckNumber: 'GJ12AB1234', driverName: 'P', driverPhone: '', scheduledPickup: '2026-12-22T09:00', status: 'Assigned', agreedRateINR: 0, fuelSurchargeINR: 0, detentionChargeINR: 0, ...over });

test('C8: cards — Active = not completed, En route = En route only, Completed separate; POD claim only with a POD file', () => {
  const trips = [trip({ id: 'a' }), trip({ id: 'b', status: 'En Route' }), trip({ id: 'c', status: 'Gate Out' }), trip({ id: 'd', status: 'Delayed', statusBeforeDelay: 'En Route' }), trip({ id: 'e', status: 'Completed' }), trip({ id: 'f', status: 'Completed', podFile: { storagePath: 'k/trucking/f/1-pod.pdf', fileName: 'pod.pdf' } })] as any[];
  assert.deepEqual(trk.tripCounts(trips), { active: 4, enRoute: 1, completed: 2, delayed: 1, withPod: 1 });
  const page = read('../pages/transport/TruckingJobsPage.tsx');
  assert.doesNotMatch(page, /<span className="text-\[11px\] text-emerald-300\/80 block mt-1">POD &amp; EIR signed off<\/span>/, 'no blanket POD claim');
  assert.match(page, /counts\.withPod > 0 \? `POD & EIR signed off/);
  assert.match(page, /No GPS feed connected/);
});

test('C8: duplicate leg warns; steps record a time each; delayed resumes the step it was on', () => {
  const open = [trip({ id: 'x1' }), trip({ id: 'x2', tripType: 'CFS to Port' }), trip({ id: 'x3', containerNumber: 'MSCU7712343', status: 'Completed' })] as any[];
  assert.equal(trk.duplicateTripOf(open, 'mscu7712359', 'Factory to CFS')?.id, 'x1');
  assert.equal(trk.duplicateTripOf(open, 'MSCU7712359', 'Empty Return'), undefined, 'another leg is fine');
  assert.equal(trk.duplicateTripOf(open, 'MSCU7712343', 'Factory to CFS'), undefined, 'a completed trip does not count');
  assert.deepEqual(trk.TRIP_STEPS.map(s => `${s.status}:${s.timeField}`), ['Assigned:', 'En Route:actualPickup', 'At Terminal/CFS:gateInTime', 'Gate Out:gateOutTime', 'Completed:deliveredTime']);
  assert.equal(trk.nextTripStep(trip())?.status, 'En Route');
  assert.equal(trk.nextTripStep(trip({ status: 'Delayed', statusBeforeDelay: 'At Terminal/CFS' }))?.status, 'Gate Out');
  assert.equal(trk.nextTripStep(trip({ status: 'Completed' })), null);
  const ctx = read('../context/AppContext.tsx');
  const fn = ctx.slice(ctx.indexOf('const advanceTruckingTrip'), ctx.indexOf('const setTripPod'));
  assert.match(fn, /if \(!step\.at\)/, 'a step needs its time');
  assert.match(fn, /\[next\.timeField\]: step\.at/);
  assert.match(fn, /Receiver needed/);
  assert.match(fn, /addAuditLog\(/, 'each step writes an audit row');
  assert.deepEqual(trk.tripFormProblems({ shipmentId: '', containerNumber: '', transporterName: '', truckNumber: '', origin: '', destination: '', scheduledPickup: '' }).length, 7);
});

test('C8: trip and LR numbers from the series; no prefill, no random, no invented transporter or fuel surcharge', () => {
  const page = read('../pages/transport/TruckingJobsPage.tsx');
  const create = page.slice(page.indexOf('const handleCreateTrip'), page.indexOf('const nowLocal'));
  // Fix 11 B6: trip and LR numbers come from the server series when addTruckingTrip saves (not in the form)
  const ctxSrc = read('../context/AppContext.tsx');
  assert.match(ctxSrc, /requestDocNumber\('TRIP'/);
  assert.match(ctxSrc, /requestDocNumber\('LR'/);
  assert.doesNotMatch(create, /allocateSeriesNumber/);
  assert.doesNotMatch(create, /Math\.random|'tr-' \+ Date\.now\(\)|fuelSurchargeINR: 1200|Dispatched for direct port loading/);
  assert.match(create, /shipmentId: tripShipmentId/);
  assert.doesNotMatch(page, /demoSample\(/, 'the trip form starts empty');
  const num = (read('./invoiceNumbering.ts'));
  assert.match(num, /LR: \{/);
});

test('C8: LR print has the trip and job facts, "As agreed" unless Finance chose to print; trips with POD ref sync', async () => {
  const job = { id: 'J1', referenceNo: 'MT-1', jobType: 'Export', shipperName: 'Tapi Chem', consigneeName: 'Gulf Co', cargoDescription: 'ACRYLIC RESIN\nHS 3906', containers: [{ containerNumber: 'MSCU7712359', equipmentType: '40HC', sealNumber: 'SL1', cargoWeight: 21500, packages: 1200, packageType: 'BAGS' }] };
  const m = trk.buildLrPrintModel(trip({ agreedRateINR: 18000, fuelSurchargeINR: 500 }) as any, job);
  assert.equal(m.lrNumber, 'MT/LR/26-27/0001');
  assert.equal(m.lrDate, '22-Dec-2026');
  assert.equal(m.consignor, 'Tapi Chem');
  assert.equal(m.sealNumber, 'SL1');
  assert.equal(m.packages, '1,200 BAGS');
  assert.equal(m.weight, '21,500 KG');
  assert.equal(m.cargo, 'ACRYLIC RESIN');
  assert.equal(m.freight, 'As agreed');
  assert.equal(trk.buildLrPrintModel(trip({ agreedRateINR: 18000, fuelSurchargeINR: 500, printFreightAmount: true }) as any, job).freight, 'Rs 18,500');
  assert.equal(trk.buildLrPrintModel(trip({ scheduledPickup: '' }) as any, undefined).consignor, '—');
  assert.match(read('../components/common/PrintModal.tsx'), /<LrPrint/);
  const page = read('../pages/transport/TruckingJobsPage.tsx');
  assert.match(page, /disabled=\{!canPrintFreight\}/);
  assert.match(page, /title=\{canPrintFreight \? .* : 'Needs Finance or Super Admin'\}/);
  assert.match(page, /<FileUploadField module="trucking"/);
  const { syncProblems } = await import('./syncProof.ts');
  assert.deepEqual(syncProblems({ storageKey: 'maps_trucking_trips', snapshotKey: 'truckingTrips', list: true }), []);
  // the POD ref is a FileRef (Storage path), never a data URL
  assert.doesNotMatch(page, /readAsDataURL/);
});

// ───────────────────────────── C9 ─────────────────────────────
const vault = await import('./vaultDocs.ts');
const vdoc = (over: any = {}) => ({ id: 'd1', title: 'CI', category: 'Commercial Invoice', fileName: 'ci.pdf', fileSize: '10 KB', uploadedAt: '20 Dec 2026 10:00 IST', uploadedBy: 'Ops', status: 'Pending', ...over });

test('C9: upload saves a Storage ref with the job id; nothing as base64; delete needs doc.delete and removes the Storage file', () => {
  const page = read('../pages/documents/DocumentVaultPage.tsx');
  const up = page.slice(page.indexOf('const handleVaultUpload'), page.indexOf('return (\n    <div className="space-y-4 text-xs">'));
  assert.match(up, /shipmentId: uploadJobId/);
  assert.match(up, /file: ref/);
  assert.match(up, /category: uploadCategory/);
  assert.doesNotMatch(page, /readAsDataURL/);
  assert.match(page, /<FileUploadField module="vault"/);
  const job = read('../pages/shipments/ShipmentDetailPage.tsx');
  assert.doesNotMatch(job.slice(job.indexOf('const handleJobFileUploaded'), job.indexOf('const handleJobFileUploaded') + 800), /fileDataUrl:/);
  const ctx = read('../context/AppContext.tsx');
  const rm = ctx.slice(ctx.indexOf('const removeDocument'), ctx.indexOf('const sendMessage'));
  assert.match(rm, /requirePermission\('doc\.delete'/);
  assert.match(rm, /deleteWorkspaceFile\(doc\.file, currentUser\)/);
  assert.match(rm, /addAuditLog\('Removed Document'/);
  assert.match(rm, /deleted: \{ at, by:/, 'the record stays (hidden), nothing is erased');
  assert.match(page, /disabled=\{!canRemove\}/);
});

test('C9: filter by job, type and date; removed documents hidden; old base64 still opens', () => {
  const docs = [
    vdoc({ id: 'a', shipmentId: 'J1' }),
    vdoc({ id: 'b', shipmentId: 'J2', category: 'Packing List', file: { storagePath: 'k/vault/J2/1-pl.pdf', fileName: 'pl.pdf', mimeType: 'application/pdf', sizeBytes: 1, uploadedAt: '2026-12-22T10:00:00.000Z', uploadedBy: 'Ops' } }),
    vdoc({ id: 'c', shipmentId: 'J1', deleted: { at: 'x', by: 'y' } }),
    vdoc({ id: 'e', fileDataUrl: 'data:application/pdf;base64,AAAA', uploadedAt: '10 Dec 2026 09:00 IST' }),
  ] as any[];
  assert.deepEqual(vault.filterVaultDocs(docs, { jobId: 'J1' }).map(d => d.id), ['a']);
  assert.deepEqual(vault.filterVaultDocs(docs, { category: 'packing list' }).map(d => d.id), ['b']);
  assert.deepEqual(vault.filterVaultDocs(docs, { from: '2026-12-15' }).map(d => d.id), ['a', 'b']);
  assert.deepEqual(vault.filterVaultDocs(docs, { to: '2026-12-15' }).map(d => d.id), ['e']);
  assert.equal(vault.vaultFileOf(docs[3])?.dataUrl, 'data:application/pdf;base64,AAAA');
  assert.equal(vault.vaultFileOf(vdoc()), null);
});

test('C9: app documents for a job with an HBL and an invoice; key facts beside the preview', () => {
  const job = { id: 'J1', referenceNo: 'MT-263475', hblNo: 'MT/HBL/0001', mblNo: 'MAEU123', grossWeight: 43000, containers: [{ containerNumber: 'MSCU7712359', sealNumber: 'SL1' }] };
  const list = vault.appDocumentsForJob(job, {
    hbls: [{ id: 'h1', shipmentId: 'J1', hblNumber: 'MT/HBL/0001' }],
    mbls: [{ id: 'm1', mblNumber: 'MAEU123', linkedHbls: ['MT/HBL/0001'] }],
    invoices: [{ id: 'i1', shipmentId: 'J1', invoiceNumber: 'MT/26-27/0005', invoiceType: 'Tax Invoice', status: 'Issued' }, { id: 'i2', shipmentId: 'J1', invoiceNumber: 'MT/26-27/CN/0001', invoiceType: 'Credit Note', status: 'Issued' }, { id: 'i3', shipmentId: 'J9', invoiceNumber: 'X', invoiceType: 'Tax Invoice' }],
    truckingTrips: [{ id: 't1', shipmentId: 'J1', lrNumber: 'MT/LR/26-27/0001' }],
  });
  assert.deepEqual(list.map(a => `${a.kind}:${a.number}`), ['HBL:MT/HBL/0001', 'MBL:MAEU123', 'INVOICE:MT/26-27/0005', 'CREDIT_NOTE:MT/26-27/CN/0001', 'LR:MT/LR/26-27/0001']);
  assert.equal(list[0].print.type, 'HBL');
  assert.equal(list[4].print.data.job.id, 'J1');
  const facts = vault.jobKeyFacts(job, { hbls: [], vgmDeclarations: [{ shipmentId: 'J1', containerNumber: 'MSCU7712359', status: 'Verified', vgmWeight: 23800, totalVgmKg: 23800 }] })!;
  assert.equal(facts.mblNumber, 'MAEU123');
  assert.deepEqual(facts.hblNumbers, ['MT/HBL/0001']);
  assert.equal(facts.containers[0].sealNumber, 'SL1');
  assert.equal(facts.grossWeightKg, 43000);
  assert.equal(vault.jobKeyFacts(undefined, {}), null);
  assert.match(read('../pages/shipments/ShipmentDetailPage.tsx'), /data-job-app-docs/);
});

test('C9: documents sync (maps_docs, drop-guarded list)', async () => {
  const { syncProblems } = await import('./syncProof.ts');
  assert.deepEqual(syncProblems({ storageKey: 'maps_docs', snapshotKey: 'documents', list: true }), []);
});

// ───────────────────────────── C10 ─────────────────────────────
const wa = await import('./waTemplates.ts');

test('C10: placeholders fill from a picked job; a missing value is marked, never invented', () => {
  const job = { id: 'J1', jobNumber: 'MT-263475', referenceNo: 'PO-77', jobType: 'Export', shipperName: 'Tapi Chem Industries Pvt Ltd', containers: [{ containerNumber: 'MSCU7712359' }], vesselName: 'MAERSK KUTCH', voyageNumber: '652W', eta: '' };
  const vals = wa.placeholderValues(job, { invoiceNumber: 'MT/26-27/0005', balanceDue: 25000, dueDate: '2027-01-16' });
  const out = wa.fillTemplate('Dear {party}, {container} on {vessel}. ETA {eta}. Invoice {invoice_no} of {amount} due {due_date}. Track {{firm.tracking_url}}/{job}', vals);
  assert.equal(out.text, 'Dear Tapi Chem Industries Pvt Ltd, MSCU7712359 on MAERSK KUTCH 652W. ETA [missing: eta]. Invoice MT/26-27/0005 of ₹25,000 due 16-Jan-2027. Track {{firm.tracking_url}}/MT-263475');
  assert.deepEqual(out.missing, ['eta']);
  // no job: amount and dates are not made up
  assert.deepEqual(wa.placeholderValues(undefined), {});
  assert.equal(wa.placeholderValues(job).amount, '');
});

test('C10: 20 built-in templates, one real Gujarati (t20); no generic Gujarati one-liner; rule order LEO before gate-in', () => {
  assert.equal(wa.DEFAULT_WA_TEMPLATES.length, 20);
  assert.deepEqual(wa.DEFAULT_WA_TEMPLATES.filter(t => t.language === 'Gujarati').map(t => t.id), ['t20']);
  const page = read('../pages/communication/CommunicationHubPage.tsx');
  assert.doesNotMatch(page, /ની તાજી માહિતી/);
  assert.doesNotMatch(page, /98250 11223/);
  assert.doesNotMatch(page, /activeJob = shipments\[0\]/);
  const ids = wa.WA_RULES.map(r => r.id);
  assert.ok(ids.indexOf('r-leo') < ids.indexOf('r-gatein'));
  assert.doesNotMatch(wa.WA_RULES.map(r => r.rule).join(' '), /Gate-In recorded by MICT EDI THEN dispatch customs LEO/);
  assert.match(page, /Not active until WhatsApp is connected/);
});

test('C10: template edits and reset keep the full list; only templates.edit may change them; sync', async () => {
  const edited = wa.withTemplate([], { ...wa.DEFAULT_WA_TEMPLATES[0], text: 'Hello {party}', language: 'Gujarati' });
  assert.equal(edited.length, 20);
  assert.equal(edited[0].text, 'Hello {party}');
  assert.ok(wa.differsFromDefault(edited[0]));
  const back = wa.resetTemplate(edited, 't1');
  assert.equal(back[0].text, wa.DEFAULT_WA_TEMPLATES[0].text);
  assert.ok(!wa.differsFromDefault(back[0]));
  const { can } = await import('../utils/rbac.ts');
  assert.ok(can({ role: 'operations' } as any, 'templates.edit'));
  assert.ok(!can({ role: 'sales' } as any, 'templates.edit'));
  const ctx = read('../context/AppContext.tsx');
  assert.match(ctx.slice(ctx.indexOf('const saveWaTemplate'), ctx.indexOf('const saveWaTemplate') + 600), /requirePermission\('templates\.edit'/);
  const { syncProblems } = await import('./syncProof.ts');
  assert.deepEqual(syncProblems({ storageKey: 'maps_wa_templates_v1', snapshotKey: 'waTemplates', stateVar: 'waTemplates', list: true }), []);
  assert.deepEqual(syncProblems({ storageKey: 'maps_wa_rules_v1', snapshotKey: 'waRules', stateVar: 'waRules' }), []);
});

test('C10: contacts masked (last 4 digits) for roles other than Super Admin and Operations', () => {
  assert.equal(wa.contactFor('sales', '+91 99099 12345 (Tapi)'), '•••• 2345 (Tapi)');
  assert.equal(wa.contactFor('finance', 'accounts@tapichem.in'), 'a•••@tapichem.in');
  assert.equal(wa.contactFor('operations', '+91 99099 12345'), '+91 99099 12345');
  assert.equal(wa.contactFor('super_admin', 'accounts@tapichem.in'), 'accounts@tapichem.in');
  assert.equal(wa.contactFor('sales', 'Container MSCU7712359 on 652W, HS 39021000, SB 1234567'), 'Container MSCU7712359 on 652W, HS 39021000, SB 1234567', 'container, HS and SB numbers are not phone numbers');
  assert.equal(wa.contactFor('sales', 'Call 9909912345 now'), 'Call •••• 2345 now');
});

// ───────────────────────────── C11 ─────────────────────────────
const pm = await import('./portalMoney.ts');

test('C11: portal list: credit note negative and never PAID; cancelled and drafts hidden; paid only at balance 0', () => {
  const rows = pm.portalInvoiceRows([
    { id: '1', invoiceNumber: 'MT/26-27/0005', invoiceType: 'Tax Invoice', status: 'Issued', grandTotal: 59000, balanceDue: 29000 },
    { id: '2', invoiceNumber: 'MT/26-27/CN/0001', invoiceType: 'Credit Note', status: 'Issued', grandTotal: 30000, balanceDue: 0, creditNoteForInvoiceId: 'MT/26-27/0005' },
    { id: '3', invoiceNumber: 'MT/26-27/0006', invoiceType: 'Tax Invoice', status: 'Cancelled', grandTotal: 1000, balanceDue: 1000 },
    { id: '4', invoiceNumber: 'MT/26-27/0007', invoiceType: 'Tax Invoice', status: 'Paid', grandTotal: 1000, balanceDue: 0 },
    { id: '5', invoiceNumber: 'DRAFT', invoiceType: 'Tax Invoice', status: 'Draft', grandTotal: 1000, balanceDue: 1000 },
  ]);
  assert.deepEqual(rows.map(r => r.inv.invoiceNumber), ['MT/26-27/0005', 'MT/26-27/CN/0001', 'MT/26-27/0007']);
  const cn = rows[1];
  assert.equal(cn.badge, 'Credit Note');
  assert.equal(cn.signedTotal, -30000);
  assert.notEqual(cn.state, 'paid');
  assert.equal(rows[0].state, 'due');
  assert.equal(rows[2].badge, 'PAID');
  assert.equal(rows.reduce((s, r) => s + r.balance, 0), 29000);
});

test('C11: YTD = this financial year (Apr-Mar), by the delivered date', () => {
  const today = new Date(2026, 11, 23);
  const fy = pm.financialYearRange(today);
  assert.equal(fy.label, 'FY 26-27');
  assert.equal(pm.financialYearRange(new Date(2027, 1, 10)).label, 'FY 26-27');
  const v = (date?: string) => ({ milestones: [{ key: 'delivered', date, done: true }] });
  assert.deepEqual(pm.deliveredThisFy([v('10-Dec-2026'), v('20-Mar-2026'), v(''), { milestones: [] }], today), { count: 1, undated: 1 });
});

test('C11: portal upload stores the real file (Storage) with the job id and the portal tag; ops see it in the Vault', () => {
  const page = read('../pages/customer-portal/CustomerPortalPage.tsx');
  const up = page.slice(page.indexOf('const handlePortalDocUpload'), page.indexOf('const handleSubmitSi'));
  assert.match(up, /shipmentId: uploadShipmentId/);
  assert.match(up, /file: uploadFile/);
  assert.match(up, /source: PORTAL_SOURCE/);
  assert.match(page, /<FileUploadField\s+module="portal"/);
  assert.doesNotMatch(page, /type="file"/);
  assert.doesNotMatch(page, /'PAID' : `Due/);
  const vaultPage = read('../pages/documents/DocumentVaultPage.tsx');
  assert.match(vaultPage, /data-vault-portal-tag/);
  assert.equal(vault.PORTAL_TAG, 'From customer portal');
});

test('C11 (fix 11 A8): a Customer login saves its portal upload through the portal function, never the snapshot', async () => {
  const page = read('../pages/customer-portal/CustomerPortalPage.tsx');
  assert.match(page, /submitPortalDocument\(/);
  const rbac = await import('../utils/rbac.ts');
  assert.equal((rbac as any).customerSaveAllowed, undefined);
});

// ───────────────────────────── C13 ─────────────────────────────
const ip = await import('./invoicePayments.ts');
let payN = 0;
const payment = (over: any = {}) => ({ id: `p${++payN}`, receiptNo: 'MT/RCPT/26-27/0001', date: '2026-12-20', amount: 0, tds: 0, mode: 'NEFT', utr: '', recordedBy: 'Fin', recordedAt: '2026-12-20T10:00:00Z', ...over });
const baseInv: Record<string, any> = { id: 'i1', invoiceNumber: 'MT/26-27/0005', invoiceType: 'Tax Invoice', status: 'Issued', grandTotal: 100000, amountPaid: 0, balanceDue: 100000, billToPartyName: 'Tapi Chem' };

test('C13: two payments sum; Paid only when the balance is 0; a reversed payment no longer counts', () => {
  const a = payment({ id: 'a', amount: 40000, tds: 2000, utr: 'UTR111' });
  const b = payment({ id: 'b', receiptNo: 'MT/RCPT/26-27/0002', amount: 58000, utr: 'UTR222' });
  const one = ip.withPayments(baseInv, [a]);
  assert.equal(one.amountPaid, 40000);
  assert.equal(one.tdsDeductedINR, 2000);
  assert.equal(one.balanceDue, 58000);
  assert.equal(one.status, 'Partially Paid');
  const two = ip.withPayments(one, [a, b]);
  assert.equal(two.balanceDue, 0);
  assert.equal(two.status, 'Paid');
  const rev = ip.withPayments(two, [a, { ...b, reversed: { at: '2026-12-22T09:00:00Z', by: 'Fin', reason: 'bounced' } }]);
  assert.equal(rev.amountPaid, 40000);
  assert.equal(rev.balanceDue, 58000);
  assert.equal(rev.status, 'Partially Paid');
  assert.equal(rev.payments.length, 2, 'the reversed receipt stays in the list');
  const allRev = ip.withPayments(two, [{ ...a, reversed: { at: 'x', by: 'y', reason: 'z' } }]);
  assert.equal(allRev.status, 'Issued');
});

test('C13: an old invoice shows its saved receipt as one payment and is copied in on the next payment', () => {
  const old: Record<string, any> = { ...baseInv, amountPaid: 30000, tdsDeductedINR: 1000, balanceDue: 69000, status: 'Partially Paid', receiptDate: '10-Dec-2026', receiptUtr: 'OLDUTR9', receiptMode: 'RTGS / NEFT', receiptBank: 'HDFC' };
  const shown = ip.paymentsOf(old);
  assert.equal(shown.length, 1);
  assert.equal(shown[0].legacy, true);
  assert.equal(shown[0].amount, 30000);
  assert.equal(shown[0].utr, 'OLDUTR9');
  const m = ip.invoiceMoney(old);
  assert.equal(m.balance, 69000, 'old figures shown as saved');
  const next = ip.withPayments(old, ip.paymentsWithNew(old, payment({ amount: 69000 })));
  assert.equal(next.payments.length, 2);
  assert.equal(next.payments[0].legacy, true);
  assert.equal(next.balanceDue, 0);
  assert.equal(next.status, 'Paid');
  assert.deepEqual(ip.paymentsOf({ ...baseInv }), []);
});

test('C13: credit notes count in the balance; duplicate UTR warns; problems listed; ledger one row per receipt; CSV; receipt print', () => {
  const inv = ip.withPayments(baseInv, [payment({ id: 'a', amount: 50000, utr: 'UTR123456', bankLabel: 'HDFC Bank ••1234' })]);
  const cn = { id: 'cn1', invoiceNumber: 'MT/26-27/CN/0001', invoiceType: 'Credit Note', status: 'Issued', grandTotal: 20000, creditNoteForInvoiceId: 'MT/26-27/0005' };
  assert.equal(ip.invoiceMoney(inv, [inv, cn]).balance, 30000);
  const other = ip.withPayments({ ...baseInv, id: 'i2', invoiceNumber: 'MT/26-27/0006' }, [payment({ id: 'c', amount: 1000, utr: 'UTR777' }), payment({ id: 'd', amount: 500, utr: 'UTR888' })]);
  assert.deepEqual(ip.duplicateUtrOf([inv, other], ' utr123456 '), { invoiceNumber: 'MT/26-27/0005', receiptNo: 'MT/RCPT/26-27/0001' });
  assert.equal(ip.duplicateUtrOf([inv, other], 'UTR999'), null);
  const probs = ip.paymentProblems({ amount: 60000, tds: 0, open: 50000, date: '2027-01-05', mode: 'NEFT', todayIso: '2026-12-23' });
  assert.equal(probs.length, 2);
  assert.match(probs.join(' '), /more than the open balance/);
  assert.match(probs.join(' '), /future/);
  const rows = ip.paymentLedgerRows([inv, other, cn]);
  assert.equal(rows.length, 3);
  assert.equal(ip.paymentLedgerRows([inv, other], { party: 'tapi chem', mode: 'neft', bank: 'HDFC Bank ••1234' }).length, 1);
  const csv = ip.paymentLedgerCsv(rows);
  assert.equal(csv.split('\n').length, 4);
  assert.match(csv.split('\n')[0], /^Receipt No,Date,Invoice,Party/);
  const pm2 = ip.buildReceiptPrintModel(inv, inv.payments[0], [inv]);
  assert.equal(pm2.receiptNo, 'MT/RCPT/26-27/0001');
  assert.equal(pm2.date, '20-Dec-2026');
  assert.equal(pm2.bank, 'HDFC Bank ••1234');
  assert.equal(pm2.balanceAfter, 50000);
});

test('C13: AppContext records through the series and the shared function; reversal needs invoice.reversePayment and a reason', async () => {
  const ctx = read('../context/AppContext.tsx');
  const rec = ctx.slice(ctx.indexOf('const recordPayment = '), ctx.indexOf('const reversePayment = '));
  assert.match(rec, /requirePermission\('invoice\.recordPayment'/);
  assert.match(rec, /requestDocNumber\('RECEIPT'/); // Fix 11 B6: the receipt number from the server series
  assert.match(rec, /withPayments\(/);
  assert.match(rec, /bankAccountId: bankAcc\?\.id/);
  const rev = ctx.slice(ctx.indexOf('const reversePayment = '), ctx.indexOf('const cancelInvoice = '));
  assert.match(rev, /requirePermission\('invoice\.reversePayment'/);
  assert.match(rev, /reason\.trim\(\)/);
  assert.doesNotMatch(rev, /filter\(x => x\.id !== paymentId\)/, 'never deleted');
  const { can } = await import('../utils/rbac.ts');
  assert.ok(can({ role: 'finance' } as any, 'invoice.reversePayment'));
  assert.ok(!can({ role: 'operations' } as any, 'invoice.reversePayment'));
  assert.ok(!can({ role: 'sales' } as any, 'invoice.recordPayment'));
});

// ───────────────────────────── C12 ─────────────────────────────
const cs = await import('./customerStatement.ts');

test('C12: running and closing balance = invoices - credit notes - receipts; opening from before the range; a credit note reduces it', () => {
  const inv1 = ip.withPayments({ id: 's1', invoiceNumber: 'MT/26-27/0005', invoiceType: 'Tax Invoice', status: 'Issued', invoiceDate: '17-Dec-2026', dueDate: '2027-01-16', grandTotal: 59000, billToPartyId: 'P1', billToPartyName: 'Tapi Chem Industries Pvt Ltd' } as any,
    [payment({ id: 'r1', receiptNo: 'MT/RCPT/26-27/0001', date: '2026-12-20', amount: 10000, tds: 1000 })]);
  const inv0 = { id: 's0', invoiceNumber: 'MT/25-26/0099', invoiceType: 'Tax Invoice', status: 'Issued', invoiceDate: '2026-03-10', dueDate: '2026-03-25', grandTotal: 5000, amountPaid: 0, balanceDue: 5000, billToPartyId: 'P1', billToPartyName: 'Tapi Chem Industries Pvt Ltd' };
  const cn = { id: 's2', invoiceNumber: 'MT/26-27/CN/0001', invoiceType: 'Credit Note', status: 'Issued', invoiceDate: '2026-12-21', grandTotal: 8000, creditNoteForInvoiceId: 'MT/26-27/0005', billToPartyId: 'P1', billToPartyName: 'Tapi Chem Industries Pvt Ltd' };
  const inv1b = ip.withPayments(inv1, inv1.payments, [inv1, cn]);
  const other = { id: 's3', invoiceNumber: 'MT/26-27/0007', invoiceType: 'Tax Invoice', status: 'Issued', invoiceDate: '2026-12-01', grandTotal: 999, balanceDue: 999, billToPartyName: 'Tapi Chemicals' };
  const cancelled = { ...other, id: 's4', invoiceNumber: 'X', status: 'Cancelled', billToPartyId: 'P1' };
  const all = [inv0, inv1b, cn, other, cancelled];
  const st = cs.buildStatement(all, { id: 'P1', name: 'Tapi Chem Industries Pvt Ltd' }, { from: '2026-04-01', to: '2027-03-31' }, new Date(2026, 11, 23));
  assert.equal(st.opening, 5000);
  assert.deepEqual(st.rows.map(r => `${r.kind}:${r.debit}/${r.credit}=${r.balance}`), ['Invoice:59000/0=64000', 'Receipt:0/11000=53000', 'Credit Note:0/8000=45000']);
  assert.equal(st.closing, 5000 + 59000 - 8000 - 11000);
  assert.equal(st.totalDebit, 59000);
  assert.equal(st.totalCredit, 19000);
  assert.equal(inv1b.balanceDue, 40000);
  assert.equal(st.ageing.total, 45000, 'what is open today equals the closing balance');
  assert.deepEqual(st.alsoBilledAs, [], '"Tapi Chemicals" is a different name, not a spelling of this party');
  // a credit note reduces the balance
  const noCn = cs.buildStatement([inv0, inv1], { id: 'P1', name: 'x' }, { from: '2026-04-01', to: '2027-03-31' }, new Date(2026, 11, 23));
  assert.equal(noCn.closing - st.closing, 8000);
});

test('C12: ageing buckets by days past due; names grouped by party id else exact name; other spellings listed, not merged', () => {
  const mk = (id: string, due: string, bal: number, extra: any = {}) => ({ id, invoiceNumber: id, invoiceType: 'Tax Invoice', status: 'Issued', invoiceDate: '2026-08-01', dueDate: due, grandTotal: bal, balanceDue: bal, billToPartyName: 'Krishna Ceramics', ...extra });
  const invs = [mk('a', '2026-12-30', 100), mk('b', '2026-12-01', 200), mk('c', '2026-11-01', 300), mk('d', '2026-10-01', 400), mk('e', '2026-08-01', 500), mk('f', '2026-08-01', 50, { billToPartyName: 'KRISHNA  CERAMICS ' }), mk('g', '2026-08-01', 70, { billToPartyName: 'Krishna Ceramics Pvt. Ltd.' })];
  const st = cs.buildStatement(invs, { name: 'Krishna Ceramics' }, { from: '2026-04-01', to: '2027-03-31' }, new Date(2026, 11, 23));
  // Fix 14 S8 added notDue (the part of b0_30 that is not due yet). The four buckets and the total are unchanged,
  // which is what this line proves.
  assert.deepEqual(st.ageing, { b0_30: 300, b31_60: 300, b61_90: 400, b90: 550, total: 1550, notDue: 100 });
  assert.deepEqual(st.alsoBilledAs, ['Krishna Ceramics Pvt. Ltd.']);
  const txt = cs.reminderText(st, { name: 'Local Test', bank: { bankName: 'HDFC', accountNumber: '5020001234', ifsc: 'HDFC0001', upiId: 'lt@hdfc' } }, new Date(2026, 11, 23));
  assert.match(txt, /^Dear Krishna Ceramics,/);
  assert.match(txt, /Total outstanding: ₹1,550/);
  assert.match(txt, /UPI: lt@hdfc/);
  assert.equal(cs.reminderText({ ...st, openInvoices: [] }, { name: 'x' }, new Date()), '');
  assert.deepEqual(cs.fyIsoRange(new Date(2027, 1, 1)), { from: '2026-04-01', to: '2027-03-31' });
});

test('C12: Statement tab in Party Master, Statement button in Outstanding, PDF in the STATEMENT OF ACCOUNT layout with bank / UPI', () => {
  assert.match(read('../pages/parties/PartyMasterPage.tsx'), /\{ id: 'statement', label: 'Statement' \}/);
  assert.match(read('../pages/invoicing/InvoicingPage.tsx'), /data-outstanding-statement/);
  const pm3 = read('../components/common/PrintModal.tsx');
  assert.match(pm3, /data-doc="customer-statement"/);
  assert.match(pm3, /data-statement-bank/);
  // Fix 14 N3: the print is made by one builder, used by the panel and by the reminder
  assert.match(read('../components/common/PartyStatementPanel.tsx'), /customerStatementDoc\(/);
  assert.match(read('../lib/statementDoc.ts'), /kind: 'customer'/);
});

// ───────────────────────────── C14 ─────────────────────────────
const ha = await import('./hblAmend.ts');

test('C14: amend creates revision 2 with the field diff; label and print mark; reason required in AppContext', () => {
  const h: any = { id: 'h1', hblNumber: 'MT/HBL/0001', status: 'Issued', consigneeText: 'TO ORDER', grossWeightKg: 21500, shipperName: 'Tapi Chem' };
  const changes = ha.hblChanges(h, { consigneeText: 'TO ORDER OF HDFC BANK', grossWeightKg: 21500, shipperName: 'Tapi Chem' } as any);
  assert.deepEqual(changes, [{ field: 'Consignee', from: 'TO ORDER', to: 'TO ORDER OF HDFC BANK' }]);
  const r = ha.nextRevision(h, changes, ' consignee as per L/C ', 'Ops', '2026-12-23T06:30:00.000Z');
  assert.equal(r.rev, 2);
  assert.equal(r.reason, 'consignee as per L/C');
  const amended = { ...h, revisions: [r] };
  const fmt = (iso: string) => (iso.startsWith('2026-12-23') ? '23-Dec-2026' : iso);
  assert.equal(ha.revisionLabel(amended, fmt), 'Rev 2, amended 23-Dec-2026');
  assert.equal(ha.amendedPrintMark(amended, fmt), 'AMENDED - Rev 2 · 23-Dec-2026');
  assert.equal(ha.nextRevision(amended, changes, 'again', 'Ops', 'x').rev, 3);
  assert.equal(ha.revisionLabel(h, fmt), '');
  const ctx = read('../context/AppContext.tsx');
  const am = ctx.slice(ctx.indexOf('const amendHBL = '), ctx.indexOf('const cancelHBL = '));
  assert.match(am, /requirePermission\('hbl\.amend'/);
  assert.match(am, /if \(!reason\.trim\(\)\)/);
  assert.match(am, /revisions: \[\.\.\.\(h\.revisions \|\| \[\]\), revision\]/);
  assert.match(read('../components/common/PrintModal.tsx'), /data-hbl-print-amended/);
});

test('C14: amendment blocked after surrender / telex unless Super Admin (who must give a reason); drafts are not amended', () => {
  assert.equal(ha.hblAmendRule({ status: 'Issued' } as any, 'operations').allowed, true);
  assert.equal(ha.hblAmendRule({ status: 'Original Released' } as any, 'operations').allowed, true);
  const telex = ha.hblAmendRule({ status: 'Telex Released' } as any, 'operations');
  assert.equal(telex.allowed, false);
  assert.match(telex.blockReason, /Super Admin/);
  const sa = ha.hblAmendRule({ status: 'Surrendered' } as any, 'super_admin');
  assert.equal(sa.allowed, true);
  assert.equal(sa.needsSuperAdminOverride, true);
  assert.equal(ha.hblAmendRule({ status: 'Draft' } as any, 'super_admin').allowed, false);
  assert.equal(ha.hblAmendRule({ status: 'Cancelled' } as any, 'super_admin').allowed, false);
});

test('C14: cancel blocked by a DO or an issued invoice (named); cancelled HBL not in the EGM picker, MBL picker or reconciliation', async () => {
  const h: any = { id: 'h1', hblNumber: 'MT/HBL/0001', shipmentId: 'J1', status: 'Issued' };
  const withDo = ha.hblCancelBlockers(h, { deliveryOrders: [{ doNumber: 'MT/DO/0003', blNumber: 'mt/hbl/0001', status: 'Issued' }] });
  assert.equal(withDo.length, 1);
  assert.match(withDo[0], /MT\/DO\/0003/);
  assert.deepEqual(ha.hblCancelBlockers(h, { deliveryOrders: [{ doNumber: 'X', blNumber: 'MT/HBL/0001', status: 'Cancelled' }] }), []);
  const withInv = ha.hblCancelBlockers(h, { invoices: [{ invoiceNumber: 'MT/26-27/0005', shipmentId: 'J1', status: 'Issued', invoiceType: 'Tax Invoice' }, { invoiceNumber: 'D', shipmentId: 'J1', status: 'Draft' }] });
  assert.equal(withInv.length, 1);
  assert.match(withInv[0], /MT\/26-27\/0005/);
  const { listVoyageCandidates } = await import('../egm-filing/utils/egmLines.ts');
  const hbls: any[] = [
    { hblNumber: 'A1', shipmentId: 'J1', status: 'Issued', oceanVessel: 'MAERSK KUTCH', voyageNo: '652W', containers: [] },
    { hblNumber: 'A2', shipmentId: 'J2', status: 'Cancelled', oceanVessel: 'MAERSK KUTCH', voyageNo: '652W', containers: [] },
  ];
  const cands = listVoyageCandidates('MAERSK KUTCH', '652W', { hbls, shipments: [] as any[] });
  assert.deepEqual(cands.map(c => c.hblNumber), ['A1']);
  const { mblHblCandidates } = await import('./mblActions.ts');
  assert.equal(mblHblCandidates(hbls as any, [], { vesselVoyage: 'MAERSK KUTCH / 652W', pol: '', pod: '' }).find(c => c.hbl.hblNumber === 'A2')!.fits, false);
  assert.match(read('../pages/mbl/MblPage.tsx'), /reconcileMblRecord\(item, hbls\.filter\(h => h\.status !== 'Cancelled'\), mbls\)/);
  const ctx = read('../context/AppContext.tsx');
  const cc = ctx.slice(ctx.indexOf('const cancelHBL = '), ctx.indexOf('const addMBL = '));
  assert.match(cc, /requirePermission\('hbl\.cancel'/);
  assert.match(cc, /hblCancelBlockers\(existing, \{ deliveryOrders, invoices \}\)/);
  const { can } = await import('../utils/rbac.ts');
  assert.ok(!can({ role: 'finance' } as any, 'hbl.amend'));
  assert.ok(can({ role: 'operations' } as any, 'hbl.cancel'));
});

// ───────────────────────────── C15 ─────────────────────────────
const ddi = await import('./ddInvoice.ts');
const ddJob: any = { id: 'J-DD1', jobType: 'Export', status: 'booked', polCode: 'INMUN', podCode: 'AEJEA', carrierScac: 'MAEU', shipperId: 'P-SHIP', shipperName: 'Tapi Chem', consigneeName: 'Gulf Buyer LLC',
  emptyPickupDate: '2026-12-03', containers: [{ containerNumber: 'MSCU1234567', equipmentType: "40'HC" }] };
const ddRow: any = { id: 'r1', shipmentId: 'J-DD1', containerNumber: 'MSCU1234567', direction: 'Export', carrierScac: 'MAEU', stageHistory: [], equipmentType: "40'HC" };
const ddTariff: any[] = [{ id: 't1', line: 'MAEU', port: 'INMUN', size: '40', direction: 'Export Detention', freeDays: 10, currency: 'INR', slabs: [{ fromDay: 1, toDay: null, ratePerDay: 2500 }] }];
const ddToday = new Date(2026, 11, 18);

test('C15: 5 days over free time at Rs 2,500 gives one line of 5 x 2,500 (unit day), bill-to shipper on an export', () => {
  const clocks = ddi.ddBillingClocks(ddRow, [ddJob], ddTariff as any, { today: ddToday });
  const b = ddi.ddBoxBilling(ddRow, clocks, []);
  assert.equal(b.lines.length, 1);
  const l = b.lines[0];
  assert.equal(l.days, 5);
  assert.equal(l.rate, 2500);
  assert.equal(l.amount, 12500);
  // Fix 11 E6: the start day is day 1 and a day is billed once it is over (the last billed day is yesterday)
  assert.equal(l.fromIso, '2026-12-13');
  assert.equal(l.toIso, '2026-12-17');
  assert.equal(l.description, 'Export detention MSCU1234567: 13-Dec to 17-Dec-2026, 5 days x ₹2,500.00');
  assert.equal(b.toBill, 12500);
  assert.equal(ddi.ddBillingText(b), 'To bill: ₹12,500.00');
  const draft = ddi.ddInvoiceDraft(ddRow, ddJob, b, [{ name: 'Detention Charges', code: 'DET', sacCode: '996713', gstRate: 18 }])!;
  assert.equal(draft.billToPartyId, 'P-SHIP');
  assert.equal(draft.lines[0].quantity, 5);
  assert.equal(draft.lines[0].rate, 2500);
  assert.equal(draft.lines[0].unit, 'day');
  assert.equal(draft.lines[0].hsnSacCode, '996713');
  assert.equal(draft.sacMissing, false);
  const noSac = ddi.ddInvoiceDraft(ddRow, ddJob, b, [])!;
  assert.equal(noSac.lines[0].hsnSacCode, '');
  assert.equal(noSac.sacMissing, true);
  assert.match(noSac.lines[0].subDescription, /SAC missing/);
});

test('C15: a second D&D invoice starts after the billed date; cancelling frees the days; slabs split into lines', () => {
  const clocks = ddi.ddBillingClocks(ddRow, [ddJob], ddTariff as any, { today: ddToday });
  // Fix 11 E6: the chargeable days are 13-Dec to 17-Dec (start day = day 1)
  const first: any = { id: 'INV1', invoiceNumber: 'MT/26-27/0009', status: 'Issued', ddContainerNumber: 'MSCU 1234567', ddFrom: '2026-12-13', ddTo: '2026-12-15' };
  const b2 = ddi.ddBoxBilling(ddRow, clocks, [first]);
  assert.equal(b2.billedUpTo, '2026-12-15');
  assert.equal(b2.lines[0].fromIso, '2026-12-16');
  assert.equal(b2.lines[0].days, 2);
  assert.equal(b2.toBill, 5000);
  const all: any = { ...first, ddTo: '2026-12-17' };
  const b3 = ddi.ddBoxBilling(ddRow, clocks, [all]);
  assert.equal(b3.toBill, 0);
  assert.equal(ddi.ddBillingText(b3), 'Billed');
  assert.equal(ddi.ddInvoiceDraft(ddRow, ddJob, b3, []), null);
  const cancelled = ddi.ddBoxBilling(ddRow, clocks, [{ ...all, status: 'Cancelled' }]);
  assert.equal(cancelled.billedUpTo, '');
  assert.equal(cancelled.toBill, 12500);
  // two bands: days 1-3 at 2,500, 4+ at 4,000
  const tiered: any[] = [{ ...ddTariff[0], slabs: [{ fromDay: 1, toDay: 3, ratePerDay: 2500 }, { fromDay: 4, toDay: null, ratePerDay: 4000 }] }];
  const bt = ddi.ddBoxBilling(ddRow, ddi.ddBillingClocks(ddRow, [ddJob], tiered as any, { today: ddToday }), []);
  assert.deepEqual(bt.lines.map(l => [l.days, l.rate]), [[3, 2500], [2, 4000]]);
  assert.equal(bt.toBill, 3 * 2500 + 2 * 4000);
  assert.equal(ddi.ddBoxBilling(ddRow, ddi.ddBillingClocks(ddRow, [ddJob], tiered as any, { today: ddToday }), [{ ...first }]).lines.map(l => `${l.fromIso}x${l.days}@${l.rate}`).join(','), '2026-12-16x2@4000');
});

test('C15: can() lets Finance create a D&D invoice and blocks Sales; AppContext refuses billed days; demo seed is demo-only', async () => {
  const { can } = await import('../utils/rbac.ts');
  assert.ok(can({ role: 'finance' } as any, 'dd.createInvoice'));
  assert.ok(!can({ role: 'sales' } as any, 'dd.createInvoice'));
  assert.ok(!can({ role: 'operations' } as any, 'dd.createInvoice'));
  const ctx = read('../context/AppContext.tsx');
  const ai = ctx.slice(ctx.indexOf('const addInvoice = '), ctx.indexOf('const recordPayment = '));
  assert.match(ai, /requirePermission\('dd\.createInvoice'/);
  assert.match(ai, /D&D days already billed/);
  assert.match(ctx, /if \(target\.ddContainerNumber\) syncDdBilling\(afterCancel/);
  const cc = read('../pages/container-control/ContainerControlPage.tsx');
  assert.doesNotMatch(cc, /Run 1st-of-Month Auto-Billing/);
  assert.match(cc, /\{!isNewTenantWorkspace\(\) && \(\s*<div className="bg-\[#0F1D33\] border border-\[#26395A\] rounded-xl overflow-hidden shadow-sm">/);
  assert.match(cc, /<DdBoxesToBill \/>/);
  // the line amount equals days x rate and the draft's period covers the lines
  const clocks = ddi.ddBillingClocks(ddRow, [ddJob], ddTariff as any, { today: ddToday });
  const d = ddi.ddInvoiceDraft(ddRow, ddJob, ddi.ddBoxBilling(ddRow, clocks, []), [])!;
  assert.equal(d.fromIso, '2026-12-13'); // Fix 11 E6
  assert.equal(d.toIso, '2026-12-17');
});

// ───────────────────────────── C16 ─────────────────────────────
const es = await import('./emptyStock.ts');
const esToday = new Date(2026, 11, 21);

test('C16: a returned import box appears with days idle, depot and ownership; a box on a live leg does not; totals by size', () => {
  const rows: any[] = [
    { id: 'a', containerNumber: 'TGHU1234567', direction: 'Import', currentStage: 'EMPTY RETURNED', equipmentType: "40'HC", shipmentId: 'J1', ownership: 'COC', depotName: 'Allcargo Depot Mundra', stageHistory: [{ stage: 'GATED OUT', timestamp: '2026-12-05 10:00' }, { stage: 'EMPTY RETURNED', timestamp: '2026-12-10 09:00' }] },
    { id: 'b', containerNumber: 'MSCU7712359', direction: 'Export', currentStage: 'EMPTY PICKED UP', equipmentType: "20'GP", shipmentId: 'J2', stageHistory: [], eirLog: [{ direction: 'OUT', date: '2026-12-18', eirNumber: 'E1' }] },
    { id: 'c', containerNumber: 'MSKU1111111', direction: 'Import', currentStage: 'GATED OUT', equipmentType: "40'HC", shipmentId: 'J3', stageHistory: [{ stage: 'GATED OUT', timestamp: '2026-12-19' }] },
    { id: 'd', containerNumber: 'MSKU2222222', direction: 'Export', currentStage: 'IN TRANSIT', equipmentType: "40'HC", shipmentId: 'J4', stageHistory: [] },
    { id: 'e', containerNumber: 'TCLU3333333', direction: 'Import', currentStage: 'EMPTY RETURNED', equipmentType: "20'GP", shipmentId: 'J5', stageHistory: [] },
  ];
  const stock = es.buildEmptyStock(rows, esToday);
  assert.deepEqual(stock.map(r => r.containerNumber).sort(), ['MSCU7712359', 'TCLU3333333', 'TGHU1234567']);
  const a = stock.find(r => r.containerNumber === 'TGHU1234567')!;
  assert.equal(a.daysIdle, 11);
  assert.equal(a.sinceIso, '2026-12-10');
  assert.equal(a.depot, 'Allcargo Depot Mundra');
  assert.equal(a.ownership, 'COC');
  assert.equal(a.side, 'Import return');
  const b = stock.find(r => r.containerNumber === 'MSCU7712359')!;
  assert.equal(b.side, 'Export pick-up');
  assert.equal(b.daysIdle, 3);
  assert.equal(b.depot, 'Depot not set');
  assert.equal(b.ownership, '—');
  const e = stock.find(r => r.containerNumber === 'TCLU3333333')!;
  assert.equal(e.daysIdle, null);
  assert.equal(e.sinceIso, '');
  const t = es.emptyStockTotals(stock);
  assert.deepEqual(t.bySize, [{ key: "20'GP", count: 2 }, { key: "40'HC", count: 1 }]);
  assert.deepEqual(t.byDepot, [{ key: 'Depot not set', count: 2 }, { key: 'Allcargo Depot Mundra', count: 1 }]);
  assert.equal(es.filterEmptyStock(stock, { depot: 'Depot not set' }).length, 2);
  assert.match(es.emptyStockCsv(stock, iso => iso), /^Container,Size \/ type,Side,Ownership,Depot,Since,Days idle,Condition,Last job\n/);
});

test('C16: the same box returned on an import and later picked up for a live export shows only its latest state', () => {
  const rows: any[] = [
    { id: 'old', containerNumber: 'TGHU1234567', direction: 'Import', currentStage: 'EMPTY RETURNED', shipmentId: 'J1', stageHistory: [{ stage: 'EMPTY RETURNED', timestamp: '2026-12-10' }] },
    { id: 'new', containerNumber: 'TGHU 1234567', direction: 'Export', currentStage: 'STUFFING', shipmentId: 'J9', stageHistory: [{ stage: 'STUFFING', timestamp: '2026-12-15' }] },
  ];
  assert.equal(es.buildEmptyStock(rows, esToday).length, 0);
});

test('C16: empty stock reads the fleet function (buildActiveFleetContainers) over every job; container records sync with new fields', async () => {
  const { buildActiveFleetContainers } = await import('./containerFleet.ts');
  const job: any = { id: 'J-ES1', jobType: 'Import', status: 'delivered', polCode: 'CNSHA', podCode: 'INMUN', containers: [{ containerNumber: 'TGHU1234567', equipmentType: "20'GP" }] };
  const rec: any = { id: 'm1', containerNumber: 'TGHU1234567', shipmentId: 'J-ES1', direction: 'Import', currentStage: 'EMPTY RETURNED', equipmentType: "20'GP", depotName: 'Kandla Empty Yard', stageHistory: [{ stage: 'EMPTY RETURNED', timestamp: '2026-12-12 10:00', location: '', updatedBy: 'x' }], alertsSent: [], cfsName: '', cfsLocation: '' };
  const fleet = buildActiveFleetContainers([job], [rec], [], [], [], [], { today: esToday });
  const stock = es.buildEmptyStock(fleet as any[], esToday);
  assert.equal(stock.length, 1);
  assert.equal(stock[0].daysIdle, 9);
  assert.equal(stock[0].depot, 'Kandla Empty Yard');
  const panel = read('../components/container-control/EmptyStockPanel.tsx');
  assert.match(panel, /buildActiveFleetContainers\(jobs as any, managedContainers/);
  const { syncProblems } = await import('./syncProof.ts');
  assert.deepEqual(syncProblems({ storageKey: 'maps_managed_containers_v2', snapshotKey: 'managedContainers', list: true }), []);
  const ctx = read('../context/AppContext.tsx');
  const fn = ctx.slice(ctx.indexOf('const updateContainerDetails = '), ctx.indexOf('const updateContainerStage = ('));
  assert.match(fn, /addAuditLog\('Updated Container Details'/);
  assert.match(fn, /isCustomerLogin\(currentUser/); // Fix 11 G2: no role-name check
});

// ───────────────────────────── C17 ─────────────────────────────
const cb = await import('./chargeBasis.ts');

test("C17: 3 x 40' at USD 1,200 = USD 3,600 and goes to the invoice line as quantity 3, rate 1,200", () => {
  const facts = cb.jobChargeFacts({ containers: [{ equipmentType: "40'HC" }, { equipmentType: "40'GP" }, { equipmentType: "40'HC" }, { equipmentType: "20'GP" }], volumeCbm: 58.5, grossWeight: 61200, hblNo: 'H1' });
  assert.equal(cb.quantityForBasis("Per container 40'", facts), 3);
  assert.equal(cb.quantityForBasis("Per container 20'", facts), 1);
  assert.equal(cb.quantityForBasis('Per container (any)', facts), 4);
  assert.equal(cb.quantityForBasis('Per B/L', facts), 1);
  assert.equal(cb.quantityForBasis('Per CBM', facts), 58.5);
  assert.equal(cb.quantityForBasis('Per tonne', facts), 61.2);
  assert.equal(cb.quantityForBasis('Per KG', facts), 61200);
  assert.equal(cb.quantityForBasis('Per shipment', facts), 1);
  assert.equal(cb.lineAmount(3, 1200), 3600);
  const charge: any = { chargeName: 'Ocean Freight', currency: 'USD', basis: "Per container 40'", quantity: 3, unitRate: 1200, amount: 3600 };
  assert.deepEqual(cb.invoiceLineFromCharge(charge, 4), { quantity: 3, unit: "CNTR 40'", rate: 1200 });
  assert.equal(cb.basisText("Per container 40'", 2, 'USD', 1200), "2 x 40' @ USD 1,200");
  assert.equal(cb.basisText('Per Container', 2, 'USD', 1200), '2 x container @ USD 1,200');
  const modal = read('../pages/invoicing/CreateInvoiceModal.tsx');
  assert.match(modal, /invoiceLineFromCharge\(ch, found\.containerCount/);
});

test('C17: an old line (no basis) reads "Per shipment, qty 1" and keeps its saved amount and today\'s invoice rule', () => {
  const old: any = { chargeName: 'Origin THC', currency: 'INR', amount: 15500, unit: 'CNTR' };
  assert.deepEqual(cb.lineBasisOf(old), { basis: 'Per shipment', quantity: 1, unitRate: 15500, amount: 15500, legacy: true });
  assert.deepEqual(cb.invoiceLineFromCharge(old, 2), { quantity: 2, unit: 'CNTR', rate: 7750 });
  assert.deepEqual(cb.invoiceLineFromCharge({ amount: 4500 }, 3), { quantity: 1, unit: 'Job', rate: 4500 });
  assert.equal(cb.normalizeBasis('Per BL'), 'Per B/L');
  assert.equal(cb.normalizeBasis('Per Lot'), 'Per shipment');
  assert.equal(cb.quantityForBasis("Per container 40'", cb.quoteChargeFacts({ equipmentRows: [{ containerType: "40'HC", qty: 2 }, { containerType: "20'GP", qty: 1 }] })), 2);
});

test('C17: job P&L equals the sum of line amounts; the wizard saves basis, quantity and rate; Charge Master syncs with its default basis', async () => {
  const { computeJobPnl } = await import('./jobPnl.ts');
  const job: any = { id: 'J-C17', jobType: 'Export', status: 'booked', containers: [], roe: 84, charges: [
    { id: 'a', chargeCode: 'THC', chargeName: 'THC', category: 'THC', currency: 'INR', basis: "Per container 40'", quantity: 2, unitRate: 15000, amount: 30000, amountInINR: 30000, rate: 1, billedTo: 'shipper', paymentTerm: 'Prepaid', status: 'pending' },
    { id: 'b', chargeCode: 'DOC', chargeName: 'Documentation', category: 'Documentation', currency: 'INR', amount: 4500, amountInINR: 4500, rate: 1, billedTo: 'shipper', paymentTerm: 'Prepaid', status: 'pending' },
  ] };
  assert.equal(computeJobPnl(job, [], [], () => 0).plannedRevenueINR, 34500);
  const wiz = read('../pages/shipments/CreateShipmentModal.tsx');
  assert.match(wiz, /basis: line\.basis \|\| 'Per shipment',\s*quantity: line\.quantity \?\? 1,\s*unitRate:/);
  assert.match(wiz, /sellAmount: lineAmount\(q, rate\)/);
  const { syncProblems } = await import('./syncProof.ts');
  assert.deepEqual(syncProblems({ storageKey: 'maps_charge_master_v1', snapshotKey: 'chargeMaster', list: true }), []);
  assert.deepEqual(syncProblems({ storageKey: 'maps_shipments', snapshotKey: 'shipments', list: true }), []);
  assert.match(read('../pages/settings/SettingsPage.tsx'), /data-cm-default-basis/);
  assert.match(read('../components/common/PrintModal.tsx'), /basisText\(line\.basis, line\.qty, line\.currency, line\.rate\)/);
});

// ───────────────────────────── C18 ─────────────────────────────
test("C18: the Shipping Line filter lists the company's carriers (Party Master Carrier + carriers on jobs), no fixed names", async () => {
  const { carrierFilterOptions, matchesCarrier } = await import('./carrierOptions.ts');
  const parties: any[] = [
    { type: 'Carrier', name: 'Mediterranean Shipping Company' },
    { type: 'Carrier', name: 'Old Line', deleted_at: '2026-12-01T00:00:00Z' },
    { type: 'Shipper', name: 'Tapi Chem Industries Pvt Ltd' },
  ];
  const rows: any[] = [{ carrierName: 'Maersk Line' }, { carrierName: 'maersk  line' }, { carrierName: '' }, { carrierName: 'Mediterranean Shipping Company' }];
  // Fix 10 B19: carrier aliases collapse to one canonical name in the filter ("Maersk Line" -> "Maersk", MSC variants -> "MSC").
  assert.deepEqual(carrierFilterOptions(parties, rows), ['Maersk', 'MSC']);
  assert.deepEqual(carrierFilterOptions([], []), []);
  assert.equal(matchesCarrier('Maersk Line', 'MAERSK LINE'), true);
  assert.equal(matchesCarrier('MSC', 'MSC Mediterranean'), true);
  assert.equal(matchesCarrier('ALL', 'anything'), true);
  const page = read('../pages/container-control/ContainerControlPage.tsx');
  assert.doesNotMatch(page, /<option value="Hapag">Hapag-Lloyd<\/option>/);
  assert.match(page, /carrierOptions\.map\(name =>/);
});
