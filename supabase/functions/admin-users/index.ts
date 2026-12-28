// Round 11a — protected admin-users Edge Function.
//
// WHY THIS EXISTS
//   Creating a real login, setting/resetting a password, and deactivating or deleting a user all need Supabase's
//   service-role key. That key must NEVER reach the browser. So every one of those actions is performed
//   here, server-side, after this function has checked that:
//     1. the caller has a valid Supabase session (JWT in the Authorization header), and
//     2. the caller is an ACTIVE Super Admin, and
//     3. the target user belongs to the SAME company (tenant) as the caller.
//   A new login is always linked to the caller's own company, with the chosen role and branch. A browser
//   can never point a login at another company, because the company is derived from the caller's session.
//
// WHO IS TRUSTED (Round 11 fix 1)
//   A person can edit their OWN user_metadata from the browser, so NOTHING in user_metadata is ever trusted for
//   access. Company (tenantId) and role are read only from
//     - app_metadata (writable only with the service-role key, i.e. by this function), and
//     - the company users table (public.users).
//   user_metadata is still written for display (name, phone, title, branch) and, for older app builds, a legacy
//   role/tenantId hint — but this function never reads those two back.
//
// DEPLOY
//   supabase functions deploy admin-users --no-verify-jwt
//   (JWT is verified inside the function so we can return friendly errors; set the secrets below.)
//
// SECRETS (set in Supabase > Edge Functions > admin-users, NOT in the browser build):
//   SUPABASE_URL                 (auto-provided by Supabase)
//   SUPABASE_SERVICE_ROLE_KEY    (auto-provided by Supabase — the powerful key, stays server-side)
//   SUPABASE_ANON_KEY            (auto-provided by Supabase — used only to read the caller's identity)
//
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
// Fix 12 S5 / S2: the one "which company" rule (same order as the app and public.current_workspace_key()), and the
// check that a login's trusted company matches its users row. Deploying this function uploads ../_shared with it.
import { linkedCompanyMismatch, workspaceKeyFor, accountBlockedReason, trustedRoleFor, LOGIN_CHECK_FAILED } from '../_shared/trustedCompany.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const CANONICAL_ROLES = ['super_admin', 'operations', 'finance', 'sales', 'customer'];
// Round 11c fix 4 (D1): a company's own role is stored as "custom_<name>". It is never a Super Admin. What it may open is
// defined in the company's workspace (Settings > Users, Roles & Logins) and applied by the app; the server only accepts the id.
const CUSTOM_ROLE_PATTERN = /^custom_[a-z0-9_]{1,40}$/;
const isAllowedRole = (r: unknown): r is string => typeof r === 'string' && (CANONICAL_ROLES.includes(r) || CUSTOM_ROLE_PATTERN.test(r));

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

function initials(name: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'U';
  return parts.map(p => p[0]).join('').slice(0, 2).toUpperCase();
}

const titleForRole = (r: string) =>
  r === 'super_admin' ? 'Super Admin' : r === 'finance' ? 'Finance' : r === 'operations' ? 'Operations' : r === 'customer' ? 'Customer Portal' : CUSTOM_ROLE_PATTERN.test(r) ? 'Staff' : 'Sales';
const deptForRole = (r: string) =>
  r === 'super_admin' ? 'Management' : r === 'finance' ? 'Finance & Accounts' : r === 'operations' ? 'Operations' : r === 'customer' ? 'External Customer' : CUSTOM_ROLE_PATTERN.test(r) ? 'General' : 'Commercial & Sales';

// deno-lint-ignore no-explicit-any
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ success: false, error: 'Method not allowed' }, 405);

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
  const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  if (!SUPABASE_URL || !SERVICE_KEY || !ANON_KEY) {
    return json({ success: false, error: 'Admin endpoint not configured (missing service-role secrets).' }, 500);
  }

  const authHeader = req.headers.get('Authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) return json({ success: false, error: 'Missing authorization token.' }, 401);

  // 1) Identify the caller from their own JWT (anon client, no elevated powers).
  const caller = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: callerAuth, error: callerErr } = await caller.auth.getUser();
  if (callerErr || !callerAuth?.user) {
    return json({ success: false, error: 'Your session is not valid. Please sign in again.' }, 401);
  }
  const callerUser = callerAuth.user;

  // 2) The elevated client (service role). It bypasses row-level security, so we enforce company + role here.
  const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Confirm the caller is an ACTIVE Super Admin and find their company.
  const { data: callerRow, error: callerRowErr } = await admin
    .from('users')
    .select('id, role, status, deleted_at, tenant_id, firm_name, company_name, gst_number, name')
    .eq('id', callerUser.id)
    .maybeSingle();
  if (callerRowErr) return json({ success: false, error: LOGIN_CHECK_FAILED }, 503);

  // Fix 12 S2: a login whose trusted company (app_metadata) differs from its own users row is refused BEFORE the row's
  // company or role is used (a browser could once write its own row into another company).
  const linkError = linkedCompanyMismatch(callerUser, callerRow?.tenant_id);
  if (linkError) return json({ success: false, error: linkError }, 403);

  // Fix 14 S6: a login a Super Admin has REMOVED (public.users.deleted_at) used to keep working: the column was never
  // read anywhere. One shared rule now refuses it here, in the customer portal, in the app and in SQL.
  const blocked = accountBlockedReason(callerRow);
  if (blocked) return json({ success: false, error: blocked }, 403);

  // Role comes from the company users table first (it is live), then app_metadata. NEVER from user_metadata.
  const callerRole = trustedRoleFor(callerUser, callerRow);
  if (callerRole !== 'super_admin') {
    return json({ success: false, error: 'Only a Super Admin can manage users.' }, 403);
  }

  // Company comes from the users table row, then app_metadata. NEVER from user_metadata.
  const callerTenantId = callerRow?.tenant_id || callerUser.app_metadata?.tenantId || null;
  if (!callerTenantId) {
    return json({ success: false, error: 'Your account is not linked to a company yet. Sign out and sign in again, then retry.' }, 409);
  }
  const { data: demoTenant } = await admin.from('tenants').select('id').eq('code', 'INMUN1').maybeSingle();
  const callerWorkspaceKey = workspaceKeyFor(callerUser, callerRow?.tenant_id, demoTenant?.id);
  // The company profile is display data copied to the new login (its tenantId is overwritten with the trusted one).

  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return json({ success: false, error: 'Invalid request body.' }, 400);
  }
  const action = String(payload?.action || '');

  // Round 11c: every successful action also writes ONE row into the insert-only audit table (tenant_audit_events).
  // The browser sends the id it shows on screen (auditEventId); the table ignores a repeated id, so the same row is
  // never stored twice and a stale browser copy can never erase it (it is not part of the saved company snapshot).
  const rawEventId = String(payload?.auditEventId || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
  const auditEventId = rawEventId || `fn-${crypto.randomUUID()}`;
  const callerName = String(callerRow?.name || callerUser.user_metadata?.full_name || callerUser.email || 'Super Admin');
  const istLabel = (): string => {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(new Date());
    const g = (t: string) => parts.find(p => p.type === t)?.value || '';
    return `${g('day')} ${g('month')} ${g('year')} ${g('hour')}:${g('minute')} IST`;
  };
  async function writeAudit(auditAction: string, entityId: string, details: string, oldValue?: string, newValue?: string) {
    try {
      const { error } = await admin.from('tenant_audit_events').upsert({
        tenant_id: callerWorkspaceKey,
        event_id: auditEventId,
        occurred_at: new Date().toISOString(),
        ts_label: istLabel(),
        user_name: callerName,
        user_id: callerUser.id,
        user_role: 'super_admin',
        action: auditAction,
        module: 'Users & Roles',
        entity_id: entityId,
        details,
        old_value: oldValue ?? null,
        new_value: newValue ?? null,
        source: 'admin-users',
      }, { onConflict: 'tenant_id,event_id', ignoreDuplicates: true });
      // The action itself already succeeded; the browser also sends the same row (same id), so nothing is lost.
      if (error) console.error('admin-users: the history row was not saved, code', error.code);
    } catch (e) {
      console.error('admin-users: the history row was not saved:', (e as Error)?.message || 'network');
    }
  }
  const aOrAn = (w: string) => (/^[aeiou]/i.test(w) ? 'an' : 'a');

  // Helper: load a target user and refuse if it is not in the caller's company.
  async function loadSameCompanyTarget(targetId: string) {
    const { data: row, error: rowReadErr } = await admin
      .from('users')
      .select('id, role, status, deleted_at, tenant_id, email, name')
      .eq('id', targetId)
      .maybeSingle();
    if (rowReadErr) return { error: json({ success: false, error: 'The user could not be read just now. Try again in a moment.' }, 503) };
    if (!row) return { error: json({ success: false, error: 'User not found.' }, 404) };
    // Fix 14 S6: a login that was already removed is not something to change; it is kept only so older records can
    // still name the person.
    if (row.deleted_at) {
      return { error: json({ success: false, error: 'That login has been removed. Create it again if they need access.' }, 404) };
    }
    // Same company is required, not just "not different": a row with no company is refused too.
    if (!row.tenant_id || String(row.tenant_id) !== String(callerTenantId)) {
      return { error: json({ success: false, error: 'That user belongs to another company.' }, 403) };
    }
    return { row };
  }

  // Count active Super Admins in the company (used to protect the last one).
  async function activeSuperAdminCount(): Promise<number> {
    const q = admin.from('users').select('id', { count: 'exact', head: true }).eq('role', 'super_admin').eq('status', 'active').is('deleted_at', null).eq('tenant_id', callerTenantId);
    // a failed count is 0, so the last Super Admin stays protected
    const { count, error } = await q;
    return error ? 0 : count || 0;
  }

  /**
   * Fix 14 S5: write to the company users row and read back what the server now holds. A write that matched no row, or
   * kept something else, is reported as not saved instead of passing for a save.
   */
  async function saveUserRow(targetId: string, cols: Record<string, any>): Promise<string | null> {
    const names = Object.keys(cols);
    const { data: saved, error } = await admin.from('users').update(cols).eq('id', targetId).eq('tenant_id', callerTenantId)
      .select(names.join(', ')).maybeSingle();
    if (error) return error.message;
    if (!saved) return 'The change was not saved: that user row was not found.';
    // deleted_at comes back in the server's own date format, so it is only checked for being set
    const wrong = names.filter(k => k === 'deleted_at' ? !(saved as any)[k] : String((saved as any)[k] ?? '') !== String(cols[k] ?? ''));
    return wrong.length ? 'The change was not saved correctly. Try again.' : null;
  }

  /** Other rows of this company with the same email are marked removed, never erased (X4), so the email is free again. */
  async function markOldRowsRemoved(email: string, keepId: string): Promise<void> {
    const { error } = await admin.from('users')
      .update({ deleted_at: new Date().toISOString(), status: 'inactive' })
      .eq('tenant_id', callerTenantId).ilike('email', email.replace(/([\\%_])/g, '\\$1')).neq('id', keepId).is('deleted_at', null);
    // the profile write that follows reports the clash in its own words, so this is logged and not repeated
    if (error) console.error('admin-users: the older row could not be marked removed, code', error.code);
  }

  try {
    if (action === 'create') {
      const email = String(payload.email || '').trim().toLowerCase();
      const password = String(payload.password || '');
      const name = String(payload.name || '').trim();
      const role = isAllowedRole(payload.role) ? payload.role : 'operations';
      const branch = String(payload.branch || '').trim();
      const title = String(payload.title || '').trim() || titleForRole(role);
      const phone = String(payload.phone || '').trim();
      if (!email || !name) return json({ success: false, error: 'Name and email are required.' }, 400);
      if (password.length < 8) return json({ success: false, error: 'Password must be at least 8 characters.' }, 400);

      // The new login belongs to the SAME company as the Super Admin — stamp its metadata so sign-in lands there.
      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        // TRUSTED: only the service role can write app_metadata. This is where company and role are read from.
        app_metadata: {
          role,
          tenantId: callerWorkspaceKey,
          created_by: callerUser.id,
        },
        // DISPLAY ONLY: the person can edit this. role/tenantId here are a legacy hint for older app builds; the
        // app and the database read role and company from app_metadata / public.users, never from here.
        user_metadata: {
          full_name: name,
          phone,
          role,
          title,
          department: deptForRole(role),
          branch,
          tenantId: callerWorkspaceKey,
          // Fix 11 B9: no firm copy here any more — the company firm profile lives only in the company workspace
          onboardingCompleted: true,
          created_by: callerUser.id,
        },
      });
      if (createErr || !created?.user) {
        return json({ success: false, error: createErr?.message || 'Could not create the login.' }, 400);
      }

      // A list-only row for the same email (a user added before logins existed) must not block the profile row:
      // the login was just created for this email, so no other login owns it. Only this company's rows are touched.
      // Fix 14 S6 / X4: marked removed, not erased, so the older entry can still be looked up. The "one email per
      // company" rule counts only rows that are not removed (fix 14 SQL step 1b), so this email is free for the new login.
      await markOldRowsRemoved(email, created.user.id);

      // Mirror into public.users with the caller's own tenant id so company isolation holds.
      const { data: newRow, error: rowErr } = await admin.from('users').upsert({
        id: created.user.id,
        tenant_id: callerTenantId,
        email,
        name,
        contact_person: name,
        firm_name: callerRow?.firm_name || null,
        company_name: callerRow?.company_name || null,
        phone: phone || null,
        gst_number: callerRow?.gst_number || null,
        role,
        title,
        department: deptForRole(role),
        branch,
        avatar: initials(name),
        status: 'active',
        last_login: null,
      }, { onConflict: 'id' }).select('id, role').maybeSingle();
      const roleWords = role.replace(/_/g, ' ');
      await writeAudit('Created User Login', email, `${callerName} created ${aOrAn(roleWords)} ${roleWords} login for ${name} (${email})`, undefined, `role: ${role} | branch: ${branch || 'Head Office'}`);
      // Fix 14 S5: read back: the profile row must be there with the role that was asked for
      const rowProblem = rowErr?.message || (newRow?.role === role ? '' : 'the profile row did not come back from the database');
      if (rowProblem) {
        // The login exists; report the profile-row issue so the Super Admin can retry the mirror.
        return json({ success: true, data: { id: created.user.id, email, role, branch, profileWarning: rowProblem } });
      }
      return json({ success: true, data: { id: created.user.id, email, role, branch } });
    }

    // Fix 11 A5: logins of this company whose profile row is missing ("Setup incomplete" in Settings > Users), so every
    // Super Admin sees the same list and can retry.
    if (action === 'list_incomplete') {
      const out: Array<{ id: string; email: string; name: string; role: string }> = [];
      for (let page = 1; page <= 20; page++) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) return json({ success: false, error: error.message }, 500);
        const list = data?.users || [];
        const mine = list.filter((u: any) => String(u.app_metadata?.tenantId || '') === String(callerWorkspaceKey));
        if (mine.length) {
          const { data: rows } = await admin.from('users').select('id').in('id', mine.map((u: any) => u.id));
          const have = new Set((rows || []).map((r: any) => String(r.id)));
          for (const u of mine) {
            if (have.has(String(u.id))) continue;
            out.push({ id: u.id, email: String(u.email || '').toLowerCase(), name: String(u.user_metadata?.full_name || u.email || ''), role: String(u.app_metadata?.role || '') });
          }
        }
        if (list.length < 1000) break;
      }
      return json({ success: true, data: out });
    }

    // Fix 11 A5: the login exists but its company profile row could not be written ("Setup incomplete"). Write it again
    // from the login's own trusted app_metadata (same company only).
    if (action === 'retry_profile') {
      const targetId = String(payload.userId || '');
      if (!targetId) return json({ success: false, error: 'Missing user.' }, 400);
      const { data: got, error: getErr } = await admin.auth.admin.getUserById(targetId);
      const u = got?.user;
      if (getErr || !u) return json({ success: false, error: 'That login was not found.' }, 404);
      if (String(u.app_metadata?.tenantId || '') !== String(callerWorkspaceKey)) {
        return json({ success: false, error: 'That login belongs to another company.' }, 403);
      }
      // Fix 12 C1: a login with no trusted role is a Customer (least access), never staff
      const role = isAllowedRole(u.app_metadata?.role) ? String(u.app_metadata?.role) : 'customer';
      const name = String(u.user_metadata?.full_name || u.email || '').trim();
      const email = String(u.email || '').toLowerCase();
      // Fix 14 X4: marked removed, never erased (this line used to delete the rows for good)
      await markOldRowsRemoved(email, u.id);
      const { data: newRow, error: rowErr } = await admin.from('users').upsert({
        id: u.id,
        tenant_id: callerTenantId,
        email,
        name,
        contact_person: name,
        firm_name: callerRow?.firm_name || null,
        company_name: callerRow?.company_name || null,
        phone: String(u.user_metadata?.phone || '') || null,
        gst_number: callerRow?.gst_number || null,
        role,
        title: String(u.user_metadata?.title || '') || titleForRole(role),
        department: deptForRole(role),
        branch: String(u.user_metadata?.branch || ''),
        avatar: initials(name),
        status: 'active',
        last_login: null,
      }, { onConflict: 'id' }).select('id, role').maybeSingle();
      if (rowErr || newRow?.role !== role) return json({ success: false, error: `The profile row could not be written: ${rowErr?.message || 'it did not come back from the database'}` }, 500);
      await writeAudit('Completed User Setup', email, `${callerName} completed the setup of ${name} (${email})`, undefined, `role: ${role}`);
      return json({ success: true, data: { id: u.id, email, role } });
    }

    if (action === 'reset_password') {
      const targetId = String(payload.userId || '');
      const password = String(payload.password || '');
      if (password.length < 8) return json({ success: false, error: 'Password must be at least 8 characters.' }, 400);
      const t = await loadSameCompanyTarget(targetId);
      if (t.error) return t.error;
      const { data: existing } = await admin.auth.admin.getUserById(targetId);
      if (!existing?.user) {
        return json({ success: false, error: 'This user has no login yet. Use "Create login" to give them one.' }, 404);
      }
      const { error } = await admin.auth.admin.updateUserById(targetId, { password });
      if (error) return json({ success: false, error: error.message }, 400);
      await writeAudit('Reset User Password', String(t.row!.email || targetId), `Password reset by ${callerName} for ${t.row!.name || targetId}`);
      return json({ success: true, data: { id: targetId } });
    }

    if (action === 'update_role') {
      const targetId = String(payload.userId || '');
      const role = isAllowedRole(payload.role) ? payload.role : null;
      if (!role) return json({ success: false, error: 'Invalid role.' }, 400);
      const t = await loadSameCompanyTarget(targetId);
      if (t.error) return t.error;
      // Protect the last active Super Admin from being demoted.
      if (t.row!.role === 'super_admin' && role !== 'super_admin' && t.row!.status === 'active') {
        if ((await activeSuperAdminCount()) <= 1) {
          return json({ success: false, error: 'You cannot demote the last active Super Admin.' }, 409);
        }
      }
      const upErr = await saveUserRow(targetId, { role, title: titleForRole(role), department: deptForRole(role) });
      if (upErr) return json({ success: false, error: upErr }, 400);
      // Fix 14 S6: the role lives in TWO places (the users row and the login's trusted app_metadata) and both must be
      // written. The answer of the second write was never looked at, so the two could drift apart in silence, which is
      // probably how the live login came to hold "super_admin" in one and "operations" in the other (not proven). Now: both, or neither.
      const { data: tu, error: getErr } = await admin.auth.admin.getUserById(targetId);
      if (tu?.user) {
        const { data: after, error: metaErr } = await admin.auth.admin.updateUserById(targetId, {
          // TRUSTED role and company (service role only). The user_metadata copy is display/legacy only, never read for access.
          app_metadata: { ...(tu.user.app_metadata || {}), role, tenantId: callerWorkspaceKey },
          user_metadata: { ...(tu.user.user_metadata || {}), role, title: titleForRole(role), department: deptForRole(role) },
        });
        if (metaErr || after?.user?.app_metadata?.role !== role) {
          await saveUserRow(targetId, { role: t.row!.role, title: titleForRole(t.row!.role), department: deptForRole(t.row!.role) });
          return json({ success: false, error: 'The role was not changed: the login could not be updated. Try again.' }, 502);
        }
      } else if (getErr && !/not\s*found/i.test(getErr.message || '')) {
        await saveUserRow(targetId, { role: t.row!.role, title: titleForRole(t.row!.role), department: deptForRole(t.row!.role) });
        return json({ success: false, error: 'The role was not changed: the login could not be read. Try again.' }, 502);
      } // a list-only row has no login yet: there is nothing else to keep in step
      await writeAudit('Changed User Role', String(t.row!.email || targetId), `Role changed to ${role} by ${callerName}`, `role: ${t.row!.role}`, `role: ${role}`);
      return json({ success: true, data: { id: targetId, role } });
    }

    if (action === 'update_branch') {
      const targetId = String(payload.userId || '');
      const branch = String(payload.branch || '').trim();
      const t = await loadSameCompanyTarget(targetId);
      if (t.error) return t.error;
      const upErr = await saveUserRow(targetId, { branch });
      if (upErr) return json({ success: false, error: upErr }, 400);
      // the login's own copy is for display only; the users row above is the one that counts
      const { data: tu } = await admin.auth.admin.getUserById(targetId);
      if (tu?.user) {
        const { error: metaErr } = await admin.auth.admin.updateUserById(targetId, { user_metadata: { ...(tu.user.user_metadata || {}), branch } });
        if (metaErr) console.error('admin-users: the display copy of the branch was not updated:', metaErr.message);
      }
      await writeAudit('Changed User Branch', String(t.row!.email || targetId), `Branch changed to ${branch} by ${callerName}`, undefined, `branch: ${branch}`);
      return json({ success: true, data: { id: targetId, branch } });
    }

    if (action === 'set_active') {
      const targetId = String(payload.userId || '');
      const active = Boolean(payload.active);
      const t = await loadSameCompanyTarget(targetId);
      if (t.error) return t.error;
      // Checked here on the server, not only in the browser: nobody deactivates their own login.
      if (!active && targetId === callerUser.id) {
        return json({ success: false, error: 'You cannot deactivate your own login.' }, 409);
      }
      // Protect the last active Super Admin from being deactivated.
      if (!active && t.row!.role === 'super_admin' && t.row!.status === 'active') {
        if ((await activeSuperAdminCount()) <= 1) {
          return json({ success: false, error: 'You cannot deactivate the last active Super Admin.' }, 409);
        }
      }
      // A deactivated user cannot sign in: ban the login for ~100 years; reactivation lifts the ban.
      const { error: banErr } = await admin.auth.admin.updateUserById(targetId, {
        ban_duration: active ? 'none' : '876000h',
      });
      // a list-only row has no login to ban; its status is still saved below
      if (banErr && !/not\s*found/i.test(banErr.message || '')) return json({ success: false, error: banErr.message }, 400);
      const upErr = await saveUserRow(targetId, { status: active ? 'active' : 'inactive' });
      if (upErr) return json({ success: false, error: upErr }, 400);
      await writeAudit(active ? 'Reactivated User' : 'Deactivated User', String(t.row!.email || targetId), `${active ? 'Reactivated' : 'Deactivated'} by ${callerName}. ${active ? 'The user can sign in again.' : 'The user can no longer sign in.'}`, `status: ${t.row!.status}`, `status: ${active ? 'active' : 'inactive'}`);
      return json({ success: true, data: { id: targetId, status: active ? 'active' : 'inactive' } });
    }

    if (action === 'delete_user') {
      // Round 11c fix 4 (D2): remove a login. The caller was already checked above (active Super Admin of this company),
      // the target must be in the same company, and neither yourself nor the last active Super Admin can be deleted.
      // Records the person created keep their name (names are stored as text on each record and in the audit log).
      const targetId = String(payload.userId || '');
      const t = await loadSameCompanyTarget(targetId);
      if (t.error) return t.error;
      if (targetId === callerUser.id) {
        return json({ success: false, error: 'You cannot delete your own login.' }, 409);
      }
      if (t.row!.role === 'super_admin' && t.row!.status === 'active') {
        if ((await activeSuperAdminCount()) <= 1) {
          return json({ success: false, error: 'You cannot delete the last active Super Admin.' }, 409);
        }
      }
      const { error: authDelErr } = await admin.auth.admin.deleteUser(targetId);
      // A roster-only row has no login: "user not found" from Auth is fine, the profile row is still removed below.
      if (authDelErr && !/not\s*found/i.test(authDelErr.message || '')) {
        return json({ success: false, error: authDelErr.message || 'The login could not be deleted.' }, 400);
      }
      // Fix 14 S6 / X4: the row is MARKED removed, never erased. Erasing it probably lost the Director login and the
      // demo logins on 27-Dec: nothing could look those people up afterwards. The sign-in above is already gone, so
      // access ends at once; every reader (the app, this function, the customer portal, ai-assist and the database's
      // own current_user_role / current_workspace_key) treats a row with deleted_at set as no access at all.
      const rowDelErr = await saveUserRow(targetId, { deleted_at: new Date().toISOString(), status: 'inactive' });
      if (rowDelErr) return json({ success: false, error: rowDelErr }, 400);
      await writeAudit('Deleted User', String(t.row!.email || targetId), `${callerName} deleted the login of ${t.row!.name || t.row!.email || targetId} (${t.row!.role}). Records they created keep their name.`, `user: ${t.row!.name || ''} <${t.row!.email || ''}> role: ${t.row!.role}`, undefined);
      return json({ success: true, data: { id: targetId } });
    }

    if (action === 'update_email') {
      // Only a Super Admin (already checked above) changes a user's login email, and only inside their own company.
      const targetId = String(payload.userId || '');
      const email = String(payload.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ success: false, error: 'Enter a valid email address.' }, 400);
      const t = await loadSameCompanyTarget(targetId);
      if (t.error) return t.error;
      // a removed login does not hold on to its email; more than one match must not read as "none"
      const { data: clash, error: clashErr } = await admin.from('users').select('id').eq('tenant_id', callerTenantId).ilike('email', email.replace(/([\\%_])/g, '\\$1')).neq('id', targetId).is('deleted_at', null).limit(1);
      if (clashErr) return json({ success: false, error: 'The email could not be checked just now. Try again in a moment.' }, 503);
      if (clash && clash.length) return json({ success: false, error: 'Another user in this company already uses that email.' }, 409);
      const { error: emailErr } = await admin.auth.admin.updateUserById(targetId, { email, email_confirm: true });
      if (emailErr) return json({ success: false, error: emailErr.message }, 400);
      const upErr = await saveUserRow(targetId, { email });
      if (upErr) return json({ success: false, error: `The sign-in email changed but the user list did not: ${upErr}` }, 400);
      await writeAudit('Changed User Email', email, `${callerName} changed the email of ${t.row!.name || targetId} from ${t.row!.email} to ${email}`, `email: ${t.row!.email}`, `email: ${email}`);
      return json({ success: true, data: { id: targetId, email } });
    }

    return json({ success: false, error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    return json({ success: false, error: (err as Error)?.message || 'Admin action failed.' }, 500);
  }
});
