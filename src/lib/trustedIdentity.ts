/**
 * Round 11 fix 1 (item 2): who is this person, and which company are they in: from TRUSTED sources only.
 *
 * A signed-in person can edit their own `user_metadata` from the browser (supabase.auth.updateUser({ data })).
 * So role and company must NEVER be read from user_metadata. The only trusted sources are:
 *   1. app_metadata        (only the service role / the admin-users Edge Function can write it)
 *   2. the company users table, public.users (role, tenant_id) read for the signed-in user's own row
 *   3. the demo login email (admin@/ops@/finance@/sales@/owner@mapsfreight.com), which the person cannot edit
 *      (Fix 12 S10: info@mapsai.in is a real company login, not a demo login)
 *
 * Everything in this file is pure so the browser, the tests and the Edge Function agree on one rule. The same rule is in
 * supabase/functions/_shared/trustedCompany.ts (both Edge Functions) and in SQL (public.current_workspace_key(),
 * 20261227000002_fix12_align.sql). src/lib/fix12.test.ts runs the same cases on the app copy and the function copy.
 */
export type TrustedRole = 'super_admin' | 'operations' | 'finance' | 'sales' | 'customer';

const ROLES: readonly string[] = ['super_admin', 'operations', 'finance', 'sales', 'customer'];
export const DEMO_TENANT_KEY_TRUSTED = 'INMUN1';
const DEFAULT_DEMO_TENANT_ID = '00000000-0000-0000-0000-000000000001';
const DEMO_SUFFIX = '@mapsfreight.com';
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
  return e.endsWith(DEMO_SUFFIX);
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
  /** Fix 14 S6: set when a Super Admin removed this login. The column existed but NOTHING read it. */
  deleted_at?: string | null;
}

/**
 * Fix 14 S6: THE one rule for "may this login work at all".
 *
 * public.users has had a `deleted_at` column all along and not one reader looked at it, so a login a Super Admin had
 * removed kept working exactly as before. `status` was read by the customer portal only, so a login that Settings >
 * Users had deactivated still signed in and still saw every screen (userAdmin.canUserLogin existed and was tested, but
 * nothing called it). Both are closed here, in one place, used by the app, by both Edge Functions and by the SQL
 * (public.current_user_role / current_workspace_key / current_company_ids in the fix 14 SQL file).
 */
export type AccountState =
  | { ok: true }
  | { ok: false; reason: 'removed' | 'deactivated'; message: string };

export function trustedAccountState(row?: UsersRowLike | null): AccountState {
  if (!row) return { ok: true }; // no company row yet: a new sign-in creates one; app_metadata decides the role
  if (row.deleted_at) {
    return { ok: false, reason: 'removed', message: 'This login has been removed. Ask your Super Admin to create it again.' };
  }
  if (String(row.status || 'active').trim().toLowerCase() !== 'active') {
    return { ok: false, reason: 'deactivated', message: 'This login has been turned off. Ask your Super Admin to turn it back on.' };
  }
  return { ok: true };
}

/**
 * Put the trusted values from the company users table next to app_metadata, so every reader (routing, workspace,
 * screens) sees one trusted view. The users row is live, so its role beats an older token's app_metadata role.
 * Nothing from user_metadata is copied.
 * Fix 12 S5: the row's company is kept on its own (users_row_tenant_id), NOT copied into app_metadata.tenantId: the
 * server reads app_metadata.tenantId BEFORE the account-age rule and the users row AFTER it, so the app must too.
 */
export const USERS_ROW_TENANT_FIELD = 'users_row_tenant_id';

export function mergeTrustedProfile<T extends Record<string, any>>(authUser: T, row?: UsersRowLike | null): T {
  if (!authUser) return authUser;
  const app: Record<string, any> = { ...(authUser.app_metadata || {}) };
  const out: Record<string, any> = { ...authUser, app_metadata: app };
  // Fix 14 S6: a removed or turned-off login is a Customer whatever its row and its token say, so neither can be used
  // to keep staff access after a Super Admin has taken it away.
  const state = trustedAccountState(row);
  if (!state.ok) {
    app.role = 'customer';
    out.account_blocked = state.reason;
    out.account_blocked_message = state.message;
    if (row?.tenant_id) out[USERS_ROW_TENANT_FIELD] = String(row.tenant_id);
    return out as T;
  }
  if (row) {
    if (isValidRole(row.role) || isCustomRole(row.role)) app.role = row.role;
    if (row.tenant_id) out[USERS_ROW_TENANT_FIELD] = String(row.tenant_id);
  }
  return out as T;
}

/**
 * The role used for routing and screens: the company users row first (merged into app_metadata above), then
 * app_metadata, then Customer. Fix 12 C1: when neither says anything, the login is a Customer (least access).
 *
 * Fix 14 S6 removed a fourth step this copy alone had: a role worked out from a @mapsfreight.com email address. The
 * server never had it — public.current_user_role(), admin-users and customer-portal all answer 'customer' for such a
 * login — so the app showed staff screens that the database then served nothing into. A role is now never invented
 * from an email (rule X5), and all four copies give the same answer. The demo COMPANY rule is unchanged and still in
 * all four copies (trustedWorkspaceKey here, workspaceKeyFor in the Edge Functions, current_workspace_key in SQL).
 * A real demo login still gets its role the normal way: admin-users writes it into app_metadata and into the users row.
 */
export function resolveTrustedRole(authUser: any): TrustedRole {
  return appMetadataRole(authUser) || 'customer';
}

/**
 * True when this account was created before the own-company rule (it stays on the demo workspace).
 * Fix 12 S5: a creation date that can't be read is NOT old (same as the server and both Edge Functions).
 */
export function isLegacyAuthAccount(authUser: any): boolean {
  const created = Date.parse(String(authUser?.created_at || ''));
  if (isNaN(created)) return false;
  return created < Date.parse(LEGACY_CUTOFF);
}

/**
 * Fix 12 S5: THE company key of a signed-in person, in the server's order (public.current_workspace_key()):
 *   demo login email -> app_metadata.tenantId -> account created before the cut-off = demo -> users row company
 *   (the demo company id = demo) -> the account's own id.
 * Used by resolveTrustedTenant and by tenantWorkspace.workspaceOwnerForUser (one function, so they can't disagree).
 * Only difference from the server: with no login at all the server gives no company (null); the app's offline demo
 * (no Supabase login, nothing on the server) opens the demo workspace.
 */
export function trustedWorkspaceKey(authUser: any): string {
  if (isDemoLoginEmail(authUser?.email)) return DEMO_TENANT_KEY_TRUSTED;
  const t = appMetadataTenant(authUser);
  if (t) return t;
  if (isLegacyAuthAccount(authUser)) return DEMO_TENANT_KEY_TRUSTED;
  const rowT = authUser?.[USERS_ROW_TENANT_FIELD];
  if (typeof rowT === 'string' && rowT.trim()) {
    return rowT.trim() === DEFAULT_DEMO_TENANT_ID ? DEMO_TENANT_KEY_TRUSTED : rowT.trim();
  }
  return authUser?.id ? String(authUser.id) : DEMO_TENANT_KEY_TRUSTED;
}

/** Company key: see trustedWorkspaceKey. Never user_metadata. */
export function resolveTrustedTenant(authUser: any): string {
  return trustedWorkspaceKey(authUser);
}

/**
 * The browser's own copy of what a person's access is. Used by the test that proves editing user_metadata gives no
 * extra access: whatever the user writes there, the result is the same as before they wrote it.
 */
export function effectiveAccess(authUser: any): { role: TrustedRole; tenant: string } {
  return { role: resolveTrustedRole(authUser), tenant: resolveTrustedTenant(authUser) };
}
