/**
 * Round 11a — browser-side client for the protected admin-users Edge Function.
 *
 * This file NEVER sees the Supabase service-role key. It only forwards the Super Admin's own access token
 * so the server can confirm who is asking and which company they belong to. All the powerful work
 * (creating a login, setting a password, deactivating a user) happens inside the Edge Function.
 */
import { supabase, isSupabaseConfigured } from './supabase';
import { AdminRole } from '../lib/userAdmin';
import { newAuditEventId } from '../lib/workspaceSync';

export interface AdminApiResult<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  /** Round 11c: the id of the audit row the server wrote for this action (the screen shows the same row). */
  auditEventId?: string;
}

/** The admin endpoint only works when Supabase Auth is configured (there is no service role offline). */
export function isAdminApiAvailable(): boolean {
  return isSupabaseConfigured && !!supabase;
}

function functionsBaseUrl(): string {
  const url =
    (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_SUPABASE_URL) ||
    (typeof import.meta !== 'undefined' && (import.meta as any).env?.SUPABASE_URL) ||
    '';
  // https://<ref>.supabase.co  ->  https://<ref>.supabase.co/functions/v1
  return String(url).replace(/\/+$/, '') + '/functions/v1';
}

async function callAdmin<T = any>(body: Record<string, any>): Promise<AdminApiResult<T>> {
  if (!isAdminApiAvailable() || !supabase) {
    return { success: false, error: 'User logins require the online (Supabase) workspace. This action is unavailable offline.' };
  }
  let token = '';
  try {
    const { data } = await supabase.auth.getSession();
    token = data?.session?.access_token || '';
  } catch { /* reported on the next line: with no token the caller returns "Your session has expired." */ }
  if (!token) {
    return { success: false, error: 'Your session has expired. Please sign in again.' };
  }

  // The server writes the audit row for this action into the insert-only audit table; the same id is used on screen.
  const auditEventId = newAuditEventId();
  try {
    const res = await fetch(`${functionsBaseUrl()}/admin-users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ ...body, auditEventId }),
    });
    let json: any = {};
    // reported just below: a body that is not JSON leaves json empty, and the HTTP status is shown instead
    try { json = await res.json(); } catch { /* reported below as "Admin request failed (HTTP <status>)" */ }
    if (!res.ok || json?.success === false) {
      return { success: false, error: json?.error || `Admin request failed (HTTP ${res.status}).` };
    }
    return { success: true, data: json?.data, auditEventId };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error contacting the admin endpoint.' };
  }
}

export function adminCreateUser(input: {
  email: string; password: string; name: string; phone: string; role: AdminRole; branch: string; title: string;
}): Promise<AdminApiResult<{ id: string; email: string; role: string; branch: string; profileWarning?: string }>> {
  return callAdmin({ action: 'create', ...input });
}

export function adminResetPassword(userId: string, password: string): Promise<AdminApiResult> {
  return callAdmin({ action: 'reset_password', userId, password });
}

export function adminUpdateRole(userId: string, role: AdminRole | string): Promise<AdminApiResult> {
  return callAdmin({ action: 'update_role', userId, role });
}

export function adminUpdateBranch(userId: string, branch: string): Promise<AdminApiResult> {
  return callAdmin({ action: 'update_branch', userId, branch });
}

export function adminSetActive(userId: string, active: boolean): Promise<AdminApiResult> {
  return callAdmin({ action: 'set_active', userId, active });
}

export function adminUpdateEmail(userId: string, email: string): Promise<AdminApiResult<{ id: string; email: string }>> {
  return callAdmin({ action: 'update_email', userId, email });
}

/** D2: remove a user's login. The server checks the caller (active Super Admin of the same company) and refuses yourself and the last Super Admin. */
export function adminDeleteUser(userId: string): Promise<AdminApiResult<{ id: string }>> {
  return callAdmin({ action: 'delete_user', userId });
}

/** Fix 11 A5: write the company profile row of a login whose setup did not finish ("Setup incomplete"). */
export function adminRetryProfile(userId: string): Promise<AdminApiResult<{ id: string; email: string; role: string }>> {
  return callAdmin({ action: 'retry_profile', userId });
}

/** Fix 11 A5: this company's logins whose profile row is missing (shown as "Setup incomplete" to every Super Admin). */
export function adminListIncomplete(): Promise<AdminApiResult<Array<{ id: string; email: string; name: string; role: string }>>> {
  return callAdmin({ action: 'list_incomplete' });
}
