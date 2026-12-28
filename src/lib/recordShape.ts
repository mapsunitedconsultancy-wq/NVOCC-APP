/**
 * Fix 14 S14: one patchy record must never take a page down. Records from a spreadsheet import, an older version of the
 * app or a customer's form can miss a text field or a list the screens expect ("Cannot read properties of undefined").
 * When the company's data is loaded every missing text becomes blank and every missing list becomes empty, once, in one
 * place. Nothing else is touched: a missing number, date value or tick stays missing (the screens show "—"), nothing is
 * guessed, and a complete record is returned as the very same object.
 */
import { RECORD_SHAPES } from './recordShape.generated';

export interface RecordShape { t?: string[]; l?: string[]; each?: Record<string, RecordShape>; obj?: Record<string, RecordShape> }

const isObject = (v: unknown): v is Record<string, any> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

export function fillRecord<T>(record: T, shape: RecordShape): T {
  if (!isObject(record)) return record;
  let out: Record<string, any> | null = null;
  const src = record as Record<string, any>;
  const put = (k: string, v: unknown) => { out ??= { ...src }; out[k] = v; };
  for (const k of shape.t || []) if (src[k] === undefined || src[k] === null) put(k, '');
  for (const k of shape.l || []) if (!Array.isArray(src[k])) put(k, []);
  for (const [k, sub] of Object.entries(shape.obj || {})) { const next = fillRecord(isObject(src[k]) ? src[k] : {}, sub); if (next !== src[k]) put(k, next); }
  for (const [k, sub] of Object.entries(shape.each || {})) {
    const list = src[k]; if (!Array.isArray(list)) continue;
    let changed = false; const next = list.map(x => { const y = fillRecord(x, sub); if (y !== x) changed = true; return y; });
    if (changed) put(k, next);
  }
  return (out ?? record) as T;
}

/** The whole company copy; the lists that need nothing keep their identity. */
export function fillMissingFields<T extends Record<string, any>>(snapshot: T): T {
  if (!isObject(snapshot)) return snapshot;
  let out: Record<string, any> | null = null;
  for (const [key, shape] of Object.entries(RECORD_SHAPES)) {
    const list = (snapshot as Record<string, any>)[key]; if (!Array.isArray(list)) continue;
    let changed = false; const next = list.map(r => { const y = fillRecord(r, shape); if (y !== r) changed = true; return y; });
    if (changed) { out ??= { ...snapshot }; out[key] = next; }
  }
  return (out ?? snapshot) as T;
}
