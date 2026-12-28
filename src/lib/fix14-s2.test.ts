/**
 * Fix 14 S2: the front end and the back end name the SAME columns.
 *
 * This test does not trust anybody's reading of the code. It opens the real source files, finds every Supabase call
 * (`.from('table')`, `.select(...)`, `.insert({...})`, `.update({...})`, `.upsert({...})`, `.eq('col', ...)`,
 * `.rpc('fn', {...})`, `.storage.from('bucket')`) and checks each one against src/lib/dbContract.ts.
 *
 * It fails when the code:
 *   - reads or writes a table that is not in the contract (so nobody adds a table without saying so);
 *   - names a column the contract does not have (a typo, or a column the database really lacks);
 *   - calls an RPC that is not in the contract, or with an argument name the function does not declare;
 *   - uses a storage bucket that is not in the contract;
 *   - touches one of the tables that always read empty (row-level security on, no policy).
 *
 * The matching SQL test (supabase/tests/fix14_s2_contract_test.sql, generated from the same contract) proves the
 * DATABASE really has every column listed. Together they close the loop.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert';

import { DB_TABLES, DB_RPCS, DB_BUCKETS, DB_TABLES_NOT_USED, familyOf, objectsAvailable } from './dbContract';

const ROOT = join(import.meta.dirname, '..', '..');
const TYPE_FAMILY_NAMES = new Set(['text', 'uuid', 'int', 'numeric', 'bool', 'json', 'timestamp', 'date']);

let failures = 0;
let checks = 0;
function ok(label: string, cond: boolean, extra = ''): void {
  checks += 1;
  if (cond) return;
  failures += 1;
  console.error(`  NOT OK: ${label}${extra ? ` — ${extra}` : ''}`);
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Collect the source files that may talk to the database.
// ─────────────────────────────────────────────────────────────────────────────────────────────────
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === 'node_modules' || name === 'dist') continue;
      walk(p, out);
    } else if (/\.(ts|tsx|js)$/.test(name) && !/\.test\.ts$/.test(name)) {
      out.push(p);
    }
  }
  return out;
}

const files = [...walk(join(ROOT, 'src')), ...walk(join(ROOT, 'supabase', 'functions'))];
ok('source files were found', files.length > 50, `${files.length} files`);

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 1. Every table named in a `.from('x')` call is in the contract (and is not one of the empty-reading tables).
// ─────────────────────────────────────────────────────────────────────────────────────────────────
const TABLE_CALL = /(?<!storage)\.from\(\s*['"`]([a-z_][a-z0-9_]*)['"`]\s*\)/g;
const STORAGE_CALL = /storage\s*\.\s*from\(\s*['"`]([A-Za-z0-9._-]+)['"`]\s*\)/g;
// Matches both `client.rpc('fn', ...)` and a bare `rpc('fn', ...)` through an injected caller (usersRowRules).
const RPC_CALL = /\brpc\(\s*['"`]([a-z_][a-z0-9_]*)['"`]/g;

const tablesSeen = new Map<string, string[]>();
const bucketsSeen = new Map<string, string[]>();
const rpcsSeen = new Map<string, string[]>();

for (const file of files) {
  const text = readFileSync(file, 'utf8');
  const rel = file.slice(ROOT.length + 1);
  // `storage.from('bucket')` must not be counted as a table, so buckets are taken out of the text first.
  const withoutStorage = text.replace(/storage\s*\.\s*from\(\s*['"`][A-Za-z0-9._-]+['"`]\s*\)/g, 'storage.from(BUCKET)');
  for (const m of withoutStorage.matchAll(TABLE_CALL)) {
    if (!tablesSeen.has(m[1])) tablesSeen.set(m[1], []);
    tablesSeen.get(m[1])!.push(rel);
  }
  for (const m of text.matchAll(STORAGE_CALL)) {
    if (!bucketsSeen.has(m[1])) bucketsSeen.set(m[1], []);
    bucketsSeen.get(m[1])!.push(rel);
  }
  for (const m of text.matchAll(RPC_CALL)) {
    if (!rpcsSeen.has(m[1])) rpcsSeen.set(m[1], []);
    rpcsSeen.get(m[1])!.push(rel);
  }
}

console.log(`\nFix 14 S2 — database calls found in the code:`);
console.log(`  tables: ${[...tablesSeen.keys()].sort().join(', ')}`);
console.log(`  rpcs:   ${[...rpcsSeen.keys()].sort().join(', ') || '(none)'}`);
console.log(`  buckets:${[...bucketsSeen.keys()].sort().join(', ') || '(none)'}\n`);

const notUsed = new Set(DB_TABLES_NOT_USED);
for (const [table, where] of tablesSeen) {
  ok(`table "${table}" is in the contract`, Object.prototype.hasOwnProperty.call(DB_TABLES, table), `used in ${where.join(', ')}`);
  ok(`table "${table}" is not one that always reads empty`, !notUsed.has(table), `used in ${where.join(', ')}`);
}
for (const [bucket, where] of bucketsSeen) {
  ok(`bucket "${bucket}" is in the contract`, Object.prototype.hasOwnProperty.call(DB_BUCKETS, bucket), `used in ${where.join(', ')}`);
}
for (const [rpc, where] of rpcsSeen) {
  ok(`rpc "${rpc}" is in the contract`, Object.prototype.hasOwnProperty.call(DB_RPCS, rpc), `used in ${where.join(', ')}`);
}

// Nothing in the contract should be dead weight: every contract table is really used somewhere.
for (const table of Object.keys(DB_TABLES)) {
  ok(`contract table "${table}" is really used by the code`, tablesSeen.has(table));
}
for (const rpc of Object.keys(DB_RPCS)) {
  // ai_usage_this_month is called by the SQL/Settings screen through the generated types, not through .rpc() in src.
  if (rpc === 'ai_usage_this_month') continue;
  ok(`contract rpc "${rpc}" is really used by the code`, rpcsSeen.has(rpc));
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 2. Every column named in a select / filter / write is in the contract for that table.
//    The scan walks each file once, remembering which table the latest `.from(...)` named, which is how these
//    Supabase chains are always written in this repo (one chain per statement).
// ─────────────────────────────────────────────────────────────────────────────────────────────────

/** Column names inside a `.select('a, b, c')` string, ignoring PostgREST extras (aliases, json paths, counts). */
function columnsInSelect(arg: string): string[] {
  const out: string[] = [];
  for (const raw of arg.split(',')) {
    let piece = raw.trim();
    if (!piece || piece === '*') continue;
    // `alias:payload->aiSettings` -> the real column is `payload`
    const colon = piece.indexOf(':');
    if (colon > 0) piece = piece.slice(colon + 1).trim();
    // `payload->aiSettings` / `payload->>x` -> `payload`
    piece = piece.split('->')[0].trim();
    // embedded resources like `parties(name)` are not used in this repo; guard anyway
    piece = piece.replace(/\(.*$/, '').trim();
    if (/^[a-z_][a-z0-9_]*$/.test(piece)) out.push(piece);
  }
  return out;
}

/** Top-level keys of an object literal written inline, e.g. `{ tenant_id: x, payload: clean }`. */
function keysInObjectLiteral(src: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let i = 0;
  let expectKey = true;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '{' || ch === '[' || ch === '(') { depth += 1; i += 1; if (depth === 1) expectKey = true; continue; }
    if (ch === '}' || ch === ']' || ch === ')') { depth -= 1; i += 1; if (depth <= 0) break; continue; }
    if (depth === 1) {
      if (ch === ',') { expectKey = true; i += 1; continue; }
      if (expectKey) {
        const m = /^\s*(?:\/\/[^\n]*\n\s*)*([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(src.slice(i));
        if (m) { out.push(m[1]); i += m[0].length; expectKey = false; continue; }
        const spread = /^\s*\.\.\./.exec(src.slice(i));
        if (spread) { i += spread[0].length; expectKey = false; continue; }
      }
    }
    i += 1;
  }
  return out;
}

/** Find the matching close bracket for the open bracket at `start`. */
function matchBracket(src: string, start: number): number {
  const open = src[start];
  const close = open === '{' ? '}' : open === '(' ? ')' : ']';
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === open) depth += 1;
    else if (src[i] === close) { depth -= 1; if (depth === 0) return i; }
  }
  return -1;
}

let columnChecks = 0;
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  const rel = file.slice(ROOT.length + 1);
  const withoutStorage = text.replace(/storage\s*\.\s*from\(\s*['"`][A-Za-z0-9._-]+['"`]\s*\)/g, 'storage.from(BUCKET)');

  // Each `.from('table')` starts a chain; the chain ends at the next `.from(` or at a blank line boundary.
  const starts: Array<{ table: string; at: number }> = [];
  for (const m of withoutStorage.matchAll(TABLE_CALL)) starts.push({ table: m[1], at: m.index! });
  for (let s = 0; s < starts.length; s++) {
    const { table, at } = starts[s];
    const end = s + 1 < starts.length ? starts[s + 1].at : withoutStorage.length;
    const chain = withoutStorage.slice(at, end);
    const contract = DB_TABLES[table];
    if (!contract) continue; // already reported above

    const known = new Set(Object.keys(contract.columns));
    const report = (col: string, where: string) => {
      columnChecks += 1;
      ok(`${table}.${col} is in the contract`, known.has(col), `${where} in ${rel}`);
    };

    // .select('...')
    for (const m of chain.matchAll(/\.select\(\s*(['"`])([\s\S]*?)\1/g)) {
      for (const col of columnsInSelect(m[2])) report(col, '.select()');
    }
    // .select(COLUMNS.join(',')) — the constant is resolved below for the one place that uses it
    if (/\.select\(\s*RATE_DB_COLUMNS\.join/.test(chain)) {
      // RATE_DB_COLUMNS is built from rateDesk COLS; checked by fix14-s2 "rate columns" block further down.
    }
    // .eq('col', ...) / .neq / .gte / .lte / .gt / .lt / .is / .ilike / .like / .in / .order('col')
    for (const m of chain.matchAll(/\.(eq|neq|gte|lte|gt|lt|is|ilike|like|in|order)\(\s*(['"`])([a-z_][a-z0-9_]*)\2/g)) {
      report(m[3], `.${m[1]}()`);
    }
    // .insert({...}) / .update({...}) / .upsert({...})
    for (const m of chain.matchAll(/\.(insert|update|upsert)\(\s*\{/g)) {
      const brace = chain.indexOf('{', m.index! + m[0].length - 1);
      const close = matchBracket(chain, brace);
      if (close < 0) continue;
      for (const key of keysInObjectLiteral(chain.slice(brace, close + 1))) report(key, `.${m[1]}()`);
    }
  }
}
ok('columns were really checked', columnChecks > 40, `${columnChecks} column uses checked`);

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 3. The Rate desk's column list (built in code from a mapping table) matches the contract.
// ─────────────────────────────────────────────────────────────────────────────────────────────────
{
  const rateDesk = readFileSync(join(ROOT, 'src', 'lib', 'rateDesk.ts'), 'utf8');
  const colsBlock = /const COLS:[\s\S]*?\n\];/.exec(rateDesk);
  ok('rateDesk COLS mapping was found', Boolean(colsBlock));
  const dbNames = [...(colsBlock?.[0] || '').matchAll(/\[\s*'[A-Za-z0-9_]+'\s*,\s*'([a-z_][a-z0-9_]*)'\s*\]/g)].map(m => m[1]);
  ok('rateDesk maps a sensible number of columns', dbNames.length >= 15, `${dbNames.length}`);
  const rateCols = new Set(Object.keys(DB_TABLES.tenant_rate_rows.columns));
  for (const name of ['id', 'upload_id', 'created_at', ...dbNames]) {
    ok(`tenant_rate_rows.${name} is in the contract`, rateCols.has(name), 'from RATE_DB_COLUMNS');
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 4. The RPC argument names the code sends are the ones the contract declares.
// ─────────────────────────────────────────────────────────────────────────────────────────────────
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  const rel = file.slice(ROOT.length + 1);
  for (const m of text.matchAll(/\brpc\(\s*['"`]([a-z_][a-z0-9_]*)['"`]\s*,\s*\{/g)) {
    const fn = m[1];
    const contract = DB_RPCS[fn];
    if (!contract) continue;
    const brace = text.indexOf('{', m.index! + m[0].length - 1);
    const close = matchBracket(text, brace);
    if (close < 0) continue;
    const sent = keysInObjectLiteral(text.slice(brace, close + 1));
    const declared = new Set(contract.args.map(a => a[0]));
    for (const key of sent) {
      ok(`${fn}(${key}) is an argument the function declares`, declared.has(key), `in ${rel}`);
    }
  }
}
// The one RPC called through a helper that passes a typed object (callAllocateDocNumber) is covered by its own type.
{
  const svc = readFileSync(join(ROOT, 'src', 'services', 'supabaseSyncService.ts'), 'utf8');
  const sig = /callAllocateDocNumber\(args:\s*\{([^}]*)\}/.exec(svc);
  ok('callAllocateDocNumber argument type was found', Boolean(sig));
  const names = [...(sig?.[1] || '').matchAll(/([a-z_][a-z0-9_]*)\s*:/g)].map(m => m[1]);
  const declared = new Set(DB_RPCS.allocate_doc_number.args.map(a => a[0]));
  for (const n of names) ok(`allocate_doc_number(${n}) is declared`, declared.has(n));
  for (const [n] of DB_RPCS.allocate_doc_number.args) ok(`allocate_doc_number(${n}) is sent by the app`, names.includes(n));
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 5. The contract itself is sane.
// ─────────────────────────────────────────────────────────────────────────────────────────────────
for (const [table, c] of Object.entries(DB_TABLES)) {
  ok(`${table} lists at least one column`, Object.keys(c.columns).length > 0);
  ok(`${table} has a plain-English note`, c.note.length > 20);
  for (const [col, family] of Object.entries(c.columns)) {
    ok(`${table}.${col} has a known type family`, Boolean(TYPE_FAMILY_NAMES.has(family)), family);
  }
}
ok('familyOf maps the types the live database really uses', familyOf('timestamptz') === 'timestamp' && familyOf('jsonb') === 'json' && familyOf('int8') === 'int' && familyOf('varchar') === 'text' && familyOf('bpchar') === 'text');
ok('familyOf refuses an unknown type', familyOf('geometry') === null);

// Which objects exist at each stage (used by the PR to say what works before and after Utsav's run).
{
  const live = objectsAvailable('live');
  const after13 = objectsAvailable('fix13');
  ok('tenant_rate_rows waits for the fix 13 SQL', !live.tables.includes('tenant_rate_rows') && after13.tables.includes('tenant_rate_rows'));
  ok('ai_usage waits for the fix 13 SQL', !live.tables.includes('ai_usage') && after13.tables.includes('ai_usage'));
  ok('the snapshot table is live today', live.tables.includes('tenant_workspace_state'));
}


console.log(`\nFix 14 S2: ${checks} checks, ${failures} failed.`);
assert.equal(failures, 0, `${failures} contract check(s) failed`);
console.log('Fix 14 S2: the code names only columns, tables, RPCs and buckets the contract knows. OK');
