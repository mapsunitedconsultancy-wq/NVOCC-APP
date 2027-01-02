import { getStoredWorkspaceOwner } from '../lib/tenantWorkspace';
import { supabase, isSupabaseConfigured } from './supabase';
import type { AuditEventRow, CheckedSaveResult } from '../lib/workspaceSync';
import { proveVersion, proveIdsPresent } from './writeProof';
import { plainDbError, type DbProblem } from '../lib/dbResult';

export interface WorkspaceSnapshot {
  shipments?: any[];
  hbls?: any[];
  mbls?: any[];
  invoices?: any[];
  vendorBills?: any[];
  salesQuotations?: any[];
  parties?: any[];
  managedContainers?: any[];
  vgmDeclarations?: any[];
  dgShipments?: any[];
  chaJobs?: any[];
  igmRecords?: any[];
  shippingInstructions?: any[];
  deliveryOrders?: any[];
  arrivalNotices?: any[];
  approvalRequests?: any[];
  sailings?: any[];
  consolidations?: any[];
  documents?: any[];
  communications?: any[];
  chargeMaster?: any[];
  customPorts?: any[];
  numberingConfig?: any;
  customRoles?: any[];
  ddTariffs?: any[];
  truckingTrips?: any[];
  branchOffices?: any[];
  waTemplates?: any[];
  cargoManifests?: any[];
  waRules?: Record<string, boolean>;
  // Fix 10 A2: the company firm profile (address, bank, UPI, logo/seal/letterhead/signature cloud URLs), shared by
  // every login of the company instead of living in each user's metadata.
  firmProfile?: Record<string, any>;
  // Fix 10 A3: collections that were only in the browser before (LCL boxes, agent ledger, EGM filings, SRRs, rates,
  // old quotes, WhatsApp opt-outs, quote lane templates) and the arrival-notice clauses.
  consolidationBoxes?: any[];
  agentTransactions?: any[];
  egmFilings?: any[];
  arrivalNoticeClauses?: string[];
  srrs?: any[];
  carrierRates?: any[];
  oldQuotes?: any[];
  waOptOuts?: any[];
  quoteLaneTemplates?: any[];
  // Fix 10 D1: company exchange-rate table (USD/EUR/... to INR by date and type)
  exchangeRates?: any[];
  // Fix 10 D20: planned empty-container repositioning moves
  repositioningMoves?: any[];
  openingBalances?: any[];
  // Fix 10 A12: map a Customer login (by lowercased email) to the party id it may see on the portal
  customerPartyLinks?: Record<string, string>;
  // Fix 13
  aiReads?: any[];
  aiSettings?: Record<string, any>;
  cutoffSettings?: Record<string, any>;
  rateSheetMappings?: Record<string, any>;
  quoteMarginRules?: Record<string, any>;
  /** Fix 15b S2: { hidden: [optional module ids] } */
  moduleSwitches?: Record<string, any>;
  /** Fix 16: Company workflow switches */
  flowSettings?: Record<string, any>;
  /** Fix 16: customer rates */
  customerRates?: any[];
  /** Fix 16: tariff rows */
  tariffRates?: any[];
  // Fix 11 B1: Container Control D&D / storage invoices
  containerControlInvoices?: any[];
  updatedAt?: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuid(val?: string | null): boolean {
  return Boolean(val && UUID_REGEX.test(val.trim()));
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Company workspace snapshot (table tenant_workspace_state), saved with a version check.
// Rules live in src/lib/workspaceSync.ts; the matching SQL is supabase/migrations/20261217000001_round11c_data_safety.sql.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

export type WorkspaceLoadResult =
  | { status: 'ok'; snapshot: WorkspaceSnapshot; version: string }
  | { status: 'empty' } // the company has no saved copy yet (a first save may insert one)
  | { status: 'error'; message?: string; code?: string }; // could not read: nothing may be saved

/**
 * "version" = the version column added by the round 11c SQL. "updated_at" = the older table without it (the save still
 * refuses a stale copy, using the last-saved time as the version). The mode is detected from the first read.
 */
let versionMode: 'version' | 'updated_at' = 'version';

function isMissingColumnError(error: any): boolean {
  const text = `${error?.code || ''} ${error?.message || ''}`.toLowerCase();
  return text.includes('42703') || (text.includes('version') && (text.includes('column') || text.includes('does not exist')));
}

/**
 * Loads the latest saved company workspace and the version it carries.
 * Never throws; an unreadable table is reported as "error" (so the page never saves blind).
 */
export async function loadWorkspaceState(tenantKey: string): Promise<WorkspaceLoadResult> {
  if (!isSupabaseConfigured || !supabase || !tenantKey) return { status: 'error', message: 'The database is not configured' };
  try {
    let res: any = await supabase
      .from('tenant_workspace_state')
      .select(versionMode === 'version' ? 'payload, updated_at, version' : 'payload, updated_at')
      .eq('tenant_id', tenantKey)
      .maybeSingle();
    if (res.error && versionMode === 'version' && isMissingColumnError(res.error)) {
      versionMode = 'updated_at';
      res = await supabase.from('tenant_workspace_state').select('payload, updated_at').eq('tenant_id', tenantKey).maybeSingle();
    }
    if (res.error) return { status: 'error', message: String(res.error.message || ''), code: String(res.error.code || '') };
    const data = res.data;
    if (!data) return { status: 'empty' };
    const payload = data.payload && typeof data.payload === 'object' ? (data.payload as WorkspaceSnapshot) : {};
    const version = versionMode === 'version' && data.version !== undefined && data.version !== null
      ? String(data.version)
      : String(data.updated_at || '');
    return { status: 'ok', snapshot: { ...payload, updatedAt: data.updated_at || payload.updatedAt }, version };
  } catch (e: any) {
    return { status: 'error', message: String(e?.message || 'Failed to fetch') };
  }
}

/** Older name, kept for callers that only want the data. */
export async function fetchWorkspaceSnapshotFromSupabase(tenantKey: string): Promise<WorkspaceSnapshot | null> {
  const res = await loadWorkspaceState(tenantKey);
  return res.status === 'ok' ? res.snapshot : null;
}

/**
 * Saves the company workspace ONLY if it is still based on the latest saved version (`baseVersion`; null = the company
 * had no saved copy when this page loaded). When someone else saved in between, nothing is written and the result is
 * { ok:false, reason:'stale' }: the caller reloads the latest data and tells the person.
 * There is no "last write wins" upsert any more.
 */
export async function saveWorkspaceStateChecked(
  tenantKey: string,
  payload: WorkspaceSnapshot,
  baseVersion: string | null,
): Promise<CheckedSaveResult> {
  if (!isSupabaseConfigured || !supabase || !tenantKey) return { ok: false, reason: 'error', message: 'The database is not configured' };
  // Fix 11 B8: every refusal carries the server's own message (e.g. the invoice-number rule) so the header can show it
  const err = (e: any): CheckedSaveResult => ({ ok: false, reason: 'error', message: String(e?.message || ''), code: String(e?.code || '') });
  try {
    const clean: Record<string, any> = { ...payload };
    delete clean.auditLogs; // the audit log has its own table and is never part of the snapshot
    delete clean.updatedAt;

    if (baseVersion === null || baseVersion === '') {
      const ins: any = await supabase
        .from('tenant_workspace_state')
        .insert({ tenant_id: tenantKey, payload: clean })
        .select(versionMode === 'version' ? 'version, updated_at' : 'updated_at');
      if (ins.error) {
        // The row appeared in the meantime (someone saved first): this copy is stale.
        if (String(ins.error.code) === '23505') return { ok: false, reason: 'stale' };
        if (versionMode === 'version' && isMissingColumnError(ins.error)) {
          versionMode = 'updated_at';
          return saveWorkspaceStateChecked(tenantKey, payload, baseVersion);
        }
        return err(ins.error);
      }
      const row = Array.isArray(ins.data) ? ins.data[0] : ins.data;
      // Fix 14 S5: the server accepted the insert, so it must hand back the row it stored. No row back means a
      // row-level rule let the call through and kept nothing.
      if (!row) return { ok: false, reason: 'error', message: "Couldn't confirm the save. Your work is still on screen — press Retry." };
      const newVersion = String(versionMode === 'version' && row?.version !== undefined ? row.version : row?.updated_at || '');
      if (!newVersion) return { ok: false, reason: 'error', message: "Couldn't confirm the save. Your work is still on screen — press Retry." };
      return { ok: true, version: newVersion };
    }

    if (versionMode === 'version') {
      const nextVersion = Number(baseVersion) + 1;
      const upd: any = await supabase
        .from('tenant_workspace_state')
        .update({ payload: clean, version: nextVersion })
        .eq('tenant_id', tenantKey)
        .eq('version', Number(baseVersion))
        .select('version');
      if (upd.error) {
        const text = `${upd.error.code || ''} ${upd.error.message || ''}`.toLowerCase();
        if (text.includes('workspace_stale')) return { ok: false, reason: 'stale' };
        if (isMissingColumnError(upd.error)) {
          versionMode = 'updated_at';
          return { ok: false, reason: 'stale' }; // the version token changed kind: reload and let the person save again
        }
        return err(upd.error);
      }
      if (!Array.isArray(upd.data) || upd.data.length === 0) return { ok: false, reason: 'stale' };
      // Fix 14 S5: the server must come back with EXACTLY the version we asked it to write. Anything else means
      // another screen saved in the same moment, so this copy is stale and has to be reloaded before saving again.
      const proof = proveVersion(nextVersion, upd.data[0].version);
      if (proof) return { ok: false, reason: proof.code === 'version_moved' ? 'stale' : 'error', message: proof.message };
      return { ok: true, version: String(upd.data[0].version) };
    }

    const stamp = new Date().toISOString();
    const upd: any = await supabase
      .from('tenant_workspace_state')
      .update({ payload: clean, updated_at: stamp })
      .eq('tenant_id', tenantKey)
      .eq('updated_at', baseVersion)
      .select('updated_at');
    if (upd.error) {
      const text = `${upd.error.code || ''} ${upd.error.message || ''}`.toLowerCase();
      // The round 11c SQL was run after this page loaded: the server now insists on the version column. Reload.
      if (text.includes('workspace_stale')) { versionMode = 'version'; return { ok: false, reason: 'stale' }; }
      return err(upd.error);
    }
    if (!Array.isArray(upd.data) || upd.data.length === 0) return { ok: false, reason: 'stale' };
    return { ok: true, version: String(upd.data[0].updated_at) };
  } catch (e: any) {
    return { ok: false, reason: 'error', message: String(e?.message || 'Failed to fetch') };
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Audit log: insert-only table tenant_audit_events
// ─────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Inserts audit rows. A row whose (tenant_id, event_id) already exists is ignored, so a retry never duplicates and a row
 * is never replaced. Returns the event ids that are now safely stored (new or already there).
 * The table has no update and no delete for the app (see the SQL), and this function never tries either.
 *
 * Fix 14 S9: the refusal used to be swallowed, so rows silently stayed in the browser queue for ever and nobody knew
 * the history was not being kept. `problem` now says why, in plain English, so the screen can show it.
 */
export async function insertAuditEvents(rows: AuditEventRow[]): Promise<{ savedIds: string[]; problem?: DbProblem }> {
  if (rows.length === 0) return { savedIds: [] };
  if (!isSupabaseConfigured || !supabase) {
    return { savedIds: [], problem: plainDbError({ message: 'offline' }, 'the change history', 'save') };
  }
  try {
    const { error } = await supabase
      .from('tenant_audit_events')
      .upsert(rows, { onConflict: 'tenant_id,event_id', ignoreDuplicates: true });
    if (error) return { savedIds: [], problem: plainDbError(error, 'the change history', 'save') };
    // Fix 14 S5: read the rows back. The upsert ignores rows that are already there, so it reports nothing useful on
    // its own: a row-level rule could refuse every row and the call would still look fine. Only the ids the server
    // really holds are reported as saved, so anything missing stays in the queue and is sent again.
    const wantedIds = rows.map(r => String(r.event_id));
    const tenantKey = String(rows[0]?.tenant_id || '');
    const back = await supabase
      .from('tenant_audit_events')
      .select('event_id')
      .eq('tenant_id', tenantKey)
      .in('event_id', wantedIds);
    if (back.error) {
      // the write may well have worked; we simply cannot prove it, so nothing is marked saved and it is retried
      return { savedIds: [], problem: plainDbError(back.error, 'the change history', 'save') };
    }
    const foundIds = (back.data || []).map((r: any) => String(r.event_id));
    const missing = proveIdsPresent(wantedIds, foundIds, 'History entries');
    return { savedIds: foundIds, problem: missing || undefined };
  } catch (e) {
    return { savedIds: [], problem: plainDbError(e, 'the change history', 'save') };
  }
}

/**
 * Reads this company's audit rows, newest first. `rows` null = could not read; the screen keeps what the browser
 * already has AND shows `problem`, so stale history is never passed off as complete (fix 14 S9).
 */
const AUDIT_COLUMNS = 'tenant_id,event_id,occurred_at,ts_label,user_name,user_id,user_role,action,module,entity_id,details,old_value,new_value,source';
/** Supabase gives at most 1,000 rows per request whatever `limit` says, so a longer history is read page by page. */
const AUDIT_PAGE = 1000;
type AuditQuery = { range: (from: number, to: number) => PromiseLike<{ data: any; error: any }> };
async function readAuditPages(query: () => AuditQuery, limit: number): Promise<{ rows: AuditEventRow[] | null; problem?: DbProblem }> {
  const byId = new Map<string, AuditEventRow>();
  for (let from = 0; from < limit;) {
    const want = Math.min(AUDIT_PAGE, limit - from);
    const { data, error } = await query().range(from, from + want - 1);
    if (error) return { rows: null, problem: plainDbError(error, 'the change history') };
    if (!Array.isArray(data)) return { rows: null, problem: plainDbError({ message: 'no rows came back' }, 'the change history') };
    for (const r of data as AuditEventRow[]) byId.set(r.event_id, r); // a row added meanwhile shifts the pages: never listed twice
    from += data.length;
    // a short page is the end, unless the project allows fewer rows per request than we asked for
    if (data.length === 0 || (data.length < want && data.length % 100 !== 0)) break;
  }
  return { rows: [...byId.values()] };
}

export async function fetchAuditEvents(tenantKey: string, limit = 5000): Promise<{ rows: AuditEventRow[] | null; problem?: DbProblem }> {
  const db = supabase;
  if (!isSupabaseConfigured || !db || !tenantKey) {
    return { rows: null, problem: plainDbError({ message: 'offline' }, 'the change history') };
  }
  try {
    return await readAuditPages(() => db.from('tenant_audit_events').select(AUDIT_COLUMNS).eq('tenant_id', tenantKey)
      .order('occurred_at', { ascending: false }).order('event_id', { ascending: false }), limit);
  } catch (e) {
    return { rows: null, problem: plainDbError(e, 'the change history') };
  }
}

/**
 * Fix 14 N5: every history row of one job, however old: the rows logged under its numbers, and the rows that name it.
 * (The app start reads only the newest 200 rows of the company, so an older job looked as if nobody had touched it.)
 */
export async function fetchAuditEventsForJob(tenantKey: string, jobId: string, numbers: string[]): Promise<{ rows: AuditEventRow[] | null; problem?: DbProblem }> {
  const db = supabase;
  if (!isSupabaseConfigured || !db || !tenantKey || !jobId) return { rows: null, problem: plainDbError({ message: 'offline' }, 'the change history') };
  const base = () => db.from('tenant_audit_events').select(AUDIT_COLUMNS).eq('tenant_id', tenantKey);
  const ids = [...new Set(numbers.map(n => String(n || '').trim()).filter(Boolean))]; const out = new Map<string, AuditEventRow>();
  try {
    for (let i = 0; i < ids.length; i += 60) {
      const got = await readAuditPages(() => base().in('entity_id', ids.slice(i, i + 60)).order('occurred_at', { ascending: false }).order('event_id', { ascending: false }), 5000);
      if (!got.rows) return got; got.rows.forEach(r => out.set(r.event_id, r));
    }
    const like = `%${jobId.replace(/[\\%_]/g, c => `\\${c}`)}%`;
    const named = await readAuditPages(() => base().ilike('details', like).order('occurred_at', { ascending: false }).order('event_id', { ascending: false }), 5000);
    if (!named.rows) return named; named.rows.forEach(r => out.set(r.event_id, r));
    return { rows: [...out.values()] };
  } catch (e) {
    return { rows: null, problem: plainDbError(e, 'the change history') };
  }
}

/**
 * Fix 11 B6: the company's server counter (`allocate_doc_number`, fix11.sql A9). Returns the next running number of a
 * series, after `p_seed_max` (the highest number already used in the workspace). Throws when the server can't be
 * reached or refuses; the caller then saves the document as Draft with no number (never a browser counter).
 */
export async function callAllocateDocNumber(args: { p_tenant_id: string; p_doc_type: string; p_fy: string; p_prefix: string; p_seed_max: number }): Promise<number> {
  if (!isSupabaseConfigured || !supabase) throw new Error('offline: no database connection');
  const { data, error } = await supabase.rpc('allocate_doc_number', args);
  if (error) throw new Error(error.message || 'allocate_doc_number failed');
  const n = Number(data);
  if (!Number.isFinite(n) || n < 1) throw new Error('allocate_doc_number returned no number');
  return n;
}

/**
 * Round 11c fix 2 (Part 1.2): read-only fetch of the company's roster from public.users (tenant_id = this company).
 * Super Admin sees every row this tenant has — so users missing from the browser snapshot (e.g. Operations Head, RAHUL)
 * show again. Pure read; nothing is written.
 */
export async function fetchTenantUsers(tenantKey: string): Promise<{ rows: any[] | null; problem?: DbProblem }> {
  if (!isSupabaseConfigured || !supabase || !tenantKey) {
    return { rows: null, problem: plainDbError({ message: 'offline' }, 'the staff list') };
  }
  try {
    // D3: the demo company's workspace key is "INMUN1" (a code), but its users rows carry the company's UUID, so filtering on the
    // key matched nothing and users made through admin-users (RAHUL, Operations Head) never showed. A company key that is not a UUID
    // is not used as a filter: the database already returns only this company's own rows (row-level security).
    // Fix 14 S6 / X4: a login a Super Admin removed (deleted_at set) must not come back in the staff list. The column
    // existed from the start and nothing filtered on it, so removed people still showed in Settings > Users.
    let query = supabase
      .from('users')
      .select('id, email, name, phone, role, title, department, avatar, status, last_login, tenant_id, branch, deleted_at')
      .is('deleted_at', null);
    if (isUuid(tenantKey)) query = query.eq('tenant_id', tenantKey);
    const { data, error } = await query;
    if (error) return { rows: null, problem: plainDbError(error, 'the staff list') };
    if (!Array.isArray(data)) return { rows: null, problem: plainDbError({ message: 'no rows came back' }, 'the staff list') };
    return { rows: data };
  } catch (e) {
    return { rows: null, problem: plainDbError(e, 'the staff list') };
  }
}

