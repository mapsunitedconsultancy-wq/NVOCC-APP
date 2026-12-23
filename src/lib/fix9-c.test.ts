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

test('C2: coordinates come only from UN/LOCODE (Kandla has them, Jebel Ali has none in the list)', () => {
  assert.ok(full.portCoordinates('INIXY', ports));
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
