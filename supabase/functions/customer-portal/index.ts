// Fix 10 D12 / Fix 11 A7-A8: the customer-portal Edge Function.
//
// WHY THIS EXISTS
//   A Customer login must see ONLY its own party's data. The whole-company snapshot lives in
//   public.tenant_workspace_state as one JSON row, and fix10.sql / fix11.sql block a Customer login from reading it
//   (and from parties, the audit log and the company files bucket). So a customer's browser never receives the company
//   snapshot. It calls this function instead, which reads the snapshot with the SERVICE-ROLE key (server-side), finds the
//   caller's party from the company's customerPartyLinks map (keyed by the caller's own email — it cannot choose another),
//   and returns only that party's slice.
//
//   The slice is made by buildCustomerPortalSlice — the SAME code the app has (src/lib/customerPortalScope.ts), bundled
//   into ../_shared/portalScope.bundle.js by scripts/build-portal-scope.mjs. src/lib/fix11-a.test.ts checks the bundle is
//   exactly what the current source makes, so the server and the app can never drift apart.
//
// ACTIONS
//   track             (no sign-in) public tracking link: only that job's milestones, shown status and real arrival date.
//   portal            (Customer)   the customer's own slice; document files come with short-lived signed links.
//   upload_url        (Customer)   a one-time signed upload link into <company>/portal/<partyId>/ (Storage is closed to them).
//   submit_document   (Customer)   adds the uploaded document to the company workspace (server-side, version-checked).
//   submit_si         (Customer)   adds a shipping instruction, numbered from the company's server SI series.
//
// DEPLOY
//   supabase functions deploy customer-portal --no-verify-jwt
//
// SECRETS (auto-provided by Supabase; never in the browser):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY
//
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  appendCustomerSubmission,
  buildCustomerPortalSlice,
  partyIdForCustomer,
  planSeries,
  publicTrackingForSnapshot,
} from '../_shared/portalScope.bundle.js';
// Fix 12 S5 / S2: the one "which company" rule (same order as the app and public.current_workspace_key()), and the
// check that a login's trusted company matches its users row.
import { linkedCompanyMismatch, workspaceKeyFor, accountBlockedReason, trustedRoleFor, LOGIN_CHECK_FAILED } from '../_shared/trustedCompany.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const FILES_BUCKET = 'workspace-files';
const SIGNED_SECONDS = 600;
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}
const sid = (v: unknown) => String(v ?? '').trim();
const safeName = (name: string) => (String(name || 'file').trim().replace(/[\\/]+/g, '_').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_+/g, '_').replace(/^[._]+/, '') || 'file').slice(0, 120);

async function readSnapshot(admin: any, tenantKey: string): Promise<{ payload: any; version: number | null }> {
  const { data, error } = await admin.from('tenant_workspace_state').select('payload, version').eq('tenant_id', tenantKey).maybeSingle();
  // Fix 14 S9: a failed read used to look like an EMPTY company, so a customer was told "not linked to a customer yet"
  if (error) throw new Error(`snapshot read failed, code ${error.code || 'none'}`);
  return {
    payload: data?.payload && typeof data.payload === 'object' ? data.payload : {},
    version: data ? Number(data.version ?? 1) : null,
  };
}

/** Signed links for the files a customer may open (they cannot read Storage themselves). */
async function signFiles(admin: any, docs: any[]): Promise<any[]> {
  const out: any[] = [];
  for (const d of docs || []) {
    const path = sid(d?.file?.storagePath);
    if (!path) { out.push(d); continue; }
    const { data } = await admin.storage.from(FILES_BUCKET).createSignedUrl(path, SIGNED_SECONDS);
    out.push({ ...d, file: { ...d.file, signedUrl: data?.signedUrl || '' } });
  }
  return out;
}

/** The company profile a customer needs (name, address, GSTIN, banks / UPI for paying); images as signed links. */
async function portalFirmProfile(admin: any, fp: any): Promise<any> {
  if (!fp || typeof fp !== 'object') return null;
  const out: any = { ...fp };
  for (const k of ['logoPath', 'letterheadPath', 'sealPath', 'signaturePath']) {
    const path = sid(fp[k]);
    if (!path) continue;
    const { data } = await admin.storage.from(FILES_BUCKET).createSignedUrl(path, SIGNED_SECONDS);
    out[`${k.replace(/Path$/, '')}SignedUrl`] = data?.signedUrl || '';
  }
  return out;
}

async function writeAudit(admin: any, tenantKey: string, row: { eventId: string; user: any; action: string; entityId: string; details: string }) {
  try {
    const { error } = await admin.from('tenant_audit_events').insert({
      tenant_id: tenantKey,
      event_id: row.eventId,
      user_name: row.user?.email || 'Customer',
      user_id: row.user?.id || null,
      user_role: 'customer',
      action: row.action,
      module: 'Customer Portal',
      entity_id: row.entityId,
      details: row.details,
      source: 'customer-portal',
    });
    if (error) console.error('customer-portal: the audit row was not saved, code', error.code, error.message);
  } catch (e) {
    // The customer's record itself IS saved (that happened before this call), so the action is not undone. The missing
    // history row is written to the function log so it can be found, instead of disappearing without trace.
    console.error('customer-portal: the audit row was not saved:', String((e as any)?.message || e));
  }
}

/**
 * Append one record to the snapshot with the same compare-and-swap rule as the app: update only if the version is the
 * one just read, and move it on by one. A colleague's save in between -> read again and retry (up to 5 times).
 */
async function appendWithRetry(
  admin: any,
  tenantKey: string,
  makeSnapshot: (payload: any) => Promise<{ ok: true; snapshot: any; record: any } | { ok: false; error: string; status?: number }>,
): Promise<{ ok: true; record: any; version: number } | { ok: false; error: string; status: number }> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const cur = await readSnapshot(admin, tenantKey);
    if (cur.version === null) return { ok: false, error: 'The company workspace has not been saved yet. Please contact the company.', status: 409 };
    const res = await makeSnapshot(cur.payload);
    if (!res.ok) return { ok: false, error: res.error, status: res.status || 400 };
    const nextVersion = cur.version + 1;
    const { data, error } = await admin
      .from('tenant_workspace_state')
      .update({ payload: res.snapshot, version: nextVersion, updated_at: new Date().toISOString() })
      .eq('tenant_id', tenantKey)
      .eq('version', cur.version)
      .select('version');
    if (error) return { ok: false, error: `Not saved: ${error.message}`, status: 500 };
    if (Array.isArray(data) && data.length === 1) return { ok: true, record: res.record, version: Number(data[0].version) };
    // someone saved in between: read again
  }
  return { ok: false, error: 'The company workspace is busy. Please try again in a moment.', status: 409 };
}

Deno.serve(async (req: Request) => {
  try {
    return await handle(req);
  } catch (e) {
    console.error('customer-portal:', (e as Error)?.message || e);
    return json({ ok: false, error: 'The portal could not read the company data just now. Try again in a moment.' }, 503);
  }
});

async function handle(req: Request): Promise<Response> {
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

  // ── PUBLIC path: tracking by token (no sign-in needed). Milestones, shown status and real arrival date only. ──
  if (action === 'track') {
    const token = sid(body?.token);
    if (!token) return json({ ok: false, error: 'Missing token.' }, 400);
    const { data: row, error: tokenErr } = await admin.from('customer_portal_tokens').select('tenant_id, shipment_id').eq('token', token).maybeSingle();
    // Fix 14 S9: a database hiccup is not "this link is not valid"
    if (tokenErr) return json({ ok: false, error: 'Tracking could not be read just now. Try again in a moment.' }, 503);
    if (!row) return json({ ok: false, error: 'This tracking link is not valid.' }, 404);
    const { payload } = await readSnapshot(admin, row.tenant_id);
    const view = publicTrackingForSnapshot(payload, row.shipment_id);
    if (!view.found) return json({ ok: false, error: 'This shipment is no longer available.' }, 404);
    return json({ ok: true, ...view });
  }

  // ── AUTHENTICATED path: the signed-in Customer's own party. ──
  const authHeader = req.headers.get('Authorization') || '';
  const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!bearer) return json({ ok: false, error: 'Missing authorization token.' }, 401);

  const caller = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${bearer}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: callerAuth, error: callerErr } = await caller.auth.getUser();
  if (callerErr || !callerAuth?.user) return json({ ok: false, error: 'Your session is not valid. Please sign in again.' }, 401);
  const callerUser = callerAuth.user;

  const { data: callerRow, error: callerRowErr } = await admin
    .from('users').select('id, role, status, deleted_at, tenant_id').eq('id', callerUser.id).maybeSingle();
  if (callerRowErr) return json({ ok: false, error: LOGIN_CHECK_FAILED }, 503);
  // Fix 12 S2: a login whose trusted company (app_metadata) differs from its own users row is refused BEFORE the row's
  // company or role is used.
  const linkError = linkedCompanyMismatch(callerUser, callerRow?.tenant_id);
  if (linkError) return json({ ok: false, error: linkError }, 403);
  // Fix 11 A5: an unknown role is treated as a Customer (least access), the same rule as current_user_role()
  // Fix 14 S6: one shared rule for "may this login work at all" — a removed login (public.users.deleted_at, a column
  // nothing used to read) and a turned-off login are both refused, here and in admin-users, the app and SQL.
  const blocked = accountBlockedReason(callerRow);
  if (blocked) return json({ ok: false, error: blocked }, 403);
  const callerRole = trustedRoleFor(callerUser, callerRow);
  if (callerRole !== 'customer') return json({ ok: false, error: 'This endpoint serves Customer logins only.' }, 403);

  const { data: demoTenant } = await admin.from('tenants').select('id').eq('code', 'INMUN1').maybeSingle();
  const tenantKey = workspaceKeyFor(callerUser, callerRow?.tenant_id, demoTenant?.id);
  if (!tenantKey) return json({ ok: false, error: 'Your login is not linked to a company yet.' }, 409);
  const { payload: snap } = await readSnapshot(admin, tenantKey);

  // the party this customer login may see, from the company's own map (A12). The caller cannot choose another.
  const partyId = partyIdForCustomer(snap.customerPartyLinks, callerUser.email);
  if (!partyId) return json({ ok: false, error: 'Your login is not linked to a customer yet. Ask the company to link it in Settings > Users.' }, 409);

  if (action === 'portal') {
    const slice = buildCustomerPortalSlice(snap, partyId);
    return json({
      ...slice,
      documents: await signFiles(admin, slice.documents),
      firmProfile: await portalFirmProfile(admin, snap.firmProfile),
    });
  }

  if (action === 'upload_url') {
    const fileName = safeName(sid(body?.fileName));
    const size = Number(body?.sizeBytes) || 0;
    if (!(size > 0) || size > MAX_UPLOAD_BYTES) return json({ ok: false, error: 'The file must be between 1 byte and 20 MB.' }, 400);
    const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
    const path = `${tenantKey}/portal/${partyId}/${stamp}-${crypto.randomUUID().slice(0, 8)}-${fileName}`;
    const { data, error } = await admin.storage.from(FILES_BUCKET).createSignedUploadUrl(path);
    if (error || !data?.token) return json({ ok: false, error: `The upload could not start: ${error?.message || 'no link'}.` }, 500);
    return json({ ok: true, storagePath: path, token: data.token });
  }

  if (action === 'submit_document' || action === 'submit_si') {
    const kind = action === 'submit_document' ? 'document' : 'shipping_instruction';
    const nowIso = new Date().toISOString();
    const newId = crypto.randomUUID();
    // Fix 14 S5: a document is recorded only when its file is really in storage (the browser's word is not proof).
    if (kind === 'document') {
      const path = sid(body?.record?.file?.storagePath);
      if (path) {
        const cut = path.lastIndexOf('/');
        if (!path.startsWith(`${tenantKey}/portal/${partyId}/`)) return json({ ok: false, error: 'That file does not belong to your account. Choose the file again.' }, 403);
        const { data: found, error: findErr } = await admin.storage.from(FILES_BUCKET).list(path.slice(0, cut), { search: path.slice(cut + 1), limit: 5 });
        const size = Number((found || []).find((f: any) => f.name === path.slice(cut + 1))?.metadata?.size) || 0;
        if (findErr) return json({ ok: false, error: "We couldn't check your file just now. Please try again in a minute." }, 503);
        const sent = Number(body?.record?.file?.sizeBytes) || 0;
        if (!size || (sent && sent !== size)) return json({ ok: false, error: 'The file did not arrive completely. Please choose it and send it again.' }, 409);
      }
    }
    // Fix 14 S7: one instruction takes one number. It used to be taken inside the retry (a second try took a second number)
    // and before the instruction was checked (a refused one left a hole in the series).
    let siNumber = '';
    const res = await appendWithRetry(admin, tenantKey, async payload => {
      const ctx = { newId, nowIso, uploadedBy: `${callerUser.email || 'Customer'} (Portal)`, workspaceKey: tenantKey };
      if (kind === 'shipping_instruction' && !siNumber) {
        const check = appendCustomerSubmission(JSON.parse(JSON.stringify(payload)), partyId, kind, body?.record || {}, { ...ctx, siNumber: 'CHECK' });
        if (!check.ok) return { ok: false, error: check.error, status: 403 };
        // the SI number comes from the company's server series (fix11.sql), the same series staff use
        const plan = planSeries('SI', nowIso.slice(0, 10), {
          cfg: payload.numberingConfig || {},
          legacy: tenantKey === 'INMUN1',
          used: (Array.isArray(payload.shippingInstructions) ? payload.shippingInstructions : []).map((s: any) => s?.siNumber || ''),
        });
        if (!plan.ok) return { ok: false, error: 'The company has not set its document prefix yet. Please contact the company.', status: 409 };
        const { data: seq, error: seqErr } = await admin.rpc('allocate_doc_number_service', {
          p_tenant_id: tenantKey, p_doc_type: 'SI', p_fy: plan.fy, p_prefix: plan.counterPrefix, p_seed_max: plan.seedMax,
        });
        if (seqErr || !(Number(seq) > 0)) return { ok: false, error: `The SI number could not be issued: ${seqErr?.message || 'no number'}.`, status: 500 };
        siNumber = plan.format(Number(seq));
      }
      const r = appendCustomerSubmission(payload, partyId, kind, body?.record || {}, { ...ctx, siNumber });
      return r.ok ? r : { ok: false, error: r.error, status: 403 };
    });
    if (!res.ok) return json({ ok: false, error: res.error }, res.status);
    await writeAudit(admin, tenantKey, {
      eventId: `portal-${newId}`,
      user: callerUser,
      action: kind === 'document' ? 'Customer uploaded a document' : 'Customer sent a shipping instruction',
      entityId: kind === 'document' ? sid(res.record.shipmentId) : sid(res.record.siNumber),
      details: kind === 'document'
        ? `${res.record.fileName} (${res.record.category}) for job ${res.record.shipmentId}`
        : `${res.record.siNumber}${res.record.matchedShipmentId ? ` for job ${res.record.matchedShipmentId}` : ''}`,
    });
    return json({ ok: true, record: res.record, version: res.version });
  }

  return json({ ok: false, error: 'Unknown action.' }, 400);
}
