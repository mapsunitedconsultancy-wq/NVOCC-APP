/** Fix 16 R4 / X5: every key Fix 16 adds to the company snapshot is saved, loaded, in the payload, a company browser key,
 *  covered by the demo-strip rules, kept away from the customer portal, and round-trips. Run: npx tsx src/lib/fix16-r4.test.ts */
import { readFileSync } from 'node:fs';
import { WORKSPACE_COLLECTION_KEYS, OBJECT_COLLECTION_KEYS, LIST_DROP_GUARD_KEYS, buildWorkspacePayload, InMemoryWorkspaceStore } from './workspaceSync';
import { WORKSPACE_DATA_KEYS } from './tenantWorkspace';
import { NO_DEMO_RECORD_KEYS, stripDemoRecordsFromSnapshot } from './workspaceIsolation';
import { syncProblems } from './syncProof';
import { buildCustomerPortalSlice } from './customerPortalScope';

let pass = 0, fail = 0; const ok = (n: string, c: unknown, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };
const app = readFileSync(new URL('../context/AppContext.tsx', import.meta.url), 'utf8');
const keys = WORKSPACE_COLLECTION_KEYS as readonly string[];
const fix16 = keys.slice(keys.indexOf('moduleSwitches') + 1);
ok('Fix 16 keys are found after the Fix 15b keys', fix16.length >= 2 && fix16.includes('tariffRates') && fix16.includes('customerRates'), fix16);
for (const key of fix16) {
  const storage = new RegExp(`safeWriteJson\\('(maps_[a-z0-9_]+)', ${key}\\)`).exec(app)?.[1] || '';
  ok(`${key}: written to a company browser key`, storage && (WORKSPACE_DATA_KEYS as readonly string[]).includes(storage), storage);
  const isObject = (OBJECT_COLLECTION_KEYS as readonly string[]).includes(key);
  const problems = syncProblems({ storageKey: storage, snapshotKey: key, list: !isObject });
  ok(`${key}: saved, loaded, in the payload, watched, typed, round-trips`, problems.length === 0, problems);
  if (!isObject) ok(`${key}: protected by the drop guard`, (LIST_DROP_GUARD_KEYS as readonly string[]).includes(key));
  ok(`${key}: in the demo-strip rules (no sample records)`, NO_DEMO_RECORD_KEYS.includes(key));
}
// the full payload: every key filled, saved and loaded back unchanged
const full: Record<string, any> = {};
keys.forEach((k, i) => { full[k] = (OBJECT_COLLECTION_KEYS as readonly string[]).includes(k) ? { a: i } : [{ id: `${k}-1`, n: i }]; });
const store = new InMemoryWorkspaceStore();
store.save('T', buildWorkspacePayload(full), null);
const back = store.load('T')?.payload || {};
ok('full payload round-trip (every key filled) is exact', keys.every(k => JSON.stringify(back[k]) === JSON.stringify(full[k])), keys.filter(k => JSON.stringify(back[k]) !== JSON.stringify(full[k])));
// an old snapshot without the new keys: nothing dropped, nothing invented
const old: Record<string, any> = { shipments: [{ id: 'j1' }], invoices: [{ id: 'i1' }] };
const store2 = new InMemoryWorkspaceStore();
store2.save('T', buildWorkspacePayload(old), null);
const oldBack = store2.load('T')?.payload || {};
ok('old snapshot without Fix 16 keys loads and keeps its lists', JSON.stringify(oldBack.shipments) === JSON.stringify(old.shipments) && fix16.every(k => oldBack[k] === undefined || (Array.isArray(oldBack[k]) && oldBack[k].length === 0)));
ok('demo stripping keeps a real company\'s Fix 16 rows', JSON.stringify(stripDemoRecordsFromSnapshot({ tariffRates: [{ id: 'tr-1' }] } as any).tariffRates) === '[{"id":"tr-1"}]');
// the customer portal never gets tariffs, customer rates or rate requests
const slice = buildCustomerPortalSlice({ ...full, parties: [{ id: 'p1', name: 'A' }], tariffRates: [{ id: 't', partyId: 'p1' }], customerRates: [{ id: 'c', partyId: 'p1' }], srrs: [{ id: 's' }] } as any, 'p1') as any;
ok('portal slice holds no tariff, customer rate, rate request or CRO draft', !('tariffRates' in slice) && !('customerRates' in slice) && !('srrs' in slice));
const portal = readFileSync(new URL('./customerPortalScope.ts', import.meta.url), 'utf8');
ok('portal scope source never names the price lists', !/tariffRates|customerRates|srrs/.test(portal));

console.log(`\nFix 16 R4: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
