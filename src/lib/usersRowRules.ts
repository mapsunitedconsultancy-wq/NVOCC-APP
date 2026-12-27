/**
 * Fix 12: small, pure rules used by src/services/authService.ts around the company users table (public.users), kept
 * here so they can be tested with a fake Supabase client (src/lib/fix12.test.ts).
 */
import { isCustomRole, isValidRole } from './trustedIdentity';

type RpcFn = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;

/**
 * Fix 12 S1: "is this email already registered?" asked of the server as a yes / no question
 * (public.email_is_registered, fix12_align.sql). Signed-out visitors can no longer read login rows.
 * Same 2.5 s limit as before. A missing function (an older database), an error or a timeout all count as
 * "not found", exactly like the old check's error path.
 */
export async function emailRegisteredOnServer(rpc: RpcFn, email: string, timeoutMs = 2500): Promise<boolean> {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return false;
  try {
    const call = Promise.resolve(rpc('email_is_registered', { p_email: cleanEmail }));
    const timeout = new Promise<{ data: null; error: Error }>(resolve =>
      setTimeout(() => resolve({ data: null, error: new Error('Timeout') }), timeoutMs));
    const { data, error } = await Promise.race([call, timeout]);
    return !error && data === true;
  } catch {
    return false;
  }
}

/**
 * Fix 12 C2: the role written on a NEW users row: the trusted role as it is when it is one of the five fixed roles or a
 * company's own role (custom_<letters/digits/_>, the same pattern as fix11.sql and admin-users); anything else is
 * written as 'customer' (least access). Never turned into 'super_admin'.
 */
export function roleForNewUsersRow(role: unknown): string {
  if (isValidRole(role) || isCustomRole(role)) return String(role);
  return 'customer';
}

type UpsertClient = {
  from: (table: string) => {
    upsert: (row: Record<string, unknown>, opts: { onConflict: string }) => { select: () => PromiseLike<{ data: any; error: any }> };
  };
};

/**
 * Fix 12 C2: write the users row ONCE. The old retry (write again as 'super_admin' after a user_role error) is gone:
 * after fix 11 the column is text, so that error means something is really wrong and is shown as it is.
 */
export async function upsertUsersRowOnce(client: UpsertClient, row: Record<string, unknown>): Promise<{ data: any; error: any }> {
  return client.from('users').upsert(row, { onConflict: 'id' }).select();
}
