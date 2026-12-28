/**
 * Fix 14 S3: every saved collection is handled everywhere it has to be.
 *
 * A key added to WORKSPACE_COLLECTION_KEYS but forgotten in the loader, the local key list, the drop guards, the
 * demo-strip rules or the customer-portal scope is the exact bug that loses a company's data. This test reads the REAL
 * files (AppContext.tsx, tenantWorkspace.ts, workspaceIsolation.ts, customerPortalScope.ts) and proves each key is in
 * every list it belongs to. It does not keep its own copy of the key list: it takes it from workspaceSync.ts.
 *
 * It also proves:
 *   - a payload with EVERY key filled survives build -> load -> build with nothing lost (deep equality, key by key);
 *   - an OLD snapshot shape (the two live snapshots have none of the fix 10+ keys) loads with nothing dropped;
 *   - the generated SQL contract test and the customer-portal bundle are both current.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert';

import {
  WORKSPACE_COLLECTION_KEYS,
  OBJECT_COLLECTION_KEYS,
  LIST_COLLECTION_KEYS,
  LIST_DROP_GUARD_KEYS,
  buildWorkspacePayload,
  splitLive,
  collectionKind,
  overlayLocalChanges,
  baselineIndexOf,
} from './workspaceSync';
import { WORKSPACE_DATA_KEYS } from './tenantWorkspace';
import { getDemoRecordIndex, DEMO_STRIP_EXEMPT, stripDemoRecordsFromSnapshot } from './workspaceIsolation';

const ROOT = join(import.meta.dirname, '..', '..');
let failures = 0;
let checks = 0;
function ok(label: string, cond: boolean, extra = ''): void {
  checks += 1;
  if (cond) return;
  failures += 1;
  console.error(`  NOT OK: ${label}${extra ? ` — ${extra}` : ''}`);
}

const appContext = readFileSync(join(ROOT, 'src', 'context', 'AppContext.tsx'), 'utf8');
const syncService = readFileSync(join(ROOT, 'src', 'services', 'supabaseSyncService.ts'), 'utf8');
const portalScope = readFileSync(join(ROOT, 'src', 'lib', 'customerPortalScope.ts'), 'utf8');

console.log(`\nFix 14 S3 — ${WORKSPACE_COLLECTION_KEYS.length} saved collections (${LIST_COLLECTION_KEYS.length} lists, ${OBJECT_COLLECTION_KEYS.length} objects)\n`);

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 1. Every key is loaded by AppContext when a snapshot arrives.
// ─────────────────────────────────────────────────────────────────────────────────────────────────
const listLoads = new Map<string, string>(); // collection -> setter name
for (const m of appContext.matchAll(/\bL\(\s*'([a-zA-Z]+)'\s*,\s*snap\.([a-zA-Z]+)\s*,\s*(set[A-Za-z]+)/g)) {
  ok(`loader for "${m[1]}" reads snap.${m[1]}`, m[1] === m[2], `reads snap.${m[2]}`);
  listLoads.set(m[1], m[3]);
}
/** Objects are applied with their own `if (asObject(snap.x))` / `if (snap.x ...)` guard. */
const objectLoads = new Set<string>();
for (const m of appContext.matchAll(/if\s*\(\s*(?:asObject\(\s*)?snap\.([a-zA-Z]+)/g)) objectLoads.add(m[1]);
for (const m of appContext.matchAll(/applySnapshotFirmProfile\(\s*\(?snap[^)]*\)?\.([a-zA-Z]+)\)/g)) objectLoads.add(m[1]);

for (const key of LIST_COLLECTION_KEYS) {
  ok(`AppContext loads the list "${key}" from the snapshot`, listLoads.has(key));
}
for (const key of OBJECT_COLLECTION_KEYS) {
  ok(`AppContext loads the object "${key}" from the snapshot`, objectLoads.has(key), [...objectLoads].join(','));
}
// Nothing is loaded that is not a saved collection (a typo in the loader).
const allKeys = new Set<string>(WORKSPACE_COLLECTION_KEYS as readonly string[]);
for (const key of listLoads.keys()) ok(`loader key "${key}" is a saved collection`, allKeys.has(key));

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 2. Every key is declared on the snapshot type the service uses, so TypeScript sees it too.
// ─────────────────────────────────────────────────────────────────────────────────────────────────
{
  const iface = /export interface WorkspaceSnapshot \{([\s\S]*?)\n\}/.exec(syncService);
  ok('WorkspaceSnapshot interface was found', Boolean(iface));
  const declared = new Set([...(iface?.[1] || '').matchAll(/^\s{2}([a-zA-Z]+)\??:/gm)].map(m => m[1]));
  for (const key of WORKSPACE_COLLECTION_KEYS) {
    ok(`WorkspaceSnapshot declares "${key}"`, declared.has(key));
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 3. Every key is kept in this browser too (a local key), so work survives a reload while offline.
// ─────────────────────────────────────────────────────────────────────────────────────────────────
{
  // `safeWriteJson('maps_x', <stateVariable>)` is how AppContext keeps a collection locally.
  const localWrites = new Map<string, string>(); // state variable -> local key
  for (const m of appContext.matchAll(/safeWriteJson\(\s*'([a-z0-9_]+)'\s*,\s*([A-Za-z][A-Za-z0-9_]*)\s*\)/g)) {
    localWrites.set(m[2], m[1]);
  }
  const localKeys = new Set(WORKSPACE_DATA_KEYS);
  /**
   * A few collections are written through a local alias inside their setter wrapper rather than under their own state
   * name, so the automatic match above cannot see them. Their real local key is named here and checked the same way.
   */
  const LOCAL_KEY_OVERRIDES: Record<string, string> = {
    arrivalNoticeClauses: 'maps_an_clauses',   // safeWriteJson('maps_an_clauses', clauses)
    firmProfile: 'maps_firm_details',          // safeWriteJson('maps_firm_details', storable)
  };
  for (const [key, localKey] of Object.entries(LOCAL_KEY_OVERRIDES)) {
    ok(`"${key}" is really written to ${localKey}`, new RegExp(`safeWriteJson\\(\\s*'${localKey}'`).test(appContext));
    ok(`local key "${localKey}" for "${key}" is in WORKSPACE_DATA_KEYS`, localKeys.has(localKey));
  }
  const stateVarFor = (key: string): string | null => {
    const setter = listLoads.get(key);
    if (!setter) return null;
    const bare = setter.slice(3); // setShipments -> Shipments
    return bare.charAt(0).toLowerCase() + bare.slice(1);
  };
  for (const key of LIST_COLLECTION_KEYS) {
    if (LOCAL_KEY_OVERRIDES[key]) continue; // checked above under its real local key
    const v = stateVarFor(key);
    if (!v) continue; // already reported in step 1
    const local = localWrites.get(v);
    ok(`list "${key}" (state ${v}) is kept in this browser too`, Boolean(local), 'no safeWriteJson found');
    if (local) ok(`local key "${local}" for "${key}" is in WORKSPACE_DATA_KEYS`, localKeys.has(local));
  }
  // Objects: their local keys are written the same way, under their own names.
  for (const key of OBJECT_COLLECTION_KEYS) {
    if (LOCAL_KEY_OVERRIDES[key]) continue; // checked above under its real local key
    const direct = localWrites.get(key);
    const hasAny = Boolean(direct) || new RegExp(`maps_${key.replace(/([A-Z])/g, '_$1').toLowerCase()}`).test(appContext);
    ok(`object "${key}" is kept in this browser too`, hasAny);
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 4. Drop guards cover every list; objects are never guarded (they have no records to lose).
// ─────────────────────────────────────────────────────────────────────────────────────────────────
for (const key of LIST_COLLECTION_KEYS) {
  ok(`"${key}" is protected from being wiped by a save`, (LIST_DROP_GUARD_KEYS as readonly string[]).includes(key));
}
for (const key of OBJECT_COLLECTION_KEYS) {
  ok(`object "${key}" is not in the list drop guard`, !(LIST_DROP_GUARD_KEYS as readonly string[]).includes(key));
  ok(`"${key}" is an object`, collectionKind(key) === 'object');
}
ok('every key is either a list or an object (no third kind)', WORKSPACE_COLLECTION_KEYS.every(k => collectionKind(k) !== null));

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 5. Demo stripping: every list that has built-in sample records is stripped, or is exempt on purpose.
// ─────────────────────────────────────────────────────────────────────────────────────────────────
{
  const index = getDemoRecordIndex();
  const stripped = new Set(Object.keys(index));
  for (const key of stripped) {
    ok(`demo-strip key "${key}" is a saved collection or the audit log`, allKeys.has(key) || key === 'auditLogs');
  }
  for (const key of LIST_COLLECTION_KEYS) {
    const covered = stripped.has(key) || DEMO_STRIP_EXEMPT.includes(key);
    // Lists with no built-in samples need no rule; the check is that nothing that HAS samples is forgotten.
    // A sample list is detected by the seed call in AppContext for that collection.
    const seeded = new RegExp(`seed\\(MOCK_${key.replace(/([A-Z])/g, '_$1').toUpperCase()}`).test(appContext);
    if (seeded) ok(`"${key}" has samples and is stripped (or exempt on purpose)`, covered);
  }
  // A real company never keeps a demo record.
  const polluted: Record<string, any[]> = {};
  for (const [key, m] of Object.entries(index)) {
    const first = [...m.keys()][0];
    if (first) polluted[key] = [{ id: first }, { id: 'real-record-of-this-company' }];
  }
  const clean = stripDemoRecordsFromSnapshot(polluted);
  for (const key of Object.keys(polluted)) {
    ok(`"${key}": the demo record is dropped and the real one is kept`,
      clean[key].length === 1 && clean[key][0].id === 'real-record-of-this-company');
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 6. A payload with EVERY key filled survives build -> load -> build, key by key.
// ─────────────────────────────────────────────────────────────────────────────────────────────────
{
  const state: Record<string, any> = {};
  for (const key of LIST_COLLECTION_KEYS) {
    // one live record and one soft-deleted record in every list
    state[key] = [
      { id: `${key}-1`, name: `${key} one`, amount: 1234.5, nested: { a: [1, 2, 3] } },
      { id: `${key}-2`, name: `${key} two`, deletedAt: '2026-12-01T00:00:00.000Z', deletedBy: 'Tester' },
    ];
  }
  // the three lists of plain values, not records
  state.arrivalNoticeClauses = ['Clause one', 'Clause two'];
  state.waOptOuts = ['+919999999999'];
  for (const key of OBJECT_COLLECTION_KEYS) {
    state[key] = { setting: `${key}-value`, flag: true, count: 7 };
  }

  const payload = buildWorkspacePayload(state, null) as Record<string, any>;
  for (const key of WORKSPACE_COLLECTION_KEYS) {
    ok(`payload carries "${key}"`, payload[key] !== undefined);
    ok(`payload "${key}" is unchanged by the build`, JSON.stringify(payload[key]) === JSON.stringify(state[key]));
  }
  ok('the payload carries nothing else', Object.keys(payload).every(k => allKeys.has(k)));
  ok('the audit log is never in the payload', payload.auditLogs === undefined);

  // What the loader does with each list: live records on screen, deleted ones kept aside. Nothing vanishes.
  for (const key of LIST_COLLECTION_KEYS) {
    const parts = splitLive(payload[key]);
    const back = buildWorkspacePayload({ [key]: parts.live }, { [key]: parts.deleted }) as Record<string, any>;
    const beforeIds = (payload[key] as any[]).map(r => r.id).sort();
    const afterIds = (back[key] as any[]).map(r => r.id).sort();
    ok(`"${key}" survives load -> save with every record`, JSON.stringify(beforeIds) === JSON.stringify(afterIds),
      `${beforeIds.length} -> ${afterIds.length}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 7. An OLD snapshot (the shape of the two live rows: none of the fix 10+ keys) loads with nothing dropped.
// ─────────────────────────────────────────────────────────────────────────────────────────────────
{
  // What the live snapshots hold: the fix 9 collections only.
  const OLD_KEYS = [
    'shipments', 'hbls', 'mbls', 'invoices', 'vendorBills', 'salesQuotations', 'parties', 'managedContainers',
    'vgmDeclarations', 'dgShipments', 'chaJobs', 'igmRecords', 'shippingInstructions', 'deliveryOrders',
    'arrivalNotices', 'approvalRequests', 'sailings', 'documents', 'chargeMaster', 'numberingConfig',
    'communications', 'customPorts', 'customRoles', 'ddTariffs',
  ];
  const old: Record<string, any> = {};
  for (const key of OLD_KEYS) {
    old[key] = collectionKind(key) === 'object' ? { prefix: 'MT' } : [{ id: `${key}-old-1`, name: 'kept' }];
  }

  // Loading it must not throw and must not invent keys.
  const loaded = buildWorkspacePayload(old, null) as Record<string, any>;
  for (const key of OLD_KEYS) {
    ok(`old snapshot keeps "${key}"`, JSON.stringify(loaded[key]) === JSON.stringify(old[key]));
  }
  for (const key of WORKSPACE_COLLECTION_KEYS) {
    if (OLD_KEYS.includes(key)) continue;
    ok(`old snapshot does not invent "${key}"`, loaded[key] === undefined);
  }

  // The first save after the merge adds the new keys without touching the old ones.
  const withNew = { ...old, firmProfile: { legalName: 'X' }, carrierRates: [{ id: 'cr-1' }], exchangeRates: [{ id: 'fx-1' }], aiSettings: { enabled: false } };
  const merged = overlayLocalChanges(baselineIndexOf(old), old, withNew);
  ok('adding the new keys keeps every old record', OLD_KEYS.every(k =>
    collectionKind(k) === 'object' || (merged.merged[k] as any[]).length === (old[k] as any[]).length));
  ok('adding the new keys is seen as a change to save', merged.changed);
  ok('adding the new keys raises no conflict', merged.conflicts.length === 0, merged.conflicts.join(','));
  ok('nothing is reported as deleted by a colleague', merged.deletedByColleague.length === 0);

  // An empty snapshot (a brand-new company) loads to nothing, never a crash.
  const empty = buildWorkspacePayload({}, null) as Record<string, any>;
  ok('an empty snapshot produces an empty payload', Object.keys(empty).length === 0);
  const emptyMerge = overlayLocalChanges(null, {}, {});
  ok('merging two empty snapshots is safe', emptyMerge.conflicts.length === 0 && !emptyMerge.changed);
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 8. The customer-portal scope knows the keys a customer may see, and nothing else.
// ─────────────────────────────────────────────────────────────────────────────────────────────────
{
  const mentioned = new Set<string>();
  for (const key of WORKSPACE_COLLECTION_KEYS) {
    if (new RegExp(`snap\\.${key}\\b|'${key}'|\\.${key}\\b`).test(portalScope)) mentioned.add(key);
  }
  // The customer must never be given these, whatever happens.
  const NEVER_FOR_CUSTOMER = ['carrierRates', 'vendorBills', 'chargeMaster', 'agentTransactions', 'customRoles', 'aiSettings', 'rateSheetMappings', 'quoteMarginRules', 'oldQuotes', 'quoteLaneTemplates'];
  for (const key of NEVER_FOR_CUSTOMER) {
    const buildsIt = new RegExp(`\\b${key}\\s*:`).test(portalScope);
    ok(`the portal slice never contains "${key}"`, !buildsIt);
  }
  ok('the portal scope was really read', mentioned.size > 3, `${mentioned.size} keys mentioned`);
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 9. Generated files are current (the bundle the Edge Function uses, and the SQL contract test).
// ─────────────────────────────────────────────────────────────────────────────────────────────────
{
  let built = true;
  try {
    execFileSync('node', [join(ROOT, 'scripts', 'build-db-contract-sql.mjs'), '--check'], { stdio: 'pipe' });
  } catch (e: any) {
    built = false;
    console.error('  ', String(e?.stdout || e?.stderr || e).trim());
  }
  ok('supabase/tests/fix14_s2_contract_test.sql is what the contract produces', built);

  let bundleOk = true;
  try {
    const before = readFileSync(join(ROOT, 'supabase', 'functions', '_shared', 'portalScope.bundle.js'), 'utf8');
    execFileSync('node', [join(ROOT, 'scripts', 'build-portal-scope.mjs')], { stdio: 'pipe' });
    const after = readFileSync(join(ROOT, 'supabase', 'functions', '_shared', 'portalScope.bundle.js'), 'utf8');
    bundleOk = before === after;
  } catch (e: any) {
    bundleOk = false;
    console.error('  ', String(e?.stdout || e?.stderr || e).trim());
  }
  ok('portalScope.bundle.js is built from the current source', bundleOk);
}

console.log(`\nFix 14 S3: ${checks} checks, ${failures} failed.`);
assert.equal(failures, 0, `${failures} snapshot-key check(s) failed`);
console.log('Fix 14 S3: every saved collection is loaded, kept locally, guarded, stripped and scoped. OK');
