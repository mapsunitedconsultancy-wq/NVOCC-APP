/**
 * Round 11c, Part A: data safety for a team working on the same company workspace.
 *
 * Problems this module solves (pure rules, no React, no network, so they can be tested):
 *
 *  1. The old code saved the whole company snapshot (table tenant_workspace_state) on EVERY page load, "last write
 *     wins". A browser holding an older copy wiped what a colleague had just saved.
 *     -> WorkspaceSyncTracker decides whether a save is allowed: only after the snapshot was loaded, only after the
 *        person really used the page, and only when something differs from what was loaded / last saved.
 *
 *  2. Even a real change made on an old copy must never overwrite newer work.
 *     -> every save carries the version the copy was based on. The database only accepts it when that version is still
 *        the current one (compare-and-swap). Otherwise the save is refused ("stale"), the app reloads the latest data and
 *        tells the person: "Someone else changed this, please re-check and save again".
 *        InMemoryWorkspaceStore below has exactly the same rule as the SQL, so the behaviour is tested here.
 *
 *  3. The audit log lived inside that snapshot, so a stale snapshot could erase audit rows.
 *     -> audit rows now live in their own insert-only table (tenant_audit_events). The snapshot never carries them.
 *        Rows are keyed by a unique event id, so inserts can be retried safely and two copies can never erase each other.
 */
import type { AuditLogItem } from '../types';
import { sortAuditNewestFirst, auditTimeValue } from './auditOrder';

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// The snapshot: which collections are saved. The audit log is deliberately NOT one of them.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

export const WORKSPACE_COLLECTION_KEYS = [
  'shipments', 'hbls', 'mbls', 'invoices', 'vendorBills', 'salesQuotations', 'parties', 'managedContainers',
  'vgmDeclarations', 'dgShipments', 'chaJobs', 'igmRecords', 'shippingInstructions', 'deliveryOrders',
  'arrivalNotices', 'approvalRequests', 'sailings', 'documents', 'chargeMaster', 'numberingConfig', 'communications', 'customPorts',
] as const;

export type WorkspacePayload = Partial<Record<(typeof WORKSPACE_COLLECTION_KEYS)[number], any>>;

/** Pick only the saved collections from app state. `auditLogs` (or anything else) is never included. */
export function buildWorkspacePayload(state: Record<string, any>): WorkspacePayload {
  const out: Record<string, any> = {};
  for (const key of WORKSPACE_COLLECTION_KEYS) {
    if (state[key] !== undefined) out[key] = state[key];
  }
  return out as WorkspacePayload;
}

function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** A short fingerprint per collection (length + hash of its JSON). Equal fingerprints = nothing changed. */
export function workspaceSignature(payload: Record<string, any>): Record<string, string> {
  const sig: Record<string, string> = {};
  for (const key of WORKSPACE_COLLECTION_KEYS) {
    if (payload[key] === undefined) continue;
    let json = '';
    try { json = JSON.stringify(payload[key]) ?? ''; } catch { json = String(Math.random()); }
    sig[key] = `${json.length}:${fnv1a(json)}`;
  }
  return sig;
}

export function changedCollections(before: Record<string, string> | null, after: Record<string, string>): string[] {
  if (!before) return [];
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter(k => before[k] !== after[k]);
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// When may the snapshot be written?
// ─────────────────────────────────────────────────────────────────────────────────────────────────

export type SaveDecision = 'not-loaded' | 'no-user-change' | 'unchanged' | 'save';

/**
 * Remembers what this browser loaded / last saved, and decides whether a save is allowed.
 *  - never before the latest copy was loaded from the database (the base version must be known);
 *  - never because of something the page did on its own while loading (no person has used the page yet);
 *  - never when nothing differs from the copy that was loaded or last saved.
 */
export class WorkspaceSyncTracker {
  /** Version of the database copy this browser is based on. null = the database has no copy for this company yet. */
  version: string | null = null;
  loaded = false;
  userActive = false;
  private baseline: Record<string, string> | null = null;
  private pendingAdopt = false;

  /**
   * The latest copy was loaded (or the company has none yet). From now on, only what a person does AFTER this moment can
   * be saved, so the activity flag starts again from false. `sig` = fingerprint of the state after the copy was applied;
   * when it is not known yet (React has not rendered it) call adopt() once the state is rendered.
   */
  markLoaded(version: string | null, sig?: Record<string, string>): void {
    this.loaded = true;
    this.version = version;
    this.userActive = false;
    this.baseline = sig ?? null;
    this.pendingAdopt = !sig;
  }

  /** The first real click / key press / touch on the page. Changes made before this are page-load side effects. */
  noteUserActivity(): void {
    this.userActive = true;
  }

  /** Re-base without saving (state changed on its own, e.g. after the latest copy was applied). */
  adopt(sig: Record<string, string>): void {
    this.baseline = sig;
    this.pendingAdopt = false;
  }

  decide(sig: Record<string, string>): SaveDecision {
    if (!this.loaded) return 'not-loaded';
    if (this.pendingAdopt || !this.baseline) {
      // First look after the latest copy was applied: this IS the starting point, nothing to save.
      this.adopt(sig);
      return 'unchanged';
    }
    if (changedCollections(this.baseline, sig).length === 0) return 'unchanged';
    if (!this.userActive) {
      // Something changed while nobody touched the page (migration of old data, seeds, timers): never saved on its own.
      this.baseline = sig;
      return 'no-user-change';
    }
    return 'save';
  }

  markSaved(version: string, sig: Record<string, string>): void {
    this.version = version;
    this.baseline = sig;
  }

  get baseVersion(): string | null {
    return this.version;
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Version check (same rule as the SQL in 20261217000001_round11c_data_safety.sql)
// ─────────────────────────────────────────────────────────────────────────────────────────────────

export type CheckedSaveResult = { ok: true; version: string } | { ok: false; reason: 'stale' | 'error' };

/** A save is accepted only when it is based on the version that is stored right now. */
export function isSaveBasedOnCurrent(storedVersion: number | null, baseVersion: number | null): boolean {
  return storedVersion === baseVersion;
}

export const STALE_SAVE_TITLE = 'Someone else changed this';
export const STALE_SAVE_MESSAGE = 'Someone else changed this, please re-check and save again.';

/**
 * In-memory copy of the table, with the same compare-and-swap as the database. Used by the tests to show that two
 * browsers holding old copies cannot erase each other's records.
 */
export class InMemoryWorkspaceStore {
  private rows = new Map<string, { version: number; payload: any }>();

  load(tenant: string): { version: number; payload: any } | null {
    const row = this.rows.get(tenant);
    return row ? { version: row.version, payload: JSON.parse(JSON.stringify(row.payload)) } : null;
  }

  save(tenant: string, payload: any, baseVersion: number | null): CheckedSaveResult {
    const row = this.rows.get(tenant);
    const stored = row ? row.version : null;
    if (!isSaveBasedOnCurrent(stored, baseVersion)) return { ok: false, reason: 'stale' };
    const version = (stored ?? 0) + 1;
    this.rows.set(tenant, { version, payload: JSON.parse(JSON.stringify(payload)) });
    return { ok: true, version: String(version) };
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Audit log: its own insert-only table
// ─────────────────────────────────────────────────────────────────────────────────────────────────

/** One row of public.tenant_audit_events. */
export interface AuditEventRow {
  tenant_id: string;
  event_id: string;
  occurred_at: string;
  ts_label: string | null;
  user_name: string | null;
  user_id: string | null;
  user_role: string | null;
  action: string;
  module: string;
  entity_id: string | null;
  details: string | null;
  old_value: string | null;
  new_value: string | null;
  source: string;
}

let auditCounter = 0;
/** A unique id for an audit event. Unique per browser and moment, so two people can never produce the same id. */
export function newAuditEventId(): string {
  auditCounter = (auditCounter + 1) % 1_000_000;
  let rand = '';
  try {
    const c: any = (globalThis as any).crypto;
    if (c?.randomUUID) rand = String(c.randomUUID()).replace(/-/g, '').slice(0, 12);
  } catch { /* fall through */ }
  if (!rand) rand = Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 8);
  return `aud-${Date.now()}-${auditCounter}-${rand}`;
}

export function auditItemToRow(
  item: AuditLogItem,
  ctx: { tenantId: string; userId?: string | null; userRole?: string | null; source?: string },
): AuditEventRow {
  const t = auditTimeValue(item.timestamp);
  return {
    tenant_id: ctx.tenantId,
    event_id: item.id,
    occurred_at: new Date(t > 0 ? t : Date.now()).toISOString(),
    ts_label: item.timestamp || null,
    user_name: item.user || null,
    user_id: ctx.userId || null,
    user_role: ctx.userRole || null,
    action: item.action || '',
    module: item.module || '',
    entity_id: item.entityId || null,
    details: item.details || null,
    old_value: item.oldValue ?? null,
    new_value: item.newValue ?? null,
    source: ctx.source || 'app',
  };
}

export function auditRowToItem(row: Partial<AuditEventRow> & { event_id: string }, formatLabel?: (iso: string) => string): AuditLogItem {
  const label = row.ts_label || (row.occurred_at && formatLabel ? formatLabel(row.occurred_at) : row.occurred_at || '');
  return {
    id: row.event_id,
    timestamp: label,
    user: row.user_name || 'System User',
    action: row.action || '',
    module: row.module || '',
    entityId: row.entity_id || '',
    details: row.details || '',
    oldValue: row.old_value ?? undefined,
    newValue: row.new_value ?? undefined,
  };
}

/**
 * Union of the rows this browser knows and the rows in the database, by id. Nothing is ever dropped:
 * the result always holds every id of both lists, newest first.
 */
export function mergeAuditRows(local: AuditLogItem[], remote: AuditLogItem[]): AuditLogItem[] {
  const byId = new Map<string, AuditLogItem>();
  for (const item of remote) if (item?.id) byId.set(item.id, item);
  for (const item of local) if (item?.id && !byId.has(item.id)) byId.set(item.id, item);
  return sortAuditNewestFirst([...byId.values()]);
}

/**
 * The browser keeps audit rows that could not be saved yet (offline, session expired) and retries them later.
 * Pure helpers for that retry list.
 */
export function enqueueAuditRows(queue: AuditEventRow[], rows: AuditEventRow[], max = 3000): AuditEventRow[] {
  const ids = new Set(queue.map(r => `${r.tenant_id}|${r.event_id}`));
  const added = rows.filter(r => !ids.has(`${r.tenant_id}|${r.event_id}`));
  const all = [...queue, ...added];
  return all.length > max ? all.slice(all.length - max) : all;
}

export function dequeueAuditRows(queue: AuditEventRow[], savedEventIds: string[]): AuditEventRow[] {
  const done = new Set(savedEventIds);
  return queue.filter(r => !done.has(r.event_id));
}

/**
 * In-memory copy of the audit table: insert-only. There is deliberately no update and no delete, and an insert with
 * an id that already exists is ignored (so a retry never duplicates and never replaces).
 */
export class InMemoryAuditStore {
  private rows = new Map<string, AuditEventRow>();
  insert(row: AuditEventRow): 'inserted' | 'duplicate' {
    const key = `${row.tenant_id}|${row.event_id}`;
    if (this.rows.has(key)) return 'duplicate';
    this.rows.set(key, { ...row });
    return 'inserted';
  }
  list(tenant: string): AuditEventRow[] {
    return [...this.rows.values()].filter(r => r.tenant_id === tenant);
  }
}
