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
import { isMessageWrittenForPeople } from './dbResult';
import { withPayments } from './invoicePayments';
import { withVendorPayments } from './vendorBills';

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// The snapshot: which collections are saved. The audit log is deliberately NOT one of them.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

export const WORKSPACE_COLLECTION_KEYS = [
  'shipments', 'hbls', 'mbls', 'invoices', 'vendorBills', 'salesQuotations', 'parties', 'managedContainers',
  'vgmDeclarations', 'dgShipments', 'chaJobs', 'igmRecords', 'shippingInstructions', 'deliveryOrders',
  'arrivalNotices', 'approvalRequests', 'sailings', 'documents', 'chargeMaster', 'numberingConfig', 'communications', 'customPorts',
  'customRoles', 'ddTariffs',
  // Fix 9: trucking trips (were only in the browser), branch offices
  'truckingTrips', 'branchOffices',
  // Fix 9 C10: message templates (company copy) and rule on/off
  'waTemplates', 'waRules',
  // Fix 9 D9: Cargo Manifest overrides per voyage
  'cargoManifests',
  // Fix 10 A2: company firm profile (object, not a list — shared by every login of the company)
  'firmProfile',
  // Fix 10 A3: collections that previously lived only in the browser, now synced
  'consolidationBoxes', 'agentTransactions', 'egmFilings', 'arrivalNoticeClauses', 'srrs', 'carrierRates',
  'oldQuotes', 'waOptOuts', 'quoteLaneTemplates',
  // Fix 10 D1: company exchange-rate table
  'exchangeRates',
  // Fix 10 D20: planned empty-container repositioning moves
  'repositioningMoves',
  // Fix 10 D10: imported opening balances (carried-forward receivables)
  'openingBalances',
  // Fix 10 A12: Customer-login → party-id links (object, not a list)
  'customerPartyLinks',
  // Fix 11 B1: Container Control D&D / storage invoices (were only in the browser)
  'containerControlInvoices',
  // Fix 13: accepted document reads (list); AI switch and limits, cut-off settings, rate-sheet column mappings and quote
  // margin rules (objects)
  'aiReads', 'aiSettings', 'cutoffSettings', 'rateSheetMappings', 'quoteMarginRules',
  // Fix 15b S2: which optional modules the company switched off (object)
  'moduleSwitches',
  // Fix 16
  'flowSettings',
  'customerRates',
  'tariffRates',
] as const;

export type WorkspacePayload = Partial<Record<(typeof WORKSPACE_COLLECTION_KEYS)[number], any>>;

/**
 * Fix 11 B3: every collection is either a LIST (array: records with an id, or plain values such as clause texts) or an
 * OBJECT (one settings record: firm profile, numbering, message rules, customer links). There is no third kind; a test
 * checks it. Lists merge record by record, objects field by field.
 */
export const OBJECT_COLLECTION_KEYS = [
  'numberingConfig', 'waRules', 'firmProfile', 'customerPartyLinks',
  // Fix 13
  'aiSettings', 'cutoffSettings', 'rateSheetMappings', 'quoteMarginRules',
  // Fix 15b
  'moduleSwitches',
  // Fix 16
  'flowSettings',
] as const;
export type CollectionKey = (typeof WORKSPACE_COLLECTION_KEYS)[number];
export const LIST_COLLECTION_KEYS: readonly CollectionKey[] = WORKSPACE_COLLECTION_KEYS.filter(
  k => !(OBJECT_COLLECTION_KEYS as readonly string[]).includes(k),
);
export function collectionKind(key: string): 'list' | 'object' | null {
  if ((OBJECT_COLLECTION_KEYS as readonly string[]).includes(key)) return 'object';
  if ((LIST_COLLECTION_KEYS as readonly string[]).includes(key)) return 'list';
  return null;
}

/**
 * Round 11c fix 2 (Part 1.3) / Fix 11 B3: lists we refuse to see wiped by a snapshot save. Since fix 11 this is the same
 * set as LIST_COLLECTION_KEYS (every list is protected). Deletes are soft (the record stays with `deletedAt`), so a real
 * delete never trips the guard: it only fires when records physically disappear from a list.
 */
export const LIST_DROP_GUARD_KEYS: readonly CollectionKey[] = LIST_COLLECTION_KEYS;

export type DropGuardKey = CollectionKey;

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Fix 11 B5: soft delete. A deleted record is never removed: it keeps every field and gets `deletedAt` (ISO) and
// `deletedBy`. Screens only ever receive live records (`live()` is applied where a snapshot is put on screen), and the
// snapshot keeps the deleted ones so a delete merges like any other change. Parties use their older `deleted_at`
// (archive, shown on the Archived Parties screen); for merging, both count as "removed".
// ─────────────────────────────────────────────────────────────────────────────────────────────────

export function isSoftDeleted(r: any): boolean {
  return !!(r && typeof r === 'object' && r.deletedAt);
}
/** Removed for merging: soft-deleted, or an archived party. */
export function isRemovedRecord(r: any): boolean {
  return !!(r && typeof r === 'object' && (r.deletedAt || r.deleted_at));
}
/** The records a screen may show: every record that is not soft-deleted. The one helper for this. */
export function live<T>(list: readonly T[] | null | undefined): T[] {
  return Array.isArray(list) ? (list as T[]).filter(r => !isSoftDeleted(r)) : [];
}
/** Split a saved list into what goes on screen and the deleted records kept for the snapshot. */
export function splitLive<T>(list: readonly T[] | null | undefined): { live: T[]; deleted: T[] } {
  const out = { live: [] as T[], deleted: [] as T[] };
  for (const r of Array.isArray(list) ? list : []) (isSoftDeleted(r) ? out.deleted : out.live).push(r);
  return out;
}
export type Tombstones = Partial<Record<string, any[]>>;
export const DELETED_BY_COLLEAGUE_MESSAGE = "This record was deleted by a colleague. Your change wasn't saved.";

/** Mark a record deleted (keeps every field). */
export function tombstoneOf<T extends Record<string, any>>(rec: T, deletedBy: string, nowIso: string): T & { deletedAt: string; deletedBy: string } {
  return { ...rec, deletedAt: rec.deletedAt || nowIso, deletedBy: rec.deletedBy || deletedBy };
}

/**
 * Records that disappeared from a list between two renders (any delete path, including a screen that calls a list
 * setter directly) become soft-deleted records. `previous`/`next` are the on-screen (live) lists.
 */
export function captureRemovedRecords(
  previous: Record<string, any>,
  next: Record<string, any>,
  tombstones: Tombstones,
  deletedBy: string,
  nowIso: string,
  keys: readonly string[] = LIST_COLLECTION_KEYS,
): { tombstones: Tombstones; added: number } {
  let added = 0;
  let out: Tombstones = tombstones;
  for (const key of keys) {
    const prev = previous?.[key];
    const cur = next?.[key];
    if (!Array.isArray(prev) || !Array.isArray(cur) || prev === cur) continue;
    const curIds = new Set<string>();
    for (const r of cur) { const id = recordId(r); if (id) curIds.add(id); }
    const existing = new Set<string>((out[key] || []).map(r => recordId(r)).filter(Boolean) as string[]);
    const gone = prev.filter(r => { const id = recordId(r); return id && !curIds.has(id) && !existing.has(id); });
    if (gone.length === 0) continue;
    if (out === tombstones) out = { ...tombstones };
    out[key] = [...(out[key] || []), ...gone.map(r => tombstoneOf(r, deletedBy, nowIso))];
    added += gone.length;
  }
  return { tombstones: out, added };
}

/** A tombstone whose id is live again (restored / re-added) is dropped. */
export function pruneTombstones(state: Record<string, any>, tombstones: Tombstones): Tombstones {
  const out: Tombstones = {};
  for (const [key, list] of Object.entries(tombstones || {})) {
    if (!Array.isArray(list) || list.length === 0) continue;
    const liveIds = new Set<string>((Array.isArray(state?.[key]) ? state[key] : []).map((r: any) => recordId(r)).filter(Boolean) as string[]);
    const kept = list.filter(r => { const id = recordId(r); return id && !liveIds.has(id); });
    if (kept.length) out[key] = kept;
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Fix 11 B3 / B8: a small fingerprint of the copy this browser is based on (one hash per record / per field). It is
// what the merge compares against, and it is small enough to keep in the browser, so work that was never saved can
// still be merged correctly after a reload.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface BaselineIndex {
  __index: 1;
  /** list key -> record id -> [hash, removed?] */
  lists: Record<string, Record<string, [string, 0 | 1]>>;
  /** list key -> plain values (lists of texts) */
  values: Record<string, string[]>;
  /** object key -> field -> hash */
  objects: Record<string, Record<string, string>>;
  /** list key -> record id -> field -> hash (kept in memory only; lets a record changed on both sides merge per field) */
  fields?: Record<string, Record<string, Record<string, string>>>;
  /** Fix 14 S4: list key -> record id -> field -> row id -> hash, for the lists INSIDE a record (receipts, charges, boxes) */
  rows?: Record<string, Record<string, Record<string, Record<string, string>>>>;
}

const hashOf = (v: any): string => { const j = safeJson(v); return `${j.length}:${fnv1a(j)}`; };
const isPlainObject = (v: any) => !!v && typeof v === 'object' && !Array.isArray(v);
/** A list of rows that each carry their own id (receipts, charges, boxes, stages ...). */
const isRowList = (v: any): v is any[] => Array.isArray(v) && v.length > 0 && v.every(r => isPlainObject(r) && recordId(r));
const rowHashes = (v: any[]): Record<string, string> => Object.fromEntries(v.map(r => [recordId(r)!, hashOf(r)]));

export function baselineIndexOf(payload: Record<string, any> | BaselineIndex | null | undefined, withFields = true): BaselineIndex | null {
  if (!payload) return null;
  if ((payload as any).__index === 1) return payload as BaselineIndex;
  const idx: BaselineIndex = { __index: 1, lists: {}, values: {}, objects: {} };
  if (withFields) { idx.fields = {}; idx.rows = {}; }
  for (const key of WORKSPACE_COLLECTION_KEYS) {
    const v = (payload as any)[key];
    if (v === undefined) continue;
    if (collectionKind(key) === 'object') {
      if (!isPlainObject(v)) continue;
      idx.objects[key] = Object.fromEntries(Object.entries(v).map(([f, fv]) => [f, hashOf(fv)]));
    } else if (Array.isArray(v)) {
      const recs: Record<string, [string, 0 | 1]> = {};
      const vals: string[] = [];
      for (const r of v) {
        if (r !== null && typeof r === 'object') {
          const id = recordId(r);
          if (!id) continue;
          recs[id] = [hashOf(r), isRemovedRecord(r) ? 1 : 0];
          if (idx.fields) {
            (idx.fields[key] = idx.fields[key] || {})[id] = Object.fromEntries(Object.entries(r).map(([f, fv]) => [f, hashOf(fv)]));
            for (const [f, fv] of Object.entries(r)) if (isRowList(fv)) ((idx.rows![key] = idx.rows![key] || {})[id] = idx.rows![key][id] || {})[f] = rowHashes(fv as any[]);
          }
        } else vals.push(safeJson(r));
      }
      idx.lists[key] = recs;
      if (vals.length) idx.values[key] = vals;
    }
  }
  return idx;
}

/**
 * Looks at the baseline (what the browser loaded or last saved) and the candidate payload (what it wants to save) and
 * returns the lists whose records would physically disappear: every live record of the baseline is gone from the
 * candidate (not even a soft-deleted copy is left). A baseline with a single record is allowed (one Delete click).
 * Lists of plain values (clause texts, opt-out numbers) are settings, not records, and are not guarded.
 */
export function listDropGuard(
  baseline: Partial<Record<string, any>> | BaselineIndex | null,
  candidate: Partial<Record<string, any>>,
  intentionalDeletes: Partial<Record<string, number>> = {},
): DropGuardKey[] {
  const idx = baselineIndexOf(baseline as any);
  if (!idx) return [];
  const dropped: DropGuardKey[] = [];
  for (const key of LIST_DROP_GUARD_KEYS) {
    const base = idx.lists[key];
    if (!base) continue;
    const baseLive = Object.entries(base).filter(([, v]) => v[1] === 0).map(([id]) => id);
    if (baseLive.length <= 1) continue;
    const cand = candidate?.[key];
    const candIds = new Set<string>((Array.isArray(cand) ? cand : []).map((r: any) => recordId(r)).filter(Boolean) as string[]);
    const vanished = baseLive.filter(id => !candIds.has(id)).length;
    if (vanished < baseLive.length) continue;
    if (Math.max(0, intentionalDeletes[key] || 0) >= baseLive.length) continue;
    dropped.push(key);
  }
  return dropped;
}

export interface OverlayResult {
  /** The server snapshot with this browser's own changes laid back on top. */
  merged: Record<string, any>;
  /** "<collection>:<id>" (or "<collection>.<field>") changed on BOTH sides to different values (re-check these). */
  conflicts: string[];
  /** "<collection>:<id>" edited here but deleted by a colleague: kept deleted, the edit was not saved. */
  deletedByColleague: string[];
  /** How many brand-new local records were re-added (never lost). */
  reAdded: number;
  /** True when the merged copy differs from the server copy (so it must be saved). */
  changed: boolean;
}

function recordId(r: any): string | null {
  return r && (r.id ?? r.ID ?? (r as any)._id) != null ? String(r.id ?? r.ID ?? (r as any)._id) : null;
}

function safeJson(v: any): string { try { return JSON.stringify(v) ?? ''; } catch { return ''; } }

/** Counters in the numbering settings never go back: the higher number wins. */
const isCounterField = (collection: string, field: string) =>
  collection === 'numberingConfig' && /(NextSeq|Seq|Counter|NextNo)$/i.test(field);

/**
 * Fix 14 S4: both people changed the same list inside one record (each added a receipt to the same invoice, or a charge to
 * the same job). It used to be one field, so one person's whole list replaced the other's and a receipt could vanish.
 * Now the rows are merged by their own id: added on either side = kept, removed on one side = removed, changed on one side =
 * that change. Only the same row changed differently on both sides is a conflict (this browser's row is kept).
 * With no memory of the starting rows (after a reload) nothing is taken out: a row is never lost.
 */
export function mergeRowLists(base: Record<string, string> | null, server: any[], local: any[]): { rows: any[]; conflict: boolean } {
  let conflict = false;
  const mine = new Map(local.map(r => [recordId(r)!, r]));
  const theirs = new Set(server.map(r => recordId(r)!));
  const rows: any[] = [];
  for (const sr of server) {
    const id = recordId(sr)!; const lr = mine.get(id); const b = base?.[id];
    if (!lr) {
      if (b === undefined) rows.push(sr); // added by the colleague
      else if (hashOf(sr) !== b) { rows.push(sr); conflict = true; } // removed here but changed there: kept, to be looked at
      continue;
    }
    if (hashOf(sr) === hashOf(lr)) { rows.push(sr); continue; }
    if (b !== undefined && hashOf(lr) === b) rows.push(sr);
    else { rows.push(lr); if (b === undefined || hashOf(sr) !== b) conflict = true; }
  }
  for (const lr of local) {
    const id = recordId(lr)!; if (theirs.has(id)) continue;
    const b = base?.[id];
    if (b === undefined) rows.push(lr); // added here
    else if (hashOf(lr) !== b) { rows.push(lr); conflict = true; } // removed by the colleague but changed here
  }
  return { rows, conflict };
}

/** Figures worked out from the receipts of a bill: after a merge they are worked out again, never picked from one side. */
const DERIVED_MONEY_FIELDS = new Set(['amountPaid', 'tdsDeductedINR', 'balanceDue', 'status', 'receiptDate', 'receiptUtr', 'receiptBank', 'receiptMode', 'paidAmountINR', 'paymentRef']);
const remadeAfterMerge = (key: string, rec: any) => (key === 'invoices' || key === 'vendorBills') && Array.isArray(rec?.payments) && rec.payments.length > 0;

/**
 * Field-by-field merge of one object: a field changed here (vs the baseline) wins, otherwise the server value is kept.
 * Returns the fields changed on both sides to different values.
 */
function mergeFields(
  collection: string,
  baseHashes: Record<string, string> | null,
  server: Record<string, any>,
  local: Record<string, any>,
  baseRows: Record<string, Record<string, string>> | null = null,
): { value: Record<string, any>; conflicts: string[] } {
  const value: Record<string, any> = { ...(server || {}) };
  const conflicts: string[] = [];
  const fields = new Set([...Object.keys(local || {}), ...Object.keys(baseHashes || {})]);
  for (const f of fields) {
    const inLocal = local && Object.prototype.hasOwnProperty.call(local, f);
    const lv = inLocal ? local[f] : undefined;
    const sv = server ? server[f] : undefined;
    if (isCounterField(collection, f) && (typeof lv === 'number' || typeof sv === 'number')) {
      value[f] = Math.max(Number(lv) || 0, Number(sv) || 0);
      continue;
    }
    const bh = baseHashes ? baseHashes[f] : undefined;
    const localChanged = baseHashes ? (inLocal ? hashOf(lv) !== bh : bh !== undefined) : inLocal;
    if (!localChanged) continue;
    const serverChanged = baseHashes ? hashOf(sv) !== bh && !(sv === undefined && bh === undefined) : false;
    if (serverChanged && inLocal && Array.isArray(sv) && Array.isArray(lv) && (isRowList(sv) || isRowList(lv)) && (!sv.length || isRowList(sv)) && (!lv.length || isRowList(lv))) {
      const m = mergeRowLists(baseRows?.[f] || (bh === hashOf([]) || bh === undefined ? {} : null), sv, lv);
      value[f] = m.rows;
      if (m.conflict) conflicts.push(`${collection}.${f}`);
      continue;
    }
    if (inLocal) value[f] = lv; else delete value[f];
    if (serverChanged && safeJson(sv) !== safeJson(lv)) conflicts.push(`${collection}.${f}`);
  }
  return { value, conflicts };
}

/**
 * Fix 10 A4 / Fix 11 B3 / B5: lay THIS browser's own changes back on top of the latest server snapshot, so a colleague's
 * save and this browser's un-saved work BOTH survive. Every collection is merged:
 *  - lists of records, by record id:
 *      a record new here is kept; a record changed only here wins; a record changed on both sides is merged field by
 *      field (a field changed on both sides to different values is a conflict, this browser's value is kept);
 *      a record this browser never touched is left exactly as the server has it (a colleague's edit and delete win);
 *      a record deleted here stays deleted; a record edited here but deleted by a colleague stays deleted and is
 *      reported (the edit is not saved);
 *  - lists of plain values (clause texts, opt-outs): values added here are added, values removed here are removed;
 *  - objects (firm profile, numbering, message rules, customer links): field by field, numbering counters take the
 *    higher number.
 * `baseline` may be the payload itself or its small fingerprint (baselineIndexOf).
 */
export function overlayLocalChanges(
  baseline: Record<string, any> | BaselineIndex | null,
  server: Record<string, any>,
  local: Record<string, any>,
  listKeys: readonly string[] = LIST_COLLECTION_KEYS,
  objectKeys: readonly string[] = OBJECT_COLLECTION_KEYS,
): OverlayResult {
  const idx = baselineIndexOf(baseline as any);
  const merged: Record<string, any> = { ...server };
  const conflicts: string[] = [];
  const deletedByColleague: string[] = [];
  let reAdded = 0;
  let changed = false;
  for (const key of listKeys) {
    const localList = Array.isArray(local?.[key]) ? local[key] : null;
    if (!localList) continue; // this browser holds no list here -> leave the server copy untouched
    const serverList: any[] = Array.isArray(server?.[key]) ? server[key] : [];
    const baseRecs = idx?.lists[key] || null;
    const serverById = new Map<string, any>();
    for (const r of serverList) { const id = recordId(r); if (id) serverById.set(id, r); }
    const out = [...serverList];
    const outIndex = new Map<string, number>();
    out.forEach((r, i) => { const id = recordId(r); if (id) outIndex.set(id, i); });
    const localVals: string[] = [];
    const remake: string[] = [];
    for (const rec of localList) {
      if (rec === null || typeof rec !== 'object') { localVals.push(safeJson(rec)); continue; }
      const id = recordId(rec);
      if (!id) continue; // cannot identify -> keep the server copy
      const base = baseRecs ? baseRecs[id] : undefined;
      const changedLocally = !base || base[0] !== hashOf(rec);
      if (!changedLocally) continue; // untouched here -> honour the server (incl. a colleague's edit/delete)
      const serverRec = serverById.get(id);
      if (!serverRec) {
        out.push(rec); // new local record (or an old client removed it while this browser edited it): keep the work
        outIndex.set(id, out.length - 1);
        reAdded += 1;
        changed = true;
        continue;
      }
      const serverChanged = !base || base[0] !== hashOf(serverRec);
      const removedHere = isRemovedRecord(rec) && !(base && base[1] === 1);
      const removedThere = isRemovedRecord(serverRec) && !(base && base[1] === 1);
      if (removedThere && !removedHere) {
        deletedByColleague.push(`${key}:${id}`); // keep it deleted; this browser's edit is not saved
        continue;
      }
      let next: any = rec;
      if (serverChanged && !removedHere) {
        const fieldBase = idx?.fields?.[key]?.[id];
        if (fieldBase) {
          // both sides changed: field by field (a field changed only by the colleague keeps the colleague's value)
          const r = mergeFields(key, fieldBase, serverRec, rec, idx?.rows?.[key]?.[id] || null);
          next = r.value;
          if (remadeAfterMerge(key, next)) remake.push(id);
          if (r.conflicts.some(c => !(remadeAfterMerge(key, next) && DERIVED_MONEY_FIELDS.has(c.slice(key.length + 1))))) conflicts.push(`${key}:${id}`);
        } else if (safeJson(serverRec) !== safeJson(rec)) {
          // only the record fingerprint is known (after a reload): this browser's copy is kept, with the rows of BOTH sides
          next = { ...serverRec, ...rec };
          for (const f of Object.keys(next)) if (isRowList(serverRec[f]) && isRowList(rec[f])) next[f] = mergeRowLists(null, serverRec[f], rec[f]).rows;
          if (remadeAfterMerge(key, next)) remake.push(id);
          conflicts.push(`${key}:${id}`);
        }
      }
      if (safeJson(next) !== safeJson(serverRec)) changed = true;
      out[outIndex.get(id)!] = next;
    }
    // Fix 14 S4: a bill both people touched gets its paid / balance / status from ALL its receipts and credit notes
    for (const id of remake) {
      const at = outIndex.get(id)!;
      const again = key === 'invoices' ? withPayments(out[at], out[at].payments, out) : withVendorPayments(out[at], out[at].payments);
      if (safeJson(again) !== safeJson(out[at])) { out[at] = again; changed = true; }
    }
    // plain values: add what was added here, drop what was removed here
    const baseVals = idx?.values[key] || [];
    if (localVals.length || baseVals.length) {
      const serverVals = serverList.filter(r => r === null || typeof r !== 'object').map(v => safeJson(v));
      const addedHere = localVals.filter(v => !baseVals.includes(v) && !serverVals.includes(v));
      const removedHere = idx ? baseVals.filter(v => !localVals.includes(v)) : [];
      if (addedHere.length || removedHere.some(v => serverVals.includes(v))) {
        const kept = out.filter(r => !(r === null || typeof r !== 'object') || !removedHere.includes(safeJson(r)));
        out.length = 0;
        out.push(...kept, ...addedHere.map(v => JSON.parse(v)));
        changed = true;
      }
    }
    merged[key] = out;
  }
  for (const key of objectKeys) {
    const lv = local?.[key];
    if (!isPlainObject(lv)) continue;
    const sv = isPlainObject(server?.[key]) ? server[key] : {};
    const r = mergeFields(key, idx ? (idx.objects[key] || {}) : null, sv, lv);
    conflicts.push(...r.conflicts);
    if (safeJson(r.value) !== safeJson(server?.[key])) changed = true;
    merged[key] = r.value;
  }
  return { merged, conflicts, deletedByColleague, reAdded, changed };
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Fix 11 B14: a save never puts a new base64 image or file into the snapshot (files go to Storage). Any `data:` text
// longer than 1 KB inside a record that is new or changed since the baseline is removed; an old record that this
// browser did not touch is left exactly as it is.
// ─────────────────────────────────────────────────────────────────────────────────────────────────
export const MAX_INLINE_DATA_URL = 1024;
function stripDataUrlsDeep(v: any, path: string, stripped: string[]): any {
  if (typeof v === 'string') {
    if (v.length > MAX_INLINE_DATA_URL && /^data:/i.test(v)) { stripped.push(path); return ''; }
    return v;
  }
  if (Array.isArray(v)) {
    let out: any[] | null = null;
    v.forEach((x, i) => { const y = stripDataUrlsDeep(x, `${path}[${i}]`, stripped); if (y !== x) { out = out || [...v]; out[i] = y; } });
    return out || v;
  }
  if (isPlainObject(v)) {
    let out: Record<string, any> | null = null;
    for (const [k, x] of Object.entries(v)) {
      const y = stripDataUrlsDeep(x, `${path}.${k}`, stripped);
      if (y !== x) { const o: Record<string, any> = out || { ...v }; o[k] = y; out = o; }
    }
    return out || v;
  }
  return v;
}
export function stripNewInlineFiles(
  payload: Record<string, any>,
  baseline: Record<string, any> | BaselineIndex | null,
): { payload: Record<string, any>; stripped: string[] } {
  const idx = baselineIndexOf(baseline as any);
  const stripped: string[] = [];
  const out: Record<string, any> = { ...payload };
  for (const key of Object.keys(payload)) {
    const v = payload[key];
    if (Array.isArray(v)) {
      const base = idx?.lists[key];
      let list: any[] | null = null;
      v.forEach((r, i) => {
        if (r === null || typeof r !== 'object') return;
        const id = recordId(r);
        const b = id && base ? base[id] : undefined;
        if (b && b[0] === hashOf(r)) return; // untouched old record: left as it is
        const y = stripDataUrlsDeep(r, `${key}:${id || i}`, stripped);
        if (y !== r) { list = list || [...v]; list[i] = y; }
      });
      if (list) out[key] = list;
    } else if (isPlainObject(v)) {
      const base = idx?.objects[key];
      let obj: Record<string, any> | null = null;
      for (const [f, fv] of Object.entries(v)) {
        if (base && base[f] === hashOf(fv)) continue;
        const y = stripDataUrlsDeep(fv, `${key}.${f}`, stripped);
        if (y !== fv) { const o: Record<string, any> = obj || { ...v }; o[f] = y; obj = o; }
      }
      if (obj) out[key] = obj;
    }
  }
  return { payload: out, stripped };
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Fix 11 B7 / B8: one queue for loads and saves; retry timing; the "not saved yet" note kept in the browser.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

/** Runs tasks one at a time, in the order they were asked for. A failing task never blocks the next one. */
export class SyncQueue {
  private tail: Promise<unknown> = Promise.resolve();
  private depth = 0;
  run<T>(task: () => Promise<T>): Promise<T> {
    this.depth += 1;
    const p = this.tail.then(task, task);
    this.tail = p.then(() => { this.depth -= 1; }, () => { this.depth -= 1; });
    return p;
  }
  get busy(): boolean { return this.depth > 0; }
}

/** A load result is used only if it is not older than the version this browser already has (or has just saved). */
export function isLoadResultCurrent(loadedVersion: string | null, currentVersion: string | null): boolean {
  if (loadedVersion == null || currentVersion == null) return true;
  const a = Number(loadedVersion), b = Number(currentVersion);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return true;
  return a >= b;
}

/** Wait before the next automatic retry of a save that failed for a network reason: 2 s, 5 s, 15 s, 30 s, then 60 s. */
export function saveRetryDelayMs(attempt: number): number {
  const steps = [2000, 5000, 15000, 30000];
  return attempt >= 0 && attempt < steps.length ? steps[attempt] : 60000;
}

export type SaveErrorKind = 'network' | 'validation' | 'auth';
/** Network problems are retried automatically; a refusal of the data itself (e.g. a number rule) is not. */
export function classifySaveError(message: string | null | undefined, code?: string | null): SaveErrorKind {
  const m = String(message || '').toLowerCase();
  const c = String(code || '');
  if (/jwt|not authenticated|401|403|permission denied|row-level security|42501/.test(m) || c === '42501' || c === 'PGRST301') return 'auth';
  if (/failed to fetch|network|timeout|timed out|load failed|offline|fetch|econn|503|502|504/.test(m) || c === '' && !m) return 'network';
  return 'validation';
}

export type SaveState =
  | { state: 'saved' }
  | { state: 'saving' }
  | { state: 'unsaved'; reason: string; kind: SaveErrorKind | 'stale' | 'offline'; retryAt?: number };

/** Plain-English reason for the header. */
export function saveProblemText(kind: SaveErrorKind | 'offline', message?: string | null): string {
  if (kind === 'offline') return "you're offline; it will be saved when you're back online";
  if (kind === 'network') return "couldn't reach the server; trying again";
  if (kind === 'auth') return 'your sign-in expired or is not allowed to save; sign in again';
  const m = String(message || '').trim().replace(/^error:\s*/i, '');
  return isMessageWrittenForPeople(m) ? m : 'the server refused the data; your work is still on screen';
}

/**
 * Fix 14 S4: how many times in a row a save may be answered "someone saved first" before the app stops trying.
 *
 * Normally this happens once: the browser reloads the latest copy, lays its own work on top and saves again. But if the
 * server keeps refusing (the version column out of step with what the browser sends, or the version guard firing for
 * another reason) the browser would go save -> refused -> reload -> save for ever, with a request each time and nothing
 * on screen to say so. After this many tries the app stops, keeps the work on screen and says so.
 */
export const MAX_STALE_RETRIES = 5;
export const STALE_LOOP_MESSAGE = "couldn't save: the saved copy keeps changing. Your work is still on screen — press Retry.";
export function staleLoopReached(consecutiveStale: number): boolean {
  return consecutiveStale >= MAX_STALE_RETRIES;
}

export const PENDING_SAVE_KEY = 'maps_ws_pending_v1';
export interface PendingSaveNote {
  owner: string;
  /** version the un-saved work is based on (null = the company had no saved copy yet) */
  baseVersion: string | null;
  /** fingerprint of that copy, so the work can be merged on the next load */
  index: BaselineIndex | null;
  at: string;
}
export function encodePendingNote(n: PendingSaveNote): string { return JSON.stringify(n); }
export function decodePendingNote(raw: string | null | undefined, owner: string): PendingSaveNote | null {
  if (!raw) return null;
  try {
    const n = JSON.parse(raw);
    if (!n || n.owner !== owner) return null;
    if (n.index && n.index.__index !== 1) n.index = null;
    return n as PendingSaveNote;
  } catch { return null; }
}

export const DROPPED_LIST_SAVE_TITLE = 'Save stopped';
export function droppedListSaveMessage(keys: DropGuardKey[]): string {
  const labels: Partial<Record<DropGuardKey, string>> = {
    vgmDeclarations: 'VGM declarations',
    shipments: 'shipments',
    hbls: 'HBLs',
    mbls: 'MBLs',
    invoices: 'invoices',
    salesQuotations: 'quotes',
    parties: 'parties',
    deliveryOrders: 'DOs',
    igmRecords: 'IGMs',
    arrivalNotices: 'arrival notices',
    shippingInstructions: 'SI records',
    dgShipments: 'DG declarations',
    truckingTrips: 'trucking trips',
    branchOffices: 'branch offices',
    documents: 'vault documents',
    waTemplates: 'message templates',
    cargoManifests: 'cargo manifest overrides',
    managedContainers: 'container records',
    chargeMaster: 'charge master entries',
    consolidationBoxes: 'LCL boxes',
    agentTransactions: 'agent transactions',
    egmFilings: 'EGM filings',
    srrs: 'shipment release requests',
    carrierRates: 'carrier rates',
    oldQuotes: 'saved quotes',
    quoteLaneTemplates: 'quote lane templates',
    exchangeRates: 'exchange rates',
    repositioningMoves: 'repositioning moves',
    openingBalances: 'opening balances',
    vendorBills: 'vendor bills',
    chaJobs: 'CHA jobs',
    approvalRequests: 'approval requests',
    sailings: 'sailings',
    communications: 'messages',
    customPorts: 'ports',
    customRoles: 'roles',
    ddTariffs: 'D&D tariffs',
    containerControlInvoices: 'container invoices',
    aiReads: 'document reads',
    customerRates: 'customer rates',
    tariffRates: 'tariff rows',
  };
  const names = keys.map(k => labels[k] || k).join(', ');
  return `Save stopped: it would remove all ${names}. Please refresh.`;
}

/** A readable name for a record in a message ("Invoice MT/24-25/0003", "Party ACME"). */
export function recordLabel(key: string, rec: any): string {
  const r = rec || {};
  const ref = r.invoiceNumber || r.hblNumber || r.mblNumber || r.jobNumber || r.shipmentNumber || r.quoteNumber || r.doNumber
    || r.vgmNumber || r.siNumber || r.billNo || r.billNumber || r.invoiceNo || r.name || r.partyName || r.containerNumber || r.vesselName || r.title || r.fileName || r.id || '';
  const what: Record<string, string> = {
    shipments: 'Job', invoices: 'Invoice', hbls: 'HBL', mbls: 'MBL', parties: 'Party', vendorBills: 'Vendor bill',
    salesQuotations: 'Quote', deliveryOrders: 'DO', vgmDeclarations: 'VGM', sailings: 'Sailing', documents: 'Document',
    managedContainers: 'Container', shippingInstructions: 'SI', openingBalances: 'Opening balance',
    firmProfile: 'Company profile', numberingConfig: 'Document numbering', waRules: 'Message rules', customerPartyLinks: 'Customer logins',
  };
  return `${what[key] || key.replace(/([A-Z])/g, ' $1').toLowerCase()} ${ref}`.trim();
}

/** Fix 14 S4: "invoices:inv-1a2b" means nothing to a person: "Invoice MT/26-27/0012" does. For the re-check messages. */
export function describeRecordKeys(keys: string[], payload: Record<string, any> | null | undefined, max = 5): string {
  const all = [...new Set(keys.map(k => {
    const at = k.indexOf(':');
    if (at < 0) return recordLabel(k.split('.')[0]!, null);
    const key = k.slice(0, at); const id = k.slice(at + 1);
    return recordLabel(key, (Array.isArray(payload?.[key]) ? payload![key] : []).find((r: any) => recordId(r) === id) || { id });
  }))];
  return all.length > max ? `${all.slice(0, max).join(', ')} and ${all.length - max} more` : all.join(', ');
}

/**
 * Pick only the saved collections from app state. `auditLogs` (or anything else) is never included. Fix 11 B5: the
 * soft-deleted records (kept outside the on-screen lists) are added back to their lists, so deletes are saved too.
 */
export function buildWorkspacePayload(state: Record<string, any>, tombstones?: Tombstones | null): WorkspacePayload {
  const out: Record<string, any> = {};
  for (const key of WORKSPACE_COLLECTION_KEYS) {
    if (state[key] !== undefined) out[key] = state[key];
    const dead = tombstones?.[key];
    if (Array.isArray(dead) && dead.length > 0) {
      const cur: any[] = Array.isArray(out[key]) ? out[key] : [];
      const ids = new Set(cur.map(r => recordId(r)).filter(Boolean));
      const extra = dead.filter(r => { const id = recordId(r); return id && !ids.has(id); });
      if (extra.length) out[key] = [...cur, ...extra];
    }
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
    try { json = JSON.stringify(payload[key]) ?? ''; } catch { json = `unserializable:${Date.now()}`; }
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
   * Round 11c fix 2 (Part 1.3): the last payload (whole snapshot, not just the fingerprint) this browser has in hand as
   * "known good". Used by the dropped-list guard. Also the number of items the person deleted one by one in this session,
   * per collection.
   */
  lastKnownPayload: Record<string, any> | null = null;
  intentionalDeletes: Partial<Record<string, number>> = {};
  /** The next save may wipe lists on purpose (e.g. "Wipe Sample Demo Data"). The flag is cleared after one save. */
  allowNextDrop = false;

  noteDeletes(key: string, count = 1): void {
    this.intentionalDeletes[key] = (this.intentionalDeletes[key] || 0) + count;
  }

  /**
   * The latest copy was loaded (or the company has none yet). From now on, only what a person does AFTER this moment can
   * be saved, so the activity flag starts again from false. `sig` = fingerprint of the state after the copy was applied;
   * when it is not known yet (React has not rendered it) call adopt() once the state is rendered.
   */
  markLoaded(version: string | null, sig?: Record<string, string>, payload?: Record<string, any>): void {
    this.loaded = true;
    this.version = version;
    this.userActive = false;
    this.baseline = sig ?? null;
    this.pendingAdopt = !sig;
    if (payload) this.lastKnownPayload = payload;
    this.intentionalDeletes = {};
    this.allowNextDrop = false;
  }

  /**
   * Fix 11 B4: the latest server copy was loaded AND this browser's own changes were laid on top of it. The server
   * copy is the starting point (so the merged result counts as a change), the person is still active, and the caller
   * saves at once — otherwise re-added records would stay in this browser only.
   */
  markMerged(version: string | null, serverSig: Record<string, string>, serverPayload?: Record<string, any>): void {
    this.loaded = true;
    this.version = version;
    this.userActive = true;
    this.baseline = serverSig;
    this.pendingAdopt = false;
    if (serverPayload) this.lastKnownPayload = serverPayload;
    this.intentionalDeletes = {};
    this.allowNextDrop = false;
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

  markSaved(version: string, sig: Record<string, string>, payload?: Record<string, any>): void {
    this.version = version;
    this.baseline = sig;
    if (payload) this.lastKnownPayload = payload;
    this.intentionalDeletes = {};
    this.allowNextDrop = false;
  }

  /** Fix 11 B4: true right after markLoaded() until the state on screen is taken as the starting point. */
  get needsAdopt(): boolean {
    return this.pendingAdopt || !this.baseline;
  }

  /** Fix 9 (A7): which collections differ from the copy loaded / last saved (empty before the first look). */
  changedSince(sig: Record<string, string>): string[] {
    return changedCollections(this.baseline, sig);
  }

  get baseVersion(): string | null {
    return this.version;
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Version check (same rule as the SQL in 20261217000001_round11c_data_safety.sql)
// ─────────────────────────────────────────────────────────────────────────────────────────────────

export type CheckedSaveResult =
  | { ok: true; version: string }
  | { ok: false; reason: 'stale' | 'error'; message?: string; code?: string };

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
  // Fix 11 R6: never Math.random; without crypto the time + counter part keeps the id unique in this browser
  if (!rand) rand = 'nc';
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

/**
 * Fix 16 (found in passing): rows of this company that were queued WHILE a send was running (they were not in its
 * batch). The sender goes round once more for them, so two actions in a row both reach the audit table at once
 * (before, the second waited for the next action or the next sign-in). Rows that failed were in the batch, so a failing
 * row never makes the sender loop.
 */
export function auditRowsQueuedDuring(queue: AuditEventRow[], batch: AuditEventRow[], tenantId: string): AuditEventRow[] {
  const sent = new Set(batch.map(r => r.event_id));
  return queue.filter(r => r.tenant_id === tenantId && !sent.has(r.event_id));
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
