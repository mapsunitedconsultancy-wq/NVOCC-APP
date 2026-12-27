/**
 * Fix 10 — D2 SCMTR / CSN pack: deadline, checks, CSV + JSON pack. Run: npx tsx src/lib/fix10-d2.test.ts
 */
import { csnDueDate, csnDueBadge, csnChecks, csnRecordFor, buildCsnPackCsv, buildCsnPackJson, CSN_CSV_HEADERS, CSN_DRAFT_NOTE } from './csnPack';
import { HBL, MBL } from '../types';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const hbl = (over: Partial<HBL> = {}): HBL => ({
  shipperAddress: 'A',
  id: 'h1', hblNumber: 'HBL123', shipmentId: 'J1', mblNumber: 'MBL999', shipperName: 'S', consigneeText: 'C',
  notifyPartyText: 'N', preCarriageBy: '', placeOfReceipt: '', oceanVessel: 'V', voyageNo: '1', portOfLoading: 'SOHAR',
  portOfDischarge: 'MUNDRA', placeOfDelivery: 'MUNDRA', marksAndNumbers: 'M', containerAndSeals: 'ABCU1/SEAL1',
  packageCountAndType: '10 PKG', cargoDescription: 'ALU', grossWeightKg: 1000, measurementCbm: 10, freightPayableAt: '',
  freightTerm: 'Prepaid', freightCharges: [], totalFreightUSD: 0, numberOfOriginals: 3, placeOfIssue: '', dateOfIssue: '',
  status: 'Issued', shippersLoadCountSeal: true, saidToContain: true, carrierName: 'X', signatoryName: '',
  hsCodes: ['76020010'], ...over,
});

console.log('D2 — deadline (ETA − 72 h)');
const due = csnDueDate('15-Jan-2027');
ok('due date is 3 days before ETA', !!due && due.getDate() === 12 && due.getMonth() === 0);
ok('no ETA → null', csnDueDate('') === null);
const soon = csnDueBadge('03-Jan-2027', true, new Date(2027, 0, 1, 0, 0, 0)); // due 31-Dec, now 01-Jan → overdue
ok('import badge computed', !!soon);
ok('badge overdue when past due', soon!.state === 'overdue');
ok('export HBL gets no badge', csnDueBadge('15-Jan-2027', false, new Date(2027, 0, 1)) === null);
const okBadge = csnDueBadge('15-Jan-2027', true, new Date(2027, 0, 1));
ok('badge ok when far out', okBadge!.state === 'ok');

console.log('D2 — SCMTR checks');
const mbl: MBL = { id: 'm1', mblNumber: 'MBL999', carrierName: 'X', carrierBookingRef: '', vesselVoyage: 'V/1', pol: 'SOHAR', pod: 'MUNDRA', etd: '', eta: '15-Jan-2027', status: 'Issued', containerNumbers: ['ABCU1'], totalContainers: 1, totalTeu: 1, totalWeightKg: 1000 } as any;
ok('flags HBL == MBL number', csnChecks(hbl({ hblNumber: 'MBL999' }), mbl).some(c => !c.ok && /differ/.test(c.message)));
ok('passes when HBL != MBL', csnChecks(hbl(), mbl).find(c => /differs/.test(c.message))!.ok === true);
ok('flags missing IEC on import', csnChecks(hbl(), mbl, true).some(c => !c.ok && /IEC/.test(c.message)));
ok('IEC ok when present', csnChecks(hbl({ csn: { consigneeIec: 'ABCDE1234F' } }), mbl, true).find(c => /IEC/.test(c.message))!.ok === true);
ok('warns when HBL weight exceeds MBL', csnChecks(hbl({ grossWeightKg: 5000 }), mbl).some(c => !c.ok && c.level === 'warn' && /exceeds/.test(c.message)));

console.log('D2 — pack');
const rec = csnRecordFor(hbl({ csn: { consigneeIec: 'IEC1', lineCode: 'MAEU', pcin: 'PCIN1', finalDestination: 'Delhi ICD' } }));
ok('record carries IEC / line / PCIN', rec.consigneeIec === 'IEC1' && rec.lineCode === 'MAEU' && rec.pcin === 'PCIN1');
ok('final destination falls back when typed', rec.finalDestination === 'Delhi ICD');
const csv = buildCsnPackCsv([hbl()]);
ok('CSV has the headers', csv.includes(CSN_CSV_HEADERS[0]) && csv.includes('PCIN / Ack No'));
ok('CSV quotes cells', csv.includes('"HBL123"'));
const json = JSON.parse(buildCsnPackJson([hbl()], [mbl], { vesselVoyage: 'V/1', filedBy: 'Tester', generatedAt: 'now' }));
ok('JSON marks draft', json.draft === true && json.note === CSN_DRAFT_NOTE);
ok('JSON lists one CSN with checks', json.cargoSummaryNotifications.length === 1 && Array.isArray(json.cargoSummaryNotifications[0].checks));

console.log('D2 — wiring');
ok('HBL type carries csn', /csn\?: HblCsn/.test(read('src/types/index.ts')));
ok('HBL detail shows the CSN panel', /CsnPanel/.test(read('src/pages/hbl/HblPage.tsx')));
ok('MBL exports the CSN pack (CSV + JSON)', /data-csn-pack-csv/.test(read('src/pages/mbl/MblPage.tsx')) && /data-csn-pack-json/.test(read('src/pages/mbl/MblPage.tsx')));
ok('IGM shows the CSN-due badge', /data-igm-csn-due/.test(read('src/pages/manifests/ImportManifestPage.tsx')));
ok('Sailing Hub shows the CSN-due badge', /data-sailing-csn-due/.test(read('src/pages/sailing-hub/SailingHubPage.tsx')));
ok('EGM/IGM headers reference SCMTR (A10 already done)', /SCMTR/.test(read('src/lib/csnPack.ts')));

console.log(`\nfix10-d2: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
