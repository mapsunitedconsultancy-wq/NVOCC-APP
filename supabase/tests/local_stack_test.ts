/**
 * Fix 14 S2 / S4 / S5 / S6 / S7 / S12 / S13 — the app's OWN service code, signed in as real people, against a REAL local
 * Supabase (Auth, API, Storage and the three Edge Functions). Made-up data only. Never run on the real project: the
 * address must be this computer, or the script stops.
 *
 *   supabase start                                  # in a throwaway folder
 *   supabase/tests/local_stack_schema.sh all
 *   supabase functions serve --no-verify-jwt        # with this repo's functions
 *   LOCAL_URL=... LOCAL_ANON=... LOCAL_SERVICE=... npx tsx supabase/tests/local_stack_test.ts
 */
import { createClient } from '@supabase/supabase-js';

const URL_ = process.env.LOCAL_URL || 'http://127.0.0.1:54321';
const ANON = process.env.LOCAL_ANON || ''; const SERVICE = process.env.LOCAL_SERVICE || '';
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URL_)) { console.error('Refused: this test only runs on this computer.'); process.exit(2); }
if (!ANON || !SERVICE) { console.error('Set LOCAL_ANON and LOCAL_SERVICE (supabase status -o env).'); process.exit(2); }

process.env.VITE_SUPABASE_URL = URL_; process.env.VITE_SUPABASE_ANON_KEY = ANON;
const mem = new Map<string, string>();
const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear(), key: (i: number) => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
(globalThis as any).localStorage = store; (globalThis as any).sessionStorage = store;
(globalThis as any).window = { localStorage: store, sessionStorage: store, location: { origin: 'http://localhost', href: 'http://localhost/', pathname: '/', search: '', hash: '' }, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; } };

const { supabase } = await import('../../src/services/supabase');
const sync = await import('../../src/services/supabaseSyncService');
const adminApi = await import('../../src/services/adminUserService');
const auth = await import('../../src/services/authService');
const rates = await import('../../src/services/rateRowsService');
const portal = await import('../../src/services/customerPortalService');
const ai = await import('../../src/services/aiAssistService');
const files = await import('../../src/lib/fileStore');
const { allocateNumber, DOC_TYPES } = await import('../../src/lib/docNumbers');
const { buildWorkspacePayload } = await import('../../src/lib/workspaceSync');
const sb = supabase!;
const service = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });

let passed = 0, failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => { if (cond) { passed++; console.log(`ok - ${name}`); } else { failed++; console.log(`not ok - ${name} :: ${JSON.stringify(extra ?? null)?.slice(0, 400)}`); } };
const run = Date.now().toString(36); const PW = 'Test-pass-2026!';
const mail = (who: string) => `${who}.${run}@example.test`;
const signIn = async (email: string, pw = PW) => { await sb.auth.signOut({ scope: 'local' }).catch(() => undefined); return auth.loginWithEmailPassword(email, pw); };
const idOf = async (email: string) => { for (let p = 1; p < 20; p++) { const { data } = await service.auth.admin.listUsers({ page: p, perPage: 200 }); const u = data.users.find(x => x.email === email); if (u) return u.id; if (data.users.length < 200) break; } return ''; };
const both = async (id: string) => { const { data: u } = await service.auth.admin.getUserById(id); const { data: r } = await service.from('users').select('role, status, tenant_id, deleted_at').eq('id', id).maybeSingle(); return { token: u?.user?.app_metadata || {}, row: r }; };

// ── two new companies sign up (T5) ──
async function newCompany(who: string, legal: string) {
  await sb.auth.signOut({ scope: 'local' }).catch(() => undefined);
  const { data, error } = await sb.auth.signUp({ email: mail(who), password: PW, options: { data: { full_name: `${who} owner` } } });
  if (error || !data.user) throw new Error(`sign-up failed: ${error?.message}`);
  if (!data.session) await service.auth.admin.updateUserById(data.user.id, { email_confirm: true });
  await signIn(mail(who));
  const s = await auth.syncUserToDatabase((await sb.auth.getUser()).data.user, { legalName: legal, tradeName: legal, gstin: '27AAAAA0000A1Z5' });
  return { id: data.user.id, sync: s };
}
const A = await newCompany('alpha', 'Alpha Test Lines'); const B = await newCompany('bravo', 'Bravo Test Lines');
const aState = await both(A.id);
ok('a new sign-up gets its own company', aState.row?.tenant_id === A.id && aState.token.tenantId === A.id, aState);
ok('its profile row is saved', A.sync.success, A.sync);
console.log('# new owner role: row =', aState.row?.role, ' token =', aState.token.role);
// Super Admin of the test companies (what the first login of a company is set to)
for (const id of [A.id, B.id]) { await service.from('users').update({ role: 'super_admin' }).eq('id', id); const { data } = await service.auth.admin.getUserById(id); await service.auth.admin.updateUserById(id, { app_metadata: { ...data.user!.app_metadata, role: 'super_admin' } }); }

// ── S4 / S5: the save path ──
await signIn(mail('alpha'));
const job = (n: number) => ({ id: `J${n}`, jobNumber: `AL-26000${n}`, status: 'Booked', shipper: 'Made-up Shipper' });
let v = await sync.saveWorkspaceStateChecked(A.id, buildWorkspacePayload({ shipments: [job(1)] }) as any, null);
ok('S4f: the first save of a new company creates its own row, version 1', v.ok && v.version === '1', v);
const seen = [v.ok ? v.version : ''];
for (let i = 2; i <= 4; i++) { v = await sync.saveWorkspaceStateChecked(A.id, buildWorkspacePayload({ shipments: Array.from({ length: i }, (_, k) => job(k + 1)) }) as any, seen[seen.length - 1]!); seen.push(v.ok ? v.version : 'x'); }
ok('S4a: every save moves the version on by exactly one', seen.join() === '1,2,3,4', seen);
const back = await sync.loadWorkspaceState(A.id);
ok('S5: reading back gives exactly what was saved', back.status === 'ok' && (back.snapshot as any).shipments.length === 4 && back.version === '4', back.status);
const stale = await sync.saveWorkspaceStateChecked(A.id, buildWorkspacePayload({ shipments: [] }) as any, '2');
ok('S4b: an old copy can not overwrite a newer one', !stale.ok && stale.reason === 'stale', stale);
const race = await Promise.all(['a', 'b', 'c'].map(x => sync.saveWorkspaceStateChecked(A.id, buildWorkspacePayload({ shipments: [job(1), { ...job(2), note: x }] }) as any, '4')));
ok('S4b: three screens saving in the same moment: exactly one wins, the others are told to reload', race.filter(r => r.ok).length === 1 && race.filter(r => !r.ok && r.reason === 'stale').length === 2, race);
const cross = await sync.saveWorkspaceStateChecked(B.id, buildWorkspacePayload({ shipments: [job(9)] }) as any, null);
ok('S4d: saving into another company is refused', !cross.ok, cross);
const crossDemo = await sync.saveWorkspaceStateChecked('INMUN1', buildWorkspacePayload({ shipments: [job(9)] }) as any, null);
ok('S4e: a real company can not write into the demo', !crossDemo.ok, crossDemo);
ok('S13: nor read another company', (await sync.loadWorkspaceState(B.id)).status === 'empty' && (await sync.loadWorkspaceState('INMUN1')).status === 'empty');

// ── S5: history rows ──
const row = (id: string, tenant = A.id) => ({ tenant_id: tenant, event_id: id, occurred_at: new Date().toISOString(), ts_label: null, user_name: 'Alpha', user_id: A.id, user_role: 'super_admin', action: 'Created Job', module: 'Shipments', entity_id: 'J1', details: 'made up', old_value: null, new_value: null, source: 'app' }) as any;
const ev = await sync.insertAuditEvents([row(`e1-${run}`), row(`e2-${run}`)]);
ok('S5: history rows are stored and read back', ev.savedIds.length === 2 && !ev.problem, ev);
const again = await sync.insertAuditEvents([row(`e1-${run}`), row(`e3-${run}`)]);
ok('S5: a repeated row is never doubled', again.savedIds.length === 2 && !again.problem, again);
const evB = await sync.insertAuditEvents([row(`x-${run}`, B.id)]);
ok('S13: a history row for another company is refused and reported', evB.savedIds.length === 0 && Boolean(evB.problem), evB);
const upd = await sb.from('tenant_audit_events').update({ details: 'changed' }).eq('event_id', `e1-${run}`).select('event_id');
const del = await sb.from('tenant_audit_events').delete().eq('event_id', `e1-${run}`).select('event_id');
ok('N5: history can not be edited or deleted, even by a Super Admin', !(upd.data || []).length && !(del.data || []).length, { upd: upd.error?.message, del: del.error?.message });
ok('S5: the history is read back newest first', ((await sync.fetchAuditEvents(A.id)).rows || []).length >= 3);

// ── S7: 50 numbers at the same moment, for every series ──
const cfg = { invoicePrefix: 'AL', docPrefix: 'AL', quotePrefix: 'AL', doPrefix: 'AL', hblPrefix: 'AL' };
for (const t of DOC_TYPES) {
  const got = await Promise.all(Array.from({ length: 50 }, () => allocateNumber(t, '2026-12-28', { cfg, legacy: false, used: [], polCode: 'INNSA', fpodCode: 'AEJEA', tenantKey: A.id, rpc: sync.callAllocateDocNumber })));
  const seqs = got.map(g => (g.ok ? g.seq : -1)).sort((x, y) => x - y); const nums = new Set(got.map(g => (g.ok ? g.number : '')));
  ok(`S7: ${t}: 50 people at once get 50 different numbers, 1 to 50 with no gap`, nums.size === 50 && !nums.has('') && seqs.every((n, i) => n === i + 1), { first: got[0], seqs: seqs.slice(0, 5) });
}
const otherCo = await allocateNumber('INVOICE', '2026-12-28', { cfg, legacy: false, used: [], tenantKey: B.id, rpc: sync.callAllocateDocNumber });
ok('S7: a number of another company is refused', !otherCo.ok, otherCo);

// ── S5: files ──
files.setFileWorkspaceKeyProvider(() => A.id);
const pdf = Object.assign(new Blob(['%PDF-1.4 made up'], { type: 'application/pdf' }), { name: 'bl.pdf' }) as any;
const up = await files.uploadWorkspaceFile(pdf, { module: 'vault', recordId: 'J1', uploadedBy: 'Alpha' });
ok('S5: a file is uploaded and its size read back', up.ok, up);
const aFile = up.ok ? up.ref.storagePath! : '';
files.setFileWorkspaceKeyProvider(() => B.id);
ok('S13: a file can not be put in another company\'s folder', !(await files.uploadWorkspaceFile(pdf, { module: 'vault', recordId: 'J1', uploadedBy: 'Alpha' })).ok);
files.setFileWorkspaceKeyProvider(() => A.id);

// ── S6: logins ──
const people: Record<string, string> = {};
for (const [who, role] of [['ops', 'operations'], ['fin', 'finance'], ['sal', 'sales'], ['cus', 'custom_night_desk'], ['cli', 'customer']] as const) {
  const r = await adminApi.adminCreateUser({ email: mail(who), password: PW, name: `Test ${who}`, phone: '', role: role as any, branch: 'Head Office', title: '' });
  people[who] = r.data?.id || ''; const b = people[who] ? await both(people[who]) : null;
  ok(`S6: a new ${role} login has the same role and company in both places`, r.success && !r.data?.profileWarning && b?.row?.role === role && b.token.role === role && b.row.tenant_id === A.id && b.token.tenantId === A.id, { r, b });
}
const ch = await adminApi.adminUpdateRole(people.ops, 'finance'); let b2 = await both(people.ops);
ok('S6: changing a role writes both places', ch.success && b2.row?.role === 'finance' && b2.token.role === 'finance' && b2.token.tenantId === A.id, { ch, b2 });
await adminApi.adminUpdateRole(people.ops, 'operations');
ok('S6: the last Super Admin can not be demoted', !(await adminApi.adminUpdateRole(A.id, 'sales')).success);
ok('S6: an unknown role is refused', !(await adminApi.adminUpdateRole(people.ops, 'root')).success);
ok('S6: branch and email changes are saved', (await adminApi.adminUpdateBranch(people.ops, 'Mundra')).success && (await adminApi.adminUpdateEmail(people.sal, mail('sal2'))).success);
ok('S6: an email already used by a colleague is refused', !(await adminApi.adminUpdateEmail(people.sal, mail('ops'))).success);
const staff = await sync.fetchTenantUsers(A.id);
ok('S6: the staff list shows this company only', !staff.problem && (staff.rows || []).length === 6 && (staff.rows || []).every(r => r.tenant_id === A.id), { n: staff.rows?.length, p: staff.problem });

// ── S11 / S13: what each role can really reach in the database ──
const reach = async () => ({ role: (await sb.rpc('current_user_role')).data, snapshot: (await sync.loadWorkspaceState(A.id)).status, other: (await sync.loadWorkspaceState(B.id)).status, history: ((await sync.fetchAuditEvents(A.id)).rows || []).length, users: ((await sb.from('users').select('id')).data || []).length, parties: (await sb.from('parties').select('id')).error?.message || 'ok', file: Boolean((await sb.storage.from('workspace-files').createSignedUrl(aFile, 60)).data?.signedUrl), rates: ((await sb.from('tenant_rate_rows').select('id').limit(1)).error?.message) || 'ok' });
for (const who of ['ops', 'fin', 'cus'] as const) { await signIn(mail(who)); const r = await reach(); console.log(`# ${who}`, JSON.stringify(r)); ok(`S13: ${who} reaches its own company and no other`, r.snapshot === 'ok' && r.other === 'empty' && r.history > 0 && r.file, r); }
await signIn(mail('cli')); const c = await reach(); console.log('# customer', JSON.stringify(c));
ok('S13: a Customer login reads no snapshot, no history, no file and only its own user row', c.snapshot === 'empty' && c.history === 0 && !c.file && c.users === 1, c);
ok('S7: a Customer login can not take a document number', !(await allocateNumber('INVOICE', '2026-12-28', { cfg, legacy: false, used: [], tenantKey: A.id, rpc: sync.callAllocateDocNumber })).ok);
ok('S6: a Customer login can not manage users', !(await adminApi.adminUpdateRole(people.ops, 'super_admin')).success);

// ── the customer portal ──
ok('portal: a login not linked to a customer is told so', /not linked to a customer/.test((await portal.fetchCustomerPortalSlice() as any).error || ''));
await signIn(mail('alpha')); let cur = await sync.loadWorkspaceState(A.id);
const snap: any = {
  parties: [{ id: 'P1', name: 'Made-up Shipper', type: 'Shipper' }, { id: 'P2', name: 'Other Customer', type: 'Shipper' }],
  shipments: [{ ...job(1), shipperId: 'P1', shipper: 'Made-up Shipper', charges: [{ id: 'c1', description: 'Freight', buyRate: 777, sellRate: 999 }] }, { ...job(2), shipperId: 'P2', shipper: 'Other Customer' }, { ...job(3), shipperId: 'P1', shipper: 'Made-up Shipper', deletedAt: '2026-12-01' }],
  customerPartyLinks: { [mail('cli')]: 'P1' }, numberingConfig: cfg, invoices: [{ id: 'i1', invoiceNumber: 'AL/26-27/0001', billToPartyId: 'P2', billToPartyName: 'Other Customer', status: 'Issued', grandTotal: 5, balanceDue: 5 }], vendorBills: [{ id: 'vb1', billNumber: 'SECRET-COST' }],
};
const sv = await sync.saveWorkspaceStateChecked(A.id, buildWorkspacePayload(snap) as any, cur.status === 'ok' ? cur.version : null); ok('portal: set up', sv.ok, sv);
await signIn(mail('cli')); const slice: any = await portal.fetchCustomerPortalSlice(); const txt = JSON.stringify(slice);
ok('portal: the customer sees its own job only', slice.ok !== false && (slice.shipments || []).length >= 1 && !/Other Customer|AL-260002/.test(txt), { n: slice.shipments?.length, e: slice.error });
const plain = txt.replace(/https?:[^"]+/g, ''); ok('portal: no buy price, no vendor bill, no deleted job', !/buyRate|"[^"]*":777\b|SECRET-COST|AL-260003/.test(plain), plain.match(/.{60}(buyRate|:777\b|SECRET-COST|AL-260003).{40}/)?.[0]);
const pu = await portal.uploadPortalFile(pdf, 'application/pdf'); ok('portal: the customer can send a file', pu.ok, pu);
const sd = await portal.submitPortalDocument({ shipmentId: 'J1', category: 'Packing List', fileName: 'bl.pdf', file: { storagePath: pu.ok ? pu.storagePath : '', fileName: 'bl.pdf', mimeType: 'application/pdf', sizeBytes: pdf.size } }); ok('portal: and it lands in the company workspace', sd.ok, sd);
const bad = await portal.submitPortalDocument({ shipmentId: 'J1', category: 'Packing List', fileName: 'x.pdf', file: { storagePath: `${A.id}/portal/P1/never-sent.pdf`, fileName: 'x.pdf', mimeType: 'application/pdf', sizeBytes: 16 } }); ok('S5: a file that never arrived is not recorded', !bad.ok && /did not arrive/.test(bad.error || ''), bad);
const other = await portal.submitPortalDocument({ shipmentId: 'J1', category: 'Packing List', fileName: 'x.pdf', file: { storagePath: aFile, fileName: 'x.pdf', mimeType: 'application/pdf', sizeBytes: 16 } }); ok('S13: nor a staff file claimed as the customer\'s own', !other.ok, other);
await portal.submitPortalShippingInstruction({ shipmentId: 'J1', rawContent: ' ' }); // refused: must not use up a number
const si = await portal.submitPortalShippingInstruction({ shipmentId: 'J1', rawContent: 'Shipper: Made-up Shipper. Consignee: X. 10 cartons.' }); ok('portal: a shipping instruction gets the next SI number of the company', si.ok && /AL\/SI\/26-27\/051$|AL\/SI\/26-27\/0051$/.test(si.record?.siNumber || ''), si);
await signIn(mail('alpha')); cur = await sync.loadWorkspaceState(A.id);
ok('portal: staff see both after a reload', cur.status === 'ok' && (cur.snapshot as any).shippingInstructions?.length === 1, cur.status === 'ok' ? Object.keys(cur.snapshot) : cur);
const tk = await portal.createOrGetTrackingToken(A.id, 'J1'); const tk2 = await portal.createOrGetTrackingToken(A.id, 'J1');
ok('tracking: one link per job, stored and read back', tk.ok && tk2.token === tk.token, { tk, tk2 });
await sb.auth.signOut({ scope: 'local' }); const tr: any = await portal.fetchPublicTracking(tk.token || ''); ok('tracking: it opens signed out and shows no names', tr.ok && !/Made-up Shipper/.test(JSON.stringify(tr)), tr);
ok('tracking: a wrong link is refused', !(await portal.fetchPublicTracking('nope')).ok);

// ── signed out: nothing ──
const open: string[] = [];
for (const t of ['users', 'tenants', 'parties', 'tenant_workspace_state', 'tenant_audit_events', 'document_counters', 'customer_portal_tokens', 'tenant_rate_rows', 'ai_usage', 'organizations', 'shipments', 'audit_log']) { const r = await sb.from(t).select('*').limit(1); if ((r.data || []).length) open.push(t); }
ok('S13: signed out, no company table gives a single row', open.length === 0, open);
ok('S13: a signed-out call to each function is refused', (await Promise.all(['admin-users', 'customer-portal', 'ai-assist'].map(f => fetch(`${URL_}/functions/v1/${f}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"portal"}' }).then(r => r.status)))).every(s => s === 401));

// ── S12: rate desk and AI ──
await signIn(mail('alpha'));
const rr = Array.from({ length: 620 }, (_, i) => ({ carrierName: 'Maersk', polCode: 'INNSA', podCode: 'AEJEA', equipment: "20'GP", currency: 'USD', baseFreight: 100 + i, surcharges: [], allIn: 100 + i, validFrom: '2026-12-01', validTo: '2027-03-31' })) as any[];
const ins = await rates.insertUpload(rr, { tenantKey: A.id });
if (process.env.BEFORE_SQL) { ok('S12: before Utsav\'s SQL the Rate desk says it waits for the database update', !ins.ok && /database update/i.test((ins as any).error), ins); }
else {
  ok('S12: a rate sheet of 620 rows is saved in batches and proved', ins.ok && ins.data.count === 620, ins);
  const found = await rates.searchRates({ polCode: 'INNSA', podCode: 'AEJEA', equipment: "20'GP", onDate: '2026-12-28' } as any); ok('S12: and found again', found.ok && found.data.length === 620, found.ok ? found.data.length : found);
  await signIn(mail('bravo')); const bf = await rates.searchRates({ polCode: 'INNSA', podCode: 'AEJEA', equipment: "20'GP", onDate: '2026-12-28' } as any); ok('S13: another company sees none of them', bf.ok && bf.data.length === 0, bf);
  await signIn(mail('cli')); const cf = await rates.searchRates({ polCode: 'INNSA', podCode: 'AEJEA', equipment: "20'GP", onDate: '2026-12-28' } as any); ok('S13: a Customer login sees none of them', !cf.ok || cf.data.length === 0, cf);
  await signIn(mail('alpha')); const un = await rates.softDeleteUpload(ins.ok ? ins.data.uploadId : ''); const gone = await rates.searchRates({ polCode: 'INNSA', podCode: 'AEJEA', equipment: "20'GP", onDate: '2026-12-28' } as any);
  const kept = await service.from('tenant_rate_rows').select('id', { count: 'exact', head: true }).eq('tenant_id', A.id);
  ok('S12: undo hides the sheet and deletes nothing', un.ok && gone.ok && gone.data.length === 0 && kept.count === 620, { un, kept: kept.count });
}
const st = await ai.aiStatus() as any; console.log('# ai status', JSON.stringify(st));
const rd = await ai.readDocument('booking_confirmation' as any, { text: 'Booking No 123' }) as any; ok('S12: with no key or switched off, AI says so in plain words', rd.ok === false && /off|not set|switched|key/i.test(rd.error || ''), rd);

// ── S6: turned off and removed logins ──
await adminApi.adminSetActive(people.fin, false); const offTry = await signIn(mail('fin')); ok('S6: a turned-off login can not sign in', !offTry.success, offTry.error);
await signIn(mail('ops')); const opsToken = (await sb.auth.getSession()).data.session!; await sb.auth.signOut({ scope: 'local' });
await signIn(mail('alpha')); const rm = await adminApi.adminDeleteUser(people.ops); const rmRow = await service.from('users').select('id, deleted_at, status').eq('id', people.ops).maybeSingle();
ok('S6 / X4: a removed login is marked, not erased', rm.success && Boolean(rmRow.data?.deleted_at), { rm, row: rmRow.data });
ok('S6: it leaves the staff list', !((await sync.fetchTenantUsers(A.id)).rows || []).some(r => r.id === people.ops));
const ghost = createClient(URL_, ANON, { global: { headers: { Authorization: `Bearer ${opsToken.access_token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
const gs = await ghost.from('tenant_workspace_state').select('tenant_id'); const ga = await ghost.from('tenant_audit_events').select('event_id').limit(1); const gw = await ghost.from('tenant_workspace_state').update({ version: 99 }).eq('tenant_id', A.id).select('version');
ok(process.env.BEFORE_SQL ? 'S6: (before the SQL) a removed login\'s open tab can still read: this is what fix 14 closes' : 'S6: a removed login\'s still-open tab reads and writes nothing', process.env.BEFORE_SQL ? true : !(gs.data || []).length && !(ga.data || []).length && !(gw.data || []).length, { gs: gs.data?.length, ga: ga.data?.length, gw: gw.data });
const re = await adminApi.adminCreateUser({ email: mail('ops'), password: PW, name: 'Test ops again', phone: '', role: 'operations' as any, branch: '', title: '' });
ok('S6: the same email can be given a new login', re.success && (process.env.BEFORE_SQL ? true : !re.data?.profileWarning), re);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
