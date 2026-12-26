// Fix 10 — D12: the customer-portal Edge Function.
//
// WHY THIS EXISTS
//   A Customer login must see ONLY its own party's data. The whole-company snapshot lives in
//   public.tenant_workspace_state as one JSON row, and the fix-10 migration blocks a Customer login from reading
//   that row at all. So a customer's browser never receives the company snapshot. Instead it calls this function,
//   which reads the snapshot with the SERVICE-ROLE key (server-side), finds the caller's party from the company's
//   customerPartyLinks map (keyed by the caller's own email — it cannot choose another), and returns only that
//   party's slice. Scope is by PARTY ID only (A12), never by name.
//
//   A second, UNAUTHENTICATED path powers the public tracking link (B23): given a per-job random token
//   (public.customer_portal_tokens), it returns ONLY that job's milestones — no money, no documents.
//
// DEPLOY
//   supabase functions deploy customer-portal --no-verify-jwt
//
// SECRETS (auto-provided by Supabase; never in the browser):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY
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
const DEFAULT_DEMO_TENANT_ID = '00000000-0000-0000-0000-000000000001';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}
const sid = (v: unknown) => String(v ?? '').trim();

function workspaceKeyFor(authUser: any, usersRowTenantId?: string | null, demoTenantId?: string | null): string {
  const email = String(authUser?.email || '').toLowerCase();
  if (email.endsWith(DEMO_SUFFIX) || DEMO_EMAILS.includes(email)) return 'INMUN1';
  const trusted = authUser?.app_metadata?.tenantId;
  if (trusted) return String(trusted);
  const created = Date.parse(String(authUser?.created_at || ''));
  if (isNaN(created) || created < LEGACY_CUTOFF) return 'INMUN1';
  if (usersRowTenantId) {
    const t = String(usersRowTenantId);
    return t === DEFAULT_DEMO_TENANT_ID || (demoTenantId && t === String(demoTenantId)) ? 'INMUN1' : t;
  }
  return authUser?.id ? String(authUser.id) : 'INMUN1';
}

// ── the party scope — the SAME rules as src/lib/customerPortalScope.ts (kept in step by hand; see its tests) ──
function jobBelongsToParty(job: any, pid: string): boolean {
  if (!pid) return false;
  return sid(job?.shipperId) === pid || sid(job?.consigneeId) === pid || sid(job?.billToPartyId) === pid;
}
function scopeCustomerPortal(snap: any, pid: string) {
  const shipments = (snap.shipments || []).filter((j: any) => !j?.deleted_at && jobBelongsToParty(j, pid));
  const ids = new Set(shipments.map((j: any) => sid(j.id)));
  const byJob = (r: any) => ids.has(sid(r?.shipmentId)) || ids.has(sid(r?.jobId));
  const invoices = (snap.invoices || []).filter((inv: any) => sid(inv?.billToPartyId) === pid || byJob(inv));
  return {
    partyId: pid,
    shipments,
    hbls: (snap.hbls || []).filter(byJob),
    mbls: (snap.mbls || []).filter(byJob),
    invoices,
    documents: (snap.documents || []).filter(byJob),
    arrivalNotices: (snap.arrivalNotices || []).filter(byJob),
    deliveryOrders: (snap.deliveryOrders || []).filter(byJob),
    firmProfile: snap.firmProfile || null,
  };
}

async function readSnapshot(admin: any, tenantKey: string): Promise<any> {
  const { data } = await admin.from('tenant_workspace_state').select('payload').eq('tenant_id', tenantKey).maybeSingle();
  return data?.payload && typeof data.payload === 'object' ? data.payload : {};
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'Method not allowed' }, 405);

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
  const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  if (!SUPABASE_URL || !SERVICE_KEY || !ANON_KEY) return json({ ok: false, error: 'Portal endpoint not configured.' }, 500);

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

  let body: any;
  try { body = await req.json(); } catch { return json({ ok: false, error: 'Invalid request body.' }, 400); }
  const action = String(body?.action || 'portal');

  // ── PUBLIC path: tracking by token (no sign-in needed). Returns milestones only. ──
  if (action === 'track') {
    const token = sid(body?.token);
    if (!token) return json({ ok: false, error: 'Missing token.' }, 400);
    const { data: row } = await admin.from('customer_portal_tokens').select('tenant_id, shipment_id').eq('token', token).maybeSingle();
    if (!row) return json({ ok: false, error: 'This tracking link is not valid.' }, 404);
    const snap = await readSnapshot(admin, row.tenant_id);
    const job = (snap.shipments || []).find((j: any) => sid(j.id) === sid(row.shipment_id) && !j?.deleted_at);
    if (!job) return json({ ok: false, error: 'This shipment is no longer available.' }, 404);
    return json({
      ok: true,
      jobRef: job.referenceNo || job.id,
      status: job.status, statusLabel: job.statusLabel,
      pol: job.polName, pod: job.fpodName || job.podName, etd: job.etd, eta: job.eta,
      milestones: (job.events || []).map((e: any) => ({ title: e.title, date: e.timestamp, location: e.location })),
    });
  }

  // ── AUTHENTICATED path: the signed-in Customer's own party slice. ──
  const authHeader = req.headers.get('Authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) return json({ ok: false, error: 'Missing authorization token.' }, 401);

  const caller = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: callerAuth, error: callerErr } = await caller.auth.getUser();
  if (callerErr || !callerAuth?.user) return json({ ok: false, error: 'Your session is not valid. Please sign in again.' }, 401);
  const callerUser = callerAuth.user;

  const { data: callerRow } = await admin
    .from('users').select('id, role, status, tenant_id').eq('id', callerUser.id).maybeSingle();
  const callerRole = callerRow?.role || callerUser.app_metadata?.role || '';
  if ((callerRow?.status || 'active') !== 'active') return json({ ok: false, error: 'Your account is deactivated.' }, 403);

  const { data: demoTenant } = await admin.from('tenants').select('id').eq('code', 'INMUN1').maybeSingle();
  const tenantKey = workspaceKeyFor(callerUser, callerRow?.tenant_id, demoTenant?.id);
  const snap = await readSnapshot(admin, tenantKey);

  // the party this customer login may see, from the company's own map (A12). The caller cannot choose another.
  const email = String(callerUser.email || '').toLowerCase();
  const links = (snap.customerPartyLinks || {}) as Record<string, string>;
  const partyId = sid(links[email]);

  // Only a Customer login is scoped here. A staff login reading its own portal preview still goes through the app.
  if (callerRole !== 'customer') return json({ ok: false, error: 'This endpoint serves Customer logins only.' }, 403);
  if (!partyId) return json({ ok: false, error: 'Your login is not linked to a customer yet. Ask the company to link it in Settings > Users.' }, 409);

  if (action === 'create_track_token') {
    // a staff member creates the token; a customer cannot (checked above). Kept here only for completeness: refuse.
    return json({ ok: false, error: 'A customer cannot create tracking links.' }, 403);
  }

  const scope = scopeCustomerPortal(snap, partyId);
  return json({ ok: true, ...scope });
});
