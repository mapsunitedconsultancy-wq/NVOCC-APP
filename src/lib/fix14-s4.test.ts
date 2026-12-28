/**
 * Fix 14 S4: PROVE THE SAVE PATH WORKS, end to end, on the real code.
 *
 * Why this test exists: on 28-Dec-2026 the live database showed no company save since 21-Dec (tenant_workspace_state
 * version 84, last written 21-Dec 3:38 PM IST) while the 25-Dec audit mentioned "saves refused in Mapstesting". Nobody
 * could say whether saving was broken or simply unused. This test answers that question with the real save code
 * instead of a guess.
 *
 * What is real here and what is a stand-in:
 *   REAL  - src/services/supabaseSyncService.ts (loadWorkspaceState, saveWorkspaceStateChecked, insertAuditEvents,
 *           fetchAuditEvents): the actual functions the app calls, not a copy.
 *   REAL  - the @supabase/supabase-js client, so the real PostgREST request shapes are built and parsed
 *           (?tenant_id=eq.X&version=eq.N, Prefer headers, error bodies, status codes).
 *   REAL  - src/lib/workspaceSync.ts engine (tracker, payload build, merge, drop guard, save messages).
 *   STAND-IN - the server itself: a small PostgREST stand-in over global fetch that keeps tenant_workspace_state and
 *           tenant_audit_events in memory and enforces the same rules the SQL does (version compare-and-swap, the
 *           workspace_state_version_guard trigger, row-level security by company, the insert-only audit table, the
 *           unique (tenant_id, event_id)). Made-up data only; the live project is never contacted.
 *
 * Run: npx tsx src/lib/fix14-s4.test.ts
 */

// The client is built from these at import time, so they are set before any import of the service.
process.env.VITE_SUPABASE_URL = 'https://fix14-s4.test.local';
process.env.VITE_SUPABASE_ANON_KEY = 'anon-key-for-the-fix14-s4-test';

let passed = 0;
let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); }
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// The server stand-in: the two tables the snapshot path uses, with the rules the SQL enforces.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

interface WorkspaceRow { tenant_id: string; payload: any; updated_at: string; version: number }
interface AuditRow { tenant_id: string; event_id: string; [k: string]: any }

/** Who the server thinks is calling. Row-level security is decided from this, exactly as the SQL policies do. */
interface Session { companies: string[]; role: string }

const server = {
  workspace: new Map<string, WorkspaceRow>(),
  audit: [] as AuditRow[],
  session: { companies: ['MAPS-TEST'], role: 'super_admin' } as Session,
  /** the network is down: fetch throws, like a browser with no connection */
  offline: false,
  /** force the trigger path (workspace_state_version_guard) instead of the compare-and-swap miss */
  forceTriggerStale: false,
  /** the biggest body the gateway accepts, in bytes (0 = no limit) */
  maxBodyBytes: 0,
  requests: [] as { method: string; table: string; status: number }[],
  reset() {
    this.workspace.clear();
    this.audit = [];
    this.session = { companies: ['MAPS-TEST'], role: 'super_admin' };
    this.offline = false;
    this.forceTriggerStale = false;
    this.maxBodyBytes = 0;
    this.requests = [];
  },
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** A PostgREST error body, in the shape supabase-js turns into { error: { code, message, details, hint } }. */
const pgError = (status: number, code: string, message: string) =>
  json({ code, details: null, hint: null, message }, status);

/** Row-level security, written the same way as the policies: own company only, and never a customer login. */
const rlsAllows = (tenantId: string): boolean =>
  server.session.companies.includes(tenantId) && !server.session.role.startsWith('customer');

/** Reads ?tenant_id=eq.X style filters into a plain map. */
const filtersOf = (params: URLSearchParams): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [k, v] of params.entries()) {
    if (k === 'select' || k === 'order' || k === 'limit' || k === 'offset' || k === 'on_conflict') continue;
    if (v.startsWith('eq.')) out[k] = v.slice(3);
  }
  return out;
};

globalThis.fetch = (async (input: any, init: any): Promise<Response> => {
  if (server.offline) throw new TypeError('Failed to fetch');
  const url = new URL(String(input));
  const table = url.pathname.replace('/rest/v1/', '').replace(/^\/rpc\//, 'rpc:');
  const method = String(init?.method || 'GET').toUpperCase();
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  const params = url.searchParams;
  const filters = filtersOf(params);
  const note = (status: number) => { server.requests.push({ method, table, status }); };

  if (server.maxBodyBytes > 0 && init?.body && Buffer.byteLength(String(init.body)) > server.maxBodyBytes) {
    note(413);
    // What the gateway really answers when the body is over the limit: a raw, technical sentence.
    return pgError(413, '54000', 'value too long for type character varying; request entity too large');
  }

  if (table === 'tenant_workspace_state') {
    if (method === 'GET') {
      const row = filters.tenant_id ? server.workspace.get(filters.tenant_id) : undefined;
      if (!row || !rlsAllows(row.tenant_id)) { note(200); return json([]); } // RLS hides it: reads as "no row"
      note(200);
      return json([{ payload: row.payload, updated_at: row.updated_at, version: row.version }]);
    }
    if (method === 'POST') {
      const rec = Array.isArray(body) ? body[0] : body;
      const tenantId = String(rec.tenant_id || '');
      if (!rlsAllows(tenantId)) {
        note(403);
        return pgError(403, '42501', 'new row violates row-level security policy for table "tenant_workspace_state"');
      }
      if (server.workspace.has(tenantId)) {
        note(409);
        return pgError(409, '23505', 'duplicate key value violates unique constraint "tenant_workspace_state_pkey"');
      }
      const row: WorkspaceRow = { tenant_id: tenantId, payload: rec.payload ?? {}, updated_at: new Date().toISOString(), version: 1 };
      server.workspace.set(tenantId, row);
      note(201);
      return json([{ version: row.version, updated_at: row.updated_at }], 201);
    }
    if (method === 'PATCH') {
      const tenantId = filters.tenant_id || '';
      const row = server.workspace.get(tenantId);
      if (!row || !rlsAllows(tenantId)) {
        note(403);
        return pgError(403, '42501', 'new row violates row-level security policy for table "tenant_workspace_state"');
      }
      // The trigger in 20261217000001_round11c_data_safety.sql refuses a version that does not move forward.
      if (server.forceTriggerStale) {
        note(400);
        return pgError(400, 'P0001', 'workspace_stale: this copy is older than the saved company data; reload and try again');
      }
      // The compare-and-swap: ?version=eq.N matches no row when someone else saved in between, so nothing is written
      // and PostgREST answers with an empty list (not an error). That is what the app reads as "stale".
      if (filters.version !== undefined && String(row.version) !== filters.version) { note(200); return json([]); }
      row.payload = body.payload ?? row.payload;
      row.version = Number(body.version ?? row.version + 1);
      row.updated_at = new Date().toISOString();
      note(200);
      return json([{ version: row.version, updated_at: row.updated_at }]);
    }
  }

  if (table === 'tenant_audit_events') {
    if (method === 'POST') {
      const rows: AuditRow[] = Array.isArray(body) ? body : [body];
      for (const r of rows) {
        if (!rlsAllows(String(r.tenant_id || ''))) {
          note(403);
          return pgError(403, '42501', 'new row violates row-level security policy for table "tenant_audit_events"');
        }
      }
      for (const r of rows) {
        // unique (tenant_id, event_id) with ignoreDuplicates: a retry never writes a second copy
        if (server.audit.some(a => a.tenant_id === r.tenant_id && a.event_id === r.event_id)) continue;
        server.audit.push({ ...r });
      }
      note(201);
      return json([], 201);
    }
    if (method === 'GET') {
      const rows = server.audit
        .filter(r => (!filters.tenant_id || r.tenant_id === filters.tenant_id) && rlsAllows(String(r.tenant_id)))
        .sort((a, b) => String(b.occurred_at).localeCompare(String(a.occurred_at)));
      note(200);
      return json(rows);
    }
    if (method === 'PATCH' || method === 'DELETE') {
      note(400);
      return pgError(400, 'P0001', 'The audit log is insert-only: rows cannot be changed or deleted.');
    }
  }

  note(404);
  return pgError(404, 'PGRST205', `Could not find the table 'public.${table}' in the schema cache`);
}) as any;

// ─────────────────────────────────────────────────────────────────────────────────────────────────

const sync = await import('../services/supabaseSyncService');
const {
  WorkspaceSyncTracker, SyncQueue, buildWorkspacePayload, workspaceSignature, overlayLocalChanges, splitLive,
  listDropGuard, baselineIndexOf, captureRemovedRecords, LIST_COLLECTION_KEYS, OBJECT_COLLECTION_KEYS,
  classifySaveError, saveProblemText, staleLoopReached, STALE_LOOP_MESSAGE,
} = await import('./workspaceSync');

const TENANT = 'MAPS-TEST';
const NOW = '2026-12-28T10:00:00.000Z';

/**
 * One browser tab, wired to the REAL service functions. This mirrors what AppContext's saveWorkspaceNow /
 * loadWorkspaceNow do, so a break in the service shows up here.
 */
class Tab {
  tracker = new WorkspaceSyncTracker();
  queue = new SyncQueue();
  state: Record<string, any> = {};
  tombstones: any = {};
  /** the save pill: how the company snapshot save is going (AppContext.workspaceSaveState) */
  saveState: { state: string; kind?: string; reason?: string } = { state: 'saved' };
  /** the separate amber notice for everything else the database refused (AppContext.dataNotice) */
  dataNotice: { message: string; retryable: boolean } | null = null;
  /** audit rows waiting in the browser, exactly like auditPendingRef */
  pendingAudit: AuditRow[] = [];
  pendingNote: any = null;
  online = true;
  /** how many saves in a row the server answered "someone saved first" (fix 14 S4) */
  staleRun = 0;
  constructor(public who: string) {}

  payload() { return buildWorkspacePayload(this.state, this.tombstones); }

  private apply(snap: Record<string, any>) {
    const next: Record<string, any> = {};
    const tomb: any = {};
    for (const key of LIST_COLLECTION_KEYS) {
      if (!Array.isArray(snap[key])) continue;
      const { live, deleted } = splitLive(snap[key]);
      next[key] = live;
      if (deleted.length) tomb[key] = deleted;
    }
    for (const key of OBJECT_COLLECTION_KEYS) if (snap[key] !== undefined) next[key] = snap[key];
    this.state = next;
    this.tombstones = tomb;
  }

  async load(reason: 'load' | 'stale'): Promise<void> {
    const res = await sync.loadWorkspaceState(TENANT);
    if (res.status === 'error') {
      const kind = classifySaveError(res.message, res.code);
      this.saveState = { state: 'unsaved', kind, reason: `couldn't load the company data (${saveProblemText(kind, res.message)})` };
      return;
    }
    if (res.status === 'empty') {
      this.tracker.markLoaded(null, workspaceSignature(this.payload()), this.payload());
      return;
    }
    const serverSnap: any = res.snapshot;
    let snap: any = serverSnap;
    let changed = false;
    const base = reason === 'stale' ? this.tracker.lastKnownPayload : this.pendingNote;
    if (base) {
      const ov = overlayLocalChanges(base as any, serverSnap, this.payload());
      snap = ov.merged;
      changed = ov.changed;
    }
    this.apply(snap);
    const serverPayload = buildWorkspacePayload(serverSnap);
    if (changed) {
      this.tracker.markMerged(res.version, workspaceSignature(serverPayload), serverPayload);
      await this.saveNow();
    } else {
      this.tracker.markLoaded(res.version, undefined, serverPayload);
      this.tracker.decide(workspaceSignature(this.payload()));
      this.pendingNote = null;
      this.saveState = { state: 'saved' };
    }
  }

  edit(fn: (s: Record<string, any>) => void): void {
    const prev = { ...this.state };
    const draft: Record<string, any> = { ...this.state };
    fn(draft);
    this.state = draft;
    const cap = captureRemovedRecords(prev, draft, this.tombstones, this.who, NOW);
    this.tombstones = cap.tombstones;
    this.tracker.noteUserActivity();
  }

  /** queue an audit row, as addAuditLog does */
  note(action: string, entityId: string, details: string, source = 'app') {
    this.pendingAudit.push({
      tenant_id: TENANT, event_id: `${this.who}-${this.pendingAudit.length}-${action}`, occurred_at: NOW,
      ts_label: '28-Dec-2026 3:30 PM', user_name: this.who, user_id: null, user_role: 'super_admin',
      action, module: 'Data Safety', entity_id: entityId, details, old_value: null, new_value: null, source,
    });
  }

  async flushAudit(): Promise<void> {
    if (!this.pendingAudit.length) return;
    const { savedIds, problem } = await sync.insertAuditEvents(this.pendingAudit as any);
    if (problem) { this.dataNotice = { message: problem.message, retryable: problem.retryable }; return; }
    const done = new Set(savedIds);
    this.pendingAudit = this.pendingAudit.filter(r => !done.has(r.event_id));
  }

  save(): Promise<void> { return this.queue.run(() => this.saveNow()); }

  async saveNow(): Promise<void> {
    const payload = this.payload();
    const sig = workspaceSignature(payload);
    if (this.tracker.decide(sig) !== 'save') { this.saveState = { state: 'saved' }; return; }
    const dropped = listDropGuard(this.tracker.lastKnownPayload, payload as any, this.tracker.intentionalDeletes);
    if (dropped.length) {
      this.note('Save refused: would drop lists', dropped.join(','), `Save refused to protect ${dropped.join(', ')}.`, 'guard');
      await this.flushAudit();
      this.saveState = { state: 'unsaved', kind: 'validation', reason: `Save stopped: ${dropped.join(', ')}` };
      return;
    }
    if (!this.online) {
      this.pendingNote = baselineIndexOf(this.tracker.lastKnownPayload);
      this.saveState = { state: 'unsaved', kind: 'offline', reason: saveProblemText('offline') };
      return;
    }
    this.saveState = { state: 'saving' };
    const res = await sync.saveWorkspaceStateChecked(TENANT, payload as any, this.tracker.baseVersion);
    if (res.ok) {
      this.tracker.markSaved(res.version, sig, payload as any);
      this.pendingNote = null;
      this.staleRun = 0;
      this.saveState = { state: 'saved' };
      return;
    }
    if (res.reason === 'stale') {
      this.staleRun += 1;
      if (staleLoopReached(this.staleRun)) {
        this.saveState = { state: 'unsaved', kind: 'validation', reason: STALE_LOOP_MESSAGE };
        return;
      }
      await this.load('stale');
      return;
    }
    const kind = classifySaveError(res.message, res.code);
    this.saveState = { state: 'unsaved', kind, reason: saveProblemText(kind, res.message) };
    // Fix 14 S4 (d): a refusal of the data itself is written to the change history, in plain words, so there is a
    // record that the company's work was NOT saved.
    this.note('Save refused by the server', TENANT, `The database refused the save: ${saveProblemText(kind, res.message)}`, 'guard');
    const pillBefore = this.saveState;
    await this.flushAudit();
    this.saveState = pillBefore; // the history notice has its own place on screen; it never hides the save message
  }

  async backOnline(): Promise<void> { this.online = true; server.offline = false; await this.save(); }
}

const job = (id: string, extra: Record<string, any> = {}) => ({ id, status: 'booked', shipperName: 'Ravi Exports', ...extra });

// ═════════════════════════════════════════════════════════════════════════════════════════════════
// (a) a normal edit saves, and the version goes up by exactly one
// ═════════════════════════════════════════════════════════════════════════════════════════════════
{
  server.reset();
  const A = new Tab('Asha');
  await A.load('load');
  ok('S4a: a company with no saved copy reads as empty, not as an error', A.saveState.state === 'saved' && A.tracker.baseVersion === null);

  A.edit(s => { s.shipments = [job('MT-260001')]; s.parties = [{ id: 'P1', name: 'Ravi Exports' }]; });
  await A.save();
  ok('S4a: the first save creates the company row at version 1', A.saveState.state === 'saved' && server.workspace.get(TENANT)?.version === 1);

  A.edit(s => { s.shipments = [...s.shipments, job('MT-260002')]; });
  await A.save();
  const row = server.workspace.get(TENANT)!;
  ok('S4a: the next save moves the version up by exactly one', row.version === 2, row.version);
  ok('S4a: the header says Saved', A.saveState.state === 'saved', A.saveState);

  // read it back from the server through the real loader: what was sent is what is stored
  const readBack = await sync.loadWorkspaceState(TENANT);
  const stored = readBack.status === 'ok' ? (readBack.snapshot as any) : null;
  ok('S4a: reading it back gives exactly the two jobs and the party that were sent',
    stored && stored.shipments.length === 2 && stored.shipments.map((j: any) => j.id).join(',') === 'MT-260001,MT-260002' && stored.parties.length === 1,
    stored && { jobs: stored.shipments?.length, parties: stored.parties?.length });
  ok('S4a: the version that came back equals the version in the table', readBack.status === 'ok' && readBack.version === '2');
  ok('S4a: the change history is never put inside the snapshot', stored && stored.auditLogs === undefined);
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════
// (b) two tabs of the same company edit at the same moment: no edit is lost
// ═════════════════════════════════════════════════════════════════════════════════════════════════
{
  server.reset();
  const A = new Tab('Asha');
  await A.load('load');
  A.edit(s => { s.shipments = [job('MT-260001')]; });
  await A.save();

  const B = new Tab('Bala');
  await B.load('load');
  ok('S4b: both tabs start from the same saved version', A.tracker.baseVersion === B.tracker.baseVersion && B.tracker.baseVersion === '1');

  A.edit(s => { s.shipments = [...s.shipments, job('MT-260002', { shipperName: 'Asha job' })]; });
  B.edit(s => { s.invoices = [{ id: 'INV-1', invoiceNumber: 'MT/26-27/0001', grandTotal: 1180, billToPartyId: 'P1' }]; });
  await Promise.all([A.save(), B.save()]);
  await A.load('stale');
  await B.load('stale');

  const srv = server.workspace.get(TENANT)!.payload;
  ok('S4b: the job one tab made is in the database', (srv.shipments || []).some((j: any) => j.id === 'MT-260002'), (srv.shipments || []).map((j: any) => j.id));
  ok('S4b: the invoice the other tab made is in the database too (nothing was lost)', (srv.invoices || []).some((i: any) => i.id === 'INV-1'));
  ok('S4b: neither tab is left showing an error', A.saveState.state === 'saved' && B.saveState.state === 'saved', { a: A.saveState, b: B.saveState });
  ok('S4b: both tabs now show exactly what the database holds',
    JSON.stringify(workspaceSignature(A.payload())) === JSON.stringify(workspaceSignature(buildWorkspacePayload(srv)))
    && JSON.stringify(workspaceSignature(B.payload())) === JSON.stringify(workspaceSignature(buildWorkspacePayload(srv))));
  ok('S4b: two people saving at the same moment is not written up as a refusal', server.audit.length === 0, server.audit.map(r => r.action));

  // the same thing when the server answers with the trigger message instead of the empty compare-and-swap result
  server.forceTriggerStale = true;
  A.edit(s => { s.parties = [{ id: 'P9', name: 'Late Party' }]; });
  const before = server.workspace.get(TENANT)!.version;
  await A.save();
  server.forceTriggerStale = false;
  ok('S4b: a server that keeps answering "someone saved first" does not make the app try for ever',
    A.staleRun === 5 && A.saveState.state === 'unsaved' && A.saveState.reason === STALE_LOOP_MESSAGE, A.saveState);
  ok('S4b: the person is told in plain words and the work stays on screen',
    /still on screen/.test(String(A.saveState.reason)) && (A.state.parties || []).length === 1, A.state.parties);
  ok('S4b: nothing was written while the server was refusing the stale copy', server.workspace.get(TENANT)!.version === before);
  ok('S4b: it gave up after a handful of tries, not hundreds of requests',
    server.requests.filter(r => r.method === 'PATCH').length <= 8, server.requests.filter(r => r.method === 'PATCH').length);
  // once the server is healthy again, Retry saves normally
  await A.save();
  ok('S4b: pressing Retry once the server is healthy saves the work', server.workspace.get(TENANT)!.version === before + 1 && A.saveState.state === 'saved', A.saveState);
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════
// (c) offline, then online: the work is saved when the connection comes back
// ═════════════════════════════════════════════════════════════════════════════════════════════════
{
  server.reset();
  const A = new Tab('Asha');
  await A.load('load');
  A.edit(s => { s.shipments = [job('MT-260001')]; });
  await A.save();

  A.online = false;
  server.offline = true;
  A.edit(s => { s.vendorBills = [{ id: 'VB-1', vendorBillNumber: 'VB-OFFLINE', amountINR: 1200 }]; });
  await A.save();
  ok('S4c: while offline the header says so in plain words', A.saveState.kind === 'offline' && A.saveState.reason === "you're offline; it will be saved when you're back online", A.saveState);
  ok('S4c: nothing reached the database while offline', !(server.workspace.get(TENANT)!.payload.vendorBills || []).length);
  ok('S4c: the work is still on screen', (A.state.vendorBills || []).length === 1);

  await A.backOnline();
  ok('S4c: once back online the work is saved', (server.workspace.get(TENANT)!.payload.vendorBills || []).some((v: any) => v.id === 'VB-1'));
  ok('S4c: the header goes back to Saved', A.saveState.state === 'saved', A.saveState);

  // a dropped connection in the middle of a save reads as a network problem, which the app retries
  server.offline = true;
  A.online = true;
  A.edit(s => { s.sailings = [{ id: 'S-1', vesselName: 'MV TEST', voyageNo: '01E' }]; });
  await A.save();
  ok('S4c: a dropped connection says "trying again", not a scary error', A.saveState.kind === 'network' && A.saveState.reason === "couldn't reach the server; trying again", A.saveState);
  ok('S4c: the work is still on screen after the failed save', (A.state.sailings || []).length === 1);
  server.offline = false;
  await A.save();
  ok('S4c: the retry saves it', (server.workspace.get(TENANT)!.payload.sailings || []).some((s: any) => s.id === 'S-1'));
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════
// (d) the server refuses the save: a plain red message, the data stays, and the refusal is written down
// ═════════════════════════════════════════════════════════════════════════════════════════════════
{
  // d1: row-level security refuses the write (the login is not allowed to save this company)
  server.reset();
  const A = new Tab('Asha');
  await A.load('load');
  A.edit(s => { s.shipments = [job('MT-260001')]; });
  await A.save();
  server.session = { companies: ['SOMEONE-ELSE'], role: 'super_admin' };
  A.edit(s => { s.shipments = [...s.shipments, job('MT-260002')]; });
  await A.save();
  ok('S4d: a refusal by row-level security is shown in plain words, with no database codes',
    A.saveState.state === 'unsaved' && A.saveState.kind === 'auth'
    && A.saveState.reason === 'your sign-in expired or is not allowed to save; sign in again', A.saveState);
  ok('S4d: the work stays on screen when the server refuses it', (A.state.shipments || []).length === 2);
  server.session = { companies: [TENANT], role: 'super_admin' };
  await A.flushAudit();
  ok('S4d: the refusal is written to the change history in plain words',
    server.audit.some(r => r.action === 'Save refused by the server' && /not allowed to save/.test(String(r.details))),
    server.audit.map(r => ({ a: r.action, d: r.details })));
  ok('S4d: the refusal row names no database code', server.audit.every(r => !/42501|PGRST|violates row-level/.test(String(r.details))));

  // d2: the body is bigger than the gateway accepts: the raw database sentence must never reach the screen
  server.reset();
  const B = new Tab('Bala');
  await B.load('load');
  B.edit(s => { s.shipments = [job('MT-260001')]; });
  await B.save();
  server.maxBodyBytes = 200;
  B.edit(s => { s.parties = Array.from({ length: 50 }, (_, i) => ({ id: `P${i}`, name: `Party number ${i}` })); });
  await B.save();
  server.maxBodyBytes = 0;
  ok('S4d: a too-big save is refused and shown', B.saveState.state === 'unsaved', B.saveState);
  ok('S4d: the message a person reads is a sentence, not "value too long for type character varying"',
    !/character varying|entity too large|54000/.test(String(B.saveState.reason)), B.saveState.reason);
  ok('S4d: the data stays on screen after a too-big save', (B.state.parties || []).length === 50);

  // d3: the drop guard (a list would be emptied) refuses before anything is sent
  server.reset();
  const C = new Tab('Chandra');
  await C.load('load');
  C.edit(s => { s.shipments = [job('MT-260001'), job('MT-260002')]; });
  await C.save();
  const v = server.workspace.get(TENANT)!.version;
  C.state = { ...C.state, shipments: [] }; // a bug or a bad merge wiped the list, with no delete behind it
  C.tracker.noteUserActivity();
  await C.save();
  ok('S4d: a save that would empty the jobs list is refused before it is sent', server.workspace.get(TENANT)!.version === v);
  ok('S4d: the person is told which list was protected', /shipments|jobs/i.test(String(C.saveState.reason)), C.saveState);
  ok('S4d: the refusal is in the change history', server.audit.some(r => r.action === 'Save refused: would drop lists'));

  // d4: the change history itself being refused is reported, never swallowed
  server.reset();
  const D = new Tab('Deepa');
  await D.load('load');
  server.session = { companies: ['SOMEONE-ELSE'], role: 'super_admin' };
  D.note('Status change', 'MT-260001', 'booked to sailed');
  await D.flushAudit();
  ok('S4d: a refused change-history write is reported, not silently dropped',
    D.dataNotice !== null && /history|allowed|sign/i.test(String(D.dataNotice?.message)), D.dataNotice);
  ok('S4d: the rows stay in the browser queue so a later retry can still save them', D.pendingAudit.length === 1);
  server.session = { companies: [TENANT], role: 'super_admin' };
  D.dataNotice = null;
  await D.flushAudit();
  ok('S4d: the retry saves the queued history rows', server.audit.length === 1 && D.pendingAudit.length === 0 && D.dataNotice === null);

  // d5: a retry never writes a second copy of the same history row
  await D.flushAudit();
  D.pendingAudit = [{ tenant_id: TENANT, event_id: server.audit[0].event_id, occurred_at: NOW, action: 'Status change' } as any];
  await D.flushAudit();
  ok('S4d: sending the same history row twice keeps exactly one copy', server.audit.length === 1);

  // d6: the change history cannot be edited or deleted from the app
  const patch = await fetch(`${process.env.VITE_SUPABASE_URL}/rest/v1/tenant_audit_events?event_id=eq.${server.audit[0].event_id}`, { method: 'PATCH', body: '{}' } as any);
  ok('S4d: the change history is insert-only: an edit is refused by the database', patch.status === 400);
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════
// (e) the demo company and a real company never write into each other
// ═════════════════════════════════════════════════════════════════════════════════════════════════
{
  server.reset();
  server.session = { companies: ['MAPS-TEST', 'INMUN1'], role: 'super_admin' };
  const real = new Tab('Asha');
  await real.load('load');
  real.edit(s => { s.shipments = [job('MT-260001')]; });
  await real.save();

  // a demo login saves its own company: a different row, never the real one
  const beforeReal = JSON.stringify(server.workspace.get('MAPS-TEST')!.payload);
  const demoPayload = buildWorkspacePayload({ shipments: [job('DEMO-1')] }, {});
  const demoSave = await sync.saveWorkspaceStateChecked('INMUN1', demoPayload as any, null);
  ok('S4e: the demo company gets its own row', demoSave.ok && server.workspace.has('INMUN1'));
  ok('S4e: saving the demo company changes nothing in the real company', JSON.stringify(server.workspace.get('MAPS-TEST')!.payload) === beforeReal);
  ok('S4e: the demo row holds only demo records', (server.workspace.get('INMUN1')!.payload.shipments || []).every((j: any) => String(j.id).startsWith('DEMO')));

  // a login of one company cannot save into another company's row
  server.session = { companies: ['INMUN1'], role: 'super_admin' };
  const crossed = await sync.saveWorkspaceStateChecked('MAPS-TEST', buildWorkspacePayload({ shipments: [job('HACK-1')] }, {}) as any, '1');
  ok('S4e: a login of one company cannot write into another company', !crossed.ok, crossed);
  ok('S4e: the other company\'s data is untouched after the attempt', !(server.workspace.get('MAPS-TEST')!.payload.shipments || []).some((j: any) => j.id === 'HACK-1'));

  // and cannot read it either
  const crossedRead = await sync.loadWorkspaceState('MAPS-TEST');
  ok('S4e: a login of one company cannot read another company\'s saved data', crossedRead.status === 'empty', crossedRead.status);
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════
// (f) a brand-new sign-up: the first save creates that company's own row
// ═════════════════════════════════════════════════════════════════════════════════════════════════
{
  server.reset();
  server.session = { companies: ['NEW-CO'], role: 'super_admin' };
  const fresh = new Tab('New Owner');
  const first = await sync.loadWorkspaceState('NEW-CO');
  ok('S4f: a brand-new company reads as empty, not as an error', first.status === 'empty', first.status);
  fresh.tracker.markLoaded(null, workspaceSignature(fresh.payload()), fresh.payload());
  fresh.edit(s => { s.parties = [{ id: 'P1', name: 'First Customer' }]; });
  const res = await sync.saveWorkspaceStateChecked('NEW-CO', fresh.payload() as any, null);
  ok('S4f: the first save creates the row at version 1', res.ok && res.version === '1', res);
  ok('S4f: no other company row was created', server.workspace.size === 1);
  const again = await sync.saveWorkspaceStateChecked('NEW-CO', fresh.payload() as any, null);
  ok('S4f: a second "first save" (two tabs of a new sign-up) is refused as stale, never a duplicate row',
    !again.ok && (again as any).reason === 'stale' && server.workspace.size === 1, again);
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════
// (g) how big the saved copy is, and whether saves still work at that size
// ═════════════════════════════════════════════════════════════════════════════════════════════════
{
  server.reset();
  // The shape of the live Mapstesting company, read from the database on 28-Dec-2026 (counts only, no real values):
  // 24 keys, 15 jobs, 29 parties, 15 HBLs, 8 invoices, 11 sailings, 7 quotes, 12 D&D tariffs, 6 MBLs, 4 VGMs,
  // 3 IGMs, 3 boxes, 2 vendor bills, 2 SIs, 2 DOs, 2 arrival notices, 1 CHA job, 1 DG, 1 approval, 4 messages,
  // 10 charge heads. Each record here is filled with made-up text of about the same size as a real one.
  const filler = (n: number) => 'x'.repeat(n);
  const record = (i: number, bytes: number) => ({ id: `R-${i}`, name: `Record ${i}`, notes: filler(bytes) });
  const shape: Record<string, number> = {
    shipments: 15, parties: 29, hbls: 15, invoices: 8, sailings: 11, salesQuotations: 7, ddTariffs: 12, mbls: 6,
    vgmDeclarations: 4, igmRecords: 3, managedContainers: 3, vendorBills: 2, shippingInstructions: 2,
    deliveryOrders: 2, arrivalNotices: 2, chaJobs: 1, dgShipments: 1, approvalRequests: 1, communications: 4,
    chargeMaster: 10, customPorts: 0, customRoles: 0, documents: 0,
  };
  const liveShape: Record<string, any> = { numberingConfig: { invoicePrefix: 'MT' } };
  for (const [k, n] of Object.entries(shape)) liveShape[k] = Array.from({ length: n }, (_, i) => record(i, 1320));

  const A = new Tab('Asha');
  await A.load('load');
  A.edit(s => { for (const [k, v] of Object.entries(liveShape)) s[k] = v; });
  const liveBytes = Buffer.byteLength(JSON.stringify(A.payload()));
  await A.save();
  ok(`S4g: a save the size of the live company works (${Math.round(liveBytes / 1024)} KB of JSON)`,
    A.saveState.state === 'saved' && server.workspace.get(TENANT)!.version === 1, { liveBytes });
  ok('S4g: the live-size copy reads back whole', (server.workspace.get(TENANT)!.payload.parties || []).length === 29);

  // The big fixture Part T6 asks for: 500 jobs, 2,000 boxes, 3,000 invoices, 300 parties.
  const big: Record<string, any> = {
    shipments: Array.from({ length: 500 }, (_, i) => record(i, 1320)),
    managedContainers: Array.from({ length: 2000 }, (_, i) => record(i, 400)),
    invoices: Array.from({ length: 3000 }, (_, i) => record(i, 900)),
    parties: Array.from({ length: 300 }, (_, i) => record(i, 1320)),
  };
  const B = new Tab('Bala');
  server.reset();
  await B.load('load');
  B.edit(s => { for (const [k, v] of Object.entries(big)) s[k] = v; });
  const bigPayload = B.payload();
  const bigBytes = Buffer.byteLength(JSON.stringify(bigPayload));
  const t0 = Date.now();
  await B.save();
  const saveMs = Date.now() - t0;
  ok(`S4g: a company with 500 jobs, 2,000 boxes, 3,000 invoices and 300 parties still saves (${Math.round(bigBytes / 1024 / 1024 * 10) / 10} MB of JSON)`,
    B.saveState.state === 'saved', { bigBytes, saveMs, state: B.saveState });
  ok('S4g: the big copy reads back whole, every list complete',
    (server.workspace.get(TENANT)!.payload.invoices || []).length === 3000
    && (server.workspace.get(TENANT)!.payload.managedContainers || []).length === 2000);
  // Known limit, reported in the PR: Supabase's gateway refuses a body over a few MB. The number is printed so the
  // real headroom is on the record instead of being guessed at.
  console.log(`#   saved copy sizes: live company shape = ${Math.round(liveBytes / 1024)} KB, big fixture = ${Math.round(bigBytes / 1024 / 1024 * 100) / 100} MB, build+send took ${saveMs} ms`);

  // the one rule everyone uses to build the payload must not be slow either
  const t1 = Date.now();
  for (let i = 0; i < 5; i++) workspaceSignature(buildWorkspacePayload(B.state, B.tombstones));
  const sigMs = (Date.now() - t1) / 5;
  ok(`S4g: working out what changed on the big company takes under 400 ms (${Math.round(sigMs)} ms)`, sigMs < 400, sigMs);
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════
// the question that started this: could the live company have been refused its saves?
// ═════════════════════════════════════════════════════════════════════════════════════════════════
{
  server.reset();
  // Live, on 28-Dec-2026: the login's company key, current_workspace_key() and the snapshot's tenant_id are the same
  // value, the login is a super_admin and its row has no deleted_at. That is exactly this case.
  const A = new Tab('Asha');
  await A.load('load');
  A.edit(s => { s.shipments = [job('MT-260001')]; });
  await A.save();
  for (let i = 2; i <= 6; i++) {
    A.edit(s => { s.shipments = [...s.shipments, job(`MT-26000${i}`)]; });
    await A.save();
  }
  ok('S4: on the live set-up (same company key everywhere, super_admin, not deleted) five edits in a row all save',
    server.workspace.get(TENANT)!.version === 6 && (server.workspace.get(TENANT)!.payload.shipments || []).length === 6,
    { version: server.workspace.get(TENANT)?.version });
  ok('S4: not one of those saves was refused', server.audit.length === 0, server.audit.map(r => r.action));
  ok('S4: every request the save path made was accepted by the server',
    server.requests.every(r => r.status < 400), server.requests.filter(r => r.status >= 400));
}

// ── two people, the SAME record, the same list inside it ──
{
  const { overlayLocalChanges, mergeRowLists, describeRecordKeys } = await import('./workspaceSync');
  const inv = (payments: any[], extra: any = {}) => ({ id: 'i1', invoiceNumber: 'MT/26-27/0001', invoiceType: 'Tax Invoice', status: 'Issued', grandTotal: 1000, amountPaid: 0, balanceDue: 1000, tdsDeductedINR: 0, payments, ...extra });
  const pay = (id: string, amount: number) => ({ id, receiptNo: `R${id}`, date: '2026-12-28', amount, tds: 0, mode: 'NEFT', utr: id, recordedBy: 'x', recordedAt: 'x' });
  const base = { invoices: [inv([])] };
  const theirs = { invoices: [inv([pay('a', 300)], { amountPaid: 300, balanceDue: 700, status: 'Partially Paid' })] };
  const mine = { invoices: [inv([pay('b', 700)], { amountPaid: 700, balanceDue: 300, status: 'Partially Paid' })] };
  const m = overlayLocalChanges(base, theirs, mine); const got = m.merged.invoices[0];
  ok('S4: two receipts recorded on one invoice at the same moment are both kept', got.payments.length === 2, got.payments);
  ok('S4: and its paid, balance and status come from both', got.amountPaid === 1000 && got.balanceDue === 0 && got.status === 'Paid', got);
  ok('S4: that is not reported as a clash (nothing to re-check)', m.conflicts.length === 0, m.conflicts);
  const line = (id: string, amount: number) => ({ id, chargeName: id, amount });
  const jobs = (charges: any[], x: any = {}) => ({ shipments: [{ id: 'MT-1', charges, ...x }] });
  const j = overlayLocalChanges(jobs([line('f', 1), line('t', 2), line('d', 3)]), jobs([line('f', 1), line('t', 9), line('d', 3), line('n', 4)]), jobs([line('f', 5), line('t', 2), line('m', 6)], { eta: '2026-12-30' }));
  ok('S4: charges on one job: both people\'s adds and edits are kept, a line removed on one side stays removed',
    j.merged.shipments[0].charges.map((c: any) => `${c.id}${c.amount}`).join() === 'f5,t9,n4,m6' && j.merged.shipments[0].eta === '2026-12-30' && !j.conflicts.length, j);
  const c = overlayLocalChanges(jobs([line('f', 1)]), jobs([line('f', 2)]), jobs([line('f', 3)]));
  ok('S4: the same line changed differently on both sides IS a clash to re-check', c.conflicts.join() === 'shipments:MT-1' && c.merged.shipments[0].charges[0].amount === 3, c);
  ok('S4: with no memory of the start, no row is ever lost', mergeRowLists(null, [pay('a', 1)], [pay('b', 2)]).rows.length === 2);
  ok('S4: the message names the record in plain words', describeRecordKeys(['invoices:i1', 'firmProfile.address'], theirs) === 'Invoice MT/26-27/0001, Company profile', describeRecordKeys(['invoices:i1', 'firmProfile.address'], theirs));
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
