/**
 * Fix 11 Part B: the sync engine (front end <-> Supabase).
 * Run: npx tsx src/lib/fix11-b.test.ts   (prints one line per case, exits non-zero on a failure)
 */
import { readFileSync } from 'node:fs';
import {
  WORKSPACE_COLLECTION_KEYS, LIST_COLLECTION_KEYS, OBJECT_COLLECTION_KEYS, LIST_DROP_GUARD_KEYS, collectionKind,
  buildWorkspacePayload, overlayLocalChanges, listDropGuard, WorkspaceSyncTracker, workspaceSignature,
  live, splitLive, captureRemovedRecords, pruneTombstones, baselineIndexOf, stripNewInlineFiles, SyncQueue,
  isLoadResultCurrent, saveRetryDelayMs, classifySaveError, encodePendingNote, decodePendingNote, InMemoryWorkspaceStore,
} from './workspaceSync';
import { buildRosterFromServer } from './userAdmin';

let passed = 0;
let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); }
};
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
let realSeq = 0;
const newRealId = () => `real-${++realSeq}-${Date.now()}`;

// ─────────────────────────────────────────────── B3: every collection is a list or an object
{
  const unclassified = WORKSPACE_COLLECTION_KEYS.filter(k => collectionKind(k) === null);
  ok('B3: every collection key is classified as list or object (no third kind)', unclassified.length === 0, unclassified);
  ok('B3: lists + objects = every collection, no overlap',
    LIST_COLLECTION_KEYS.length + OBJECT_COLLECTION_KEYS.length === WORKSPACE_COLLECTION_KEYS.length
    && !LIST_COLLECTION_KEYS.some(k => (OBJECT_COLLECTION_KEYS as readonly string[]).includes(k)));
  ok('B3: the wipe guard protects the same set as the merge (every list)', JSON.stringify([...LIST_DROP_GUARD_KEYS]) === JSON.stringify([...LIST_COLLECTION_KEYS]));
  const lostBefore = ['vendorBills', 'approvalRequests', 'chaJobs', 'sailings', 'communications', 'customPorts', 'customRoles', 'ddTariffs', 'waOptOuts', 'arrivalNoticeClauses', 'containerControlInvoices'];
  ok('B3: the collections the old merge dropped are now merged lists', lostBefore.every(k => (LIST_COLLECTION_KEYS as readonly string[]).includes(k)), lostBefore.filter(k => !(LIST_COLLECTION_KEYS as readonly string[]).includes(k)));
  ok('B3: firmProfile, numberingConfig, waRules, customerPartyLinks are merged field by field', ['firmProfile', 'numberingConfig', 'waRules', 'customerPartyLinks'].every(k => collectionKind(k) === 'object'));
  // Fix 13: its settings are objects, its reading log is a list
  ok('Fix 13: aiSettings, cutoffSettings, rateSheetMappings, quoteMarginRules are objects; aiReads is a list',
    ['aiSettings', 'cutoffSettings', 'rateSheetMappings', 'quoteMarginRules'].every(k => collectionKind(k) === 'object') && collectionKind('aiReads') === 'list');
}

// ─────────────────────────────────────────────── B3: merge after a stale save
{
  const baseline = { vendorBills: [], sailings: [{ id: 's1', vesselName: 'A' }] };
  const server = { vendorBills: [], sailings: [{ id: 's1', vesselName: 'A' }, { id: 's2', vesselName: 'B' }] }; // colleague added a sailing
  const local = { vendorBills: [{ id: 'vb1', billNo: 'X-1' }], sailings: [{ id: 's1', vesselName: 'A' }] };   // this browser added a bill
  const r = overlayLocalChanges(baseline, server, local);
  ok('B3: browser A adds a vendor bill while B added a sailing -> both present',
    r.merged.vendorBills.length === 1 && r.merged.sailings.map((x: any) => x.id).join(',') === 's1,s2', r.merged);
  ok('B3: ... and the merge reports it must be saved', r.changed === true && r.reAdded === 1);
}
{
  const baseline = { firmProfile: { legalName: 'Old Co', city: 'Mundra', bankAccounts: [] } };
  const server = { firmProfile: { legalName: 'Old Co', city: 'Gandhidham', bankAccounts: [] } }; // colleague changed city
  const local = { firmProfile: { legalName: 'New Co', city: 'Mundra', bankAccounts: [] } };      // this browser changed name
  const r = overlayLocalChanges(baseline, server, local);
  ok('B3: firmProfile fields changed on different sides -> both kept', r.merged.firmProfile.legalName === 'New Co' && r.merged.firmProfile.city === 'Gandhidham' && r.conflicts.length === 0, r);
}
{
  const baseline = { numberingConfig: { invoicePrefix: 'MT', hblNextSeq: 5 } };
  const server = { numberingConfig: { invoicePrefix: 'MT', hblNextSeq: 9 } };
  const local = { numberingConfig: { invoicePrefix: 'MTX', hblNextSeq: 7 } };
  const r = overlayLocalChanges(baseline, server, local);
  ok('B3: numberingConfig counters take the higher number; a changed prefix wins', r.merged.numberingConfig.hblNextSeq === 9 && r.merged.numberingConfig.invoicePrefix === 'MTX', r.merged);
}
{
  const baseline = { arrivalNoticeClauses: ['a', 'b'], waOptOuts: ['911'] };
  const server = { arrivalNoticeClauses: ['a', 'b', 'c'], waOptOuts: ['911', '922'] };
  const local = { arrivalNoticeClauses: ['b'], waOptOuts: ['911', '933'] };
  const r = overlayLocalChanges(baseline, server, local);
  ok('B3: text lists: removed here is removed, added there is kept', JSON.stringify(r.merged.arrivalNoticeClauses) === '["b","c"]', r.merged.arrivalNoticeClauses);
  ok('B3: opt-out list: both additions kept', [...r.merged.waOptOuts].sort().join(',') === '911,922,933', r.merged.waOptOuts);
}
{
  // same record changed on both sides, different fields: both survive (field merge with the baseline in memory)
  const baseline = { shipments: [{ id: 'j1', vesselName: 'V1', remarks: '' }] };
  const server = { shipments: [{ id: 'j1', vesselName: 'V2', remarks: '' }] };
  const local = { shipments: [{ id: 'j1', vesselName: 'V1', remarks: 'call shipper' }] };
  const r = overlayLocalChanges(baseline, server, local);
  ok('B3: one job edited on both sides (different fields) -> both edits kept, no conflict', r.merged.shipments[0].vesselName === 'V2' && r.merged.shipments[0].remarks === 'call shipper' && r.conflicts.length === 0, r.merged.shipments[0]);
  const local2 = { shipments: [{ id: 'j1', vesselName: 'V3', remarks: '' }] };
  const r2 = overlayLocalChanges(baseline, server, local2);
  ok('B3: same field changed on both sides -> this browser kept + reported as a conflict', r2.merged.shipments[0].vesselName === 'V3' && r2.conflicts.includes('shipments:j1'));
}
{
  // the persisted fingerprint (no record content) still merges correctly after a reload
  const baseline = { invoices: [{ id: 'i1', grandTotal: 100 }, { id: 'i2', grandTotal: 50 }] };
  const idx = JSON.parse(JSON.stringify(baselineIndexOf(baseline, false)));
  const server = { invoices: [{ id: 'i1', grandTotal: 250 }, { id: 'i2', grandTotal: 50 }] };   // colleague edited i1
  const local = { invoices: [{ id: 'i1', grandTotal: 100 }, { id: 'i2', grandTotal: 50 }, { id: 'i3', grandTotal: 9 }] };
  const r = overlayLocalChanges(idx, server, local);
  ok('B8: merge with the small fingerprint kept in the browser: colleague edit kept, new local record kept',
    r.merged.invoices.find((x: any) => x.id === 'i1').grandTotal === 250 && r.merged.invoices.some((x: any) => x.id === 'i3'), r.merged);
}

// ─────────────────────────────────────────────── B4: the merged result is saved
{
  const t = new WorkspaceSyncTracker();
  const server = { invoices: [{ id: 'a' }] };
  const merged = { invoices: [{ id: 'a' }, { id: 'mine' }] };
  t.markMerged('7', workspaceSignature(server), server);
  ok('B4: after an overlay that re-added records, decide() returns save', t.decide(workspaceSignature(merged)) === 'save' && t.baseVersion === '7');
  const t2 = new WorkspaceSyncTracker();
  t2.markLoaded('7', undefined, server);
  ok('B4: (the old path adopted the merged copy and never sent it)', t2.decide(workspaceSignature(merged)) === 'unchanged');
}

// ─────────────────────────────────────────────── B5: soft delete
{
  const prev = { shipments: [{ id: 's1' }, { id: 's2' }] };
  const next = { shipments: [] as any[] };
  const cap = captureRemovedRecords(prev, next, {}, 'Asha', '2026-12-26T10:00:00.000Z');
  const payload = buildWorkspacePayload(next, cap.tombstones);
  ok('B5: deleting both of 2 shipments keeps both records with deletedAt', payload.shipments.length === 2 && payload.shipments.every((s: any) => s.deletedAt === '2026-12-26T10:00:00.000Z' && s.deletedBy === 'Asha'));
  ok('B5: ... the save is allowed (the drop guard does not fire)', listDropGuard(prev, payload).length === 0);
  ok('B5: ... and screens show 0', live(payload.shipments).length === 0 && splitLive(payload.shipments).deleted.length === 2);
  ok('B5: a list that physically disappears is still refused', listDropGuard(prev, { shipments: [] }).join() === 'shipments');
}
{
  // stale save with a local delete: the delete survives the overlay
  const baseline = { parties: [{ id: 'p1', name: 'A' }, { id: 'p2', name: 'B' }] };
  const server = { parties: [{ id: 'p1', name: 'A' }, { id: 'p2', name: 'B' }, { id: 'p3', name: 'C' }] };
  const local = buildWorkspacePayload({ parties: [{ id: 'p1', name: 'A' }] }, { parties: [{ id: 'p2', name: 'B', deletedAt: '2026-12-26T10:00:00Z', deletedBy: 'x' }] });
  const r = overlayLocalChanges(baseline, server, local);
  const p2 = r.merged.parties.find((p: any) => p.id === 'p2');
  ok('B5: stale save with a local delete: the delete survives the overlay', !!p2?.deletedAt && r.merged.parties.some((p: any) => p.id === 'p3'));
}
{
  // edited here, deleted by a colleague: stays deleted and is reported
  const baseline = { parties: [{ id: 'p1', name: 'A' }] };
  const server = { parties: [{ id: 'p1', name: 'A', deleted_at: '2026-12-26T09:00:00Z' }] };
  const local = { parties: [{ id: 'p1', name: 'A Ltd' }] };
  const r = overlayLocalChanges(baseline, server, local);
  ok('B5: edited here but deleted by a colleague -> kept deleted + "deleted by a colleague"', !!r.merged.parties[0].deleted_at && r.deletedByColleague.includes('parties:p1') && r.merged.parties[0].name === 'A');
}
{
  const t = pruneTombstones({ shipments: [{ id: 's1' }] }, { shipments: [{ id: 's1', deletedAt: 'x' }, { id: 's2', deletedAt: 'x' }] });
  ok('B5: a tombstone whose record is live again is dropped', t.shipments!.length === 1 && t.shipments![0].id === 's2');
}

// ─────────────────────────────────────────────── B7: one queue; old loads ignored
{
  const store = new InMemoryWorkspaceStore();
  store.save('T', { invoices: [{ id: 'a' }] }, null); // v1
  const q = new SyncQueue();
  const order: string[] = [];
  const t = new WorkspaceSyncTracker();
  t.markLoaded('1', undefined, {});
  let releaseLoad: () => void = () => {};
  const loadN = store.load('T')!; // load(N=1) started
  const slowLoad = new Promise<void>(r => { releaseLoad = r; });
  // the save runs first (the load result is late)
  const saved = store.save('T', { invoices: [{ id: 'a' }, { id: 'b' }] }, 1); // -> v2
  if (saved.ok) t.markSaved(saved.version, {}, {});
  releaseLoad();
  await slowLoad;
  ok('B7: load(N) result arriving after a save to N+1 is ignored', isLoadResultCurrent(String(loadN.version), t.baseVersion) === false && t.baseVersion === '2');
  ok('B7: a newer or equal load is used', isLoadResultCurrent('3', '2') && isLoadResultCurrent('2', '2'));
  await Promise.all([
    q.run(async () => { await new Promise(r => setTimeout(r, 20)); order.push('load'); }),
    q.run(async () => { order.push('save'); }),
    q.run(async () => { throw new Error('boom'); }).catch(() => order.push('fail')),
    q.run(async () => { order.push('load2'); }),
  ]);
  ok('B7: loads and saves run one at a time, in order; a failure never blocks the queue', order.join(',') === 'load,save,fail,load2', order);
}

// ─────────────────────────────────────────────── B8: retry timing, error kinds, the pending note
{
  ok('B8: retry backoff 2 s, 5 s, 15 s, 30 s, then every 60 s', [0, 1, 2, 3, 4, 9].map(saveRetryDelayMs).join(',') === '2000,5000,15000,30000,60000,60000');
  ok('B8: network errors retry; a number-rule refusal is a validation error (no retry)',
    classifySaveError('TypeError: Failed to fetch') === 'network' && classifySaveError('Invoice number MT/24-25/0001 is already used') === 'validation' && classifySaveError('JWT expired') === 'auth');
  const note = { owner: 'T1', baseVersion: '4', index: baselineIndexOf({ invoices: [{ id: 'a' }] }, false), at: '2026-12-26T00:00:00Z' };
  const back = decodePendingNote(encodePendingNote(note), 'T1');
  ok('B8: the "not saved yet" note survives a reload for the same company only', !!back && back.baseVersion === '4' && decodePendingNote(encodePendingNote(note), 'T2') === null && decodePendingNote('{bad', 'T1') === null);
}

// ─────────────────────────────────────────────── B14: no new base64 in the snapshot
{
  const big = 'data:image/png;base64,' + 'A'.repeat(3000);
  const baseline = { documents: [{ id: 'old', dataUrl: big }] };
  const payload = { documents: [{ id: 'old', dataUrl: big }, { id: 'new', dataUrl: big, fileName: 'x.png' }] };
  const r = stripNewInlineFiles(payload, baseline);
  ok('B14: a changed/new record with a data URL is saved without it', r.payload.documents[1].dataUrl === '' && r.payload.documents[1].fileName === 'x.png' && r.stripped.length === 1);
  ok('B14: an unchanged old record is left as it is', r.payload.documents[0].dataUrl === big);
  ok('B14: short data URLs (icons < 1 KB) are kept', stripNewInlineFiles({ documents: [{ id: 'n', icon: 'data:image/png;base64,AAA' }] }, {}).payload.documents[0].icon === 'data:image/png;base64,AAA');
}

// ─────────────────────────────────────────────── B1: every collection survives payload -> apply -> payload
{
  const state: Record<string, any> = {};
  for (const k of WORKSPACE_COLLECTION_KEYS) state[k] = collectionKind(k) === 'object' ? { a: 1, k } : [{ id: `${k}-1`, v: 1 }];
  const p1 = buildWorkspacePayload(state);
  const store = new InMemoryWorkspaceStore();
  store.save('T', p1, null);
  const empty: Record<string, any> = {};
  const applied = { ...empty, ...clone(store.load('T')!.payload) };
  const p2 = buildWorkspacePayload(applied);
  ok('B1: for every collection key: build payload, save, load, build again -> identical', JSON.stringify(p1) === JSON.stringify(p2) && Object.keys(p2).length === WORKSPACE_COLLECTION_KEYS.length);
}

// ─────────────────────────────────────────────── B2: the users list comes only from the database
{
  const server = [{ id: 'u-a', email: 'a@x.in', name: 'A', role: 'operations' }];
  const roster = buildRosterFromServer(server, []);
  ok('B2: server [A], local [A, B] -> [A] (local-only rows are dropped)', roster.length === 1 && roster[0].email === 'a@x.in');
  const withIncomplete = buildRosterFromServer(server, [{ id: 'u-c', email: 'c@x.in', name: 'C', role: 'finance' }]);
  ok('A5/B2: a login with no profile row is listed as "Setup incomplete"', withIncomplete.length === 2 && withIncomplete[1].setupIncomplete === true);
  ok('B2: a custom role is kept as it is', buildRosterFromServer([{ id: 'u', email: 'u@x.in', role: 'custom_docs_team' }])[0].role === 'custom_docs_team');
  const app = read('../context/AppContext.tsx');
  ok('B2: AppContext replaces the list (no merge with local rows)', /setUsers\(buildRosterFromServer\(/.test(app) && !/Keep local rows that are not in the database yet/.test(app));
  ok('B2: the mock-user filter hack is gone', !/@mapsfreight\\\.com\$\/i\.test\(u\.email\)/.test(app));
}

// ─────────────────────────────────────────────── B6: numbers come from the server; ids are UUIDs
{
  const { allocateNumber, planSeries, NUMBER_OFFLINE_MESSAGE } = await import('./docNumbers');
  const { newRecordId } = await import('./recordIds');
  // a fake server with the same rule as allocate_doc_number (insert ... on conflict ... greatest(next_no, seed) + 1)
  const counters = new Map<string, number>();
  const rpc = async (a: { p_tenant_id: string; p_doc_type: string; p_fy: string; p_prefix: string; p_seed_max: number }) => {
    const k = [a.p_tenant_id, a.p_doc_type, a.p_fy, a.p_prefix].join('|');
    await new Promise(r => setTimeout(r, 1));
    const next = Math.max(counters.get(k) ?? 0, Math.max(a.p_seed_max, 0)) + 1;
    counters.set(k, next);
    return next;
  };
  const cfg = { invoicePrefix: 'MT', hblPrefix: 'MT', quotePrefix: 'MT', doPrefix: 'MTDO', docPrefix: 'MT' };
  const base = { cfg, legacy: false, used: [] as string[], tenantKey: 'T1', rpc, today: new Date('2026-04-02T10:00:00Z') };
  // two people save an invoice at the same moment, both browsers holding the same list
  const [a, b] = await Promise.all([allocateNumber('INVOICE', '2026-04-02', base), allocateNumber('INVOICE', '2026-04-02', base)]);
  ok('B6: two users at once get two different invoice numbers', a.ok && b.ok && (a as any).number !== (b as any).number, [a, b]);
  const [j1, j2] = await Promise.all([allocateNumber('JOB', '2026-04-02', base), allocateNumber('JOB', '2026-04-02', base)]);
  ok('B6: two users at once get two different job numbers', j1.ok && j2.ok && (j1 as any).number !== (j2 as any).number, [j1, j2]);
  // the FY comes from the document's own date, not from today
  const march = await allocateNumber('INVOICE', '2026-03-31', base);
  ok('B6: a 31-Mar-2026 invoice typed on 2-Apr-2026 gets a 25-26 number', march.ok && /\/25-26\//.test((march as any).number), march);
  // the first number of a series starts after the highest one already in the workspace
  const seeded = await allocateNumber('INVOICE', '2026-05-01', { ...base, tenantKey: 'T2', used: ['MT/26-27/0007'] });
  ok('B6: a fresh server series starts after the highest number already used (0008)', seeded.ok && /\/26-27\/0008$/.test((seeded as any).number), seeded);
  // offline: no number, and never a browser counter
  const offline = await allocateNumber('INVOICE', '2026-05-01', { ...base, rpc: async () => { throw new TypeError('Failed to fetch'); } });
  ok('B6: offline -> no number, the "saved as Draft" message', !offline.ok && (offline as any).offline === true && (offline as any).error === NUMBER_OFFLINE_MESSAGE);
  // a number typed earlier by hand is skipped, never handed out twice
  const counters2 = new Map<string, number>();
  const lagging = async (x: any) => { const k = x.p_doc_type; const n = (counters2.get(k) ?? 0) + 1; counters2.set(k, n); return n; };
  const skip = await allocateNumber('INVOICE', '2026-05-01', { ...base, rpc: lagging, used: [] , cfg } as any);
  ok('B6: plan + server give a formatted number', skip.ok && /^MT\/26-27\/0001$/.test((skip as any).number), skip);
  ok('B6: planSeries refuses when there is no prefix', !planSeries('INVOICE', '2026-05-01', { cfg: {}, legacy: false, used: [] }).ok);

  // a blocked invoice save asks the server for nothing: every check of addInvoice comes before requestDocNumber
  const app = read('../context/AppContext.tsx');
  const start = app.indexOf('  const addInvoice = async (invoice: Invoice');
  const body = app.slice(start, app.indexOf('\n  };\n', start));
  const firstAlloc = body.indexOf('requestDocNumber(');
  const lastCheck = Math.max(body.lastIndexOf("Issuing Blocked on"), body.lastIndexOf('Invoice Number Not Accepted'), body.lastIndexOf('D&D days already billed'));
  ok('B6: a blocked invoice save uses no number (every check runs before the number is asked for)', firstAlloc > 0 && lastCheck > 0 && lastCheck < firstAlloc);
  const modal = read('../pages/invoicing/CreateInvoiceModal.tsx');
  ok('B6: the invoice form takes no number itself (it is given when addInvoice saves)', !/allocateNextDocNumber|peekSeq|allocateSeriesNumber/.test(modal) && /addInvoice\(newInvoice, \{ allocateNumber: useServerNumber \}\)/.test(modal));
  ok('B6: no browser number counter is left in the app', !/allocateNextDocNumber|allocateSeriesNumber|peekNextDocNumber/.test(app));
  for (const f of ['../pages/shipments/CreateShipmentModal.tsx', '../pages/hbl/CreateHblModal.tsx', '../pages/delivery-orders/CreateDeliveryOrderModal.tsx', '../pages/vgm/VgmPage.tsx', '../pages/transport/DangerousGoodsPage.tsx']) {
    ok(`B6: ${f.split('/').pop()} makes no number itself`, !/allocateNextDocNumber|allocateSeriesNumber|nextDgdNumber|vgmDeclarations\.length \+ 1/.test(read(f)));
  }
  ok('B6: the EGM print shows the saved EGM number (not EGM/<id>, not serial 1)', !/`EGM\/\$\{filing\.id\}`|serial: 1,/.test(read('../pages/manifests/ExportManifestPage.tsx')));

  // ids: UUIDs, so a stale merge of two new invoices keeps both
  const id1 = newRecordId('inv'), id2 = newRecordId('inv');
  ok('B6: new record ids are unique UUIDs', id1 !== id2 && /[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/.test(id1));
  const baseline = buildWorkspacePayload({ invoices: [] } as any);
  const serverSnap = buildWorkspacePayload({ invoices: [{ id: id1, invoiceNumber: 'MT/26-27/0001' }] } as any);
  const localSnap = buildWorkspacePayload({ invoices: [{ id: id2, invoiceNumber: 'MT/26-27/0002' }] } as any);
  const merged = overlayLocalChanges(baseline, serverSnap, localSnap).merged;
  ok('B6: a stale merge of two new invoices keeps both', (merged.invoices || []).length === 2, merged.invoices);
}

// ─────────────────────────────────────────────── B12: loading creates no records; suggestions are derived
{
  const { suggestedIgmJobs, suggestedSailingsFromJobs } = await import('./autoSuggestions');
  const jobs = [
    { id: 'J1', direction: 'IMPORT', jobType: 'Import', status: 'booked', vesselName: 'MSC ANNA', voyageNumber: 'V.012E', eta: '2026-12-30', hblNo: 'HB1', consigneeName: 'ACME', polCode: 'AEJEA', containers: [{ containerNumber: 'MSCU1234565' }] },
    { id: 'J2', direction: 'EXPORT', jobType: 'Export', status: 'booked', vesselName: 'MSC ANNA', voyageNumber: '012 E', etd: '2026-12-29', containers: [] },
  ];
  const snap = buildWorkspacePayload({ shipments: jobs, sailings: [], igmRecords: [] } as any);
  const before = JSON.stringify(snap);
  const sugIgm = suggestedIgmJobs(jobs as any[], [], [], []);
  const sugSail = suggestedSailingsFromJobs(jobs as any[], [], []);
  ok('B12: suggestions are computed, the snapshot is unchanged (payload before == after)', JSON.stringify(snap) === before && sugIgm.length >= 1 && sugSail.length === 1, { igm: sugIgm.length, sail: sugSail.length });
  ok('B12: "V.012E" and "012 E" are one suggested sailing', sugSail.length === 1 && sugSail[0].jobIds.length === 2, sugSail);
  ok('B12: a job already added to a voyage IGM (sourceJobIds) is not suggested again', suggestedIgmJobs(jobs as any[], [], [{ id: 'i1', consignments: [], sourceJobIds: ['J1'] } as any], []).length === 0);
  ok('B12: a sailing that exists is not suggested again', suggestedSailingsFromJobs(jobs as any[], [{ id: 's1', vesselName: 'MSC ANNA', voyageNo: '012E' }], []).length === 0);
  ok('B12: a sailing a colleague deleted is not suggested again', suggestedSailingsFromJobs(jobs as any[], [], [{ id: 's1', vesselName: 'MSC ANNA', voyageNo: '012E', deletedAt: '2026-12-01' }]).length === 0);
  const app = read('../context/AppContext.tsx');
  ok('B12: the per-browser auto-list flags are gone', !/maps_igm_autolisted|maps_sailing_autolisted/.test(app));
  ok('B12: the IGM and Sailing Hub screens show Suggested rows with an Add button', /data-igm-suggested/.test(read('../pages/manifests/ImportManifestPage.tsx')) && /data-sailing-suggested/.test(read('../pages/sailing-hub/SailingHubPage.tsx')));
}

// ─────────────────────────────────────────────── B11: company isolation in one browser
{
  const { readdirSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  // a fake browser store, set up before the module that reads it is loaded
  const store = new Map<string, string>();
  const fakeLocal: any = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null), setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); }, clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null,
    get length() { return store.size; },
  };
  const g: any = globalThis;
  const hadWindow = 'window' in g;
  g.window = g.window || { location: { reload() {} }, indexedDB: undefined };
  g.localStorage = fakeLocal;
  g.sessionStorage = g.sessionStorage || { removeItem() {}, getItem() { return null; }, setItem() {}, clear() {} };
  const tw = await import('./tenantWorkspace.ts?b11' as any).catch(() => import('./tenantWorkspace'));
  // company A worked in this browser
  for (const k of tw.WORKSPACE_DATA_KEYS) store.set(k, JSON.stringify([{ id: 'A-1', owner: 'company-A' }]));
  store.set('maps_branding_img:logo', 'data:image/png;base64,AAAA');
  store.set('maps_theme', 'dark');
  store.set(tw.WORKSPACE_DATA_STAMP_KEY, 'company-A');
  store.set(tw.WORKSPACE_OWNER_KEY, 'company-B'); // company B signs in
  tw.purgeForeignWorkspaceData();
  const leftover = [...store.keys()].filter(k => (store.get(k) || '').includes('company-A'));
  ok('B11: company B signs in after company A -> none of A\'s company keys are left', leftover.length === 0, leftover);
  ok('B11: opening balances, repositioning moves, users and the logo/seal/signature/letterhead keys are company keys',
    ['maps_opening_balances_v1', 'maps_repositioning_moves_v1', 'maps_users_v1', 'maps_firm_logo', 'maps_company_seal', 'maps_firm_signature', 'maps_firm_letterhead'].every(k => (tw.WORKSPACE_DATA_KEYS as string[]).includes(k)));
  ok('B11: the purge list = every company key (device settings are kept)', tw.WORKSPACE_DATA_KEYS.every((k: string) => (tw.SUPABASE_BACKED_DATA_KEYS as string[]).includes(k)) && store.get('maps_theme') === 'dark');
  // logout clears the company data too
  for (const k of tw.WORKSPACE_DATA_KEYS) store.set(k, '[]');
  tw.clearWorkspaceBrowserData();
  ok('B11: clearWorkspaceBrowserData removes every company key', tw.WORKSPACE_DATA_KEYS.every((k: string) => !store.has(k)));
  ok('B11: a login whose creation date cannot be read does not open the demo workspace', tw.isLegacyAccount({ created_at: 'not a date' }) === false && tw.workspaceOwnerForUser({ id: 'u-9', email: 'x@y.in', created_at: '' }) === 'u-9');
  const app = read('../context/AppContext.tsx');
  ok('B11: logout clears the company data from the browser and starts a fresh page', /const logout = async[\s\S]{0,2500}clearWorkspaceBrowserData\(\);[\s\S]{0,400}window\.location\.replace\('\/login'\)/.test(app));
  ok('B11: logout saves first and asks before unsaved changes are dropped', /const logout = async[\s\S]{0,900}runWorkspaceSaveRef\.current\(\)[\s\S]{0,400}!\(await askYesNo\(/.test(app));
  if (!hadWindow) { delete g.window; }

  // every built-in sample list is covered by the demo filter
  const iso = await import('./workspaceIsolation');
  const idx = iso.getDemoRecordIndex();
  let allStripped = true;
  const missed: string[] = [];
  for (const [field, m] of Object.entries(idx)) {
    const [demoId] = [...m.keys()];
    if (!demoId) continue;
    const snap: any = { [field]: [{ id: demoId }, { id: newRealId(), name: 'Real' }] };
    const clean = iso.stripDemoRecordsFromSnapshot(snap);
    if (clean[field].length !== 1 || clean[field][0].id === demoId) { allStripped = false; missed.push(field); }
  }
  ok('B11: the demo filter removes the demo records from every collection that has samples', allStripped && Object.keys(idx).length >= 28, missed);
  const seeded = [...app.matchAll(/seed\((?:MOCK_|EXTRA_|PHASE3_|DEFAULT_)([A-Z0-9_]+)\)/g)].map(m => m[0].slice(5, -1));
  const isoSrc = read('./workspaceIsolation.ts');
  const notCovered = [...new Set(seeded)].filter(n => n !== 'DEFAULT_CHARGE_MASTER' && !isoSrc.includes(n));
  ok('B11: every sample list AppContext seeds is in the demo filter (Charge Master exempt on purpose)', notCovered.length === 0, notCovered);
  // a REAL record that shares a demo id (older VGM ids were VGM-2026-001...) is kept
  const demoVgmId = [...idx.vgmDeclarations.keys()][0];
  const realVgm = { id: demoVgmId, containerNumber: 'ZZZU0000001', vgmNumber: 'MT/VGM/26-27/0001' };
  ok('B11: a real VGM that shares a demo id is NOT hidden', iso.stripDemoRecordsFromSnapshot({ vgmDeclarations: [realVgm] } as any).vgmDeclarations.length === 1);
  ok('B11: the sample Charge Master is for the demo company only', /return seed\(DEFAULT_CHARGE_MASTER\)/.test(app));
  const cc = read('../pages/container-control/ContainerControlPage.tsx');
  ok('B11: the CFS sample tariffs show only to the demo company, labelled "Examples (not used)"', /cfsSamples = isNewTenantWorkspace\(\) \? \[\] : CFS_TARIFF_MASTER/.test(cc) && /Examples \(not used\)/.test(cc) && !/\{CFS_TARIFF_MASTER\.map/.test(cc));
  const acm = read('../components/container-control/AddContainerModal.tsx');
  ok('B11/R6: Add container assumes no CFS, no free days and no weight', !/useState\('cfs-allcargo-mun'\)|useState\(7\)|\|\| 24000/.test(acm));

  // B1: every browser key used anywhere in src is listed as company data, device-only, or sign-in
  const files: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(f) && !/\.test\.ts$/.test(f)) files.push(p); } };
  walk(new URL('..', import.meta.url).pathname);
  const used = new Set<string>();
  for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(/['"`](maps_[a-zA-Z0-9_]+)/g)) used.add(m[1]);
  const known = new Set([...tw.WORKSPACE_DATA_KEYS, ...tw.DEVICE_ONLY_KEYS, ...tw.LOGIN_SESSION_KEYS, ...tw.RETIRED_COMPANY_KEYS]);
  const unlisted = [...used].filter(k => !known.has(k) && !known.has(k.replace(/:$/, '')));
  ok('B1: every maps_* key used in src is listed (company data + device-only + sign-in keys)', unlisted.length === 0, unlisted);
  const unusedCompany = tw.WORKSPACE_DATA_KEYS.filter((k: string) => !used.has(k));
  ok('B1: every listed company key is really used', unusedCompany.length === 0, unusedCompany);
  // B13: every maps_* key is written through the safe helpers (a full or corrupt browser store never breaks a click)
  const rawWrites = files.filter(f => !/safeStorage\.ts$/.test(f)).flatMap(f => (readFileSync(f, 'utf8').match(/localStorage\.setItem\('maps_[a-zA-Z0-9_]+'/g) || []).map(m => `${f.split('/src/')[1]}: ${m}`));
  ok('B13: no direct localStorage.setItem of a maps_* key outside the safe helpers', rawWrites.length === 0, rawWrites);
  const rawParses = files.flatMap(f => (readFileSync(f, 'utf8').match(/^(?!.*try).*JSON\.parse\(localStorage\.getItem\('maps_[^)]*\)/gm) || []).map(m => `${f.split('/src/')[1]}: ${m.trim().slice(0, 80)}`));
  ok('B13: no unguarded JSON.parse of a maps_* key', rawParses.length === 0, rawParses);
}

// ─────────────────────────────────────────────── B9 / B10: one firm profile, images by path
{
  const fp = await import('./firmProfile');
  const sync = await import('./workspaceSync');
  // user 1 changes the bank; user 2 still has an old copy in their own login account
  const user1Profile = fp.toStorableFirmProfile({ legalName: 'Acme Logistics', gstin: '24ABCDE1234F1Z5', bankAccounts: [{ id: 'b2', bankName: 'ICICI', accountNumber: '000401000123' }] });
  const store = new sync.InMemoryWorkspaceStore();
  store.save('T', sync.buildWorkspacePayload({ firmProfile: user1Profile } as any), null);
  const loaded = store.load('T')!.payload.firmProfile;
  const user2Screen = { legalName: 'Acme Logistics', gstin: '24ABCDE1234F1Z5', bankAccounts: [{ id: 'b1', bankName: 'HDFC (old copy)', accountNumber: '111' }] };
  ok('B9: the old profile in a login account is not copied once the company has a profile',
    fp.allowLoginProfileCopy({ snapshotLoaded: true, snapshotProfile: loaded, alreadyCopied: false }) === false);
  ok('B9: the one-time copy is allowed only while the company has no profile, and only once',
    fp.allowLoginProfileCopy({ snapshotLoaded: true, snapshotProfile: {}, alreadyCopied: false }) === true
    && fp.allowLoginProfileCopy({ snapshotLoaded: true, snapshotProfile: {}, alreadyCopied: true }) === false
    && fp.allowLoginProfileCopy({ snapshotLoaded: false, snapshotProfile: null, alreadyCopied: false }) === false);
  const m = fp.mergeFirmProfileFromSnapshot(user2Screen, loaded)!;
  ok('B9: user 2 (stale login copy) loads and sees user 1\'s bank', m.firm.bankAccounts.length === 1 && m.firm.bankAccounts[0].bankName === 'ICICI');
  const app = read('../context/AppContext.tsx');
  // both sign-in paths: setAuthSession (sign-in) and applyAuthenticatedSession (page load, token refresh, focus, keep-alive)
  const sliceFrom = (name: string) => app.slice(app.indexOf(name), app.indexOf(name) + 3200);
  const sessionPaths = [sliceFrom('const setAuthSession = '), sliceFrom('const applyAuthenticatedSession = ')];
  ok('B9: a sign-in or token refresh never changes the firm profile (it only remembers the login)',
    sessionPaths.every(p => !/applyFirmAndBrandingFromAuthUser\(|setFirmDetails\(|copyFirmFromLoginOnce\(/.test(p) && /loginUserRef\.current = /.test(p)));
  const copyCalls = [...app.matchAll(/applyFirmAndBrandingFromAuthUser\(authUser\)/g)].length;
  ok('B9: the login account profile is read only by the one-time copy', copyCalls === 1 && /const copyFirmFromLoginOnce = \(\) => \{[\s\S]{0,400}applyFirmAndBrandingFromAuthUser\(authUser\)/.test(app));
  ok('B9: the snapshot profile is applied through the shared merge (images by path)', /mergeFirmProfileFromSnapshot\(firmDetailsRef\.current as any, snapProfile, localImageCache, cachedBrandingImage\)/.test(app));
  ok('B9: a browser copy (IndexedDB) never replaces the company profile once loaded', /if \(snapshotFirmAppliedRef\.current\) return;/.test(app));
  const brand = read('../services/brandingService.ts');
  ok('B9: the firm profile is no longer written into a login account', !/auth\.updateUser/.test(brand));
  ok('B9: the tenants row gets only names, GSTIN, PAN and IEC',
    JSON.stringify(Object.keys(fp.tenantRowColumns({ legalName: 'A', gstin: 'G', bankAccounts: [] })!)) === JSON.stringify(['legal_name', 'trade_name', 'gstin', 'pan', 'iec'])
    && fp.tenantRowColumns({ bankAccounts: [{ id: 'b' }] }) === null);
  const st = read('../pages/settings/SettingsPage.tsx');
  ok('B9: Settings says "Saved" only after the company copy is saved', /const saved = await saveCompanyNow\(\);[\s\S]{0,300}if \(saved\.ok\)/.test(st) && /const bankSynced = await saveCompanyNow\(\);/.test(st) && !/saveBrandingTaglineToSupabase/.test(st));
  ok('B9: the firm form is not overwritten while typing; a colleague change offers "Reload values"',
    /if \(!firmFormDirty\) fillFirmForm\(v\);\s*else setFirmServerChanged\(true\);/.test(st) && /data-colleague-changed="firm"/.test(st));
  ok('B9: every field of the firm form is compared (credit days, jurisdiction, MTO, VGM officer...)',
    ['defaultCreditDays', 'lawJurisdiction', 'customsBrokerLicence', 'mtoExpiryDate', 'vgmOfficerName', 'quoteValidityDays', 'imdgAmendment', 'trackingBaseUrl'].every(k => new RegExp(`const firmFormOf[\\s\\S]{0,1500}${k}:`).test(st)));

  // B10: images by path
  const cache = new Map<string, string>([['T/branding/seal-1.png', 'data:image/png;base64,SEAL_A']]);
  const byPath = (p: string) => cache.get(p) || '';
  const legacy = { sealUrl: 'data:image/png;base64,OLD_BROWSER_COPY' };
  ok('B10: seal path A cached -> A', fp.resolveFirmImage({ sealPath: 'T/branding/seal-1.png' }, 'seal', byPath, legacy) === 'data:image/png;base64,SEAL_A');
  ok('B10: the company replaced the seal (path B, not fetched yet) -> never the old copy A', fp.resolveFirmImage({ sealPath: 'T/branding/seal-2.png' }, 'seal', byPath, legacy) === '');
  cache.set('T/branding/seal-2.png', 'data:image/png;base64,SEAL_B');
  ok('B10: once B is fetched -> B\'s image', fp.resolveFirmImage({ sealPath: 'T/branding/seal-2.png' }, 'seal', byPath, legacy) === 'data:image/png;base64,SEAL_B');
  ok('B10: a company with no saved image still shows the old copy in this browser', fp.resolveFirmImage({}, 'seal', byPath, legacy) === 'data:image/png;base64,OLD_BROWSER_COPY');
  const merged = fp.mergeFirmProfileFromSnapshot({ logoUrl: 'data:image/png;base64,OLD_LOGO' }, { gstin: 'G', bankAccounts: [{ id: 'b' }], logoPath: 'T/branding/logo-9.png', sealPath: 'T/branding/seal-2.png' }, { logoUrl: 'data:image/png;base64,OLD_LOGO' }, byPath)!;
  ok('B10: loading the company profile replaces the logo and seal this browser had', merged.firm.logoUrl === '' && merged.sealUrl === 'data:image/png;base64,SEAL_B');
  ok('B10: the seal is not copied into the login record any more', !/companySeal: seal \|\| undefined/.test(app) && !/companySeal: baseUser\?\.companySeal/.test(app));
  ok('B10: the seal follows the company profile on every load (not only when none is set)', /setCompanySealState\(mergedProfile\.sealUrl \|\| null\)/.test(app));
  ok('B10: pictures this browser lacks are fetched by path (short-lived signed link)', /fetchMissingFirmImages\(snapProfile\)/.test(app) && /createSignedUrl\(path, 300\)/.test(brand));
  const pm = read('../components/common/PrintModal.tsx');
  ok('B10/H1: prints take company images through firmImage(kind)', /firmImage\(firmDetails as any, 'logo'\)/.test(pm) && /firmImage\(firmDetails as any, 'seal'\)/.test(pm) && !/readCachedBrandingAsset/.test(pm));
  ok('B10: a seal put in from the HBL print or Account settings is saved for the company', /uploadCompanySeal\(file\)/.test(pm) && /uploadCompanySeal\(file\)/.test(read('../components/common/AccountSettingsModal.tsx')) && !/setCompanySeal\(dataUrl\)/.test(pm));
}

console.log(`\nfix11-b: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
