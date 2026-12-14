import test from 'node:test';
import assert from 'node:assert/strict';

import { findSealConflicts, findDuplicateOpenHbl, firstInvalidContainerMessage } from './iso6346.ts';
import { applyHblParent, applyMblChildren } from './mblHblLinks.ts';
import { formatCarrierLabel } from './carrierLabel.ts';

test('B: wrong check digit is found anywhere inside a record', () => {
  assert.equal(firstInvalidContainerMessage({ containers: [{ containerNumber: 'MSKU2345619' }] }), null);
  assert.match(firstInvalidContainerMessage({ containers: [{ containerNumber: 'MSKU2345670' }] }) || '', /MSKU2345670/);
  assert.match(firstInvalidContainerMessage({ containerNumbers: ['CSQU3054383', 'MSKU2345670'] }) || '', /MSKU2345670/);
  assert.equal(firstInvalidContainerMessage({ containers: [{ containerNumber: '' }] }), null);
});

test('B: one seal per container', () => {
  const same = [{ containerNumber: 'MSKU2345619', sealNumber: 'KL789412' }, { containerNumber: 'CSQU3054383', sealNumber: 'kl789412' }];
  assert.equal(findSealConflicts(same, 'J1', []).hasConflict, true);
  const other = [{ id: 'J2', status: 'booked', containers: [{ containerNumber: 'TGHU1234565', sealNumber: 'KL789412' }] }];
  assert.equal(findSealConflicts([{ containerNumber: 'MSKU2345619', sealNumber: 'KL789412' }], 'J1', other).hasConflict, true);
  // an old, unchanged seal is never re-judged
  assert.equal(findSealConflicts([{ containerNumber: 'MSKU2345619', sealNumber: 'KL789412' }], 'J1', other, [{ containerNumber: 'MSKU2345619', sealNumber: 'KL789412' }]).hasConflict, false);
  // same container, same seal on another job is fine
  assert.equal(findSealConflicts([{ containerNumber: 'TGHU1234565', sealNumber: 'KL789412' }], 'J1', other).hasConflict, false);
});

test('B: duplicate open HBL warning', () => {
  const a: any = { id: '1', hblNumber: 'H1', shipperName: 'Acme', grossWeightKg: 1000, oceanVessel: 'MSC JADE', mblNumber: 'M1', status: 'Issued' };
  const b: any = { ...a, id: '2', hblNumber: 'H2' };
  assert.equal(findDuplicateOpenHbl(b, [a])?.hblNumber, 'H1');
  assert.equal(findDuplicateOpenHbl(b, [{ ...a, status: 'Cancelled' }]), undefined);
  assert.equal(findDuplicateOpenHbl({ ...b, grossWeightKg: 999 }, [a]), undefined);
});

test('B: HBL parent and MBL list always agree', () => {
  const mbls: any[] = [{ id: 'm1', mblNumber: 'M1', linkedHbls: ['H1'] }, { id: 'm2', mblNumber: 'M2', linkedHbls: [] }];
  const moved = applyHblParent(mbls, 'H1', 'M2');
  assert.deepEqual(moved.map(m => m.linkedHbls), [[], ['H1']]);
  const hbls: any[] = [{ hblNumber: 'H1', mblNumber: 'M1' }, { hblNumber: 'H2', mblNumber: '' }];
  const res = applyMblChildren(mbls, hbls, 'M2', ['H2']);
  assert.deepEqual(res.hbls.map(h => h.mblNumber), ['M1', 'M2']);
});

test('B: carrier code shown only once', () => {
  assert.equal(formatCarrierLabel('Maersk Line (MAEU)', 'MAEU'), 'Maersk Line (MAEU)');
  assert.equal(formatCarrierLabel('Maersk Line (MAEU) (MAEU)', 'MAEU'), 'Maersk Line (MAEU)');
  assert.equal(formatCarrierLabel('Maersk Line', 'MAEU'), 'Maersk Line (MAEU)');
});
