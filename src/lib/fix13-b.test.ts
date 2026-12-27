/**
 * Fix 13 B: Document check. Run: npx tsx src/lib/fix13-b.test.ts
 */
import { buildDocumentMatch, compareHs, documentMatcher, fixFor, hblDifferenceWarnings, hsList, jobsWithDifferencesSailing, lineCorrectionText, sameCargo, type DocMatchState, type DocumentMatch, sameParty } from './docMatch';
import { hblChanges } from './hblAmend';
import { offerAmendment, takeAmendment, withAmendPatch } from './amendHandoff';
import { calculateISO6346CheckDigit } from './iso6346';
import { vgmVariance } from './vgmChecks';
import { hblIssueWarnings } from './hblIssueChecks';

const NOW = new Date('2027-01-20T10:00:00+05:30');
let passed = 0; let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => { if (cond) { passed++; console.log(`ok - ${name}`); } else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); } };
const same = (name: string, a: unknown, b: unknown) => ok(name, JSON.stringify(a) === JSON.stringify(b), { got: a, want: b });
const box = (first10: string) => first10 + calculateISO6346CheckDigit(first10);
const A = box('DEMU100200'); const B = box('DEMU100201');
const wrong = 'DEMU100200' + ((Number(A[10]) + 1) % 10);

type Rec = Record<string, any>;
const base = (): DocMatchState => ({
  shipments: [{
    id: 'J1', jobType: 'Export', direction: 'EXPORT', status: 'booked', bookingNo: 'SMPL1', shipperName: 'DEMO EXPORTS PVT LTD', consigneeName: 'DEMO TRADING LLC', notifyPartyName: 'SAME AS CONSIGNEE',
    polCode: 'INMUN', polName: 'Mundra', podCode: 'AEJEA', podName: 'Jebel Ali', fpodCode: 'AEJEA', fpodName: 'Jebel Ali', vesselName: 'SAMPLE STAR', voyageNumber: '012W', etd: '25-Jan-2027',
    cargoDescription: 'CERAMIC TILES', hsCode: '69072100', packagesCount: 2380, packageType: 'Cartons', grossWeight: 51900, netWeight: 0, volumeCbm: 115,
    containers: [{ containerNumber: A, sealNumber: 'SL1', equipmentType: "40'HC", cargoWeight: 25950 }, { containerNumber: B, sealNumber: 'SL2', equipmentType: "40'HC", cargoWeight: 25950 }],
  }],
  shippingInstructions: [{ id: 'SI1', siNumber: 'SI-1', status: 'Parsed', matchedShipmentId: 'J1', parsedData: {
    shipperName: 'Demo Exports Private Limited', consigneeName: 'DEMO TRADING L.L.C', notifyParty: 'DEMO TRADING LLC', pol: 'Mundra (INMUN)', pod: 'Jebel Ali', placeOfDelivery: 'Jebel Ali', vesselVoyage: 'M.V. SAMPLE STAR / V.012W', cargoDescription: 'Ceramic Tile',
    hsCode: '6907.21.00', packageCount: '2,380 CARTONS', grossWeightKg: 51900, volumeCbm: 115, freightTerms: 'Prepaid',
    containerLines: [{ containerNumber: A, sealNumber: 'SL1', sizeType: '40HC', packages: 1200, packageKind: 'CARTONS', grossKg: 26100, cbm: 58, count: 1 }, { containerNumber: B, sealNumber: 'SL2', sizeType: '40HQ', packages: 1180, packageKind: 'CARTONS', grossKg: 25800, cbm: 57, count: 1 }],
  } }],
  hbls: [{ id: 'H1', hblNumber: 'DEMO-HBL-1', shipmentId: 'J1', mblNumber: 'SMPLMBL1', status: 'Draft', shipperName: 'DEMO EXPORTS PVT LTD', consigneeText: 'DEMO TRADING LLC\n2 Sample Street, Dubai', notifyPartyText: 'SAME AS CONSIGNEE', polCode: 'INMUN', portOfLoading: 'Mundra', podCode: 'AEJEA', portOfDischarge: 'Jebel Ali',
    fpodCode: 'AEJEA', placeOfDelivery: 'Jebel Ali', oceanVessel: 'SAMPLE STAR', voyageNo: '012 W', cargoDescription: 'CERAMIC TILES\nHS CODE 69072100', hsCodes: ['69072100'], packageCountAndType: '2380 Cartons', grossWeightKg: 51900, measurementCbm: 115, freightTerm: 'Prepaid',
    containerAndSeals: `${A} / Seal: SL1\n${B} / Seal: SL2`,
    containers: [{ containerNumber: A, sealNumber: 'SL1', containerType: "40'HC", grossWeightKg: 26100 }, { containerNumber: B, sealNumber: 'SL2', containerType: "40'HC", grossWeightKg: 25800 }] }],
  mbls: [{ id: 'M1', mblNumber: 'SMPLMBL1', carrierName: 'Sample Line', carrierBookingRef: 'SMPL1', shipmentId: 'J1', status: 'Carrier Draft', linkedHbls: ['DEMO-HBL-1'], containerNumbers: [B, A], totalWeightKg: 51900, vesselVoyage: 'SAMPLE STAR / 012W', pol: 'Mundra (INMUN)', pod: 'Jebel Ali (AEJEA)' }],
  vgmDeclarations: [{ id: 'V1', shipmentId: 'J1', containerNumber: A, equipmentType: "40'HC", method: 'METHOD_1', weighbridgeReadingKg: 30000, vgmWeightKg: 30000, cargoWeightKg: 26100, tareWeightKg: 3900, status: 'Acknowledged' }, { id: 'V2', shipmentId: 'J1', containerNumber: B, equipmentType: "40'HC", method: 'METHOD_1', weighbridgeReadingKg: 29700, vgmWeightKg: 29700, cargoWeightKg: 25800, tareWeightKg: 3900, status: 'Acknowledged' }],
  chaJobs: [{ id: 'C1', direction: 'Export', shipmentId: 'J1', hblNumber: 'DEMO-HBL-1', shippingBillNumber: '1234567', shippingBillDate: '18-Jan-2027', leoDate: '19-Jan-2027', currentStage: 'LEO' }],
  managedContainers: [{ id: 'B1', shipmentId: 'J1', containerNumber: A, sealNumber: 'SL1', equipmentType: "40'HC" }, { id: 'B2', shipmentId: 'J1', containerNumber: B, sealNumber: 'SL2', equipmentType: "40'HC" }],
  aiReads: [{ id: 'R1', docKind: 'booking_confirmation', shipmentId: 'J1', by: 'x', at: '2027-01-10T05:00:00Z', acceptedCount: 5, method: 'text', source: 'b.pdf', values: { bookingNo: 'SMPL1', vessel: 'SAMPLE STAR', voyage: '012W', pol: 'Mundra', pod: 'AEJEA', commodity: 'CERAMIC TILES' } } as any],
});
const reds = (m: DocumentMatch) => m.rows.flatMap(r => m.columns.filter(c => r.cells[c.id].status === 'differs').map(c => `${r.key}@${c.kind}`));
const run = (edit?: (st: DocMatchState & Rec) => void) => { const st = base(); edit?.(st as any); return { st, m: buildDocumentMatch('J1', st, NOW)! }; };

{
  const { m } = run();
  same('same values: 0 differences', reds(m), []);
  ok('... and nothing missing', m.missing === 0 && m.firstProblem === '', m.rows.flatMap(r => Object.entries(r.cells).filter(([, c]) => c.status === 'missing').map(([k]) => `${r.key}@${k}`)));
  same('every document of the job is a column', m.columns.map(c => c.kind), ['job', 'booking', 'si', 'hbl', 'mbl', 'vgm', 'sb', 'box']);
}
{
  const { st, m } = run(x => { x.hbls[0].containers[0].sealNumber = 'SL9'; });
  same('one seal different on the HBL: exactly that cell', reds(m), [`seal:${A}@hbl`]);
  const row = m.rows.find(r => r.key === `seal:${A}`)!;
  ok('... it says who says what', /SL1/.test(row.cells['hbl:H1'].note) && /SI/.test(row.cells['hbl:H1'].note) && m.firstProblem.includes(A));
  const fix = fixFor(m, row.key, 'hbl:H1', 'SL1');
  ok('"Use this value" on a draft changes the box and the B/L text together', fix.type === 'update' && fix.record === 'hbl' && fix.patch.containers[0].sealNumber === 'SL1' && fix.patch.containers[1].sealNumber === 'SL2' && fix.patch.containerAndSeals === `${A} / Seal: SL1\n${B} / Seal: SL2`, fix);
  Object.assign(st.hbls[0], (fix as any).patch);
  same('... and the check is green after it', reds(buildDocumentMatch('J1', st, NOW)!), []);
  ok('the issue dialog gets it as a warning', hblDifferenceWarnings(m, 'H1').length === 1 && /seal of/.test(hblDifferenceWarnings(m, 'H1')[0]));
  ok('hblIssueWarnings carries the differences', hblIssueWarnings(st.hbls[0], st.mbls, st.shipments, st.vgmDeclarations, m).some(w => /Document check/.test(w)) && !hblIssueWarnings(st.hbls[0], st.mbls, st.shipments, st.vgmDeclarations).some(w => /Document check/.test(w)));
}
{
  const { m } = run(x => { x.hbls[0].containers[0].sealNumber = 'SL9'; x.hbls[0].status = 'Issued'; });
  const fix = fixFor(m, `seal:${A}`, 'hbl:H1', 'SL1');
  ok('an issued HBL goes to the amendment, never a plain update', fix.type === 'amend' && fix.hblId === 'H1' && fix.values.containerAndSeals.includes('SL1') && !('containers' in fix.values));
}
{
  const { m } = run(x => { x.hbls[0].containers[0].containerNumber = wrong; });
  const cell = m.rows.find(r => r.key === 'containers')!.cells['hbl:H1'];
  ok('a wrong check digit is a difference with the reason', cell.status === 'differs' && /check digit/i.test(cell.note) && cell.note.includes(wrong), cell);
  const fix = fixFor(m, 'containers', 'hbl:H1', [A, B].sort());
  ok('... and one wrong number can be swapped in one click', fix.type === 'update' && fix.patch.containers[0].containerNumber === A, fix);
  const all = run(x => { for (const c of [x.shipments[0].containers[0], x.hbls[0].containers[0], x.shippingInstructions[0].parsedData.containerLines[0], x.managedContainers[0], x.vgmDeclarations[0]]) c.containerNumber = wrong; x.mbls[0].containerNumbers = [B, wrong]; }).m;
  ok('... also when every document has the same wrong number', reds(all).includes('containers@hbl') && reds(all).includes('containers@si'));
}
{
  const { m } = run(x => { x.hbls[0].hsCodes = ['69072200']; });
  const cell = m.rows.find(r => r.field === 'hs')!.cells['hbl:H1'];
  ok('HS: first 6 the same, 8 different -> differs with a note', compareHs(['69072100'], ['69072190']) === 'last-digits' && compareHs(['690721'], ['69072100']) === 'same' && cell.status === 'differs');
  const m2 = run(x => { x.hbls[0].hsCodes = ['69072190']; }).m;
  const c2 = m2.rows.find(r => r.field === 'hs')!.cells['hbl:H1'];
  ok('... the note says the first 6 digits agree', c2.status === 'differs' && /first 6 digits agree/i.test(c2.note), c2);
  same('HS codes are read with or without dots', hsList('6907.21.00, 690722'), ['69072100', '690722']);
}
{
  for (const reading of [30000, 30400, 30501, 34000]) {
    const { m } = run(x => { x.vgmDeclarations[0].weighbridgeReadingKg = reading; });
    const cell = m.rows.find(r => r.key === `vgm:${A}`)!.cells['vgm:J1'];
    const rule = vgmVariance({ method: 'METHOD_1', weighbridgeReadingKg: reading, cargoWeightKg: 26100, tareWeightKg: 3900 });
    ok(`VGM ${reading}: the same answer as the VGM rule`, (cell.status === 'differs') === rule.hasWarning, cell);
  }
  const { m } = run(x => { x.vgmDeclarations = []; });
  ok('no VGM on an export: missing, not a difference', m.rows.find(r => r.key === `vgm:${A}`)!.cells['vgm:J1'].status === 'missing' && m.differs === 0);
}
{
  const { m } = run(x => { x.mbls[0].mblNumber = 'DEMO-HBL-1'; x.hbls[0].mblNumber = 'DEMO-HBL-1'; });
  same('HBL number = MBL number: that row differs', reds(m), ['blNumbers@hbl']);
}
{
  const { m } = run(x => { x.mbls[0].totalWeightKg = 51500; x.mbls[0].vesselVoyage = 'OTHER SHIP / 012W'; });
  same('the line draft: weight and vessel', reds(m).sort(), ['gross@mbl', 'vessel@mbl']);
  const t = lineCorrectionText(m, 'mbl:M1', 'Demo Logistics');
  ok('the correction request names field, draft value and correct value', /Gross weight/.test(t) && /51,500 kg/.test(t) && /51,900 kg/.test(t) && /OTHER SHIP/.test(t) && /SAMPLE STAR/.test(t) && /SMPLMBL1/.test(t) && /booking SMPL1/.test(t));
  ok('a Carrier Draft may be corrected here, an issued MBL not', fixFor(m, 'gross', 'mbl:M1', 51900).type === 'update' && (() => { const i = run(x => { x.mbls[0].totalWeightKg = 51500; x.mbls[0].status = 'Issued'; }).m; return fixFor(i, 'gross', 'mbl:M1', 51900).type === 'blocked'; })());
  ok('a locked SI and a sailed job are not changed', (() => { const i = run(x => { x.shippingInstructions[0].status = 'Converted to HBL Draft'; x.shipments[0].status = 'sailed'; x.hbls[0].grossWeightKg = 1; }).m; return fixFor(i, 'gross', 'si:SI1', 1).type === 'blocked' && fixFor(i, 'gross', 'job:J1', 1).type === 'blocked'; })());
}
{
  ok('the goods read the same with other words around them', sameCargo('CERAMIC TILES', '1200 cartons said to contain: Ceramic Tile, HS 6907') && !sameCargo('CERAMIC TILES', 'GLASS TILES'));
  same('other goods on the HBL differ', reds(run(x => { x.hbls[0].cargoDescription = 'GLASS WARE'; }).m), ['cargo@hbl']);
  same('packages: another count differs, "Packages" fits any kind', [reds(run(x => { x.hbls[0].packageCountAndType = '2380 Packages'; }).m), reds(run(x => { x.hbls[0].packageCountAndType = '2830 Cartons'; }).m)], [[], ['packages@hbl']]);
  same('a to-order consignee is not a difference with the job', reds(run(x => { x.hbls[0].consigneeText = 'TO ORDER OF DEMO BANK'; x.shippingInstructions[0].parsedData.consigneeName = 'TO ORDER OF DEMO BANK'; x.hbls[0].notifyPartyText = 'DEMO TRADING LLC'; }).m), []);
  same('a missing seal is missing, not different', [run(x => { x.hbls[0].containers[0].sealNumber = ''; }).m].map(m => [m.differs, m.missing, m.rows.find(r => r.key === `seal:${A}`)!.cells['hbl:H1'].status]), [[0, 1, 'missing']]);
  ok('one seal on two containers is a difference', reds(run(x => { for (const l of [x.shipments[0].containers, x.hbls[0].containers, x.shippingInstructions[0].parsedData.containerLines, x.managedContainers]) l[1].sealNumber = 'SL1'; }).m).includes(`seal:${B}@hbl`));
  ok('no LEO before sailing is missing', run(x => { x.chaJobs = []; }).m.rows.find(r => r.key === 'sbLeo')!.cells['sb:J1'].status === 'missing');
}
{ // several HBLs, and an MBL that also covers another job
  const st = base() as any;
  const h = st.hbls[0];
  st.hbls = [{ ...h, id: 'H1', containers: [h.containers[0]], grossWeightKg: 26100, packageCountAndType: '1200 Cartons', measurementCbm: 58 }, { ...h, id: 'H2', hblNumber: 'DEMO-HBL-2', shipperName: 'OTHER SHIPPER LTD', containers: [h.containers[1]], grossWeightKg: 25800, packageCountAndType: '1180 Cartons', measurementCbm: 57 },
    { ...h, id: 'H3', hblNumber: 'DEMO-HBL-3', shipmentId: 'J2', containers: [{ containerNumber: box('DEMU100202'), sealNumber: 'SL3' }], grossWeightKg: 1000 }];
  st.shipments.push({ id: 'J2', jobType: 'Export', status: 'booked' });
  st.mbls[0].linkedHbls = ['DEMO-HBL-1', 'DEMO-HBL-2', 'DEMO-HBL-3']; st.mbls[0].containerNumbers = [A, B, box('DEMU100202')]; st.mbls[0].totalWeightKg = 52900;
  const m = buildDocumentMatch('J1', st, NOW)!;
  same('two HBLs of one job are added up; the MBL share of another job is left out', reds(m), []);
}
{ // import: IEC on the CSN
  const st = base() as any;
  Object.assign(st.shipments[0], { jobType: 'Import', direction: 'IMPORT', polCode: 'AEJEA', polName: 'Jebel Ali', originPortCode: 'AEJEA', originPortName: 'Jebel Ali', podCode: 'INMUN', podName: 'Mundra' });
  const m = buildDocumentMatch('J1', st, NOW)!;
  const row = m.rows.find(r => r.field === 'iec')!;
  ok('import: the consignee IEC is asked for on the CSN', row.cells['csn:H1'].status === 'missing' && !m.columns.some(c => c.kind === 'sb'));
  const fix = fixFor({ ...m }, row.key, 'csn:H1', '0000000000');
  ok('... and goes to the CSN fields of the HBL', fix.type === 'update' && fix.record === 'hbl' && fix.patch.csn.consigneeIec === '0000000000');
}
{
  const st = base() as any; st.hbls[0].containers[0].sealNumber = 'SL9';
  const match = documentMatcher(st, NOW);
  same('jobs with differences sailing in 7 days', jobsWithDifferencesSailing(st, match, NOW).map(x => x.jobId), ['J1']);
  same('... not one that sails later', jobsWithDifferencesSailing(st, match, new Date('2027-01-10T10:00:00+05:30')), []);
}
ok('a town after the comma is still the same party, another name is not', sameParty('Demo Imports GmbH, Hamburg', 'DEMO IMPORTS GMBH') && !sameParty('Demo Imports GmbH, Hamburg', 'DEMO EXPORTS GMBH'));
{ // the amendment opened from the check
  const d = { hblId: 'H1', values: { containerAndSeals: 'A / Seal: SL1' }, patch: { containerAndSeals: 'A / Seal: SL1', containers: [{ sealNumber: 'SL1' }] } };
  offerAmendment(d);
  ok('the amendment waits for its own HBL only, and is used once', takeAmendment('H2') === null && takeAmendment('H1') === d && takeAmendment('H1') === null);
  same('the container rows change with the words', withAmendPatch({ containerAndSeals: 'A / Seal: SL1' }, d, { containerAndSeals: 'A / Seal: SL1' }), { containerAndSeals: 'A / Seal: SL1', containers: [{ sealNumber: 'SL1' }] });
  same('... unless the person typed something else', withAmendPatch({ containerAndSeals: 'A / Seal: SL7' }, d, { containerAndSeals: 'A / Seal: SL7' }), { containerAndSeals: 'A / Seal: SL7' });
}
{ // an HS code or a box weight has no box on the form: the amendment still records it
  const h: any = { hsCodes: ['690721'], containers: [{ containerNumber: 'DEMU1002008', sealNumber: 'SL1', grossWeightKg: 100 }] };
  same('an amended HS code and box weight are written in the revision', hblChanges(h, { hsCodes: ['690722'], containers: [{ containerNumber: 'DEMU1002008', sealNumber: 'SL1', grossWeightKg: 200 }] } as any).map(c => `${c.field}: ${c.from} > ${c.to}`), ['Container details: DEMU1002008 seal SL1 100 kg > DEMU1002008 seal SL1 200 kg', 'HS code: 690721 > 690722']);
  same('no change, nothing written', hblChanges(h, { hsCodes: ['690721'] } as any), []);
}
{ // two HBLs on one job, one with a foreign box: only that HBL is red
  const m = run(x => { x.hbls.push({ ...JSON.parse(JSON.stringify(x.hbls[0])), id: 'H9', hblNumber: 'DEMO-HBL-9', containers: [{ containerNumber: 'DEMU1002029', containerType: "40'HC", sealNumber: 'SL9' }], containerAndSeals: 'DEMU1002029 / Seal: SL9' }); }).m;
  const row = m.rows.find(r => r.key === 'containers')!;
  same('only the HBL with the foreign box is red', [row.cells['hbl:H1'].status, row.cells['hbl:H9'].status], ['match', 'differs']);
}
{ // speed: 500 jobs
  const st = base() as any; const big: any = { shipments: [], hbls: [], mbls: [], shippingInstructions: [], vgmDeclarations: [], chaJobs: [], managedContainers: [], aiReads: [] };
  for (let i = 0; i < 500; i++) for (const k of Object.keys(big)) for (const r of st[k]) big[k].push(JSON.parse(JSON.stringify(r).replaceAll('"J1"', `"J${i}"`).replaceAll('DEMO-HBL-1', `DEMO-HBL-${i}`).replaceAll('SMPLMBL1', `SMPLMBL${i}`).replaceAll('"id":"H1"', `"id":"H${i}"`).replaceAll('"id":"M1"', `"id":"M${i}"`)));
  const t = Date.now(); const match = documentMatcher(big, NOW); let d = 0; for (let i = 0; i < 500; i++) d += match(`J${i}`)!.differs;
  const ms = Date.now() - t;
  ok(`500 jobs are checked in under 1.5 s (${ms} ms)`, ms < 1500 && d === 0, { ms, d });
}
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
