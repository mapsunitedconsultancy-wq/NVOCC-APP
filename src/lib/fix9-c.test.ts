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
