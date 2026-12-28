/** Fix 14 S1 / S16: docs/fix14-sync-map.md lists every database call and screen of the code as it is now (line numbers may drift). */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { buildSyncMap } from '../../scripts/build-sync-map.mts';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'); const doc = fs.readFileSync(path.join(root, 'docs/fix14-sync-map.md'), 'utf8').replace(/\r\n/g, '\n');
const plain = (s: string) => s.replace(/(\.tsx?):\d+`/g, '$1`'); const a = plain(doc).split('\n'); const b = plain(buildSyncMap(doc)).split('\n');
const first = b.findIndex((l, i) => l !== a[i]); const calls = b.filter(l => /^\| \d+ \| `/.test(l)).length; const screens = b.filter(l => /\| page walk|page walk, all roles \|$/.test(l)).length;
const checks: Array<[string, boolean, unknown?]> = [
  ['the map equals the code (else run: npx tsx scripts/build-sync-map.mts)', first < 0 && a.length === b.length, first >= 0 ? b[first]!.slice(0, 160) : ''],
  ['every call and every screen is there', calls > 100 && screens >= 28, [calls, screens]],
  ['every screen that is not the portal names the data it reads', !b.some(l => /page walk, all roles \|$/.test(l) && l.split('|')[4]!.trim() === '—')],
];
const bad = checks.filter(c => !c[1]); bad.forEach(c => console.error('FAIL', c[0], c[2] ?? ''));
console.log(`${checks.length - bad.length} passed, ${bad.length} failed`); if (bad.length) process.exit(1);
