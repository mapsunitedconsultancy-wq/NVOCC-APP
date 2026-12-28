/**
 * Fix 14 S9 / X3: THE one place that turns a database problem into a sentence a person can act on.
 *
 * Before fix 14 several calls swallowed their error (`catch {}`, `if (error) return null`), so a screen could show an
 * empty list, or stale history, or a quietly downgraded role, with nothing to tell anybody that the database had
 * refused. Every such call now comes back with a `DbProblem` and the screen says what happened and what to do.
 *
 * There is one copy of this rule. src/services/rateRowsService.ts had its own `plain()`; it now calls `plainDbError`.
 */

/** What went wrong, in the words the person needs. */
export interface DbProblem {
  /** One sentence, plain English, ready to put on screen. */
  message: string;
  /** What kind of problem it is, so the screen can decide whether to offer Retry. */
  kind: 'offline' | 'network' | 'permission' | 'not-set-up' | 'refused';
  /** True when trying again may work (network / server busy). */
  retryable: boolean;
  /** The server's own code, kept for the PR and the audit note. Never shown on its own. */
  code: string;
}

/**
 * Fix 14 S4: a message from the server is only shown to a person when it was WRITTEN for a person.
 *
 * The database raises plain sentences on purpose ("Your company is set by the company Super Admin.", the invoice-number
 * rule, the container check-digit rule) and those must reach the screen word for word, because they say what to
 * correct. Everything else Postgres says is written for a programmer ('new row violates row-level security policy for
 * table "x"', 'value too long for type character varying(10)', 'invalid input syntax for type uuid') and must never be
 * put in front of staff (rules X3 and X9). The test is for the markers only a database message carries.
 */
const DATABASE_JARGON = /\bviolates\b|constraint "|column "|relation "|table "|type "|syntax for type|sqlstate|pg_[a-z_]+|::|\bnull value\b|\bduplicate key\b|character varying|entity too large|\brow-level security\b|PGRST\d|\b\d{5}\b/i;
export function isMessageWrittenForPeople(message: string | null | undefined): boolean {
  const m = String(message || '').trim();
  if (!m || m.length < 8 || m.length > 300) return false;
  if (DATABASE_JARGON.test(m)) return false;
  return /[a-z]/.test(m) && /[.!]$/.test(m);
}

const codeOf = (err: any): string => String(err?.code ?? '').trim();
const textOf = (err: any): string => {
  if (err == null) return '';
  const m = (err as any).message;
  if (typeof m === 'string') return m.trim();
  if (typeof err === 'string') return err.trim();
  // An object with no message of its own says nothing useful; "[object Object]" must never reach a person.
  return '';
};

/** The table or function has not been created yet (the fix 13 / fix 14 SQL has not been run). */
function isNotSetUp(code: string, msg: string): boolean {
  return code === '42P01' || code === 'PGRST205' || code === 'PGRST202' || code === '42883'
    || /does not exist|schema cache|could not find the (table|function)/i.test(msg);
}

/** Row-level security or a missing grant refused the call. */
function isPermission(code: string, msg: string): boolean {
  return code === '42501' || code === 'PGRST301' || /row-level security|permission denied|not authorized|jwt|401|403/i.test(msg);
}

/** The browser could not reach the server. */
function isNetwork(code: string, msg: string): boolean {
  return /failed to fetch|network|timeout|timed out|load failed|offline|econn|socket|502|503|504/i.test(msg)
    || code === '' && msg === '';
}

/**
 * Turns any Supabase / fetch error into a `DbProblem`.
 * `what` names the thing in the person's words ("the change history", "the staff list", "your firm details"), so the
 * sentence reads naturally: "Couldn't load the change history. Check your internet and press Retry."
 */
export function plainDbError(err: any, what: string, action: 'load' | 'save' = 'load'): DbProblem {
  const code = codeOf(err);
  const msg = textOf(err);
  const verb = action === 'save' ? 'save' : 'load';

  if (typeof navigator !== 'undefined' && navigator && navigator.onLine === false) {
    return {
      message: `You're offline, so ${what} couldn't be ${action === 'save' ? 'saved' : 'loaded'}. It will be ${action === 'save' ? 'saved' : 'loaded'} when you're back online.`,
      kind: 'offline',
      retryable: true,
      code,
    };
  }
  if (isNotSetUp(code, msg)) {
    return {
      message: `${capitalise(what)} is not set up on the server yet. Your database update has to be run once.`,
      kind: 'not-set-up',
      retryable: false,
      code,
    };
  }
  if (isPermission(code, msg)) {
    return {
      message: `Your login may not ${verb} ${what}. Sign out and in again, or ask your Super Admin.`,
      kind: 'permission',
      retryable: false,
      code,
    };
  }
  if (isNetwork(code, msg)) {
    return {
      message: `Couldn't ${verb} ${what}. Check your internet and press Retry.`,
      kind: 'network',
      retryable: true,
      code,
    };
  }
  // The server refused the data itself. A sentence the database raised FOR a person (a number rule, a check-digit
  // rule) says what to correct, so it is shown word for word; anything written for a programmer is replaced.
  const own = tidy(msg);
  const readable = isMessageWrittenForPeople(msg) ? own : '';
  return {
    message: readable
      ? `${capitalise(what)} couldn't be ${action === 'save' ? 'saved' : 'loaded'}: ${readable}.`
      : `${capitalise(what)} couldn't be ${action === 'save' ? 'saved' : 'loaded'}: the server refused it. Nothing was lost — your work is still on screen.`,
    kind: 'refused',
    retryable: false,
    code,
  };
}

function capitalise(s: string): string {
  const t = String(s || '').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

/** The server's message, without the prefixes and full stops that read badly inside a sentence. */
function tidy(msg: string): string {
  return String(msg || '')
    .replace(/^error:\s*/i, '')
    .replace(/\s+/g, ' ')
    .replace(/\.$/, '')
    .trim()
    .slice(0, 200);
}

/** A result that either carries data or says, in plain English, why it does not. */
export type DbResult<T> = { ok: true; data: T } | { ok: false; problem: DbProblem };

export const dbOk = <T>(data: T): DbResult<T> => ({ ok: true, data });
export const dbFail = <T>(err: any, what: string, action: 'load' | 'save' = 'load'): DbResult<T> =>
  ({ ok: false, problem: plainDbError(err, what, action) });
