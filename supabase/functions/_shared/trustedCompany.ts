// Fix 12 (S2, S5, S10): which company a login belongs to, for BOTH Edge Functions (admin-users, customer-portal).
//
// Plain TypeScript, no Deno or browser APIs, so the app's tests run it too (src/lib/fix12.test.ts runs the same cases
// on this copy, on the app copy src/lib/trustedIdentity.ts trustedWorkspaceKey, and in SQL on
// public.current_workspace_key()). Trusted sources only: the login email, app_metadata (only the service role can write
// it), the account's creation date and the company users row. user_metadata is NEVER read: a person can edit it.

export const DEMO_SUFFIX = '@mapsfreight.com';
export const LEGACY_CUTOFF = Date.parse('2026-12-14T19:08:29+05:30');
export const DEFAULT_DEMO_TENANT_ID = '00000000-0000-0000-0000-000000000001';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The company key, in the server's order: demo email -> app_metadata.tenantId -> account created before the cut-off =
 * 'INMUN1' (a date that can't be read is NOT old) -> users row company (the demo company id = 'INMUN1') -> own id.
 */
export function workspaceKeyFor(authUser: any, usersRowTenantId?: string | null, demoTenantId?: string | null): string {
  const email = String(authUser?.email || '').trim().toLowerCase();
  if (email.endsWith(DEMO_SUFFIX)) return 'INMUN1';
  const trusted = String(authUser?.app_metadata?.tenantId || '').trim();
  if (trusted) return trusted;
  const created = Date.parse(String(authUser?.created_at || ''));
  if (!isNaN(created) && created < LEGACY_CUTOFF) return 'INMUN1';
  if (usersRowTenantId) {
    const t = String(usersRowTenantId);
    return t === DEFAULT_DEMO_TENANT_ID || (demoTenantId && t === String(demoTenantId)) ? 'INMUN1' : t;
  }
  return authUser?.id ? String(authUser.id) : '';
}

/**
 * Fix 12 S2: refuse a login whose trusted company (app_metadata.tenantId, a company id) is not the company of its own
 * users row. A new sign-up always carries app_metadata.tenantId = its own id (trigger stamp_new_account_app_metadata), so
 * a users row it pointed at another company is refused here. Logins without app_metadata.tenantId (old accounts) or with
 * the demo key 'INMUN1' keep working as before. Returns the error text, or null when the login is fine.
 */
export function linkedCompanyMismatch(authUser: any, usersRowTenantId?: string | null): string | null {
  const app = String(authUser?.app_metadata?.tenantId || '').trim();
  if (!app || !UUID_PATTERN.test(app)) return null;
  if (!usersRowTenantId) return null;
  if (app.toLowerCase() === String(usersRowTenantId).trim().toLowerCase()) return null;
  return 'Your login is not linked to this company correctly. Ask your Super Admin.';
}
