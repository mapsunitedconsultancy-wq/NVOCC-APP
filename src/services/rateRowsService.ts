/**
 * Fix 13 E1: the one door to the lines' rates (table tenant_rate_rows). The database decides which company's rows a login
 * may touch (RLS); nothing is ever deleted, "undo" only marks rows. Without an online workspace (local development) the
 * rows live in memory until the page is closed, and the screen says so.
 */
import { supabase, isSupabaseConfigured } from './supabase';
import { expiringOf, rateFromDb, rateToDb, RATE_DB_COLUMNS, type ExpiringRates, type LaneQuery, type RateRow } from '../lib/rateDesk';
import { newRecordId } from '../lib/recordIds';
import { proveRowCount } from './writeProof';
import { plainDbError } from '../lib/dbResult';
import { getSystemDateISO } from '../utils/systemClock';

export interface RateUpload { uploadId: string; carrierName: string; sourceFile: string; count: number; validFrom: string; validTo: string; createdAt: string }
export type RateResult<T> = { ok: true; data: T } | { ok: false; error: string };

export const isRateLibraryOnline = (): boolean => Boolean(isSupabaseConfigured && supabase);
export const RATE_BATCH = 500;
const memory: RateRow[] = [];

/**
 * Fix 14 S9: one copy of the plain-English rule, shared with every other service (src/lib/dbResult.ts). This used to be
 * a second copy here, which could drift from the rest of the app.
 */
const plain = (err: any, action: 'load' | 'save' = 'load'): string => plainDbError(err, 'the rate library', action).message;
async function run<T>(work: () => PromiseLike<{ data: any; error: any }>, map: (d: any) => T, action: 'load' | 'save' = 'load'): Promise<RateResult<T>> {
  try { const { data, error } = await work(); return error ? { ok: false, error: plain(error, action) } : { ok: true, data: map(data) }; }
  catch (e) { return { ok: false, error: plain(e, action) }; }
}

/** Rates of one lane that end in the last 6 months or later: today's rates and the small history come from one call. */
export async function searchRates(q: LaneQuery): Promise<RateResult<RateRow[]>> {
  const d = new Date(`${q.onDate}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 6); const since = d.toISOString().slice(0, 10);
  if (!isRateLibraryOnline()) return { ok: true, data: memory.filter(r => r.polCode === q.polCode && r.podCode === q.podCode && r.equipment === q.equipment && r.validTo >= since) };
  return run(() => supabase!.from('tenant_rate_rows').select(RATE_DB_COLUMNS.join(',')).is('deleted_at', null).eq('pol_code', q.polCode).eq('pod_code', q.podCode).eq('equipment', q.equipment).gte('valid_to', since)
    .order('created_at', { ascending: false }).limit(1000), d2 => (d2 || []).map(rateFromDb));
}

export async function listUploads(): Promise<RateResult<RateUpload[]>> {
  if (!isRateLibraryOnline()) {
    const by = new Map<string, RateUpload>();
    for (const r of memory) {
      const u = by.get(r.uploadId!) || { uploadId: r.uploadId!, carrierName: r.carrierName, sourceFile: r.sourceFile || '', count: 0, validFrom: r.validFrom, validTo: r.validTo, createdAt: r.createdAt! };
      u.count++; if (r.validFrom < u.validFrom) u.validFrom = r.validFrom; if (r.validTo > u.validTo) u.validTo = r.validTo; by.set(r.uploadId!, u);
    }
    return { ok: true, data: [...by.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
  }
  return run(() => supabase!.rpc('tenant_rate_uploads'), d => (d || []).map((x: any) => ({ uploadId: x.upload_id, carrierName: x.carrier_name, sourceFile: x.source_file || '', count: Number(x.row_count), validFrom: x.valid_from, validTo: x.valid_to, createdAt: x.created_at })));
}

/** Adds one sheet in batches of 500 under one upload id. A failed batch marks the earlier ones undone, so half a sheet never stays. */
export async function insertUpload(rows: RateRow[], meta: { tenantKey: string; onProgress?: (done: number, total: number) => void }): Promise<RateResult<{ uploadId: string; count: number }>> {
  if (!rows.length) return { ok: false, error: 'There is no valid rate to add.' };
  const uploadId = newRecordId();
  if (!isRateLibraryOnline()) {
    const createdAt = new Date().toISOString();
    memory.push(...rows.map(r => ({ ...r, id: newRecordId(), uploadId, createdAt })));
    return { ok: true, data: { uploadId, count: rows.length } };
  }
  for (let i = 0; i < rows.length; i += RATE_BATCH) {
    // Fix 14 S5: the insert reads the rows back by id, so a row-level rule that silently dropped some is caught and
    // the person is told how many of their rates really saved.
    const batch = rows.slice(i, i + RATE_BATCH).map(r => rateToDb(r, meta.tenantKey, uploadId));
    const res = await run(
      () => supabase!.from('tenant_rate_rows').insert(batch).select('id'),
      (data: any) => (Array.isArray(data) ? data.length : 0),
      'save',
    );
    if (!res.ok) { if (i > 0) await softDeleteUpload(uploadId); return res; }
    const short = proveRowCount(batch.length, res.data, 'Rates');
    if (short) { await softDeleteUpload(uploadId); return { ok: false, error: short.message }; }
    meta.onProgress?.(Math.min(rows.length, i + RATE_BATCH), rows.length);
  }
  return { ok: true, data: { uploadId, count: rows.length } };
}

/** "Undo this upload": marks the rows, never deletes them. */
export async function softDeleteUpload(uploadId: string): Promise<RateResult<number>> {
  if (!isRateLibraryOnline()) { let n = 0; for (let i = memory.length - 1; i >= 0; i--) if (memory[i].uploadId === uploadId) { memory.splice(i, 1); n++; } return { ok: true, data: n }; }
  try {
    const { error, count } = await supabase!.from('tenant_rate_rows').update({ deleted_at: new Date().toISOString() }, { count: 'exact' }).eq('upload_id', uploadId).is('deleted_at', null);
    return error ? { ok: false, error: plain(error, 'save') } : { ok: true, data: count || 0 };
  } catch (e) { return { ok: false, error: plain(e, 'save') }; }
}

/** Rates ending in the next `days` days, per line (a lane the same line already renewed is left out). */
export async function expiringRates(days: number): Promise<RateResult<ExpiringRates[]>> {
  const today = getSystemDateISO();
  if (!isRateLibraryOnline()) return { ok: true, data: expiringOf(memory, today, days) };
  return run(() => supabase!.rpc('tenant_rates_expiring', { p_days: days }), d => (d || []).map((x: any) => ({ carrierName: x.carrier_name, count: Number(x.row_count), firstValidTo: x.first_valid_to })));
}
