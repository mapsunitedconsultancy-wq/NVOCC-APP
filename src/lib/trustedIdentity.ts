/**
 * Round 11 fix 1 (item 2): who is this person, and which company are they in: from TRUSTED sources only.
 *
 * A signed-in person can edit their own `user_metadata` from the browser (supabase.auth.updateUser({ data })).
 * So role and company must NEVER be read from user_metadata. The only trusted sources are:
 *   1. app_metadata        (only the service role / the admin-users Edge Function can write it)
 *   2. the company users table, public.users (role, tenant_id) read for the signed-in user's own row
 *   3. the demo login email (admin@/ops@/finance@/sales@/owner@mapsfreight.com, info@mapsai.in), which the person cannot edit
 *
 * Everything in this file is pure so the browser, the tests and the Edge Function agree on one rule. The same rule is in
 * supabase/functions/admin-users/index.ts (workspaceKeyFor) and in SQL (public.current_workspace_key()).
 */
export type TrustedRole = 'super_admin' | 'operations' | 'finance' | 'sales' | 'customer';

const ROLES: readonly string[] = ['super_admin', 'operations', 'finance', 'sales', 'customer'];
export const DEMO_TENANT_KEY_TRUSTED = 'INMUN1';
const DEFAULT_DEMO_TENANT_ID = '00000000-0000-0000-0000-000000000001';
const DEMO_SUFFIX = '@mapsfreight.com';
const DEMO_EMAILS = ['info@mapsai.in'];
/** Moment the "every new sign-up gets its own company" rule went live. Older accounts are legacy (demo workspace). */
const LEGACY_CUTOFF = '2026-12-14T19:08:29+05:30';

export function isValidRole(v: unknown): v is TrustedRole {
  return typeof v === 'string' && ROLES.includes(v);
}

/** A company's own role (D1) is stored as "custom_<name>". It is never a Super Admin and never falls back to one. */
export function isCustomRole(v: unknown): boolean {
  return typeof v === 'string' && /^custom_[a-z0-9_]{1,40}$/.test(v);
}

export function isDemoLoginEmail(email?: string | null): boolean {
  const e = String(email || '').trim().toLowerCase();
  return e.endsWith(DEMO_SUFFIX) || DEMO_EMAILS.includes(e);
}

/** Role of a demo login, decided by its email (never editable by the person). */
export function demoRoleForEmail(email?: string | null): TrustedRole | null {
  const e = String(email || '').trim().toLowerCase();
  if (!isDemoLoginEmail(e)) return null;
  if (e.startsWith('ops@')) return 'operations';
  if (e.startsWith('finance@')) return 'finance';
  if (e.startsWith('sales@')) return 'sales';
  return 'super_admin';
}

/** Role from app_metadata only. user_metadata.role is ignored on purpose. */
export function appMetadataRole(authUser: any): TrustedRole | null {
  const r = authUser?.app_metadata?.role;
  if (isCustomRole(r)) return r as TrustedRole;
  return isValidRole(r) ? r : null;
}

/** Company from app_metadata only. user_metadata.tenantId / firm.tenantId are ignored on purpose. */
export function appMetadataTenant(authUser: any): string | null {
  const t = authUser?.app_metadata?.tenantId;
  return typeof t === 'string' && t.trim() ? t.trim() : null;
}

export interface UsersRowLike {
  role?: string | null;
  tenant_id?: string | null;
  status?: string | null;
}

/**
 * Put the trusted values from the company users table next to app_metadata, so every reader (routing, workspace,
 * screens) sees one trusted view. The users row is live, so its role beats an older token's app_metadata role.
 * Nothing from user_metadata is copied.
 */
export function mergeTrustedProfile<T extends Record<string, any>>(authUser: T, row?: UsersRowLike | null): T {
  if (!authUser) return authUser;
  const app: Record<string, any> = { ...(authUser.app_metadata || {}) };
  if (row) {
    if (isValidRole(row.role) || isCustomRole(row.role)) app.role = row.role;
    if (!app.tenantId && row.tenant_id) {
      const t = String(row.tenant_id);
      app.tenantId = t === DEFAULT_DEMO_TENANT_ID ? DEMO_TENANT_KEY_TRUSTED : t;
    }
  }
  return { ...authUser, app_metadata: app };
}

/**
 * The role used for routing and screens. Trusted sources only. A person with no trusted role is the owner of their
 * own company (a first sign-up) or a legacy owner, so they are a Super Admin of THAT company only; the company itself
 * is resolved separately and never from user_metadata.
 */
export function resolveTrustedRole(authUser: any): TrustedRole {
  return appMetadataRole(authUser) || demoRoleForEmail(authUser?.email) || 'super_admin';
}

/** True when this account was created before the own-company rule (it stays on the demo workspace). */
export function isLegacyAuthAccount(authUser: any): boolean {
  const created = Date.parse(String(authUser?.created_at || ''));
  if (isNaN(created)) return true;
  return created < Date.parse(LEGACY_CUTOFF);
}

/** Company key: demo email, app_metadata.tenantId, legacy age, else the account's own id. Never user_metadata. */
export function resolveTrustedTenant(authUser: any): string {
  if (isDemoLoginEmail(authUser?.email)) return DEMO_TENANT_KEY_TRUSTED;
  const t = appMetadataTenant(authUser);
  if (t) return t;
  if (isLegacyAuthAccount(authUser)) return DEMO_TENANT_KEY_TRUSTED;
  return authUser?.id ? String(authUser.id) : DEMO_TENANT_KEY_TRUSTED;
}

/**
 * The browser's own copy of what a person's access is. Used by the test that proves editing user_metadata gives no
 * extra access: whatever the user writes there, the result is the same as before they wrote it.
 */
export function effectiveAccess(authUser: any): { role: TrustedRole; tenant: string } {
  return { role: resolveTrustedRole(authUser), tenant: resolveTrustedTenant(authUser) };
}
