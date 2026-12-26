/**
 * Fix 10 — Part B manifests/voyages (run: npx tsx src/lib/fix10-b6.test.ts)
 * B16 IGM: one row per vessel/voyage with its filings under it (no vessel listed twice).
 */
import { groupIgmByVessel } from './igmLine';
import { exportSailingOptions } from './sailingKind';
import { manifestPolDisplay, POL_MISSING_LABEL } from './manifestPorts';
import { resolvePortLocode } from '../utils/portUtils';

let passed = 0, failed = 0;
function check(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}

console.log('B16 — IGM filings group by vessel/voyage');
const recs = [
  { id: 'a', v: 'BUDAPEST EXPRESS 049E' },
  { id: 'b', v: 'MAERSK SEMBAWANG 613W' },
  { id: 'c', v: 'BUDAPEST EXPRESS  049E' }, // same vessel, extra space
];
const groups = groupIgmByVessel(recs, r => r.v);
check('two vessels, not three rows', groups.length === 2);
const budapest = groups.find(g => /BUDAPEST/i.test(g.label))!;
check('BUDAPEST EXPRESS 049E listed once', !!budapest);
check('both BUDAPEST filings sit under it', budapest.records.length === 2);
check('first-appearance order kept', groups[0].label === 'BUDAPEST EXPRESS 049E');
check('single-filing vessel has one record', groups[1].records.length === 1);
check('empty input → no groups', groupIgmByVessel([], (r: any) => r.v).length === 0);

console.log('B15 — EGM / quote lists offer only export voyages from Indian load ports');
const sailings = [
  { id: 's1', vesselName: 'A', voyageNo: '1E', polCode: 'INMUN', podCode: 'NLRTM' },   // export
  { id: 's2', vesselName: 'B', voyageNo: '2W', polCode: 'BEANR', podCode: 'INMUN' },   // import (overseas->India)
  { id: 's3', vesselName: 'C', voyageNo: '3W', polCode: 'INMUN', podCode: 'INMUN' },   // bad: same port
  { id: 's4', vesselName: 'D', voyageNo: '4E', polCode: '', podCode: 'NLRTM' },        // no POL
];
const exp = exportSailingOptions(sailings, []);
check('only the real export voyage is offered', exp.length === 1 && exp[0].id === 's1');
check('import voyage excluded', !exp.some(s => s.id === 's2'));
check('same-port (INMUN->INMUN) excluded', !exp.some(s => s.id === 's3'));
check('POL-missing voyage excluded', !exp.some(s => s.id === 's4'));

console.log('B15 — cargo manifest never repeats the discharge port as POL');
check('INMUN -> INMUN shows "POL missing"', manifestPolDisplay('MUNDRA (INMUN)', 'MUNDRA (INMUN)') === POL_MISSING_LABEL);
check('blank POL shows "POL missing"', manifestPolDisplay('—', 'MUNDRA (INMUN)') === POL_MISSING_LABEL);
check('a real export POL is kept', manifestPolDisplay('MUNDRA (INMUN)', 'ROTTERDAM (NLRTM)') === 'MUNDRA (INMUN)');

console.log('B15 — HBL number codes come from the job (resolved), not invented');
check('code wins when it is a clean LOCODE', resolvePortLocode('Anything', 'INMUN') === 'INMUN');
check('name resolves to its LOCODE', resolvePortLocode('Nhava Sheva', '') === 'INNSA');
check('unknown stays empty (never invented)', resolvePortLocode('', '') === '');

console.log(`\nfix10-b6: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
