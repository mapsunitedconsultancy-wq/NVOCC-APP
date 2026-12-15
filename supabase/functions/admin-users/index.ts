// Round 11a — protected admin-users Edge Function.
//
// WHY THIS EXISTS
//   Creating a real login, setting/resetting a password, and deactivating a user all need Supabase's
//   service-role key. That key must NEVER reach the browser. So every one of those actions is performed
//   here, server-side, after this function has checked that:
//     1. the caller has a valid Supabase session (JWT in the Authorization header), and
//     2. the caller is an ACTIVE Super Admin, and
//     3. the target user belongs to the SAME company (tenant) as the caller.
//   A new login is always linked to the caller's own company, with the chosen role and branch. A browser
//   can never point a login at another company, because the company is derived from the caller's session.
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

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const DEMO_SUFFIX = '@mapsfreight.com';
const DEMO_EMAILS = ['info@mapsai.in'];
const LEGACY_CUTOFF = Date.parse('2026-12-14T19:08:29+05:30');
const CANONICAL_ROLES = ['super_admin', 'operations', 'finance', 'sales', 'customer'];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

/** Same rule as src/lib/tenantWorkspace.ts and public.current_workspace_key(): which company this account belongs to. */
function workspaceKeyFor(authUser: any): string {
  const email = String(authUser?.email || '').toLowerCase();
  if (email.endsWith(DEMO_SUFFIX) || DEMO_EMAILS.includes(email)) return 'INMUN1';
  const meta = authUser?.user_metadata || {};
  const saved = meta.tenantId || meta.firm?.tenantId;
  if (saved) return String(saved);
  const created = Date.parse(String(authUser?.created_at || ''));
  if (isNaN(created) || created < LEGACY_CUTOFF) return 'INMUN1';
  return authUser?.id ? String(authUser.id) : 'INMUN1';
}

function initials(name: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'U';
  return parts.map(p => p[0]).join('').slice(0, 2).toUpperCase();
}

const titleForRole = (r: string) =>
  r === 'super_admin' ? 'Super Admin' : r === 'finance' ? 'Finance' : r === 'operations' ? 'Operations' : r === 'customer' ? 'Customer Portal' : 'Sales';
const deptForRole = (r: string) =>
  r === 'super_admin' ? 'Management' : r === 'finance' ? 'Finance & Accounts' : r === 'operations' ? 'Operations' : r === 'customer' ? 'External Customer' : 'Commercial & Sales';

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
  const { data: callerRow } = await admin
    .from('users')
    .select('id, role, status, tenant_id, firm_name, company_name, gst_number')
    .eq('id', callerUser.id)
    .maybeSingle();

  const callerRole = callerRow?.role || callerUser.user_metadata?.role;
  const callerStatus = callerRow?.status || 'active';
  if (callerRole !== 'super_admin') {
    return json({ success: false, error: 'Only a Super Admin can manage users.' }, 403);
  }
  if (callerStatus !== 'active') {
    return json({ success: false, error: 'Your account is deactivated.' }, 403);
  }

  const callerTenantId = callerRow?.tenant_id || callerUser.user_metadata?.tenantId || callerUser.user_metadata?.firm?.tenantId;
  const callerWorkspaceKey = workspaceKeyFor(callerUser);
  const callerFirm = callerUser.user_metadata?.firm || null;

  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return json({ success: false, error: 'Invalid request body.' }, 400);
  }
  const action = String(payload?.action || '');

  // Helper: load a target user and refuse if it is not in the caller's company.
  async function loadSameCompanyTarget(targetId: string) {
    const { data: row } = await admin
      .from('users')
      .select('id, role, status, tenant_id, email, name')
      .eq('id', targetId)
      .maybeSingle();
    if (!row) return { error: json({ success: false, error: 'User not found.' }, 404) };
    if (callerTenantId && row.tenant_id && String(row.tenant_id) !== String(callerTenantId)) {
      return { error: json({ success: false, error: 'That user belongs to another company.' }, 403) };
    }
    return { row };
  }

  // Count active Super Admins in the company (used to protect the last one).
  async function activeSuperAdminCount(): Promise<number> {
    let q = admin.from('users').select('id', { count: 'exact', head: true }).eq('role', 'super_admin').eq('status', 'active');
    if (callerTenantId) q = q.eq('tenant_id', callerTenantId);
    const { count } = await q;
    return count || 0;
  }

  try {
    if (action === 'create') {
      const email = String(payload.email || '').trim().toLowerCase();
      const password = String(payload.password || '');
      const name = String(payload.name || '').trim();
      const role = CANONICAL_ROLES.includes(payload.role) ? payload.role : 'operations';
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
        user_metadata: {
          full_name: name,
          phone,
          role,
          title,
          department: deptForRole(role),
          branch,
          tenantId: callerWorkspaceKey,
          firm: callerFirm ? { ...callerFirm, tenantId: callerWorkspaceKey } : { tenantId: callerWorkspaceKey },
          onboardingCompleted: true,
          created_by: callerUser.id,
        },
      });
      if (createErr || !created?.user) {
        return json({ success: false, error: createErr?.message || 'Could not create the login.' }, 400);
      }

      // Mirror into public.users with the caller's own tenant id so company isolation holds.
      const { error: rowErr } = await admin.from('users').upsert({
        id: created.user.id,
        tenant_id: callerTenantId || null,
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
      }, { onConflict: 'id' });
      if (rowErr) {
        // The login exists; report the profile-row issue so the Super Admin can retry the mirror.
        return json({ success: true, data: { id: created.user.id, email, role, branch, profileWarning: rowErr.message } });
      }
      return json({ success: true, data: { id: created.user.id, email, role, branch } });
    }

    if (action === 'reset_password') {
      const targetId = String(payload.userId || '');
      const password = String(payload.password || '');
      if (password.length < 8) return json({ success: false, error: 'Password must be at least 8 characters.' }, 400);
      const t = await loadSameCompanyTarget(targetId);
      if (t.error) return t.error;
      const { error } = await admin.auth.admin.updateUserById(targetId, { password });
      if (error) return json({ success: false, error: error.message }, 400);
      return json({ success: true, data: { id: targetId } });
    }

    if (action === 'update_role') {
      const targetId = String(payload.userId || '');
      const role = CANONICAL_ROLES.includes(payload.role) ? payload.role : null;
      if (!role) return json({ success: false, error: 'Invalid role.' }, 400);
      const t = await loadSameCompanyTarget(targetId);
      if (t.error) return t.error;
      // Protect the last active Super Admin from being demoted.
      if (t.row!.role === 'super_admin' && role !== 'super_admin' && t.row!.status === 'active') {
        if ((await activeSuperAdminCount()) <= 1) {
          return json({ success: false, error: 'You cannot demote the last active Super Admin.' }, 409);
        }
      }
      const { error: upErr } = await admin.from('users').update({ role, title: titleForRole(role), department: deptForRole(role) }).eq('id', targetId);
      if (upErr) return json({ success: false, error: upErr.message }, 400);
      const { data: tu } = await admin.auth.admin.getUserById(targetId);
      await admin.auth.admin.updateUserById(targetId, {
        user_metadata: { ...(tu?.user?.user_metadata || {}), role, title: titleForRole(role), department: deptForRole(role) },
      });
      return json({ success: true, data: { id: targetId, role } });
    }

    if (action === 'update_branch') {
      const targetId = String(payload.userId || '');
      const branch = String(payload.branch || '').trim();
      const t = await loadSameCompanyTarget(targetId);
      if (t.error) return t.error;
      const { error: upErr } = await admin.from('users').update({ branch }).eq('id', targetId);
      if (upErr) return json({ success: false, error: upErr.message }, 400);
      const { data: tu } = await admin.auth.admin.getUserById(targetId);
      await admin.auth.admin.updateUserById(targetId, {
        user_metadata: { ...(tu?.user?.user_metadata || {}), branch },
      });
      return json({ success: true, data: { id: targetId, branch } });
    }

    if (action === 'set_active') {
      const targetId = String(payload.userId || '');
      const active = Boolean(payload.active);
      const t = await loadSameCompanyTarget(targetId);
      if (t.error) return t.error;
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
      if (banErr) return json({ success: false, error: banErr.message }, 400);
      const { error: upErr } = await admin.from('users').update({ status: active ? 'active' : 'inactive' }).eq('id', targetId);
      if (upErr) return json({ success: false, error: upErr.message }, 400);
      return json({ success: true, data: { id: targetId, status: active ? 'active' : 'inactive' } });
    }

    return json({ success: false, error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    return json({ success: false, error: (err as Error)?.message || 'Admin action failed.' }, 500);
  }
});
