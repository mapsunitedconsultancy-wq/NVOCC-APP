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
// Fix 11 E6: these older cases check the split clocks (port demurrage + line detention); the combined default is tested in fix11-e
(await import('./ddTariffs.ts')).setImportFreeTimeMode('split');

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

test('A1(b): the app reloads the latest data when a save is refused (fix 11: and saves the merged copy itself)', () => {
  const ctx = read('../context/AppContext.tsx');
  assert.match(ctx, /res\.reason === 'stale'/);
  // Fix 11 B3/B4: a refused (older-copy) save is no longer a "please save again": the latest copy is loaded, this
  // browser's work is laid on top, and that merged copy is saved straight away (nothing typed is lost).
  assert.match(ctx, /await loadWorkspaceNow\('stale'\)/);
  assert.match(ctx, /saveAfterApplyRef\.current = true/);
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
  // Fix 9 E12: the start-up read is capped at the newest 200 rows (the Audit Log tab reads the rest)
  assert.match(ctx, /fetchAuditEvents\(owner, limit \?\? AUDIT_START_LIMIT\)/);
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
  // R6: DO numbers are one series per financial year: PREFIX/DO/26-27/0001
  assert.match(doJobs.doNumberHint(cfg, true), /^DOC\/DO\/\d{2}-\d{2}\/0001$/);
  assert.doesNotMatch(doJobs.doNumberHint(cfg, true), /MAPS/);
  assert.match(doJobs.doNumberHint({ doPrefix: 'ACM', docPrefix: 'DOC', doNextSeq: 7 }, true), /^ACM\/DO\/\d{2}-\d{2}\/0007$/, "the company's own DO prefix wins");
  assert.match(doJobs.doNumberHint({ doPrefix: '', docPrefix: 'DOC', doNextSeq: 2 }, true), /^DOC\/DO\/\d{2}-\d{2}\/0002$/);
  assert.match(doJobs.doNumberHint({ doNextSeq: 1 }, true), /^DO\/\d{2}-\d{2}\/0001$/, 'no company prefix invented from the name');
  // Hint and the allocated number are the same function
  assert.equal(doJobs.buildDoNumber(cfg, true, 5, { fy: '26-27' }), 'DOC/DO/26-27/0005');
  // Fix 11 B6: the server number is formatted by the same buildDoNumber (docNumbers.ts plans the series)
  assert.match(read('./docNumbers.ts'), /buildDoNumber\(cfg, true, seq, \{ fy \}\)/);
  assert.match(read('../pages/delivery-orders/CreateDeliveryOrderModal.tsx'), /doNumberHint\(numberingConfig, isNewTenantWorkspace\(\)/);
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
  assert.match(modal, /disabled=\{!issueReadiness\.canIssue( \|\| !perm\.can\('do\.release'\))?\}/); // fix 9 A7: also disabled without the role
  assert.match(modal, /data-do-missing/);
  // issuing marks the job and uses the data layer's release check
  const ctx = read('../context/AppContext.tsx');
  assert.match(ctx, /doStatus: 'Issued'/);
  assert.match(ctx, /if \(!guardDoRelease\(doItem, undefined\)\) return null;/);
});

test('C5: the DO PDF carries only the record\'s own details, validity and deposit - no sample values', () => {
  const view = dof.buildDoPrintView({
    doNumber: 'ACMDO1', consigneeName: 'ACME TRADERS', consigneeAddress: 'Plot 9, Pune', deliverToParty: '', cfsName: 'GATEWAY YARD, MUNDRA',
    dischargePort: 'MUNDRA', containers: [{ containerNumber: 'MSKU2345619', sealNumber: 'S1', sizeType: '40HC', doValidTill: '25-12-2026' }],
    validTillDate: '25-12-2026', securityDepositINR: 25000, totalGrossWt: '25.730 MT', totalNetWt: '24.900 MT',
  });
  assert.equal(view.deliverTo, 'ACME TRADERS');
  assert.equal(view.validTill, '25-12-2026');
  assert.equal(view.depositText, '₹ 25,000');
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
  // override: permission + reason (Fix 11 G2: the permission comes from can(), never a role name)
  assert.equal(mf.evaluateMblOverride(false, 'a valid reason').ok, false);
  assert.equal(mf.evaluateMblOverride(true, 'abc').ok, false);
  assert.equal(mf.evaluateMblOverride(true, 'Carrier confirmed the vessel swap').ok, true);
  const modal = read('../pages/mbl/RecordMblModal.tsx');
  assert.doesNotMatch(modal, /window\.prompt/);
  assert.doesNotMatch(read('../pages/mbl/MblPage.tsx'), /window\.prompt/);
  assert.match(modal, /OverrideReasonDialog/);
  assert.match(modal, /Carrier Booking Reference \*/);
  assert.match(modal, /Link to Booking \/ Job/);
  assert.doesNotMatch(modal, /ETD Mundra/);
  assert.doesNotMatch(modal, /BKG-\$\{/, 'no invented booking reference');
  assert.match(read('../context/AppContext.tsx'), /findDuplicateMbl\(mbls, mbl\.mblNumber, mbl\.id\)/);
  assert.doesNotMatch(read('../components/common/OverrideReasonDialog.tsx'), /role === 'super_admin'/);
  assert.match(read('../pages/mbl/RecordMblModal.tsx'), /allowed=\{can\(currentUser, 'mbl\.override'\)\}/);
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
  assert.equal(f.pol.value, 'Mundra (INMUN)');
  assert.equal(f.pod.value, 'Jebel Ali (AEJEA)');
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

// ── C8 / E: dashboard shows only the company's own, real data ────────────────────────────────
const dv = await import('./dashboardView.ts');

test('C8: import jobs never carry export cut-off countdowns', () => {
  const jobs = [
    { id: 'IMP1', jobType: 'Import', status: 'at_port', siCutoff: '2026-12-16 10:00', docCutoff: '2026-12-16 12:00' },
    { id: 'EXP1', jobType: 'Export', status: 'booked', siCutoff: '2026-12-16 10:00' },
    { id: 'EXP2', jobType: 'Export', status: 'sailed' },
  ];
  assert.deepEqual(dv.jobsWithCutoffs(jobs).map((j: any) => j.id), ['EXP1']);
  const prio = dv.buildTodaysPriority({ shipments: jobs, invoices: [], now: new Date(2026, 11, 15, 9, 0), today: new Date(2026, 11, 15), cutoffHours: 48 });
  assert.ok(prio.every(p => p.jobId !== 'IMP1'), 'no import countdown in Today\'s Priority');
});

test('C8/E4: the vessel tracker lists import arrivals (S5), sorted by date; export sailings only when there is no import', () => {
  const today = new Date(2026, 11, 15);
  const jobs = [
    { id: 'S5', jobType: 'Import', status: 'at_port', statusLabel: 'At Port', vesselName: 'MSC B', voyageNumber: '2W', eta: '2026-12-22', podName: 'Mundra', containers: [{ equipmentType: "40'HC" }] },
    { id: 'S9', jobType: 'Import', status: 'on_vessel', vesselName: 'MSC A', voyageNumber: '1W', eta: '19-Dec-2026', podName: 'Mundra', containers: [{ equipmentType: "20'GP" }] },
    { id: 'S1', jobType: 'Export', status: 'booked', vesselName: 'X', etd: '2026-12-18', polName: 'Mundra' },
    { id: 'OLD', jobType: 'Import', status: 'delivered', vesselName: 'Z', eta: '2026-12-01' },
  ];
  const t = dv.buildVesselTracker(jobs, today);
  assert.equal(t.mode, 'import');
  assert.deepEqual(t.rows.map(r => r.jobId), ['S9', 'S5'], 'import jobs only, nearest ETA first');
  assert.equal(t.rows[0].date, '19-Dec-2026');
  assert.equal(t.rows[0].port, 'Mundra');
  assert.equal(t.rows[0].status, 'on vessel', 'status words come from the job');
  assert.equal(t.rows[1].status, 'At Port');
  const onlyExports = dv.buildVesselTracker(jobs.filter(j => j.jobType === 'Export'), today);
  assert.equal(onlyExports.mode, 'export');
  assert.match(onlyExports.title, /export sailings/i);
  assert.equal(onlyExports.dateLabel, 'ETD');
  assert.equal(dv.buildVesselTracker([], today).mode, 'none');
});

test('E3: Today\'s Priority is built from real data, or says nothing urgent', () => {
  const now = new Date(2026, 11, 15, 9, 0);
  const today = new Date(2026, 11, 15);
  assert.deepEqual(dv.buildTodaysPriority({ shipments: [], invoices: [], now, today }), []);
  const jobs = [
    { id: 'E1', jobType: 'Export', status: 'booked', cyCutoff: '2026-12-16 08:00' },
    { id: 'E2', jobType: 'Export', status: 'booked', cyCutoff: '2026-12-30 08:00' },
    { id: 'E3', jobType: 'Export', status: 'sailed' },
  ];
  const inv = [{ id: 'I1', status: 'Issued', invoiceType: 'Tax Invoice', balanceDue: 5000, dueDate: '2026-12-01' }];
  const out = dv.buildTodaysPriority({ shipments: jobs, invoices: inv, now, today });
  assert.ok(out.some(p => p.kind === 'cutoff' && p.jobId === 'E1'), 'cut-off within 48h');
  assert.ok(!out.some(p => p.jobId === 'E2'), 'a cut-off 2 weeks away is not urgent');
  assert.ok(out.some(p => p.kind === 'egm'), 'EGM due');
  assert.ok(out.some(p => p.kind === 'invoice' && /1 invoice overdue/.test(p.text)));
});

test('E5: the last 24h summary counts only the last 24 hours of real records', () => {
  const now = new Date(Date.UTC(2026, 11, 15, 6, 0)); // 11:30 IST
  const logs = [
    { timestamp: '15 Dec 2026 09:00 AM IST' },
    { timestamp: '14 Dec 2026 10:00 PM IST' },
    { timestamp: '13 Dec 2026 10:00 AM IST' },
    { timestamp: 'not a time' },
  ];
  const sum = dv.buildLast24h({
    auditLogs: logs,
    invoices: [
      { status: 'Issued', invoiceType: 'Tax Invoice', invoiceDate: '2026-12-15', grandTotal: 118000 },
      { status: 'Issued', invoiceType: 'Tax Invoice', invoiceDate: '2026-12-01', grandTotal: 99999 },
      { status: 'Draft', invoiceType: 'Tax Invoice', invoiceDate: '2026-12-15', grandTotal: 5 },
    ],
    shipments: [{ createdDate: '2026-12-15' }, { createdDate: '2026-12-10' }],
    now,
    cutoffsMetPercent: null,
  });
  assert.equal(sum.actions, 2, 'two audit rows inside 24h; the old and unreadable rows are not counted');
  assert.equal(sum.invoicedINR, 118000, 'only the real invoice raised today');
  assert.equal(sum.invoicesRaised, 1);
  assert.equal(sum.newBookings, 1);
  assert.equal(sum.cutoffsMetPercent, null);
});

test('C8: no fixed shipper score, no fake doc count, real lane, real active sailings', () => {
  const job = { id: 'S1', hblNo: 'H1', mblNo: 'M1', cargoDescription: 'Tiles', hsCode: '6907', containers: [{ containerNumber: 'MSKU1234565' }] };
  assert.deepEqual(dv.docCompleteness(job, { hbls: [], invoices: [] }), { count: 4, total: 5, pct: 80, missing: ['invoice'] });
  assert.equal(dv.docCompleteness(job, { hbls: [], invoices: [{ shipmentId: 'S1', status: 'Issued' }] }).count, 5);
  assert.equal(dv.docCompleteness({ id: 'S2', containers: [] }, { hbls: [], invoices: [] }).count, 0);
  assert.equal(dv.isRealLane({ polCode: 'INMUN', podCode: 'INMUN' }), false, 'no Mundra to Mundra lane');
  assert.equal(dv.isRealLane({ polCode: 'INMUN', podCode: 'AEJEA' }), true);
  assert.equal(dv.isRealLane({ polName: 'Mundra (INMUN)', podName: 'Mundra' }), false);
  assert.equal(dv.activeSailingCount([{ vesselName: 'A', voyageNumber: '1' }, { vesselName: 'a', voyageNumber: '1' }, { vesselName: 'B', voyageNumber: '2' }, { vesselName: '' }, { vesselName: 'C', status: 'cancelled' }]), 2);
  assert.equal(dv.formatDashDate('2027-01-20'), '20-Jan-2027');
  assert.equal(dv.formatDashDate(''), '');
  assert.equal(dv.formatDashDateTime('2027-01-20 14:00'), '20-Jan-2027 14:00');
});

test('E: dashboard source has independent columns and none of the fake claims', () => {
  const page = read('../pages/dashboard/DashboardPage.tsx');
  assert.match(page, /data-dash-col="left"/);
  assert.match(page, /data-dash-col="right"/);
  assert.match(page, /data-todays-priority/);
  assert.match(page, /Nothing urgent today/);
  assert.match(page, /data-check-margin/);
  for (const bad of [/Shipper Score/, /AIS vessel telemetry/, /APSEZ \/ MICT/, /ICEGATE & banking desk/, /MAPS Operational/, /Gandhidham/, /, Gujarat/, /w-\[78%\]/, /Mundra Arrivals/, /ETA Mundra/, /Renewal Queued/, /getShipperHealth/, /charCodeAt/]) {
    assert.doesNotMatch(page, bad, `dashboard no longer contains ${bad}`);
  }
  assert.match(page, /marginNeedsCheck\(pnl\)/);
  assert.match(page, /buildVesselTracker\(/);
  assert.match(page, /isRealLane/);
});

// ── C9: invoice print ────────────────────────────────────────────────────────────────────────
const inv = await import('./invoicePrintView.ts');

test('C9: "Weight (VGM)" is the VGM (weighed figure when entered), never the cargo weight', () => {
  const job = { id: 'S1', grossWeight: 20000, containers: [{ vgmWeight: 0 }] };
  assert.equal(inv.invoiceVgmWeightText(job, []), 'VGM not declared yet', 'cargo weight is never shown as the VGM');
  const decl = [
    { shipmentId: 'S1', containerNumber: 'A1', method: 'METHOD_1', vgmWeightKg: 24000, weighbridgeReadingKg: 24310, status: 'Verified' },
    { shipmentId: 'S1', containerNumber: 'A2', method: 'METHOD_2', vgmWeightKg: 23000, status: 'Draft' },
    { shipmentId: 'S2', containerNumber: 'B1', method: 'METHOD_2', vgmWeightKg: 99999, status: 'Verified' },
    { shipmentId: 'S1', containerNumber: 'A3', method: 'METHOD_2', vgmWeightKg: 11111, status: 'Rejected' },
  ];
  assert.equal(inv.declaredVgmKg(job, decl), 47310);
  assert.equal(inv.invoiceVgmWeightText(job, decl), '47,310 KG');
  assert.equal(inv.declaredVgmKg({ id: 'S3', containers: [{ vgmWeight: 20100 }, { vgmWeight: 20200 }] }, []), 40300, 'falls back to the VGM saved on the containers');
});

test('C9: the LUT chip shows only when no GST is charged; no fixed ARN; bank block is from Settings', () => {
  assert.equal(inv.showLutChip({ isExportZeroRated: true, igstAmount: 0 }), true);
  assert.equal(inv.showLutChip({ isExportZeroRated: true, igstAmount: 1800 }), false, 'GST charged -> no LUT chip');
  assert.equal(inv.showLutChip({ isExportZeroRated: false }), false);
  assert.equal(inv.lutReference({}, {}), '');
  assert.equal(inv.lutReference({ lutArn: 'AD123' }, { lutNumber: 'ZZ' }), 'AD123');
  assert.equal(inv.lutReference({}, { lutNumber: 'ZZ9' }), 'ZZ9');
  const print = read('../components/common/PrintModal.tsx');
  assert.doesNotMatch(print, /AD240326001928K/);
  assert.match(print, /showLutChip\(data\)/);
  assert.match(print, /invoiceVgmWeightText\(/);
  assert.match(print, /getPrimaryBankAccount\(firmDetails\)/, 'bank block: already read from Settings > Bank Accounts');
  assert.doesNotMatch(print, /\|\| 'Gandhidham'/);
});

// ── C10 / F9: arrival notice ─────────────────────────────────────────────────────────────────
const an = await import('./arrivalNoticeView.ts');

test('C10: vessel name once, ETA from the job, origin from the real shipper / agent, free time from the job', () => {
  assert.equal(an.noticeVesselVoyage('MSC ALPHA V.650W - ETA MUNDRA 19-DEC-2026', '650W'), 'MSC ALPHA / 650W');
  assert.equal(an.noticeVesselVoyage('MSC ALPHA', '650W'), 'MSC ALPHA / 650W');
  assert.equal(an.noticeVesselVoyage('', ''), '');
  const notice: any = an.buildArrivalNoticeFromIgmLine({
    igm: { vesselName: 'MSC ALPHA', voyageNumber: '650W', eta: '', agentOrigin: 'Overseas Agent (Verified Entry)', lineIgmNumber: '', lineIgmDate: '' },
    line: { hblNumber: 'H1', mblNumber: 'M1', consignee: 'Kutch Traders', containerNumber: 'MSKU1234565', sizeType: "40'HC", packageCount: '2400 BAGS', grossWeightKg: 24500 },
    job: { eta: '2026-12-19', freeDaysQty: 14, shipperName: 'Colombo Metals Ltd', originPortName: 'Colombo', podName: 'Mundra', cfsName: 'Gateway CFS', hsCode: '7602' },
    parties: [{ id: 'P1', name: 'Kutch Traders', address: 'Plot 5, GIDC', city: 'Gandhidham', pincode: '370201', country: 'India', email: 'imports@kutch.example', phone: '+91 90000 00000' }],
    firm: {}, now: '15-Dec-2026', id: 'an-1',
  });
  assert.equal(notice.eta, '19-Dec-2026');
  assert.equal(notice.polName, 'Colombo');
  assert.equal(notice.shipperName, 'Colombo Metals Ltd');
  assert.equal(notice.grantedFreeDays, 14);
  // Fix 9 D6: free time ends on the REAL arrival + free days; with only an ETA the expiry is blank ("from arrival date")
  assert.equal(notice.freeDaysExpiryDate, '');
  const arrived: any = an.buildArrivalNoticeFromIgmLine({
    igm: { vesselName: 'MSC ALPHA', voyageNumber: '650W' }, line: { hblNumber: 'H1', mblNumber: 'M1', consignee: 'Kutch Traders' },
    job: { eta: '2026-12-17', actualArrival: '2026-12-19', freeDaysQty: 14 }, parties: [], firm: {}, now: '20-Dec-2026', id: 'an-1b',
  });
  // Fix 11 E3: the expiry is never stored on the notice; it is read from the same D&D clock as Container Control when shown
  assert.equal(arrived.freeDaysExpiryDate, '');
  const arrivedJob: any = { id: 'J-AN', jobType: 'Import', eta: '2026-12-17', actualArrival: '2026-12-19', freeDaysQty: 14, containers: [] };
  const shownFt = an.noticeFreeTime(arrived, arrivedJob, { shipments: [arrivedJob] });
  assert.equal(shownFt.freeDays, 14);
  assert.equal(shownFt.expiry, '01-Jan-2027'); // Fix 11 E6: arrival day (19-Dec) = day 1 of 14
  assert.equal(notice.cfsName, 'Gateway CFS');
  assert.equal(notice.consigneeAddress, 'Plot 5, GIDC, Gandhidham, 370201, India');
  assert.equal(notice.consigneeEmail, 'imports@kutch.example', 'recipient is the consignee\'s own Party Master email');
  assert.deepEqual(notice.charges, [], 'no invented charges');
  assert.equal(notice.totalPayableINR, 0);
  assert.equal(notice.containers[0].packagesText, '2,400 BAGS');
  // nothing in the records -> blank, never OVERSEAS EXPORTER / MUNDRA / 14 days
  const bare: any = an.buildArrivalNoticeFromIgmLine({
    igm: { vesselName: 'X' }, line: { hblNumber: 'H2', mblNumber: 'M2', consignee: 'Nobody Ltd' }, job: null, parties: [], firm: {}, now: 'n', id: 'a2',
  });
  assert.equal(bare.shipperName, '');
  assert.equal(bare.polName, '');
  assert.equal(bare.podName, '');
  assert.equal(bare.grantedFreeDays, 0);
  assert.equal(bare.cfsName, '');
  assert.deepEqual(bare.containers, [], 'no empty container row');
  assert.deepEqual(bare.hsCodes, []);
});

test('F9: packages with unit, weight with KG, firm address with city + PIN, Mark Acknowledged only after sent', () => {
  assert.equal(an.packagesWithUnit('2400'), '2,400 PACKAGES');
  assert.equal(an.packagesWithUnit('80 drums'), '80 DRUMS');
  assert.equal(an.packagesWithUnit(''), '');
  // the later fix (f85cc99) prints the weight with up to 3 decimals, none when whole; this test had not been updated
  assert.equal(an.weightWithKg(24500), '24,500 KG');
  assert.equal(an.weightWithKg(24500.125), '24,500.125 KG');
  assert.equal(an.weightWithKg(0), '');
  assert.deepEqual(an.realContainerRows([{ containerNumber: '' }, { containerNumber: 'MSKU1234565' }, {}]).length, 1);
  assert.equal(an.firmAddressLine({ registeredAddress: 'Plot 1, Sector 2', city: 'Mundra', pincode: '370421' }), 'Plot 1, Sector 2, Mundra - 370421');
  assert.equal(an.firmAddressLine({ registeredAddress: 'Plot 1, Mundra, Gujarat 370421', city: 'Mundra', pincode: '370421' }), 'Plot 1, Mundra, Gujarat 370421', 'city and PIN are not repeated');
  assert.equal(an.canMarkAcknowledged('DRAFT'), false);
  assert.equal(an.canMarkAcknowledged('SENT'), true);
  assert.equal(an.canMarkAcknowledged('ACKNOWLEDGED'), false);
  assert.equal(an.noticeRecipient('Email', { consigneeName: 'Unknown Co' }, []), '', 'no recipient -> blank, never a prefilled outside address');
  const page = read('../pages/arrival-notices/ArrivalNoticePage.tsx');
  assert.doesNotMatch(page, /consignee-desk\.com|9825011223|OVERSEAS EXPORTER|PORT OF LOADING'|'439W'|41890|'382499'/);
  assert.match(page, /canMarkAcknowledged\(selectedNotice\.status\)/);
  const print = read('../components/common/PrintModal.tsx');
  assert.match(print, /showsPageImages/, 'arrival notice preview is rendered as the PDF page image');
  assert.doesNotMatch(print, /LOTKACSND2601005|RKG INTERNATIONAL|ALUMINIUM SCRAP TAINT|'JEDDAH'|ICD SANAND, INDIA/);
});

// ════════════════════════════════════════════════════════════════════════════════════════════
// PART C (C12): Dangerous Goods form
// ════════════════════════════════════════════════════════════════════════════════════════════
const dg = await import('./dgForm.ts');

test('C12: DG form has no preselected packing group, no made-up net weight, and needs EmS + package count', () => {
  const empty = { unNumber: '', properShippingName: '', imdgClass: '', packingGroup: '' as const, netQuantityKg: 0, grossWeightKg: 0, emsNumber: '', packageCount: '', packageKind: '', emergencyContact: '' };
  const problems = dg.dgFormProblems(empty);
  assert.ok(problems.includes('Packing group'));
  assert.ok(problems.includes('EmS'));
  assert.ok(problems.includes('Package count'));
  assert.ok(problems.includes('Net quantity (KG)'));
  const ok = { ...empty, unNumber: 'UN1950', properShippingName: 'AEROSOLS', imdgClass: '2.1', packingGroup: 'II' as const, netQuantityKg: 900, grossWeightKg: 1000, emsNumber: 'F-D, S-U', packageCount: '80', packageKind: 'steel drums', emergencyContact: '+91 00000 00000' };
  assert.deepEqual(dg.dgFormProblems(ok), []);
  assert.equal(dg.dgPackageText('80', 'steel drums'), '80 STEEL DRUMS');
  const page = read('../pages/transport/DangerousGoodsPage.tsx');
  assert.match(page, /data-dg-packing-group/);
  assert.match(page, /data-dg-ems-packages/);
  assert.match(page, /— Select packing group —/);
  assert.doesNotMatch(page, /'F-E, S-D'|'24 JUMBO BAGS'|'80 STEEL DRUMS'/);
});

// ════════════════════════════════════════════════════════════════════════════════════════════
// PART C (C13): smaller items
// ════════════════════════════════════════════════════════════════════════════════════════════
const cfleet = await import('./containerFleet.ts');
const cimp = await import('./containerImport.ts');
const pform = await import('./partyForm.ts');
const mdocs = await import('./manifestDocs.ts');
const egmAudit = await import('./egmAudit.ts');

test('C13: Container Control never shows an export as ARRIVED; an import is ARRIVED only once at the port', () => {
  assert.equal(cfleet.containerStageForJob({ jobType: 'Export', status: 'booked' } as any), 'BOOKING');
  assert.equal(cfleet.containerStageForJob({ jobType: 'Export', status: 'draft' } as any), 'BOOKING');
  assert.equal(cfleet.containerStageForJob({ jobType: 'Export', status: 'loaded' } as any), 'LEO/LOADED');
  assert.equal(cfleet.containerStageForJob({ jobType: 'Export', status: 'sailed' } as any), 'IN TRANSIT');
  for (const status of ['draft', 'booked', 'pickup_scheduled', 'at_cfs', 'customs_cleared', 'at_port', 'loaded', 'on_vessel', 'sailed', 'transhipment', 'discharged', 'destination_cfs', 'delivered', 'delayed', 'cancelled']) {
    assert.notEqual(cfleet.containerStageForJob({ jobType: 'Export', status } as any), 'ARRIVED', `export ${status}`);
  }
  assert.equal(cfleet.containerStageForJob({ jobType: 'Import', status: 'sailed' } as any), 'CONFIRMED');
  assert.equal(cfleet.containerStageForJob({ jobType: 'Import', status: 'at_port' } as any), 'ARRIVED');
  // Fix 11 C2 / C6: an arrived import (discharged) is ARRIVED; DISCHARGED once a discharge date is typed
  assert.equal(cfleet.containerStageForJob({ jobType: 'Import', status: 'discharged' } as any), 'ARRIVED');
  assert.equal(cfleet.containerStageForJob({ jobType: 'Import', status: 'discharged', dischargeDate: '2026-12-14' } as any), 'DISCHARGED');
});

test('C13: the CFS location comes from the job (Indian side for an import), never the overseas origin port', () => {
  assert.equal(cfleet.cfsLocationForJob({ jobType: 'Import', polName: 'Antwerp, Belgium', podName: 'Mundra, India', fpodName: 'ICD Tughlakabad' } as any), 'ICD Tughlakabad');
  assert.equal(cfleet.cfsLocationForJob({ jobType: 'Import', polName: 'Antwerp, Belgium', podName: 'Mundra, India' } as any), 'Mundra, India');
  assert.equal(cfleet.cfsLocationForJob({ jobType: 'Export', polName: 'Mundra, India', placeOfReceipt: 'Gandhidham' } as any), 'Gandhidham');
  assert.equal(cfleet.cfsLocationForJob({ jobType: 'Import' } as any), '', 'blank when the job has none, never a guessed city');
  const src = read('./containerFleet.ts');
  assert.doesNotMatch(src, /'Mundra'/);
});

test('C13: free time comes from the job and the HBL value is written onto the job', () => {
  const ctx = read('../context/AppContext.tsx');
  assert.match(ctx, /freeDaysQty: hblFree/);
  assert.match(ctx, /updateShipment\(existing\.shipmentId, \{ freeDaysQty/);
  const dd = read('./ddTariffs.ts');
  assert.match(dd, /job\.freeDaysQty/);
});

test('C13: bulk container import reads the user file only, with real checks per row', () => {
  const jobs = [{ id: 'JOB-1', bookingNo: 'BKG-9', jobType: 'Import' }, { id: 'JOB-2', jobType: 'Export' }];
  const csv = [
    'Container #,Job,Equipment Type,CFS Depot,Free Days,Seal #',
    'MSKU1234565,JOB-1,40HC,Some CFS,14,SL1',
    'MSKU1234566,JOB-1,40HC,,,',          // bad check digit
    'MSKU1234565,JOB-1,40HC,,,',          // repeated in the file
    'TEMU6000003,NOPE,20GP,,,',           // unknown job
    'TEMU6000019,BKG-9,,,,',              // no equipment
  ].join('\n');
  const r = cimp.parseContainerImport(csv, jobs, []);
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].shipmentId, 'JOB-1');
  assert.equal(r.rows[0].equipmentType, "40'HC");
  assert.equal(r.rows[0].freeTimeDays, 14);
  assert.equal(r.rows[0].direction, 'Import');
  assert.equal(r.rejected.length, 4);
  assert.ok(r.rejected.some(x => /ISO 6346/.test(x.reason)));
  assert.ok(r.rejected.some(x => /No job of yours/.test(x.reason)));
  assert.ok(r.rejected.some(x => /Equipment type/.test(x.reason)));
  assert.equal(cimp.parseContainerImport('Name\nx', jobs, []).rejected.length, 1, 'missing columns are reported');
  const modal = read('../components/container-control/BulkImportContainersModal.tsx');
  assert.doesNotMatch(modal, /Krishna Ceramics|Balaji Exim|MAPS-2404|Overseas Importer LLC|sampleBulkContainers|Mundra & Kandla Terminal Zone/);
  assert.match(modal, /parseContainerImport/);
});

test('C13: the public container view and tracking page have no sample ids or MAPS contact details', () => {
  const view = read('../components/container-control/PublicContainerTrackingView.tsx');
  assert.doesNotMatch(view, /MAPS-HBL-|MSKU2345671|919825011492|Gandhidham Terminal|DRAFT-CC-EST|INMUN/);
  assert.match(view, /data-container-not-found/);
  const track = read('../pages/tracking/PublicTrackingPage.tsx');
  assert.doesNotMatch(track, /MAPS-240342/);
  const app = read('../App.tsx');
  assert.doesNotMatch(app, /MAPS-240342|MSKU2345671/);
  const wa = read('../components/common/WhatsAppPreviewModal.tsx');
  assert.doesNotMatch(wa, /MAPS-240342/);
});

test('C13: party country never becomes "IndiaIndia"; rating shows one decimal; no invented defaults', () => {
  assert.equal(pform.cleanCountryName('IndiaIndia'), 'India');
  assert.equal(pform.cleanCountryName('India India'), 'India');
  assert.equal(pform.cleanCountryName('india'), 'India');
  assert.equal(pform.cleanCountryName('Germany'), 'Germany');
  assert.equal(pform.cleanCountryName(''), '');
  assert.equal(pform.ratingText(4.9), '4.9 / 5');
  assert.equal(pform.ratingText(5), '5 / 5');
  assert.equal(pform.ratingText(4.94), '4.9 / 5');
  assert.equal(pform.ratingText(0), 'Not rated yet');
  const page = read('../pages/parties/PartyMasterPage.tsx');
  assert.match(page, /data-party-country/);
  assert.match(page, /onFocus=\{e => e\.target\.select\(\)\}/);
  assert.doesNotMatch(page, /'Germany'|'Authorized Representative'|'Industrial Estate'/);
});

test('C13: job numbers and marks use the company prefix; MAPS only for the demo company', () => {
  assert.equal(mdocs.resolveJobPrefix({ docPrefix: 'ACM' }, false, 'Acme Freight'), 'ACM');
  assert.equal(mdocs.resolveJobPrefix({ docPrefix: 'MAPS' }, false, 'Acme Freight'), 'JOB', 'reserved prefix is never used by another company, and the name is never used (R6)');
  assert.equal(mdocs.resolveJobPrefix({ docPrefix: '', invoicePrefix: 'MT' }, false, 'Mapstesting'), 'MT', 'the saved prefix, never one made from the company name');
  assert.equal(mdocs.resolveJobPrefix({}, false, ''), 'JOB');
  assert.equal(mdocs.resolveJobPrefix({ docPrefix: '' , hblPrefix: 'MAPS' }, true, 'Maps Freight'), 'MAPS');
  const modal = read('../pages/shipments/CreateShipmentModal.tsx');
  assert.doesNotMatch(modal, /`MAPS-24|`MAPS \//);
  assert.match(modal, /resolveJobPrefix\(/);
});

test('C13: an import ETD is never pre-filled with today and a past ETD is allowed for an import', () => {
  const modal = read('../pages/shipments/CreateShipmentModal.tsx');
  assert.match(modal, /jobType === 'Import'\) setEtdValue\(''\)/);
  assert.match(modal, /jobType !== 'Import' && !isNaN\(etdDateObj\.getTime\(\)\) && daysBetween\(getToday\(\), etdDateObj\) < 0/);
  assert.match(modal, /jobType !== 'Import' && !isNaN\(etdParsed\.getTime\(\)\)/);
});

test('C13: quote, IGM upload, SI ingest and EGM draft actions are written to the audit log', () => {
  const ctx = read('../context/AppContext.tsx');
  assert.match(ctx, /addAuditLog\('Created Quote', 'Quotes'/);
  assert.match(ctx, /addAuditLog\('Uploaded Inward Manifest \(IGM\)', 'IGM'/);
  assert.match(ctx, /addAuditLog\('Ingested Shipping Instruction', 'SI'/);
  const f = (id: string, extra: any = {}) => ({ id, vesselVoyage: 'MV TEST 001W', vesselName: 'MV TEST', voyageNumber: '001W', hblCount: 2, containerCount: 3, amendments: [], status: 'Draft', ...extra });
  const created = egmAudit.egmAuditEntries([], [f('e1') as any]);
  assert.equal(created.length, 1);
  assert.equal(created[0].action, 'Created EGM Draft');
  assert.equal(egmAudit.egmAuditEntries([f('e1') as any], [f('e1') as any]).length, 0, 'no change -> no entry');
  const filed = egmAudit.egmAuditEntries([f('e1') as any], [f('e1', { status: 'Filed', iemNumber: 'IEM1' }) as any]);
  assert.equal(filed[0].action, 'Filed EGM to ICEGATE');
  const amended = egmAudit.egmAuditEntries([f('e1', { status: 'Filed' }) as any], [f('e1', { status: 'Amended', amendments: [{ id: 'a1', reasonCode: 'DGFT-01' }] }) as any]);
  assert.equal(amended[0].action, 'Amended EGM');
  assert.equal(created[0].eventId, egmAudit.egmAuditEntries([], [f('e1') as any])[0].eventId, 'same event -> same id (never logged twice)');
  const page = read('../pages/manifests/ExportManifestPage.tsx');
  assert.match(page, /egmAuditEntries\(egmFilings, updated\)/);
});

test('F11: cargo manifest overrides log the user and a reason in the audit log (already fixed)', () => {
  // Fix 9 D9: the override (and its audit row) is saved by AppContext.saveManifestOverride on the voyage's manifest record
  const page = read('../context/AppContext.tsx');
  assert.match(page, /'MANIFEST_OVERRIDE'/);
  assert.match(page, /Reason: \$\{reason\.trim\(\)\}/);
  assert.match(page, /currentUser\?\.name/);
  assert.match(read('../pages/manifests/CargoManifestPage.tsx'), /saveManifestOverride\(activeSailing\.vesselName, activeSailing\.voyageNo, editingRow\.key, editingRow\.draft, editingRow\.reason/);
});

// ════════════════════════════════════════════════════════════════════════════════════════════
// PART D: ROUND 10 LEFTOVERS
// ════════════════════════════════════════════════════════════════════════════════════════════
test('D1: the DO form has no demo hint or default for a customer company (demo values only via demoSample)', () => {
  const modal = read('../pages/delivery-orders/CreateDeliveryOrderModal.tsx');
  for (const demo of ['LANDOMUN3632026', 'LCSOHMUNSOH2600163', "EUPHORIA / 'E603WMUN", 'SOHAR', 'UNIQUE SPEDITORER', 'ALUMINIUM SCRAP', '76020010']) {
    const lines = modal.split('\n').filter(l => l.includes(demo));
    for (const l of lines) assert.match(l, /demoSample\(|isNewTenantWorkspace\(\)|\/\//, `${demo} must sit behind demoSample: ${l.trim()}`);
  }
  assert.doesNotMatch(modal, /placeholder="[^"]*(LANDO|EUPHORIA|SOHAR|MAPSDO)/);
});

test('D2: a new quote does not start as Mundra to Mundra', () => {
  const page = read('../pages/rates-quotes/QuotationPipelinePage.tsx');
  assert.match(page, /const \[polCode, setPolCode\] = useState<string>\(''\)/);
  assert.match(page, /const \[podCode, setPodCode\] = useState<string>\(''\)/);
  assert.doesNotMatch(page, /'Mundra CFS'/);
});

test('D3: Customer Portal card does not claim "Mundra Port"', () => {
  const page = read('../pages/customer-portal/CustomerPortalPage.tsx');
  assert.doesNotMatch(page, /In transit or at Mundra Port/);
  assert.doesNotMatch(page, /'MAPS NVOCC'/);
});

// ════════════════════════════════════════════════════════════════════════════════════════════
// PART E: DASHBOARD (look and honesty). The data rules are tested above (dashboardView).
// ════════════════════════════════════════════════════════════════════════════════════════════
test('E: the dashboard page has independent columns, one date format and no fake claims', () => {
  const page = read('../pages/dashboard/DashboardPage.tsx');
  assert.match(page, /data-dash-col="left"/);
  assert.match(page, /data-dash-col="right"/);
  assert.match(page, /data-todays-priority/);
  assert.match(page, /Nothing urgent today/);
  assert.match(page, /data-check-margin/);
  assert.match(page, /No data yet/);
  assert.match(page, /formatDashDate/);
  assert.doesNotMatch(page, /Real-time AIS|banking desk|Shipper Score|APSEZ \/ MICT|Renewal Queued/);
  // Fix 11 B1: the LC / insurance expiry card was built from sample records only (no real LC or insurance list
  // exists yet), so it is removed; the "Expires Expired" wording it once had can no longer appear.
  assert.doesNotMatch(page, /Insurance & LC Expiry Alerts/);
});

// ════════════════════════════════════════════════════════════════════════════════════════════
// PART F: FAKE OR STATIC CONTENT A CUSTOMER WOULD SEE
// ════════════════════════════════════════════════════════════════════════════════════════════
const alertsMod = await import('./alertsView.ts');
const timelineMod = await import('./timelineView.ts');
const integMod = await import('./integrationStatus.ts');
const rulesMod = await import('./approvalRules.ts');
const reconMod = await import('./mblReconView.ts');
const tdrMod = await import('./tdrView.ts');
const delMod = await import('./shipmentDelete.ts');
const lclMod = await import('./lclShares.ts');
const partyMod = await import('./partyForm.ts');
const sailGen = await import('../utils/sailingGenerators.ts');

const F_NOW = new Date(2026, 11, 16, 10, 0, 0);
const F_TODAY = new Date(2026, 11, 16);

test('F1: alerts are built from real records with stored times, and are empty when nothing qualifies', () => {
  assert.deepEqual(alertsMod.buildAlerts({ shipments: [], invoices: [], auditLogs: [], now: F_NOW, today: F_TODAY }), []);

  const alerts = alertsMod.buildAlerts({
    shipments: [
      { id: 'S1', status: 'booked', serviceType: 'FCL', tradeType: 'export', vesselName: 'VESSEL A', voyageNumber: '12W', cyCutoff: '16-Dec-2026 20:00', containers: [{ containerNumber: 'MSKU1234565' }] },
      // imports never get cut-off alerts
      { id: 'S2', status: 'in_transit', jobType: 'Import', cyCutoff: '16-Dec-2026 20:00' },
    ],
    invoices: [{ id: 'i1', invoiceNumber: 'INV-1', billToPartyName: 'Acme Ltd', dueDate: '01-Dec-2026', balanceDue: 5000, status: 'Issued', grandTotal: 5000 }],
    auditLogs: [
      { id: 'a1', action: 'Created HBL', entityId: 'HBL-1', details: 'Created HBL HBL-1', timestamp: '2026-12-16T09:30:00+05:30' },
      { id: 'a2', action: 'Logged MBL', entityId: 'MBL-1', details: 'x', timestamp: '2026-12-15T09:30:00+05:30' },
      { id: 'a3', action: 'Updated Shipment', entityId: 'S1', details: 'status booked -> loaded', timestamp: '2026-12-16T08:00:00+05:30' },
      // too old: outside the 7 day window
      { id: 'a4', action: 'Created HBL', entityId: 'HBL-0', details: 'old', timestamp: '2026-11-01T09:30:00+05:30' },
      // not an alert
      { id: 'a5', action: 'Viewed Dashboard', entityId: '-', details: 'x', timestamp: '2026-12-16T09:00:00+05:30' },
    ],
    now: F_NOW,
    today: F_TODAY,
  });
  const titles = alerts.map(a => a.title).join(' | ');
  assert.match(titles, /CY gate-in cut-off within 24 hours: S1/);
  assert.match(titles, /Invoice overdue: Acme Ltd/);
  assert.match(titles, /New HBL HBL-1/);
  assert.match(titles, /New MBL MBL-1/);
  assert.match(titles, /Status changed: S1/);
  assert.doesNotMatch(titles, /S2|HBL-0/);
  // the container number comes from the job, nothing is canned
  assert.match(alerts.find(a => a.id.startsWith('cutoff-'))!.description, /container MSKU1234565/);
  assert.ok(alerts.every(a => a.at instanceof Date && !Number.isNaN(a.at.getTime()) && a.ago.length > 0), 'every alert carries a stored time');
  // cut-offs still ahead come first
  assert.ok(alerts[0].id.startsWith('cutoff-'));
});

test('F1: the bell reads these alerts and says "No alerts" when empty (no canned notices)', () => {
  const center = read('../components/common/NotificationsCenter.tsx');
  assert.match(center, /buildAlerts\(/);
  assert.match(center, /data-no-alerts/);
  assert.match(center, /No alerts/);
  assert.doesNotMatch(center, /INITIAL_NOTIFICATIONS|MSKU1234567|TCLU|GESU/);
  const header = read('../components/layout/Header.tsx');
  assert.match(header, /data-alert-dot/);
  assert.match(header, /buildAlerts\(/);
});

test('F2: search shows the same status words as the register and no second app version', () => {
  const search = read('../components/common/GlobalSearchModal.tsx');
  assert.match(search, /getShipmentStatusBadge\(/);
  assert.match(search, /isInvoiceOverdue\(/);
  // Fix 14 N1: the window no longer shows a version at all (it is in Settings), so it can never disagree
  assert.doesNotMatch(search, />[^<]*v\d\.\d/);
});

test('F3: Corridor Intelligence is computed from the company records, with no penalty claims or typos', () => {
  const page = read('../pages/intelligence/IntelligencePage.tsx');
  assert.match(page, /Computed from your records/);
  assert.doesNotMatch(page, /Saled/);
  assert.doesNotMatch(page, /penalt(y|ies) (of|up to|under)|₹\s?\d+,?\d* ?(lakh|crore) fine|Section 1[0-9]{2}/i);
});

test('F4: the register timeline lists every open job with an ETD-to-ETA bar and a title from the real dates', () => {
  const jobs = [
    { id: 'S1', status: 'booked', etd: '20-Dec-2026', eta: '10-Jan-2027' },
    { id: 'S2', status: 'in_transit', etd: '10-Dec-2026', eta: '25-Dec-2026' },
    { id: 'S3', status: 'delivered', etd: '01-Nov-2026', eta: '20-Nov-2026' },
    { id: 'S4', status: 'booked', etd: '', eta: '' },
  ];
  assert.deepEqual(timelineMod.activeTimelineJobs(jobs).map(j => j.id), ['S1', 'S2', 'S4']);
  const tl = timelineMod.buildTimeline(jobs, F_TODAY);
  assert.equal(tl.bars.length, 3, 'every open job gets a row');
  assert.equal(tl.rangeLabel, '10-Dec-2026 to 10-Jan-2027');
  const s1 = tl.bars.find(b => b.jobId === 'S1')!;
  const s2 = tl.bars.find(b => b.jobId === 'S2')!;
  assert.equal(s1.etd, '20-Dec-2026');
  assert.equal(s1.eta, '10-Jan-2027');
  assert.equal(s1.days, 21);
  assert.ok(s2.startPct! < s1.startPct!, 'sorted by date');
  assert.equal(tl.bars.find(b => b.jobId === 'S4')!.startPct, null, 'no dates, no made-up bar');
  assert.equal(timelineMod.buildTimeline([], F_TODAY).bars.length, 0);
  const page = read('../pages/shipments/ShipmentsPage.tsx');
  assert.match(page, /data-register-timeline/);
  assert.match(page, /getShipmentStatusBadge\(/);
});

test('F5: DSR shows the real generation time and never claims an e-mail schedule', () => {
  const page = read('../pages/reports/ReportsPage.tsx');
  assert.doesNotMatch(page, /Auto-Emailed/);
  assert.match(page, /getNow\(\)/);
});

test('F6: integrations say "Not connected" unless credentials are saved', () => {
  const none = integMod.buildIntegrationRows(null, '');
  for (const k of ['tally', 'whatsapp', 'icegate', 'razorpay', 'edi']) {
    const row = none.find(r => r.key === k)!;
    assert.equal(row.status, 'Not connected', k);
    assert.equal(row.connected, false);
  }
  assert.equal(none.find(r => r.key === 'upi')!.status, 'Set UPI in Bank tab');
  const saved = integMod.buildIntegrationRows({ tally: { apiKey: 'abc' }, razorpay: { username: 'u' } }, 'maps@upi');
  assert.equal(saved.find(r => r.key === 'tally')!.status, 'Connected');
  assert.equal(saved.find(r => r.key === 'razorpay')!.status, 'Not connected', 'a user name without a password is not credentials');
  assert.equal(saved.find(r => r.key === 'upi')!.status, 'Configured');
  assert.match(read('../pages/settings/SettingsPage.tsx'), /buildIntegrationRows\(/);
});

test('F7: an approval rule says "Enforced" only where the module really checks it', () => {
  const byKey = Object.fromEntries(rulesMod.APPROVAL_RULES.map(r => [r.key, r]));
  assert.equal(rulesMod.approvalRuleLabel(byKey.dd_discount), 'Not enforced yet');
  assert.equal(rulesMod.approvalRuleLabel(byKey.dg_authorise), 'Enforced in Dangerous Goods');
  assert.equal(rulesMod.approvalRuleLabel(byKey.do_waiver), 'Enforced in Delivery Order');
  // the claim is backed by the module's own check
  // Fix 11 G2: the DG approval check is edit rights on Dangerous Goods through rbac (was a role-name list)
  assert.match(read('../pages/transport/DangerousGoodsPage.tsx'), /canEditModule\(currentUser\.role, 'dangerous_goods'\)/);
  assert.match(read('../pages/delivery-orders/CreateDeliveryOrderModal.tsx'), /canWaiveDoGate\(/);
  const booking = read('../pages/shipments/CreateShipmentModal.tsx');
  // Fix 11 G2: the booking credit override is checked by can(user, 'credit.release'), never a role name
  assert.match(booking, /can\(currentUser, 'credit\.release'\)/);
  assert.match(booking, /Blocked Credit Override/);
  assert.match(read('../pages/settings/SettingsPage.tsx'), /data-approval-rule/);
});

test('F8: MBL reconciliation % comes from the linked HBLs; the EDI panel has no fake acknowledgements', () => {
  const rec = {
    hblBreakdowns: [
      { linkedFound: true, issues: [] },
      { linkedFound: true, issues: ['Weight differs'] },
      { linkedFound: false, issues: ['HBL missing'] },
      { linkedFound: true, issues: [] },
    ],
    totalLinkedHblWeightKg: 9000,
  } as any;
  const sum = reconMod.summariseMblReconciliation(rec, 10000);
  assert.equal(sum.linked, 4);
  assert.equal(sum.matching, 2);
  assert.equal(sum.percent, 50);
  assert.equal(sum.weightCoveragePercent, 90);
  assert.equal(reconMod.summariseMblReconciliation({ hblBreakdowns: [], totalLinkedHblWeightKg: 0 } as any, 0).percent, 0);
  assert.equal(reconMod.reconciledBadgeText(0, 0), 'NO MBLs YET');
  assert.match(reconMod.reconciledBadgeText(1, 2), /50% RECONCILED \(1\/2\)/);
  const page = read('../pages/mbl/MblPage.tsx');
  assert.match(page, /No EDI messages yet/);
  assert.doesNotMatch(page, /100% RECONCILED/);
});

test('F10: TDR voyage picker lists every voyage with jobs; the agent e-mail comes from the job, never a prefilled outside address', () => {
  const sailings = [{ id: 'sl1', vesselName: 'MSC AAA', voyageNo: '01W', destinationAgentEmail: '', destinationAgentName: '' }] as any;
  const jobs = [
    { id: 'S1', vesselName: 'MSC AAA', voyageNumber: '01W', agentName: 'Gulf Agent LLC', agentId: 'p1' },
    { id: 'S2', vesselName: 'MAERSK BBB', voyageNumber: '22E', agentName: 'Gulf Agent LLC', agentId: 'p1' },
    { id: 'S3', vesselName: 'CMA CCC', voyageNumber: '', agentName: '' },
    { id: 'S4', vesselName: 'ONE DDD', voyageNumber: '09W', status: 'cancelled' },
  ];
  const hbls = [{ oceanVessel: 'ZIM EEE', voyageNo: '05N' }];
  const list = tdrMod.tdrVoyages(sailings, jobs, hbls);
  assert.deepEqual(list.map(v => `${v.vesselName}/${v.voyageNo}`), ['MSC AAA/01W', 'MAERSK BBB/22E', 'ZIM EEE/05N']);
  const parties = [{ id: 'p1', name: 'Gulf Agent LLC', email: 'ops@gulfagent.example' }];
  assert.equal(tdrMod.tdrAgentRecipient(list[1], jobs, parties).email, 'ops@gulfagent.example');
  assert.equal(tdrMod.tdrAgentRecipient(list[2], jobs, parties).email, '', 'no agent on the job, no recipient');
  assert.equal(tdrMod.tdrAgentRecipient({ ...list[0], destinationAgentEmail: 'x@y.example' } as any, jobs, parties).email, 'x@y.example');
  assert.equal(tdrMod.tdrDateText('2026-12-20'), '20-Dec-2026');
  assert.equal(tdrMod.tdrContainerText('msku 123456-5'), 'MSKU1234565');
  const page = read('../pages/tdr/TdrPage.tsx');
  assert.doesNotMatch(page, /gulfmaritime/);
  // Fix 11 I3: every app-made message is a Draft (it still reads "Not sent (simulation)" on screen)
  assert.match(page, /status: 'Draft'/);
});

test('F11: cargo manifest groups by B/L, reports the 9 sections, and never invents a net weight', () => {
  assert.equal(sailGen.CARGO_BLOCK_SECTIONS.length, 9);
  const empty = sailGen.cargoBlockSectionStatus({} as any, {} as any);
  assert.equal(empty.present.length + empty.missing.length, 9);
  assert.ok(empty.missing.includes('IEC') && empty.missing.includes('Net weight of goods'));
  const full = sailGen.cargoBlockSectionStatus(
    {
      hsCodes: ['28151110'],
      batches: [{ packingSpec: '25 kg bag', batchNo: 'B1' }],
      commercialInvoices: [{ invoiceNo: 'CI-1' }],
      shippingBills: [{ sbNo: '123' }],
      shipperAddress: 'Plot 1, Mundra\nIEC: ABCDE12345',
      grossWeightKg: 20000,
    } as any,
    { packageCount: 800, netWeightKg: 19500, grossWeightKg: 20000 } as any,
  );
  assert.deepEqual(full.missing, []);
  assert.doesNotMatch(read('../utils/sailingGenerators.ts'), /0\.96/);
  const page = read('../pages/manifests/CargoManifestPage.tsx');
  assert.match(page, /blGroups/);
  assert.match(page, /rowSpan/);
  assert.match(page, /data-sections-status/);
});

test('F12: quote print shows the carrier only when chosen and one free-time line only when set; pipeline KPIs need 5 quotes', () => {
  const print = read('../components/common/PrintModal.tsx');
  assert.match(print, /data-quote-carrier/);
  assert.match(print, /data-quote-free-time/);
  assert.doesNotMatch(print, /freeDaysPod \?\? 14/);
  const terms = read('../utils/quotationHelpers.ts');
  assert.doesNotMatch(terms, /18% p\.a\.|14 days free|free time of 14/i);
  const pipe = read('../pages/rates-quotes/QuotationPipelinePage.tsx');
  assert.match(pipe, /const kpiReady = totalQuotes >= 5;/);
  assert.match(pipe, /data-kpi-hidden/);
  assert.doesNotMatch(pipe, /industry average/i);
  assert.match(pipe, /!isNewTenantWorkspace\(\)/);
});

test('F13: Party Master blocks archive on a party with jobs, invoices or vendor bills, and says why', () => {
  const party = { id: 'p1', name: 'Acme Ltd' };
  const none = partyMod.partyLinkCounts(party, [], [], []);
  assert.deepEqual(none, { jobs: 0, invoices: 0, bills: 0 });
  assert.equal(partyMod.partyArchiveBlockReason(none), '');

  const withInvoice = partyMod.partyLinkCounts(party, [], [{ billToPartyId: 'p1' }, { billToPartyName: ' ACME ltd ' }, { billToPartyId: 'p9', billToPartyName: 'Other' }], []);
  assert.equal(withInvoice.invoices, 2);
  assert.match(partyMod.partyArchiveBlockReason(withInvoice), /2 invoices/);

  const withBill = partyMod.partyLinkCounts(party, [{}], [], [{ vendorId: 'p1' }]);
  assert.equal(partyMod.partyArchiveBlockReason(withBill), 'Cannot archive: this party has 1 job, 1 vendor bill');

  assert.equal(partyMod.ratingText(4.9), '4.9 / 5');
  const page = read('../pages/parties/PartyMasterPage.tsx');
  assert.match(page, /partyArchiveBlockReason\(/);
  assert.match(page, /data-archive-disabled/);
  // the data layer refuses the same archive, so the screen rule cannot be bypassed
  assert.match(read('../context/AppContext.tsx'), /partyArchiveBlockReason\(partyLinkCounts\(target, \[\], invoices, vendorBills\)\)/);
});

test('F14: LCL box capacities are the ISO values and adding a consignment asks first when other shares change', () => {
  const iso = await_iso();
  assert.ok(Math.abs(iso.c20.maxCbm - 33) < 1 && Math.abs(iso.c20.maxPayloadKg - 28000) < 500);
  assert.ok(Math.abs(iso.c40.maxCbm - 76) < 1 && Math.abs(iso.c40.maxPayloadKg - 28500) < 500);

  const box = [
    { id: '1', hbl: 'H1', shipper: 'A', cbm: 10, weight: 4000 },
    { id: '2', hbl: 'H2', shipper: 'B', cbm: 10, weight: 4000 },
  ];
  const add = { id: '3', hbl: 'H3', shipper: 'C', cbm: 20, weight: 8000 };
  // freight 1000 split by volume: A and B pay 500 each now, 250 each after C joins
  const changes = lclMod.lclShareChanges(box, add, 'volume', 1000);
  assert.deepEqual(changes.map(c => [c.hbl, c.beforeUsd, c.afterUsd]), [['H1', 500, 250], ['H2', 500, 250]]);
  // nothing to confirm when there is no shared freight yet, or the box is empty
  assert.deepEqual(lclMod.lclShareChanges(box, add, 'volume', 0), []);
  assert.deepEqual(lclMod.lclShareChanges([], add, 'volume', 1000), []);
  assert.equal(lclMod.lclShareUsd(box[0], box, 'equal', 1000), 500);

  const page = read('../pages/consolidation/ConsolidationPage.tsx');
  assert.match(page, /lclShareChanges\(items, newItem, allocationMethod, totalSharedOceanFreightUSD\)/);
  assert.match(page, /data-lcl-share-confirm/);
  assert.match(page, /data-lcl-confirm-add/);
  assert.doesNotMatch(page, /APSEZ \/ MICT/);
});

function await_iso() {
  // read the ISO table through the source so the test does not depend on the import graph of the page
  const src = read('./iso6346.ts');
  const grab = (code: string) => {
    const m = new RegExp(`code: "${code}"[^}]*maxPayloadKg: (\\d+)[^}]*maxCbm: ([\\d.]+)`).exec(src)!;
    return { maxPayloadKg: Number(m[1]), maxCbm: Number(m[2]) };
  };
  return { c20: grab("20'GP"), c40: grab("40'HC") };
}

test('F15: the register hides Delete on a job that has invoices, bills, HBL, MBL, documents, DO or VGM', () => {
  const empty = { invoices: [], vendorBills: [], hbls: [], mbls: [], documents: [], deliveryOrders: [], vgmDeclarations: [] } as any;
  assert.equal(delMod.shipmentDeleteBlockReason({ id: 'S1' }, empty), '');
  const reason = delMod.shipmentDeleteBlockReason(
    { id: 'S1' },
    { ...empty, invoices: [{ shipmentId: 'S1' }], hbls: [{ shipmentId: 'S1' }], mbls: [{ shipmentId: 'S1' }], documents: [{ shipmentId: 'S1' }, { shipmentId: 'S1' }], vendorBills: [{ shipmentId: 'S1' }] },
  );
  assert.match(reason, /1 invoice/);
  assert.match(reason, /1 vendor bill/);
  assert.match(reason, /an HBL/);
  assert.match(reason, /an MBL/);
  assert.match(reason, /2 documents/);
  // another job's paper does not block this one
  assert.equal(delMod.shipmentDeleteBlockReason({ id: 'S2' }, { ...empty, invoices: [{ shipmentId: 'S1' }] }), '');
  for (const key of ['deliveryOrders', 'vgmDeclarations'] as const) {
    assert.notEqual(delMod.shipmentDeleteBlockReason({ id: 'S1' }, { ...empty, [key]: [{ shipmentId: 'S1' }] }), '', key);
  }
  const page = read('../pages/shipments/ShipmentsPage.tsx');
  assert.match(page, /shipmentDeleteBlockReason\(/);
  assert.match(page, /data-delete-blocked/);
  assert.match(read('../context/AppContext.tsx'), /const blockReason = shipmentDeleteBlockReason\(/);
});

test('F: dispatches are only logged, never sent', () => {
  const wa = read('../components/common/WhatsAppPreviewModal.tsx');
  // Fix 11 I3: app-made messages are saved as Draft
  assert.match(wa, /status: 'Draft'/);
  assert.doesNotMatch(wa, /status: 'Sent'/);
  assert.match(wa, /It was not sent\./);
});
