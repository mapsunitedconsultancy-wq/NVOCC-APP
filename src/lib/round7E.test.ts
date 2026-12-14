import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCargoManifestRows } from '../utils/sailingGenerators.ts';
import { evaluateIgmConsignmentMatch } from './siExtractor.ts';
import { findIgmForNotice, isImportJobForNotice } from './arrivalNoticeRules.ts';

const sailing: any = { id: 's1', vesselName: 'MSC JADE', voyageNo: '437W', polCode: 'INMUN', podName: 'JEBEL ALI', hblIds: [] };
const hbl = (n: string, shipmentId: string, cn: string): any => ({
  hblNumber: n, shipmentId, portOfDischarge: 'JEBEL ALI', packageCountAndType: '10 PKGS', grossWeightKg: 1000,
  notifyPartyText: '', cargoDescription: 'GOODS', shipperName: 'S', shipperAddress: '', containers: [{ containerNumber: cn, sealNumber: 'X1', containerType: "20'GP" }],
});

test('DG3: every DG booking shows UN number, class and packing group', () => {
  const dg: any[] = [
    { hblNumber: 'H1', unNumber: 'UN1263', imdgClass: '3', packingGroup: 'III' },
    { hblNumber: 'H1', unNumber: 'UN1230', imdgClass: '3', packingGroup: 'II' },
    { shipmentId: 'bk-9', unNumber: 'UN3077', imdgClass: '9', packingGroup: 'III', vesselName: 'MSC JADE', voyageNo: '437W', containerNumber: 'MSKU0000001', properShippingName: 'X' },
  ];
  const rows = buildCargoManifestRows(sailing, [hbl('H1', 'a', 'MSKU2345619')], {}, dg as any, []);
  const h1 = rows.find(r => r.blNumber === 'H1')!;
  assert.equal(h1.unNumber, 'UN1263, UN1230');
  assert.equal(h1.packingGroup, 'III, II');
  const standalone = rows.find(r => r.unNumber === 'UN3077');
  assert.ok(standalone, 'DG booking with no HBL still listed');
  assert.equal(standalone!.imdgClass, '9');
});

test('DG3: containers only on the MBL are listed too', () => {
  const mbls: any[] = [{ mblNumber: 'M1', vesselVoyage: 'MSC JADE / 437W', containerNumbers: ['MSKU2345619', 'TEMU6000003'], pod: 'JEBEL ALI' }];
  const rows = buildCargoManifestRows(sailing, [hbl('H1', 'a', 'MSKU2345619')], {}, [], [], { mbls });
  assert.ok(rows.some(r => r.containerNo === 'TEMU6000003' && r.blNumber === 'M1'));
  assert.equal(rows.filter(r => r.containerNo === 'MSKU2345619').length, 1);
});

test('IGM1: line match needs MBL, HBL and container to agree, with a reason', () => {
  const mbls: any[] = [{ mblNumber: 'M1', containerNumbers: ['MSKU2345619'] }];
  const hbls: any[] = [{ hblNumber: 'H1', containers: [{ containerNumber: 'MSKU2345619' }] }];
  assert.equal(evaluateIgmConsignmentMatch({ mblNumber: 'M1', hblNumber: 'H1', containerNumber: 'MSKU2345619' }, mbls, hbls).matched, true);
  const bad = evaluateIgmConsignmentMatch({ mblNumber: 'M1', hblNumber: 'H1', containerNumber: 'TEMU6000003' }, mbls, hbls);
  assert.equal(bad.matched, false);
  assert.match(bad.reason, /TEMU6000003/);
});

test('Arrival notice: import jobs only, IGM read from record holding the HBL', () => {
  const hbls: any[] = [{ hblNumber: 'H1', shipmentId: 'j1' }, { hblNumber: 'H2', shipmentId: 'j2' }];
  const ships: any[] = [{ id: 'j1', jobType: 'Export', direction: 'EXPORT' }, { id: 'j2', jobType: 'Import', direction: 'IMPORT' }];
  assert.equal(isImportJobForNotice('H1', hbls, ships), false);
  assert.equal(isImportJobForNotice('H2', hbls, ships), true);
  assert.equal(isImportJobForNotice('NOPE', hbls, ships), true);
  const igms: any[] = [
    { id: 'a', vesselName: 'V', voyageNumber: '1', lineIgmNumber: '111', lineIgmDate: '01-01-2026', consignments: [{ hblNumber: 'X' }] },
    { id: 'b', vesselName: 'V', voyageNumber: '1', lineIgmNumber: '222', lineIgmDate: '02-01-2026', consignments: [{ hblNumber: 'H2' }] },
  ];
  assert.equal(findIgmForNotice(igms, { hblNumber: 'H2', vesselName: 'V', voyageNo: '1' })!.lineIgmNumber, '222');
});
