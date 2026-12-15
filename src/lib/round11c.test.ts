/**
 * Round 11c: everything that must be right before sales demos and customer trials.
 *
 * Pure rules are tested directly. Wiring that cannot run without a browser or a Supabase project (React screens, SQL,
 * the edge function) is checked as source text, in the same style as the Round 8 to 11 tests.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const ws = await import('./workspaceSync.ts');

// ════════════════════════════════════════════════════════════════════════════════════════════
// PART A: DATA SAFETY
// ════════════════════════════════════════════════════════════════════════════════════════════

const rec = (id: string, extra: Record<string, any> = {}) => ({ id, ...extra });

test('A1(a): nothing is saved on page load, even when this browser holds a different (older) copy', () => {
  const tracker = new ws.WorkspaceSyncTracker();
  // Before the latest copy is loaded: never
  assert.equal(tracker.decide(ws.workspaceSignature({ shipments: [rec('S1')] })), 'not-loaded');
  // The latest copy was loaded and applied; the first look at the screen is the starting point
  tracker.markLoaded('7');
  assert.equal(tracker.decide(ws.workspaceSignature({ shipments: [rec('S1'), rec('S2')] })), 'unchanged');
  // The page changes things on its own while nobody touched it (old-data backfills, timers): never saved
  assert.equal(tracker.decide(ws.workspaceSignature({ shipments: [rec('S1'), rec('S2', { backfilled: true })] })), 'no-user-change');
  assert.equal(tracker.decide(ws.workspaceSignature({ shipments: [rec('S1'), rec('S2', { backfilled: true })] })), 'unchanged');
});

test('A1(a): a save happens only after a person used the page and something really changed', () => {
  const tracker = new ws.WorkspaceSyncTracker();
  tracker.markLoaded('3', ws.workspaceSignature({ shipments: [rec('S1')], hbls: [] }));
  assert.equal(tracker.decide(ws.workspaceSignature({ shipments: [rec('S1')], hbls: [] })), 'unchanged');
  tracker.noteUserActivity();
  assert.equal(tracker.decide(ws.workspaceSignature({ shipments: [rec('S1')], hbls: [] })), 'unchanged', 'a click alone saves nothing');
  const changed = ws.workspaceSignature({ shipments: [rec('S1'), rec('S2')], hbls: [] });
  assert.equal(tracker.decide(changed), 'save');
  assert.deepEqual(ws.changedCollections(ws.workspaceSignature({ shipments: [rec('S1')], hbls: [] }), changed), ['shipments']);
  tracker.markSaved('4', changed);
  assert.equal(tracker.baseVersion, '4');
  assert.equal(tracker.decide(changed), 'unchanged', 'after a save the same data is not saved again');
});

test('A1(a): after the latest data is reloaded the activity flag starts again (no save for the reload itself)', () => {
  const tracker = new ws.WorkspaceSyncTracker();
  tracker.markLoaded('1', ws.workspaceSignature({ shipments: [rec('S1')] }));
  tracker.noteUserActivity();
  assert.equal(tracker.userActive, true);
  tracker.markLoaded('2'); // reload after a refused save
  assert.equal(tracker.userActive, false);
  assert.equal(tracker.decide(ws.workspaceSignature({ shipments: [rec('S1'), rec('S9')] })), 'unchanged');
});

test('A1(a): AppContext no longer upserts the snapshot on every state change or page load', () => {
  const ctx = read('../context/AppContext.tsx');
  assert.ok(!/saveWorkspaceSnapshotToSupabase/.test(ctx), 'the old last-write-wins save is gone');
  assert.match(ctx, /saveWorkspaceStateChecked\(/);
  assert.match(ctx, /tracker\.decide\(sig\) !== 'save'/);
  assert.match(ctx, /noteUserActivity/);
  const svc = read('../services/supabaseSyncService.ts');
  assert.ok(!/\.upsert\(\s*\{\s*tenant_id: tenantKey/.test(svc), 'no tenant_id upsert (last write wins) remains');
  assert.match(svc, /\.eq\('version', Number\(baseVersion\)\)/);
});

test('A1(b): a save based on an older version is refused and the stored data is untouched', () => {
  const store = new ws.InMemoryWorkspaceStore();
  assert.deepEqual(store.save('ACME', { shipments: [rec('S1')] }, null), { ok: true, version: '1' });
  const second = store.save('ACME', { shipments: [rec('S1'), rec('S2')] }, 1);
  assert.deepEqual(second, { ok: true, version: '2' });
  const old = store.save('ACME', { shipments: [rec('S1')] }, 1); // still based on version 1
  assert.deepEqual(old, { ok: false, reason: 'stale' });
  assert.equal(store.load('ACME')!.payload.shipments.length, 2, 'S2 survived');
  // A first save for a company that already has a row is also refused
  assert.deepEqual(store.save('ACME', { shipments: [] }, null), { ok: false, reason: 'stale' });
  assert.equal(ws.STALE_SAVE_MESSAGE, 'Someone else changed this, please re-check and save again.');
});

test('A2: two browsers holding old copies cannot erase each other\'s records', () => {
  const store = new ws.InMemoryWorkspaceStore();
  store.save('ACME', { shipments: [rec('S1')], invoices: [] }, null);

  // Both open the page: both hold version 1
  const a = { version: store.load('ACME')!.version, data: store.load('ACME')!.payload };
  const b = { version: store.load('ACME')!.version, data: store.load('ACME')!.payload };

  // A creates an invoice and saves: accepted
  a.data.invoices.push(rec('INV-A'));
  const saveA = store.save('ACME', a.data, a.version);
  assert.equal(saveA.ok, true);

  // B (older copy) adds a shipment and tries to save: refused, nothing is overwritten
  b.data.shipments.push(rec('S2'));
  const saveB = store.save('ACME', b.data, b.version);
  assert.deepEqual(saveB, { ok: false, reason: 'stale' });
  assert.deepEqual(store.load('ACME')!.payload.invoices.map((i: any) => i.id), ['INV-A'], "A's invoice is still there");

  // B reloads the latest (as the app does), re-does the change and saves again: both survive
  const latest = store.load('ACME')!;
  latest.payload.shipments.push(rec('S2'));
  assert.equal(store.save('ACME', latest.payload, latest.version).ok, true);
  const final = store.load('ACME')!.payload;
  assert.deepEqual(final.shipments.map((s: any) => s.id).sort(), ['S1', 'S2']);
  assert.deepEqual(final.invoices.map((i: any) => i.id), ['INV-A']);
});

test('A2: the old last-write-wins save would have lost the first browser\'s record (why the check exists)', () => {
  let stored: any = { invoices: [] };
  const lastWriteWins = (payload: any) => { stored = JSON.parse(JSON.stringify(payload)); };
  const a = JSON.parse(JSON.stringify(stored));
  const b = JSON.parse(JSON.stringify(stored));
  a.invoices.push(rec('INV-A'));
  lastWriteWins(a);
  b.shipments = [rec('S2')];
  lastWriteWins(b);
  assert.equal(stored.invoices?.length ?? 0, 0, 'old behaviour: INV-A was wiped');
});

test('A1(b): the version rule is also enforced inside the database', () => {
  const sql = read('../../supabase/migrations/20261217000001_round11c_data_safety.sql');
  assert.match(sql, /add column if not exists version bigint not null default 1/);
  assert.match(sql, /new\.version is distinct from old\.version \+ 1/);
  assert.match(sql, /workspace_stale/);
  assert.match(sql, /before update on public\.tenant_workspace_state/);
});

test('A1(b): the app reloads the latest data and shows the exact message when a save is refused', () => {
  const ctx = read('../context/AppContext.tsx');
  assert.match(ctx, /res\.reason === 'stale'/);
  assert.match(ctx, /loadLatestWorkspaceRef\.current\('stale'\)/);
  assert.match(ctx, /showToast\('warning', STALE_SAVE_TITLE, STALE_SAVE_MESSAGE\)/);
});

test('A1(c): the audit log is not part of the saved snapshot and is not written there', () => {
  const payload = ws.buildWorkspacePayload({ shipments: [rec('S1')], auditLogs: [rec('aud-1')], currentUser: { name: 'x' } });
  assert.ok(!('auditLogs' in payload));
  assert.ok(!('currentUser' in payload));
  assert.ok('shipments' in payload);
  assert.ok(!(ws.WORKSPACE_COLLECTION_KEYS as readonly string[]).includes('auditLogs'));
});

test('A1(c)/A2: audit rows are never lost: an insert is idempotent and there is no update or delete', () => {
  const audit = new ws.InMemoryAuditStore();
  const item = (id: string, action: string) => ({ id, timestamp: '15 Dec 2026 18:07 IST', user: 'Utsav', action, module: 'Users & Roles', entityId: 'a@b.co', details: 'd' });
  const row = (id: string, action: string, tenant = 'ACME') => ws.auditItemToRow(item(id, action), { tenantId: tenant, userId: 'u1', userRole: 'super_admin' });
  assert.equal(audit.insert(row('aud-1', 'Created User Login')), 'inserted');
  assert.equal(audit.insert(row('aud-1', 'SOMETHING ELSE')), 'duplicate', 'the same id never replaces a stored row');
  assert.equal(audit.list('ACME')[0].action, 'Created User Login');
  assert.equal(typeof (audit as any).update, 'undefined');
  assert.equal(typeof (audit as any).delete, 'undefined');
  // another company's rows are separate
  audit.insert(row('aud-1', 'Other company', 'OTHER'));
  assert.equal(audit.list('ACME').length, 1);
  assert.equal(audit.list('OTHER').length, 1);
});

test('A2: a browser with an old audit list and the database list are merged, never reduced', () => {
  const mk = (id: string, ts: string) => ({ id, timestamp: ts, user: 'u', action: 'a', module: 'm', entityId: 'e', details: 'd' });
  const local = [mk('aud-1', '15 Dec 2026 17:00 IST'), mk('aud-local-only', '15 Dec 2026 17:30 IST')];
  const remote = [mk('aud-1', '15 Dec 2026 17:00 IST'), mk('aud-login', '15 Dec 2026 18:07 IST')];
  const merged = ws.mergeAuditRows(local, remote);
  assert.deepEqual(merged.map(m => m.id), ['aud-login', 'aud-local-only', 'aud-1'], 'union, newest first');
  assert.ok(['aud-1', 'aud-login', 'aud-local-only'].every(id => merged.some(m => m.id === id)));
  // the 6:07 PM "Created User Login" row survives an empty / old copy
  assert.ok(ws.mergeAuditRows([], remote).some(m => m.id === 'aud-login'));
  assert.ok(ws.mergeAuditRows(local, []).some(m => m.id === 'aud-local-only'));
});

test('A1(c): rows that could not be stored yet are kept in the retry list and removed only once stored', () => {
  const r = (id: string) => ws.auditItemToRow({ id, timestamp: '15 Dec 2026 18:07 IST', user: 'u', action: 'a', module: 'm', entityId: 'e', details: 'd' }, { tenantId: 'ACME' });
  let q = ws.enqueueAuditRows([], [r('a'), r('b')]);
  q = ws.enqueueAuditRows(q, [r('b'), r('c')]);
  assert.deepEqual(q.map(x => x.event_id), ['a', 'b', 'c'], 'no duplicates');
  q = ws.dequeueAuditRows(q, ['a', 'c']);
  assert.deepEqual(q.map(x => x.event_id), ['b'], 'only stored rows leave the list');
});

test('A1(c): audit event ids are unique even within the same millisecond', () => {
  const ids = new Set(Array.from({ length: 500 }, () => ws.newAuditEventId()));
  assert.equal(ids.size, 500);
});

test('A1(c): the audit table is insert-only in SQL, migrates existing rows, and the screen reads from it', () => {
  const sql = read('../../supabase/migrations/20261217000001_round11c_data_safety.sql');
  assert.match(sql, /create table if not exists public\.tenant_audit_events/);
  assert.match(sql, /constraint tenant_audit_events_unique_event unique \(tenant_id, event_id\)/);
  assert.match(sql, /revoke all on table public\.tenant_audit_events from anon, authenticated/);
  assert.match(sql, /grant select, insert on table public\.tenant_audit_events to authenticated/);
  assert.ok(!/for update|for delete/i.test(sql.replace(/--.*$/gm, '').match(/create policy[\s\S]*?;/g)?.join('\n') || ''), 'no update/delete policy');
  assert.match(sql, /before update on public\.tenant_audit_events/);
  assert.match(sql, /before delete on public\.tenant_audit_events/);
  assert.match(sql, /payload -> 'auditLogs'/, 'existing audit rows are copied from the snapshots');
  assert.match(sql, /on conflict \(tenant_id, event_id\) do nothing/);
  const ctx = read('../context/AppContext.tsx');
  assert.match(ctx, /fetchAuditEvents\(owner\)/);
  assert.match(ctx, /mergeAuditRows\(prev, remote\)/);
  assert.ok(!/setAuditLogs\(prev => \[(audit|result\.auditLog), \.\.\.prev\]\)/.test(ctx), 'every audit row goes through appendAuditItem');
  const svc = read('../services/supabaseSyncService.ts');
  assert.match(svc, /from\('tenant_audit_events'\)/);
  assert.ok(!/from\('tenant_audit_events'\)\s*\.(update|delete)/.test(svc), 'the app never updates or deletes audit rows');
});

test('A1(c): the admin-users function writes audit rows for every user action, with the id the screen uses', () => {
  const fn = read('../../supabase/functions/admin-users/index.ts');
  assert.match(fn, /tenant_audit_events/);
  assert.match(fn, /ignoreDuplicates: true/);
  for (const a of ['Created User Login', 'Reset User Password', 'Changed User Role', 'Changed User Branch', 'Changed User Email']) {
    assert.ok(fn.includes(`'${a}'`), `${a} is audited by the function`);
  }
  assert.match(fn, /Deactivated User/);
  const svc = read('../services/adminUserService.ts');
  assert.match(svc, /auditEventId/);
  const ctx = read('../context/AppContext.tsx');
  assert.match(ctx, /res\.auditEventId\);\n\s+showToast\('success', 'Login Created'/);
});

// ════════════════════════════════════════════════════════════════════════════════════════════
// PART B: fails from the fix 1 retest
// ════════════════════════════════════════════════════════════════════════════════════════════

const md = await import('./manifestDocs.ts');
const pm = await import('./manifestPrintModels.ts');
const ih = await import('./igmHeader.ts');
const vc = await import('./vgmCalc.ts');
const doJobs = await import('./doJobPicker.ts');
const pl = await import('./portList.ts');

const NOW = new Date(2026, 11, 15, 12, 0, 0); // 15-Dec-2026
const pctx = (over: any = {}) => ({ firm: { tradeName: 'Acme Logistics', legalName: 'Acme Logistics Pvt Ltd' }, logoUrl: '', docPrefix: 'ACM', fy: '26-27', now: NOW, ...over });

test('B1: a typed Line IGM number shows "Line IGM no. received", never Filed / FILED PRE-ARRIVAL / LODGED', () => {
  const received = md.igmFilingView({ status: 'Filed', lodgmentRef: '2612345' });
  assert.equal(received.state, 'line-igm-received');
  assert.equal(received.label, 'Line IGM no. received');
  assert.doesNotMatch(`${received.banner} ${received.tile} ${received.label}`, /FILED PRE-ARRIVAL|LODGED|✓ FILED/);
  const none = md.igmFilingView({ status: 'Filed', lodgmentRef: '' });
  assert.equal(none.state, 'draft');
  assert.equal(none.label, 'Draft / Not filed');
  // Even an arrived vessel does not turn a typed number into "FILED"
  assert.doesNotMatch(md.igmFilingView({ status: 'Filed', lodgmentRef: '2612345', arrivedAlready: true }).banner, /FILED PRE-ARRIVAL|✓ FILED/);
  const m = pm.buildIgmPrintModel({ vesselName: 'MSC ALPHA', status: 'Filed', lodgmentRef: '2612345', lines: [] }, pctx());
  assert.equal(m.filing.state, 'line-igm-received');
  const src = read('../pages/manifests/ImportManifestPage.tsx');
  const page = src.replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(page, /FILED PRE-ARRIVAL/, 'the screen has no hard-coded filed wording');
});

test('B2: IGM Box 5 never falls back to the company home port; blank + red flag when no origin port', () => {
  const sources = {
    mbls: [], shipments: [{ id: 'S5', jobType: 'Import', mblNo: 'MBL1', podCode: 'INMUN', podName: 'Mundra', polCode: 'INMUN', polName: 'Mundra' }],
  };
  const rec = { vesselVoyage: 'MSC ALPHA V.650W', consignments: [{ mblNumber: 'MBL1' }] };
  const h = ih.resolveIgmHeader(rec as any, sources as any);
  assert.equal(h.polCode, '', 'Mundra as port of loading for a Mundra import is rejected');
  assert.equal(h.polMissing, true);
  // An Indian POL on the job is never the last foreign port
  const indian = ih.resolveIgmHeader(rec as any, { mbls: [], shipments: [{ ...sources.shipments[0], polCode: 'INNSA', polName: 'Nhava Sheva' }] } as any);
  assert.equal(indian.polMissing, true);
  // An origin port saved on the import job is used
  const withOrigin = ih.resolveIgmHeader(rec as any, { mbls: [], shipments: [{ ...sources.shipments[0], originPortCode: 'LKCMB', originPortName: 'Colombo' }] } as any);
  assert.equal(withOrigin.polCode, 'LKCMB');
  assert.equal(withOrigin.polMissing, false);
  // The origin saved on the IGM record itself wins
  const onRecord = ih.resolveIgmHeader({ ...rec, originPortCode: 'OMSOH', originPortName: 'Sohar' } as any, sources as any);
  assert.equal(onRecord.polCode, 'OMSOH');
  // The print shows a red flag when it is blank
  const model = pm.buildIgmPrintModel({ vesselName: 'MSC ALPHA', originMissing: true, lines: [] }, pctx());
  assert.equal(model.polMissing, true);
  const print = read('../components/common/prints/IgmPrint.tsx');
  assert.match(print, /Port of loading missing/);
  assert.match(print, /igm-pol-missing/);
  // The booking form has an origin port for imports and stores it on the job
  const modal = read('../pages/shipments/CreateShipmentModal.tsx');
  assert.match(modal, /originPortCode/);
  assert.match(modal, /Origin Port \(Port of Loading, overseas\)/);
});

test('B3: IGM ETA is a real date: read from the pasted vessel line and used for the 30-day inbound count', () => {
  const iso = md.igmEtaIso({ vesselName: 'MSC ALPHA V.650W - ETA MUNDRA 19-DEC-2026' });
  assert.equal(iso, '2026-12-19');
  assert.equal(md.igmEtaIso({ etaDate: '2026-12-19' }), '2026-12-19');
  assert.equal(md.igmEtaIso({ eta: '19-Dec-2026' }), '2026-12-19');
  assert.equal(md.igmEtaIso({ vesselName: 'MSC ALPHA' }), '', 'no date in the text -> no date, never invented');
  assert.equal(md.arrivesWithinDays('2026-12-19', NOW, 30), true, 'a vessel arriving 19 Dec counts as inbound on 15 Dec');
  assert.equal(md.arrivesWithinDays('2027-02-01', NOW, 30), false);
  assert.equal(md.arrivesWithinDays('2026-12-10', NOW, 30), false, 'already arrived');
  assert.equal(md.arrivesWithinDays('', NOW, 30), false);
  const src = read('../pages/manifests/ImportManifestPage.tsx');
  assert.match(src, /arrivesWithinDays\(/);
  assert.match(read('./igmLine.ts'), /etaDate: igmEtaIso\(|etaDate,/);
  assert.match(src, /buildIgmRecordFromLine\(/);
  assert.match(read('../types/v4Types.ts'), /etaDate\?: string/);
});

test('B4: the VGM list uses the same ISO container limits as the certificate', () => {
  const page = read('../pages/vgm/VgmPage.tsx');
  assert.ok(!/Max \{v\.maxGrossKg/.test(page), 'the list no longer prints the stored max gross');
  assert.match(page, /resolveContainerLimits\(\{\s*isoCode: getEquipmentSpec\(v\.equipmentType\)\.isoCode/);
  assert.match(page, /rowLimits\.maxGrossKg/);
  // 40'HC is 45G1: 32,560 kg, not 30,480
  assert.equal(vc.resolveContainerLimits({ equipmentType: "40'HC" }).maxGrossKg, 32560);
  assert.equal(vc.resolveContainerLimits({ equipmentType: "20'GP" }).maxGrossKg, 30480);
  // The certificate and the list resolve the same figure for the same container
  const cert = pm.buildVgmPrintModel({ containerNumber: 'MSKU2345619', equipmentType: "40'HC", cargoWeightKg: 20000, tareWeightKg: 3950 }, pctx());
  assert.equal(cert.maxGrossKg, vc.resolveContainerLimits({ equipmentType: "40'HC", tareKg: 3950 }).maxGrossKg);
});

test('B5: VGM Method 1 keeps the weighed reading and warns when it differs from cargo + dunnage + tare; Method 2 keeps the sum', () => {
  const m1 = vc.resolveVgmTotal({ method: 'METHOD_1', weighbridgeReadingKg: 29430, cargoKg: 24900, dunnageKg: 100, tareKg: 3950 });
  assert.equal(m1.totalKg, 29430, 'the weighed figure is the VGM');
  assert.equal(m1.calculatedKg, 28950);
  assert.equal(m1.differs, true);
  assert.equal(m1.differsByKg, 480);
  assert.match(vc.vgmDifferenceNote(m1), /480/);
  const same = vc.resolveVgmTotal({ method: 'METHOD_1', weighbridgeReadingKg: 28950, cargoKg: 24900, dunnageKg: 100, tareKg: 3950 });
  assert.equal(same.differs, false);
  assert.equal(vc.vgmDifferenceNote(same), '');
  const m2 = vc.resolveVgmTotal({ method: 'METHOD_2', weighbridgeReadingKg: 29430, cargoKg: 24900, dunnageKg: 100, tareKg: 3950 });
  assert.equal(m2.totalKg, 28950, 'Method 2 is the calculated sum, a stray reading is ignored');
  assert.equal(m2.differs, false);
  // Nothing to compare until a cargo figure exists: no "differs by 3,950" on an empty form
  assert.equal(vc.resolveVgmTotal({ method: 'METHOD_1', weighbridgeReadingKg: 29430, tareKg: 3950 }).differs, false);
  // Even a 1 kg difference is flagged
  assert.equal(vc.resolveVgmTotal({ method: 'METHOD_1', weighbridgeReadingKg: 28951, cargoKg: 24900, dunnageKg: 100, tareKg: 3950 }).differs, true);

  // The certificate prints the weighed figure and the amber note
  const cert = pm.buildVgmPrintModel({
    containerNumber: 'MSKU2345619', equipmentType: "40'HC", method: 'METHOD_1', weighbridgeReadingKg: 29430,
    cargoWeightKg: 24900, dunnageWeightKg: 100, tareWeightKg: 3950,
  }, pctx());
  assert.equal(cert.totalVgmKg, 29430);
  assert.equal(cert.calculatedKg, 28950);
  assert.equal(cert.weighedDiffers, true);
  const sumCert = pm.buildVgmPrintModel({ containerNumber: 'MSKU2345619', equipmentType: "40'HC", method: 'METHOD_2', cargoWeightKg: 24900, dunnageWeightKg: 100, tareWeightKg: 3950 }, pctx());
  assert.equal(sumCert.totalVgmKg, 28950);
  assert.equal(sumCert.weighedDiffers, false);
  assert.match(read('../components/common/prints/VgmPrint.tsx'), /vgm-weighed-note/);

  const page = read('../pages/vgm/VgmPage.tsx');
  assert.match(page, /weighbridgeReadingKg: method === 'METHOD_1' \? computedVgmKg : undefined/);
  assert.ok(!/Math\.max\(0, computedVgmKg - /.test(page), 'cargo is no longer back-solved to hide a difference');
  assert.match(page, /resolveVgmTotal\(/);
});

test('B6: the DO number hint comes from the shared numbering rule and the company prefix, never MAPSDO', () => {
  // The company's own document prefix is DOC (VGM / EGM / IGM), the DO series was auto-derived as MAPSDO
  const cfg = { doPrefix: 'MAPSDO', docPrefix: 'DOC', doNextSeq: 1 };
  assert.equal(doJobs.doNumberHint(cfg, true), 'DOCDO1');
  assert.doesNotMatch(doJobs.doNumberHint(cfg, true), /MAPS/);
  assert.equal(doJobs.doNumberHint({ doPrefix: 'ACM', docPrefix: 'DOC', doNextSeq: 7 }, true), 'ACM7', "the company's own DO prefix wins");
  assert.equal(doJobs.doNumberHint({ doPrefix: '', docPrefix: 'DOC', doNextSeq: 2 }, true), 'DOCDO2');
  assert.equal(doJobs.doNumberHint({ doNextSeq: 1 }, true), 'DO1', 'plain DO until a prefix is set');
  // Hint and the allocated number are the same function
  assert.equal(doJobs.buildDoNumber(cfg, true, 5), 'DOCDO5');
  assert.match(read('../context/AppContext.tsx'), /buildDoNumber\(cfg, NEW_TENANT, seq\)/);
  assert.match(read('../pages/delivery-orders/CreateDeliveryOrderModal.tsx'), /doNumberHint\(numberingConfig, isNewTenantWorkspace\(\)\)/);
  // The demo company keeps its own LANDO series
  assert.match(doJobs.doNumberHint({ doPrefix: 'LANDO', doNextSeq: 3632035 }, false), /^LANDOMUN3632035$/);
  assert.equal(md.isReservedDemoPrefix('MAPSDO'), true);
});

test('B2/C1: the shared port list finds the ports the brief names, by name or code', () => {
  const find = (q: string) => pl.searchPorts(q).map(p => p.code);
  assert.ok(find('Colombo').includes('LKCMB'));
  assert.ok(find('Sohar').includes('OMSOH'));
  assert.ok(find('Felixstowe').includes('GBFXT'));
  assert.ok(find('Antwerp').includes('BEANR'));
  assert.ok(find('Singapore').includes('SGSIN'));
  assert.ok(find('Jebel Ali').includes('AEJEA'));
  assert.ok(find('Kandla').includes('INIXY'));
  assert.ok(find('INIXY').includes('INIXY'), 'search by code');
  assert.ok(pl.searchPorts('Khodiyar').some(p => p.kind === 'ICD'), 'ICD Ahmedabad (Khodiyar) is in the list');
  assert.ok(pl.searchPorts('Tughlakabad').some(p => p.kind === 'ICD'));
  assert.ok(pl.getAllPorts().length >= 200);
  const codes = pl.getAllPorts().filter(p => p.code).map(p => `${p.code}|${p.kind}`);
  assert.equal(new Set(codes).size, codes.length, 'no duplicated code');
});

// ════════════════════════════════════════════════════════════════════════════════════════════
// PART C
// ════════════════════════════════════════════════════════════════════════════════════════════

const mf = await import('./mblForm.ts');
const dof = await import('./doForm.ts');
const hd = await import('./hblDuplicate.ts');
const jm = await import('./jobMarginView.ts');

test('C1: every screen that asks for a port uses the shared PortSelect, not a fixed list', () => {
  for (const f of [
    '../pages/shipments/CreateShipmentModal.tsx',
    '../pages/rates-quotes/QuotationPipelinePage.tsx',
    '../pages/mbl/RecordMblModal.tsx',
    '../pages/consolidation/ConsolidationPage.tsx',
    '../egm-filing/components/NewManifestModal.tsx',
    '../pages/delivery-orders/CreateDeliveryOrderModal.tsx',
  ]) {
    const src = read(f);
    assert.match(src, /PortSelect/, `${f} uses PortSelect`);
    assert.doesNotMatch(src, /MOCK_PORTS/, `${f} no longer reads the 16-port list`);
  }
  assert.doesNotMatch(read('../utils/quotationHelpers.ts'), /MOCK_PORTS|SEARCHABLE_UN_PORTS = \[/);
  assert.match(read('../components/common/PortSelect.tsx'), /excludeCountries/);
});

test('C1: an import booking never shows Mundra to Mundra: origin port must be overseas', () => {
  const modal = read('../pages/shipments/CreateShipmentModal.tsx');
  assert.match(modal, /originPortCode/);
  assert.match(modal, /countries=\{jobType === 'Import' \? \['IN'\] : undefined\}/, 'an import discharges at an Indian port');
  assert.match(modal, /countries=\{jobType === 'Export' \? \['IN'\] : undefined\}/, 'an export loads at an Indian port');
  // search is limited by country
  const overseas = pl.searchPorts('', pl.getAllPorts(), { excludeCountries: ['IN'], limit: 500 });
  assert.ok(overseas.length > 50);
  assert.ok(overseas.every(p => p.countryCode !== 'IN'));
  const indian = pl.searchPorts('', pl.getAllPorts(), { countries: ['IN'], limit: 500 });
  assert.ok(indian.every(p => p.countryCode === 'IN'));
  assert.ok(indian.some(p => p.kind === 'ICD'));
});

test('C2: Invoice, VGM, MBL, DO and the top-bar HBL form open empty for a new record', () => {
  const app = read('../App.tsx');
  for (const m of ['showNewHblModal', 'showNewDoModal', 'showNewInvoiceModal', 'showNewShipmentModal']) {
    assert.match(app, new RegExp(`\\{${m} && \\(`), `${m}: the form is mounted only while it is open, so it never keeps the last record`);
  }
  assert.match(read('../pages/mbl/MblPage.tsx'), /\{isRecordModalOpen && \(/);
  const vgm = read('../pages/vgm/VgmPage.tsx');
  assert.match(vgm, /const openCreateForm = \(\) =>/);
  assert.match(vgm, /shipmentId: '',/, 'no first job is pre-selected');
  assert.match(vgm, /onClick=\{openCreateForm\}/);
  const hbl = read('../pages/hbl/CreateHblModal.tsx');
  assert.match(hbl, /useState\(''\);\s*\n\s*const \[confirmSecondHbl/);
  assert.ok(!/shipments\[0\]/.test(hbl), 'the HBL form no longer starts from the first job');
  assert.match(read('../pages/delivery-orders/CreateDeliveryOrderModal.tsx'), /const initialShipment = preSelectedShipmentId \?/);
});

test('C2: the HBL form warns on a second HBL for the same job / shipper / goods', () => {
  const hbls = [
    { id: 'h1', hblNumber: 'ACM/HBL/0001', shipmentId: 'S10', shipperName: 'Rao Exports', cargoDescription: 'Ceramic tiles', status: 'Issued' },
    { id: 'h2', hblNumber: 'ACM/HBL/0002', shipmentId: 'S11', shipperName: 'Other Co', cargoDescription: 'Rice', status: 'Issued' },
    { id: 'h3', hblNumber: 'ACM/HBL/0003', shipmentId: 'S12', shipperName: 'Rao Exports', cargoDescription: 'CERAMIC TILES', status: 'Cancelled' },
  ];
  const sameJob = hd.findExistingHbls(hbls, { shipmentId: 'S10', shipperName: 'Rao Exports', cargoDescription: 'Ceramic tiles' });
  assert.equal(sameJob.length, 1);
  assert.equal(sameJob[0].reason, 'same-job');
  assert.match(hd.duplicateHblWarning(sameJob, 'S10'), /Job S10 already has HBL ACM\/HBL\/0001/);
  const goods = hd.findExistingHbls(hbls, { shipmentId: 'S99', shipperName: 'rao exports', cargoDescription: 'ceramic  tiles' });
  assert.equal(goods.length, 1, 'same shipper and goods on another job');
  assert.equal(goods[0].reason, 'same-shipper-and-goods');
  assert.equal(hd.findExistingHbls(hbls, { shipmentId: 'S20', shipperName: 'New Co', cargoDescription: 'Tea' }).length, 0);
  assert.equal(hd.findExistingHbls(hbls, { shipmentId: 'S12', shipperName: 'Nobody', cargoDescription: 'x' }).length, 0, 'a cancelled HBL does not count');
  const modal = read('../pages/hbl/CreateHblModal.tsx');
  assert.match(modal, /findExistingHbls\(hbls/);
  assert.match(modal, /data-hbl-duplicate-warning/);
  assert.match(modal, /Tick the confirmation to continue/);
});

test('C3: True Job Margin says Estimate only when no real invoice or bill is behind it', () => {
  assert.equal(jm.marginBasis({ costSourceSummary: 'Estimate' }, 0), 'Estimate');
  assert.equal(jm.marginBasis({ costSourceSummary: 'Actual' }, 2), 'Actual');
  assert.equal(jm.marginBasis({ costSourceSummary: 'Actual' }, 0), 'Mixed', 'bills but no invoice yet');
  assert.equal(jm.marginBasis({ costSourceSummary: 'Estimate' }, 1), 'Mixed', 'invoice but no bill yet');
  const src = read('../pages/payables/PayablesPage.tsx');
  assert.match(src, /marginBasis\(pnl, jobInvoiceCount\)/);
  assert.match(src, /Estimate \(no invoice yet\)/);
});

test('E6: margins above 40% or below 0% are flagged "check margin"', () => {
  assert.equal(jm.marginNeedsCheck({ totalRevenueINR: 100000, marginINR: 41000, marginPercent: 41 }), true);
  assert.equal(jm.marginNeedsCheck({ totalRevenueINR: 100000, marginINR: 40000, marginPercent: 40 }), false);
  assert.equal(jm.marginNeedsCheck({ totalRevenueINR: 100000, marginINR: -1, marginPercent: -0.1 }), true);
  assert.equal(jm.marginNeedsCheck({ totalRevenueINR: 100000, marginINR: 15000, marginPercent: 15 }), false);
  assert.equal(jm.marginNeedsCheck({ totalRevenueINR: 0, marginINR: -5000, marginPercent: 0 }), true, 'cost with no revenue');
  assert.equal(jm.marginNeedsCheck({ totalRevenueINR: 0, marginINR: 0, marginPercent: 0 }), false);
  assert.match(read('../pages/payables/PayablesPage.tsx'), /check margin/);
  assert.match(read('../pages/shipments/ShipmentDetailPage.tsx'), /check margin/);
});

test('C4: DO form - no demo hints or defaults; container type, weights and ports come from the job', () => {
  const modal = read('../pages/delivery-orders/CreateDeliveryOrderModal.tsx');
  for (const hint of ['placeholder="LCSOHMUNSOH', "placeholder=\"EUPHORIA", 'placeholder="SOHAR"', 'placeholder="MUNDRA"', 'placeholder="UNIQUE', 'placeholder="ANANTA', 'placeholder="ALUMINIUM', 'placeholder="76020010"', '12-12-2026']) {
    assert.ok(!modal.includes(hint), `the DO form no longer hints ${hint}`);
  }
  assert.doesNotMatch(modal, /defaultValidTillDate/);
  assert.doesNotMatch(modal, /sizeType: '20GP'/);
  assert.match(modal, /DEMO_DEPOT_LIST/);
  assert.match(modal, /companyDepots\(parties/);
  assert.match(modal, /totalNetWt/);
  assert.match(modal, /sizeType: normaliseSizeType\(c\.equipmentType\)/);
  // only the demo company is offered the sample depots / CFS
  const parties = [
    { name: 'Gateway Yard', type: 'CFS Operator', address: 'Plot 4', city: 'Mundra', pincode: '370421', phone: '9000000001', email: 'ops@gateway.example' },
    { name: 'Some Shipper', type: 'Shipper' },
    { name: 'Old Yard', type: 'CFS Operator', deleted_at: '2026-01-01' },
  ];
  const own = dof.companyDepots(parties as any, []);
  assert.deepEqual(own.map(d => d.name), ['GATEWAY YARD']);
  assert.equal(own[0].contact, '9000000001');
  assert.equal(own[0].address, 'Plot 4, Mundra, 370421');
  assert.ok(!JSON.stringify(own).includes('CONCOR'), 'no fixed CONCOR phone / e-mail');
  // container sizes and weights
  assert.equal(dof.normaliseSizeType("40'HC"), '40HC');
  assert.equal(dof.normaliseSizeType('20 gp'), '20GP');
  assert.equal(dof.normaliseSizeType('45HQ'), '45HC');
  assert.equal(dof.normaliseSizeType(''), '');
  assert.equal(dof.containerSummary([{ sizeType: '40HC', containerNumber: 'A' }, { sizeType: '40HC', containerNumber: 'B' }, { sizeType: '20GP', containerNumber: 'C' }]), "02X40'HC, 01X20'");
  assert.equal(dof.formatWeightMt(25730), '25.730 MT');
  assert.equal(dof.formatWeightMt(24900), '24.900 MT');
  assert.equal(dof.formatWeightMt(0), '', 'no weight -> blank, never a sample figure');
  assert.equal(dof.deliverToLine('', 'ACME TRADERS'), 'ACME TRADERS');
  assert.equal(dof.deliverToLine('ABC CHA', 'ACME TRADERS'), 'ABC CHA or bearer ACME TRADERS');
  assert.ok(!/UNIQUE/.test(dof.deliverToLine('', '')));
});

test('C5: an empty DO cannot be issued; the gates (or a logged waiver) decide', () => {
  const empty = dof.doIssueReadiness({ jobSelected: false, blNumber: '', vesselVoyage: '', consigneeName: '', dischargePort: '', containers: [{ containerNumber: '', sealNumber: '', sizeType: '', doValidTill: '' }], hblGateCleared: false, paymentGateCleared: false });
  assert.equal(empty.canIssue, false);
  assert.equal(empty.formComplete, false);
  assert.ok(empty.missing.length >= 6);
  const form = { jobSelected: true, blNumber: 'HBL1', vesselVoyage: 'MSC ALPHA / 650W', consigneeName: 'ACME', dischargePort: 'MUNDRA', containers: [{ containerNumber: 'MSKU2345619', sealNumber: 'S1', sizeType: '40HC', doValidTill: '25-12-2026' }] };
  const gatesPending = dof.doIssueReadiness({ ...form, hblGateCleared: false, paymentGateCleared: false });
  assert.equal(gatesPending.canIssue, false);
  assert.equal(gatesPending.formComplete, true);
  assert.equal(gatesPending.missing.length, 2);
  assert.equal(dof.doIssueReadiness({ ...form, hblGateCleared: true, paymentGateCleared: false }).canIssue, false);
  assert.equal(dof.doIssueReadiness({ ...form, hblGateCleared: true, paymentGateCleared: true }).canIssue, true);
  const noValidity = dof.doIssueReadiness({ ...form, containers: [{ ...form.containers[0], doValidTill: '' }], hblGateCleared: true, paymentGateCleared: true });
  assert.equal(noValidity.canIssue, false, 'no default valid-till: it must be entered');
  const modal = read('../pages/delivery-orders/CreateDeliveryOrderModal.tsx');
  assert.match(modal, /disabled=\{!issueReadiness\.canIssue\}/);
  assert.match(modal, /data-do-missing/);
  // issuing marks the job and uses the data layer's release check
  const ctx = read('../context/AppContext.tsx');
  assert.match(ctx, /doStatus: 'Issued'/);
  assert.match(ctx, /if \(!guardDoRelease\(doItem, undefined\)\) return false;/);
});

test('C5: the DO PDF carries only the record\'s own details, validity and deposit - no sample values', () => {
  const view = dof.buildDoPrintView({
    doNumber: 'ACMDO1', consigneeName: 'ACME TRADERS', consigneeAddress: 'Plot 9, Pune', deliverToParty: '', cfsName: 'GATEWAY YARD, MUNDRA',
    dischargePort: 'MUNDRA', containers: [{ containerNumber: 'MSKU2345619', sealNumber: 'S1', sizeType: '40HC', doValidTill: '25-12-2026' }],
    validTillDate: '25-12-2026', securityDepositINR: 25000, totalGrossWt: '25.730 MT', totalNetWt: '24.900 MT',
  });
  assert.equal(view.deliverTo, 'ACME TRADERS');
  assert.equal(view.validTill, '25-12-2026');
  assert.equal(view.depositText, 'Rs 25,000');
  assert.equal(view.netWt, '24.900 MT');
  assert.equal(view.hsCode, '');
  assert.equal(view.packages, '');
  assert.equal(view.depot.name, '');
  const blank = dof.buildDoPrintView({});
  assert.equal(JSON.stringify(blank).match(/ANANTA|UNIQUE|KDPP|MUNDRA CFS|FCIU|76020010|25\.730|LOT/i), null);
  const print = read('../components/common/PrintModal.tsx');
  const doBlock = print.slice(print.indexOf("type === 'DO' && (() => {"), print.indexOf('2. MASTER BILL OF LADING'));
  for (const demo of ['ANANTA METAL', 'UNIQUE SPEDITORER', 'FCIU2316385', 'KDPP TERMINALS', '76020010', "'1 LOT'", "'25.730 MT'", 'MUNDRA CFS']) {
    assert.ok(!doBlock.includes(demo), `the DO print no longer falls back to ${demo}`);
  }
  assert.match(doBlock, /data-do-validity/);
  assert.match(doBlock, /data-do-deposit/);
});

test('C11: MBL form - duplicate number is refused and named; ticking an HBL never overwrites typed figures; override is in-app', () => {
  const mbls = [{ id: 'm1', mblNumber: 'MEDU1234567', carrierName: 'MSC', status: 'Issued' }];
  const dup = mf.findDuplicateMbl(mbls, ' medu 1234567 ');
  assert.equal(dup?.id, 'm1');
  assert.equal(mf.findDuplicateMbl(mbls, 'MEDU1234567', 'm1'), undefined, 'editing the same MBL is not a duplicate');
  assert.match(mf.duplicateMblMessage('medu1234567', dup), /MBL MEDU1234567 is already recorded/);
  // TEU from real sizes, never reset to 1
  assert.equal(mf.teuOfEquipment("40'HC"), 2);
  assert.equal(mf.teuOfEquipment('20GP'), 1);
  assert.equal(mf.teuOfEquipment(''), 0);
  const hbl = { grossWeightKg: 19800, containers: [{ containerNumber: 'A', containerType: "40'HC" }, { containerNumber: 'B', containerType: "20'GP" }] };
  const typed = mf.suggestMblTotals({ linkedHbls: [hbl], teuTouched: true, weightTouched: true, currentTeu: 6, currentWeightKg: 51234 });
  assert.deepEqual(typed, { teu: 6, weightKg: 51234 }, 'figures the person typed are never overwritten');
  const fresh = mf.suggestMblTotals({ linkedHbls: [hbl], teuTouched: false, weightTouched: false, currentTeu: 0, currentWeightKg: 0 });
  assert.deepEqual(fresh, { teu: 3, weightKg: 19800 });
  const unknown = mf.suggestMblTotals({ linkedHbls: [{ grossWeightKg: 0, containers: [{ containerNumber: 'Z' }] }], teuTouched: false, weightTouched: false, currentTeu: 4, currentWeightKg: 0 });
  assert.equal(unknown.teu, 4, 'an unknown size leaves TEU alone (no reset to 1)');
  // override: role + reason
  assert.equal(mf.evaluateMblOverride('operations', 'a valid reason').ok, false);
  assert.equal(mf.evaluateMblOverride('super_admin', 'abc').ok, false);
  assert.equal(mf.evaluateMblOverride('super_admin', 'Carrier confirmed the vessel swap').ok, true);
  const modal = read('../pages/mbl/RecordMblModal.tsx');
  assert.doesNotMatch(modal, /window\.prompt/);
  assert.doesNotMatch(read('../pages/mbl/MblPage.tsx'), /window\.prompt/);
  assert.match(modal, /OverrideReasonDialog/);
  assert.match(modal, /Carrier Booking Reference \*/);
  assert.match(modal, /Link to Booking \/ Job/);
  assert.doesNotMatch(modal, /ETD Mundra/);
  assert.doesNotMatch(modal, /BKG-\$\{/, 'no invented booking reference');
  assert.match(read('../context/AppContext.tsx'), /findDuplicateMbl\(mbls, mbl\.mblNumber, mbl\.id\)/);
  assert.match(read('../components/common/OverrideReasonDialog.tsx'), /role === 'super_admin'/);
});

// ── C1: Settings > Ports ─────────────────────────────────────────────────────────────────────
test('C1: Settings > Ports screen exists, Super Admin adds a port/ICD/CFS for the own company only', () => {
  const settings = read('../pages/settings/SettingsPage.tsx');
  assert.match(settings, /id: 'ports', label: 'Ports'/);
  assert.match(settings, /activeTab === 'ports' && <PortsSettings/);
  const ports = read('../pages/settings/PortsSettings.tsx');
  assert.match(ports, /data-settings-ports/);
  assert.match(ports, /addCustomPort/);
  assert.match(read('../context/AppContext.tsx'), /validateNewPort\(/);
});

// ── C6: IGM ──────────────────────────────────────────────────────────────────────────────────
const siex = await import('./siExtractor.ts');
const igmLine = await import('./igmLine.ts');

test('C6: pasted IGM text: vessel / voyage / ETA / IEC / cargo are read into their own fields', () => {
  const a = siex.extractIgmDraftFromText(`VESSEL: MSC ALPHA V.650W - ETA MUNDRA 19-DEC-2026
MBL: MEDUMUN123456
HBL: ABC260001 | SHPR: SOME OVERSEAS LTD | CNEE: KUTCH TRADERS PVT LTD | IEC: 0314059918 | 1x40HC MSCU1234565 | 24,500 KG | ALUMINIUM SCRAP`);
  assert.equal(a.vesselName, 'MSC ALPHA');
  assert.equal(String(a.voyageNumber).replace(/^V\.?/i, ''), '650W');
  assert.equal(a.eta.value, '19-DEC-2026');
  assert.equal(a.iec.value, '0314059918');
  assert.match(a.cargoDescription.value, /ALUMINIUM SCRAP/);
  assert.ok(!/ETA/i.test(a.vesselName), 'the vessel title never holds the raw pasted line');
  const none = siex.extractIgmDraftFromText('HBL: ABC260001');
  assert.equal(none.vesselName, '', 'no vessel in the text -> blank, never "UNSPECIFIED VESSEL"');
});

test('C6: an IGM line built by hand keeps blanks blank and saves the ETA as a real date', () => {
  const line = { ...igmLine.blankIgmLine(), vesselName: 'MSC ALPHA', voyageNumber: 'V.650W', eta: '19-Dec-2026', hblNumber: 'H1', consignee: 'KUTCH TRADERS' };
  assert.deepEqual(igmLine.igmLineProblems(line), []);
  assert.deepEqual(igmLine.igmLineProblems(igmLine.blankIgmLine()), ['Vessel name', 'HBL or MBL number', 'Consignee']);
  const rec = igmLine.buildIgmRecordFromLine(line, { id: 'x1', lineMatched: false });
  assert.equal(rec.etaDate, '2026-12-19');
  assert.equal(rec.vesselVoyage, 'MSC ALPHA / 650W');
  assert.equal(rec.lineIgmNumber, '', 'no Customs number typed -> blank, not PENDING-IGM-NO');
  const c = rec.consignments[0];
  assert.equal(c.cfsName, '', 'no CFS invented');
  assert.equal(c.sizeType, '', 'no 40HC assumed');
  assert.equal(c.cargoDescription, '');
  assert.equal(c.shipper, '');
  assert.equal(md.arrivesWithinDays(rec.etaDate!, NOW, 30), true);
});

test('C6: a saved import job fills the IGM line (ETA, origin port, CFS, container) and nothing else is invented', () => {
  const job = {
    id: 'J1', jobType: 'Import', mblNo: 'MBL1', hblNo: 'HBL1', vesselName: 'MSC ALPHA', voyageNumber: '650W', eta: '2026-12-19',
    originPortCode: 'LKCMB', originPortName: 'Colombo', shipperName: 'Overseas Co', consigneeName: 'Kutch Traders', overseasAgentName: 'Agent LK',
    cargoDescription: 'ALUMINIUM SCRAP', grossWeight: 24500, packagesCount: 2400, packageType: 'BAGS', cfsName: 'Gateway CFS',
    containers: [{ containerNumber: 'msku1234565', sealNumber: 'S1', equipmentType: "40'HC" }],
  };
  const line = igmLine.igmLineFromJob(job);
  assert.equal(line.originPortCode, 'LKCMB');
  assert.equal(line.cfsName, 'Gateway CFS');
  assert.equal(line.containerNumber, 'MSKU1234565');
  assert.equal(line.sizeType, "40'HC");
  assert.equal(line.packageCount, '2400 BAGS');
  assert.equal(line.agentOrigin, 'Agent LK');
  assert.deepEqual(igmLine.listIgmPickupJobs([job, { id: 'E1', jobType: 'Export' }, { id: 'D1', jobType: 'Import', deleted_at: 'x' }] as any).map((j: any) => j.id), ['J1'], 'saved import jobs only');
  const blank = igmLine.igmLineFromJob({ id: 'J2', jobType: 'Import' } as any);
  assert.equal(blank.cfsName, '');
  assert.equal(blank.sizeType, '');
  assert.equal(igmLine.sizeTypeFromText('1x40HC MSCU7710926'), "40'HC");
  assert.equal(igmLine.sizeTypeFromText('MSCU7710926 80 DRUMS'), '', 'a size not in the text stays blank');
});

test('C6: IGM page wiring: manual form, import job pickup, no hard-coded Mundra / Kandla text', () => {
  const page = read('../pages/manifests/ImportManifestPage.tsx');
  assert.match(page, /data-igm-manual-form/);
  assert.match(page, /Pick up a saved import job/);
  assert.match(page, /handleSaveManualLine/);
  assert.match(page, /<PortSelect/);
  assert.doesNotMatch(page, /Mundra & Kandla/);
  assert.doesNotMatch(page, /Mundra \/ Kandla Gateway/);
  assert.doesNotMatch(page, /'MUNDRA CFS, MUNDRA'/);
  assert.doesNotMatch(page, /'NOT FOUND IN TEXT'|'REVIEW REQUIRED'|\|\| 'PENDING-IGM-NO'|\|\| 'TBD'/);
  assert.match(page, /data-igm-empty/);
});

// ── C7: SI parser, typed SI form, booking link ───────────────────────────────────────────────
test('C7: one-line SI text puts each value in its own field (shipper, consignee, POL, POD, HS, weight, packages)', () => {
  const one = siex.extractShippingInstructionFromText('Shipper: ABC Exports Pvt Ltd Consignee: XYZ Trading LLC POL: Mundra POD: Jebel Ali Cargo: Ceramic Tiles HS Code: 69072100 Gross Weight: 24,500 KG Packages: 2,400 Bags 1x40HC');
  const f = one.fields;
  assert.equal(f.shipperName.value, 'ABC Exports Pvt Ltd');
  assert.equal(f.consigneeName.value, 'XYZ Trading LLC');
  assert.equal(f.pol.value, 'Mundra');
  assert.equal(f.pod.value, 'Jebel Ali');
  assert.equal(f.cargoDescription.value, 'Ceramic Tiles');
  assert.equal(f.hsCode.value, '69072100');
  assert.equal(f.grossWeightKg.value, 24500);
  assert.equal(f.packageCount.value, '2,400 BAGS');
});

test('C7: package count is 2,400 not 1,200 (container lines are added up, "per container" is multiplied, a total wins)', () => {
  const lines = siex.extractShippingInstructionFromText(`Shipper: A
Consignee: B
2 x 20GP
MSKU1234565 - 1,200 BAGS
TCLU1234560 - 1,200 BAGS
Net weight: 23,000 KG
Gross weight: 24,500 KG`);
  assert.equal(lines.fields.packageCount.value, '2,400 BAGS');
  assert.equal(lines.fields.grossWeightKg.value, 24500, 'gross weight, never the net weight');
  const per = siex.extractShippingInstructionFromText('Shipper: A\nConsignee: B\n1,200 bags per container\n2 x 20GP');
  assert.equal(per.fields.packageCount.value, '2,400 BAGS');
  const total = siex.extractShippingInstructionFromText('1,200 bags per container, 2 x 20GP, total 2,400 bags');
  assert.equal(total.fields.packageCount.value, '2,400 BAGS');
  const none = siex.extractShippingInstructionFromText('Shipper: A');
  assert.equal(none.fields.packageCount.value, '', 'no package figure in the text -> blank');
  assert.equal(none.weightCapacityCheck.valid, true);
  assert.equal(none.weightCapacityCheck.equipmentType, '', 'no equipment assumed');
});

test('C7: a typed SI fills its own fields; the SI links to a booking; no placeholder company name', async () => {
  const typed = await import('./siTyped.ts');
  assert.deepEqual(typed.typedSiProblems(typed.blankTypedSi()), ['Shipper', 'Consignee', 'Port of loading', 'Port of discharge']);
  const built = typed.buildTypedSi({ ...typed.blankTypedSi(), shipperName: 'A Ltd', consigneeName: 'B LLC', pol: 'Mundra', pod: 'Jebel Ali', packageCount: '2,400 BAGS', grossWeightKg: '24500' });
  assert.equal(built.parsedData.grossWeightKg, 24500);
  assert.equal(built.parsedData.packageCount, '2,400 BAGS');
  const back = siex.extractShippingInstructionFromText(built.rawContent);
  assert.equal(back.fields.shipperName.value, 'A Ltd');
  assert.equal(back.fields.packageCount.value, '2,400 BAGS');
  const page = read('../pages/customs-cha/ShippingInstructionsPage.tsx');
  assert.match(page, /data-si-typed-form/);
  assert.match(page, /Type the SI/);
  assert.match(page, /Link this SI to a booking/);
  assert.match(page, /updateShippingInstruction\(selectedSi\.id, \{ matchedShipmentId: v \}\)/);
  assert.doesNotMatch(page, /Saurashtra/);
  assert.doesNotMatch(page, /Gemini|AiSensy/);
});
