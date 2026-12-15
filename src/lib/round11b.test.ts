// Round 11b: tests for the VGM, EGM and IGM print pieces and their helpers.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { buildManifestNumber, cleanPrefix } from './manifestNumbering';
import {
  MANIFEST_PORTS,
  findManifestPort,
  formatPortLabel,
  listIndianPols,
  listOverseasPorts,
} from './manifestPorts';

// ── Numbering ──────────────────────────────────────────────────────────────

test('manifestNumbering · uses the company prefix for VGM/EGM/IGM, never MAPS/LANDO by default', () => {
  // A new company with no prefix gets a neutral DOC tag, not MAPS.
  assert.equal(cleanPrefix(''), 'DOC');
  assert.equal(cleanPrefix(undefined), 'DOC');
  assert.equal(cleanPrefix(null), 'DOC');
  assert.equal(cleanPrefix('NVO'), 'NVO');
  // Non-alphanumeric characters get stripped out so the number stays safe.
  assert.equal(cleanPrefix('N-V-O / 1'), 'NVO1');
});

test('manifestNumbering · builds a 4-digit series like <PREFIX>/<KIND>/<FY>/<0001>', () => {
  const n1 = buildManifestNumber('VGM', 'ACME', 7, { fy: '26-27' });
  assert.equal(n1, 'ACME/VGM/26-27/0007');

  const n2 = buildManifestNumber('EGM', 'ACME', 1, { fy: '26-27' });
  assert.equal(n2, 'ACME/EGM/26-27/0001');

  const n3 = buildManifestNumber('IGM', 'ACME', 125, { fy: '26-27' });
  assert.equal(n3, 'ACME/IGM/26-27/0125');

  // Zero / negative serial falls back to 1 so a print never reads "0000".
  assert.equal(buildManifestNumber('VGM', 'NVO', 0, { fy: '25-26' }), 'NVO/VGM/25-26/0001');
  assert.equal(buildManifestNumber('VGM', 'NVO', -3, { fy: '25-26' }), 'NVO/VGM/25-26/0001');
});

// ── Port helpers ──────────────────────────────────────────────────────────

test('manifestPorts · Kandla (INIXY) is on the Indian POL list', () => {
  const pols = listIndianPols();
  const kandla = pols.find(p => p.code === 'INIXY');
  assert.ok(kandla, 'Kandla must be selectable as POL for EGM / VGM.');
  assert.equal(kandla?.name, 'Kandla');
});

test('manifestPorts · POL list covers Mundra, Kandla, Nhava Sheva and overseas list is non-empty', () => {
  const pols = listIndianPols().map(p => p.code);
  assert.ok(pols.includes('INMUN'));
  assert.ok(pols.includes('INIXY'));
  assert.ok(pols.includes('INNSA'));
  const pods = listOverseasPorts();
  assert.ok(pods.length >= 5);
  assert.ok(!pods.some(p => p.isIndian));
});

test('manifestPorts · formatPortLabel and findManifestPort are case-insensitive and safe', () => {
  assert.equal(formatPortLabel('INMUN'), 'Mundra (INMUN)');
  assert.equal(formatPortLabel('inixy'), 'Kandla (INIXY)');
  assert.equal(formatPortLabel(''), '—');

  const p = findManifestPort('aejea');
  assert.equal(p?.code, 'AEJEA');
  assert.equal(p?.name, 'Jebel Ali');

  assert.equal(findManifestPort(undefined), undefined);
});

test('manifestPorts · list exposes no MAPS-only ports and no demo rows', () => {
  const codes = MANIFEST_PORTS.map(p => p.code);
  assert.ok(!codes.some(c => c.includes('MAPS')));
  assert.ok(!codes.some(c => /DEMO/i.test(c)));
});
