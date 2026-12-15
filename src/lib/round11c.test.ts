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
  assert.match(src, /etaDate: igmEtaIso\(/);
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
