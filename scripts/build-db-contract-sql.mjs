#!/usr/bin/env node
/**
 * Fix 14 S2: writes supabase/tests/fix14_s2_contract_test.sql from src/lib/dbContract.ts.
 *
 * The contract is kept in ONE place (the TypeScript file the app itself uses). This script turns it into a SQL test so
 * the DATABASE is checked against exactly the same list. src/lib/fix14-s3.test.ts proves the generated file is current,
 * the same way src/lib/fix11-a.test.ts proves portalScope.bundle.js is.
 *
 *   node scripts/build-db-contract-sql.mjs          # write the file
 *   node scripts/build-db-contract-sql.mjs --check  # exit 1 if the file on disk is not what this would write
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'supabase', 'tests', 'fix14_s2_contract_test.sql');

/**
 * The contract file is plain data with no imports, so it is read with a tiny parser instead of a TypeScript build:
 * that keeps this script dependency-free and runnable in the SQL test harness.
 */
function loadContract() {
  const src = readFileSync(join(ROOT, 'src', 'lib', 'dbContract.ts'), 'utf8');

  const families = {};
  {
    const block = /export const TYPE_FAMILIES[\s\S]*?\n\};/.exec(src)[0];
    for (const m of block.matchAll(/^\s{2}([a-z]+):\s*\[([^\]]*)\]/gm)) {
      families[m[1]] = [...m[2].matchAll(/'([a-z0-9_]+)'/g)].map(x => x[1]);
    }
  }

  const tables = {};
  {
    const block = /export const DB_TABLES: Record<string, TableContract> = \{[\s\S]*?\n\};/.exec(src)[0];
    // one entry per `name: { since: 'x', note: '...', columns: { ... } }`
    for (const m of block.matchAll(/\n {2}([a-z_][a-z0-9_]*):\s*\{\n([\s\S]*?)\n {2}\},/g)) {
      const name = m[1];
      const body = m[2];
      const since = /since:\s*'([a-z0-9]+)'/.exec(body)[1];
      const colsBlock = /columns:\s*\{([\s\S]*?)\n {4}\}/.exec(body);
      const columns = {};
      if (colsBlock) {
        for (const c of colsBlock[1].matchAll(/([a-z_][a-z0-9_]*):\s*'([a-z]+)'/g)) columns[c[1]] = c[2];
      }
      tables[name] = { since, columns };
    }
  }

  const rpcs = {};
  {
    const block = /export const DB_RPCS: Record<string, RpcContract> = \{[\s\S]*?\n\};/.exec(src)[0];
    for (const m of block.matchAll(/\n {2}([a-z_][a-z0-9_]*):\s*\{\n([\s\S]*?)\n {2}\},/g)) {
      const name = m[1];
      const body = m[2];
      const since = /since:\s*'([a-z0-9]+)'/.exec(body)[1];
      const argsRaw = /args:\s*\[([\s\S]*?)\]/.exec(body);
      const args = argsRaw ? [...argsRaw[1].matchAll(/\[\s*'([a-z_][a-z0-9_]*)'\s*,\s*'([a-z]+)'\s*\]/g)].map(a => [a[1], a[2]]) : [];
      rpcs[name] = { since, args };
    }
  }

  const buckets = {};
  {
    const block = /export const DB_BUCKETS: Record<string, BucketContract> = \{[\s\S]*?\n\};/.exec(src)[0];
    for (const m of block.matchAll(/\n {2}'([A-Za-z0-9._-]+)':\s*\{\n([\s\S]*?)\n {2}\},/g)) {
      const body = m[2];
      buckets[m[1]] = {
        since: /since:\s*'([a-z0-9]+)'/.exec(body)[1],
        isPublic: /isPublic:\s*true/.test(body),
      };
    }
  }

  return { families, tables, rpcs, buckets };
}

const { families, tables, rpcs, buckets } = loadContract();

const lines = [];
const w = s => lines.push(s);

w('-- Fix 14 S2: the database really has every table, column, type, function and bucket the app uses.');
w('--');
w('-- GENERATED FILE — do not edit by hand.');
w('--   source: src/lib/dbContract.ts');
w('--   build:  node scripts/build-db-contract-sql.mjs');
w('-- src/lib/fix14-s3.test.ts fails if this file is not what the contract would produce, so the two cannot drift.');
w('--');
w('-- Test only. Never run on the real project. Run by supabase/tests/run_migrations_twice.sh (off | on | live).');
w('');
w('do $contract$');
w('declare');
w('  missing text[] := array[]::text[];');
w('  wrong   text[] := array[]::text[];');
w('  got     text;');
w('begin');
w('');

for (const [table, def] of Object.entries(tables)) {
  w(`  -- ${table} (${def.since})`);
  w(`  if to_regclass('public.${table}') is null then`);
  w(`    missing := missing || 'table ${table}'::text;`);
  w('  else');
  for (const [col, family] of Object.entries(def.columns)) {
    const accepted = families[family];
    if (!accepted) throw new Error(`unknown type family "${family}" for ${table}.${col}`);
    w(`    select udt_name into got from information_schema.columns`);
    w(`      where table_schema = 'public' and table_name = '${table}' and column_name = '${col}';`);
    w(`    if got is null then missing := missing || 'column ${table}.${col}'::text;`);
    w(`    elsif got not in (${accepted.map(a => `'${a}'`).join(', ')}) then`);
    w(`      wrong := wrong || ('${table}.${col} is ' || got || ', expected ${family} (${accepted.join('/')})')::text;`);
    w('    end if;');
  }
  w('  end if;');
  w('');
}

for (const [fn, def] of Object.entries(rpcs)) {
  const argTypes = def.args.map(([, f]) => families[f][0]);
  w(`  -- function ${fn}(${def.args.map(([n, f]) => `${n} ${f}`).join(', ') || 'no arguments'}) (${def.since})`);
  w('  if not exists (');
  w('    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace');
  w(`    where n.nspname = 'public' and p.proname = '${fn}'`);
  w('  ) then');
  w(`    missing := missing || 'function ${fn}'::text;`);
  if (def.args.length) {
    w('  else');
    w('    -- the argument NAMES must be the ones the app sends (a renamed argument breaks every call)');
    w('    if not exists (');
    w('      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace');
    w(`      where n.nspname = 'public' and p.proname = '${fn}'`);
    def.args.forEach(([name], i) => {
      w(`        and coalesce(p.proargnames[${i + 1}], '') = '${name}'`);
    });
    w('    ) then');
    w(`      wrong := wrong || 'function ${fn} does not declare the arguments ${def.args.map(a => a[0]).join(', ')}'::text;`);
    w('    end if;');
  }
  w('  end if;');
  w('');
}

w('  -- storage buckets');
w("  if to_regclass('storage.buckets') is not null then");
for (const [bucket, def] of Object.entries(buckets)) {
  w(`    if not exists (select 1 from storage.buckets where id = '${bucket}') then`);
  w(`      missing := missing || 'bucket ${bucket}'::text;`);
  w('    else');
  w(`      select (case when public then 'public' else 'private' end) into got from storage.buckets where id = '${bucket}';`);
  w(`      if got <> '${def.isPublic ? 'public' : 'private'}' then`);
  w(`        wrong := wrong || ('bucket ${bucket} is ' || got || ', expected ${def.isPublic ? 'public' : 'private'}')::text;`);
  w('      end if;');
  w('    end if;');
}
w('  end if;');
w('');
w('  if array_length(missing, 1) is not null then');
w(`    raise exception 'Fix 14 S2: the database is missing %', array_to_string(missing, '; ');`);
w('  end if;');
w('  if array_length(wrong, 1) is not null then');
w(`    raise exception 'Fix 14 S2: wrong types — %', array_to_string(wrong, '; ');`);
w('  end if;');
w('');
w(`  raise notice 'Fix 14 S2 OK: ${Object.keys(tables).length} tables, ${Object.values(tables).reduce((n, t) => n + Object.keys(t.columns).length, 0)} columns, ${Object.keys(rpcs).length} functions, ${Object.keys(buckets).length} buckets match the app contract.';`);
w('end $contract$;');
// psql meta-command, the same way every other test file in supabase/tests reports its result
w(`\\echo ok - Fix 14 S2 contract: ${Object.keys(tables).length} tables, ${Object.values(tables).reduce((n, t) => n + Object.keys(t.columns).length, 0)} columns, ${Object.keys(rpcs).length} functions, ${Object.keys(buckets).length} buckets match the app`);
w('');

const text = lines.join('\n');

if (process.argv.includes('--check')) {
  let onDisk = '';
  try { onDisk = readFileSync(OUT, 'utf8'); } catch { /* missing */ }
  if (onDisk !== text) {
    console.error('fix14_s2_contract_test.sql is out of date. Run: node scripts/build-db-contract-sql.mjs');
    process.exit(1);
  }
  console.log('fix14_s2_contract_test.sql is current.');
} else {
  writeFileSync(OUT, text);
  console.log(`Wrote ${OUT} (${text.split('\n').length} lines).`);
}
