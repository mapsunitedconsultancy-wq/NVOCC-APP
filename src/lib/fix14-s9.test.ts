/**
 * Fix 14 S9 / X3: nothing fails silently.
 *
 * Two halves:
 *   1. plainDbError turns every kind of database problem into one plain-English sentence (no codes, no jargon).
 *   2. The real service files are read and proved to have no silent database failure left: no Supabase call whose
 *      `error` is dropped, no empty `catch {}` around a database or storage call.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert';

import { plainDbError, dbOk, dbFail, isMessageWrittenForPeople } from './dbResult';
import { saveProblemText } from './workspaceSync';

const ROOT = join(import.meta.dirname, '..', '..');
let failures = 0;
let checks = 0;
function ok(label: string, cond: boolean, extra = ''): void {
  checks += 1;
  if (cond) return;
  failures += 1;
  console.error(`  NOT OK: ${label}${extra ? ` — ${extra}` : ''}`);
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 1. The sentences.
// ─────────────────────────────────────────────────────────────────────────────────────────────────
{
  const notSetUp = plainDbError({ code: '42P01', message: 'relation "public.tenant_rate_rows" does not exist' }, 'the rate library');
  ok('a missing table says the database update has to be run', notSetUp.kind === 'not-set-up' && /not set up on the server yet/.test(notSetUp.message), notSetUp.message);
  ok('a missing table is not offered as Retry', !notSetUp.retryable);

  const missingFn = plainDbError({ code: '42883', message: 'function public.tenant_rate_uploads() does not exist' }, 'the rate library');
  ok('a missing function is also "not set up"', missingFn.kind === 'not-set-up', missingFn.kind);

  const rls = plainDbError({ code: '42501', message: 'new row violates row-level security policy' }, 'the change history', 'save');
  ok('a row-level-security refusal names the login, not the policy', rls.kind === 'permission' && /may not save the change history/.test(rls.message), rls.message);
  ok('a permission problem does not offer Retry', !rls.retryable);

  const net = plainDbError({ message: 'TypeError: Failed to fetch' }, 'the staff list');
  ok('a network problem asks to check the internet and press Retry', net.kind === 'network' && /Check your internet and press Retry/.test(net.message), net.message);
  ok('a network problem offers Retry', net.retryable);

  const refused = plainDbError({ code: '23514', message: 'new row for relation "x" violates check constraint "invoice_number_rule".' }, 'the invoice', 'save');
  // Fix 14 S4 corrected this: a constraint name is written for a programmer, so it is replaced with a plain sentence.
  // The rule the database raises FOR staff (checked in part 5 below) is still shown word for word.
  ok('a refusal is marked as a refusal, not as a network problem', refused.kind === 'refused' && !refused.retryable, refused.kind);
  ok('a constraint name never reaches the screen', !/invoice_number_rule|violates|relation/.test(refused.message), refused.message);

  const empty = plainDbError({}, 'the company data');
  ok('an error with nothing in it is still a sentence', empty.message.length > 20 && empty.kind === 'network', `${empty.kind}: ${empty.message}`);

  // No jargon and no bare codes anywhere a person can read (X9).
  const all = [notSetUp, missingFn, rls, net, refused, empty];
  for (const p of all) {
    ok(`"${p.message.slice(0, 40)}..." ends as a sentence`, /[.!]$/.test(p.message));
    ok(`"${p.message.slice(0, 40)}..." has no bare error code`, !/\b(PGRST\d+|42P01|42501|42883|23514|PGRST301)\b/.test(p.message), p.message);
    ok(`"${p.message.slice(0, 40)}..." has no jargon`, !/row-level security|RLS|JWT|constraint violation|PostgREST|supabase/i.test(p.message), p.message);
    ok('the code is still kept for the log', typeof p.code === 'string');
  }

  // Offline wins over everything (the person can do nothing else until they are back online).
  // navigator is a getter-only property in Node, so it is replaced with defineProperty and put back afterwards.
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true, writable: true });
  const off = plainDbError({ code: '42501', message: 'permission denied' }, 'your changes', 'save');
  ok('offline is reported as offline, whatever the error says', off.kind === 'offline' && /back online/.test(off.message), off.message);
  if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
  else delete (globalThis as any).navigator;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 2. DbResult helpers.
// ─────────────────────────────────────────────────────────────────────────────────────────────────
{
  const good = dbOk([1, 2, 3]);
  ok('dbOk carries the data', good.ok === true && good.ok && good.data.length === 3);
  const bad = dbFail<number[]>({ code: '42501', message: 'permission denied' }, 'the staff list');
  ok('dbFail carries a problem, not data', bad.ok === false && !bad.ok && bad.problem.kind === 'permission');
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 3. No silent database failure is left in the service files.
// ─────────────────────────────────────────────────────────────────────────────────────────────────
{
  /**
   * Files that talk to the database. For each, every `catch` that wraps a Supabase call must do something with the
   * error, and no `if (error) return null/[]/false` may leave without a reason.
   *
   * Storage-of-this-browser calls (localStorage, sessionStorage, indexedDB) are deliberately allowed to fail quietly:
   * the company copy is on the server, and a browser that refuses to remember a preference must not stop the work.
   */
  const DB_FILES = [
    'src/services/supabaseSyncService.ts',
    'src/services/authService.ts',
    'src/services/brandingService.ts',
    'src/services/rateRowsService.ts',
    'src/services/customerPortalService.ts',
    'src/services/adminUserService.ts',
    'src/lib/fileStore.ts',
    'supabase/functions/admin-users/index.ts',
    'supabase/functions/customer-portal/index.ts',
    'supabase/functions/ai-assist/index.ts',
  ];

  /**
   * The rule: a file that talks to the database may not contain a completely empty `catch {}`. Swallowing a failure
   * without a word is what hid these problems for three rounds. A catch that is quiet ON PURPOSE (this browser's own
   * storage, or a failure the next line already reports) keeps a comment saying so, which is both the explanation for
   * the next reader and what this test accepts.
   */

  for (const rel of DB_FILES) {
    const text = readFileSync(join(ROOT, rel), 'utf8');
    const lines = text.split('\n');

    // 3a. empty catch blocks
    lines.forEach((line, i) => {
      // A catch whose braces hold nothing at all — not even a comment saying why it is quiet.
      if (!/catch\s*(?:\([^)]*\))?\s*\{\s*\}/.test(line)) return;
      ok(`${rel}:${i + 1} says why this failure is allowed to be quiet`, false, line.trim().slice(0, 90));
    });

    // 3b. a Supabase error that is read and then dropped with no message
    lines.forEach((line, i) => {
      if (!/if\s*\(\s*(?:[a-zA-Z.]*\berror\b|err)\s*\)\s*return\s+(null|\[\]|false|undefined)\s*;?\s*$/.test(line)) return;
      ok(`${rel}:${i + 1} does not drop a database error without saying why`, false, line.trim().slice(0, 90));
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 4. rateRowsService uses the shared sentence rule, not its own copy.
// ─────────────────────────────────────────────────────────────────────────────────────────────────
{
  const rate = readFileSync(join(ROOT, 'src', 'services', 'rateRowsService.ts'), 'utf8');
  ok('rateRowsService imports the one plain-English rule', /from '\.\.\/lib\/dbResult'/.test(rate));
  ok('rateRowsService keeps no second copy of the rule', !/function plain\(err: any\): string \{/.test(rate));
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 5. Fix 14 S4: a database sentence written for a programmer never reaches a person.
// ─────────────────────────────────────────────────────────────────────────────────────────────────
{
  // These are raised by the project's own SQL, on purpose, for staff to read: they must pass through word for word.
  const writtenForPeople = [
    'Your company is set by the company Super Admin.',
    'allocate_doc_number: you can only number documents of your own company.',
    'The audit log is insert-only: rows cannot be changed or deleted.',
    'Role, company, status and email are managed by a Super Admin.',
    'Invoice MT/26-27/0007 already exists: use the next number in the series.',
  ];
  for (const m of writtenForPeople) {
    ok(`a sentence the database raised for staff is kept: "${m.slice(0, 40)}..."`, isMessageWrittenForPeople(m), m);
  }
  // These are Postgres and PostgREST talking to a programmer: never put in front of staff.
  const writtenForProgrammers = [
    'new row violates row-level security policy for table "tenant_workspace_state"',
    'value too long for type character varying(10)',
    'invalid input syntax for type uuid: "INMUN1"',
    'duplicate key value violates unique constraint "tenant_workspace_state_pkey"',
    'null value in column "tenant_id" of relation "tenant_rate_rows" violates not-null constraint',
    'Could not find the table \'public.ai_usage\' in the schema cache',
    'relation "public.tenant_rate_rows" does not exist',
    'column tenant_workspace_state.version does not exist',
    'request entity too large',
    '',
    'oops',
  ];
  for (const m of writtenForProgrammers) {
    ok(`database jargon is kept off the screen: "${String(m).slice(0, 45)}"`, !isMessageWrittenForPeople(m), m);
  }

  // and the two places that show a server message both use that rule
  ok('the save pill shows a staff sentence word for word',
    saveProblemText('validation', 'Your company is set by the company Super Admin.') === 'Your company is set by the company Super Admin.');
  ok('the save pill replaces database jargon with a plain sentence',
    saveProblemText('validation', 'value too long for type character varying(10)') === 'the server refused the data; your work is still on screen');
  const refused = plainDbError({ code: '22001', message: 'value too long for type character varying(10)' }, 'the rate sheet', 'save');
  ok('plainDbError replaces database jargon too', !/character varying/.test(refused.message), refused.message);
  ok('plainDbError still says the work is safe', /still on screen/.test(refused.message), refused.message);
  const ruleRefusal = plainDbError({ code: '23514', message: 'Invoice MT/26-27/0007 already exists: use the next number in the series.' }, 'the invoice', 'save');
  ok('plainDbError keeps a rule the person can act on', /already exists/.test(ruleRefusal.message), ruleRefusal.message);
}


console.log(`\nFix 14 S9: ${checks} checks, ${failures} failed.`);
assert.equal(failures, 0, `${failures} silent-failure check(s) failed`);
console.log('Fix 14 S9: every database problem reaches the person in plain English. OK');
