// Fix 13 A2 / G3: the ai-assist Edge Function.
//
// WHY THIS EXISTS
//   Staff drop a shipping document (the line's booking, a shipper's SI, the line's MBL, a vendor bill, a rate sheet) and
//   the fields fill themselves; or they type a question and the app answers it from its own data. Both need Google's
//   Gemini service. The Gemini key must never reach a browser, so this function is the ONLY place that reads it. It also
//   checks who is asking, that the company switched AI on (Settings > AI, off by default) and the monthly limits.
//
// ACTIONS
//   status          is the server key set (yes / no, never the key), the company switch, this month's use and the limits.
//   read_document   { docKind, storagePath } or { docKind, text } -> the fields found, each with how sure it is and the
//                   words it came from. Nothing is saved: a person checks and accepts every field in the app.
//   ask             { contents } -> the model's next step for a typed question: which of the app's fixed read-only
//                   questions to run (in the browser), or the answer. It never sees the database and never writes.
//
// WHAT IT NEVER DOES
//   It never stores or logs a document, its text, a question or an answer. public.ai_usage gets one row per call with
//   who, when, which kind and the token counts. A Customer login is refused.
//
// DEPLOY
//   supabase functions deploy ai-assist --no-verify-jwt        (it checks the login itself, like the other two)
//
// SECRETS
//   GEMINI_API_KEY   (required for reading; a PAID key: supabase secrets set GEMINI_API_KEY=<key>)
//   GEMINI_MODEL     (optional; default gemini-2.5-flash, and Google's named replacement if that model is switched off)
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY are given by Supabase. None of them reaches the browser.
//
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  AI_MAX_BYTES, AI_MAX_PAGES, AI_MAX_TEXT, AI_MESSAGES, AI_MIME_TYPES, DEFAULT_AI_MODEL, REPLACEMENT_AI_MODEL,
  buildGeminiRequest, checkFoundText, cleanAiSettings, isAiDocKind, istMonthStart, pathBelongsTo, pdfPageCount, replyText, replyTokens, validateAiReply,
} from '../_shared/aiSchemas.ts';
import { ASK_MAX_ROUNDS, buildAskRequest, cleanAskContents, readAskReply, roleSeesMoney } from '../_shared/askTools.ts';
import { linkedCompanyMismatch, workspaceKeyFor, accountBlockedReason, trustedRoleFor, LOGIN_CHECK_FAILED } from '../_shared/trustedCompany.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const FILES_BUCKET = 'workspace-files';
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const GEMINI_TIMEOUT_MS = 110_000;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}
const sid = (v: unknown) => String(v ?? '').trim();

function toBase64(bytes: Uint8Array): string {
  let out = '';
  const step = 3 * 8192;
  for (let i = 0; i < bytes.length; i += step) out += btoa(String.fromCharCode(...bytes.subarray(i, i + step)));
  return out;
}

/** The real type of a file by its first bytes (a renamed file is not trusted). '' = not one we read. */
function sniffMime(b: Uint8Array): string {
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'application/pdf';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return '';
}

type GeminiResult = { ok: true; reply: any; model: string } | { ok: false; status: number; model: string };

/**
 * One call to Gemini. Google's error text is never passed on (only its status number is logged). Two retries are built
 * in: the default model has been switched off by Google -> its named replacement; a model that no longer takes the
 * temperature setting -> the same request without it.
 */
async function callGemini(key: string, request: Record<string, any>): Promise<GeminiResult> {
  const chosen = sid(Deno.env.get('GEMINI_MODEL'));
  let model = chosen || DEFAULT_AI_MODEL;
  let body = request;
  let status = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
      });
      status = res.status;
      if (res.ok) return { ok: true, reply: await res.json(), model };
      await res.body?.cancel();
    } catch { status = 0; }
    console.error('ai-assist: Gemini answered with status', status, 'model', model);
    if (status === 404 && !chosen && model === DEFAULT_AI_MODEL) { model = REPLACEMENT_AI_MODEL; continue; }
    if (status === 400 && body.generationConfig?.temperature !== undefined) {
      const { temperature: _t, ...rest } = body.generationConfig;
      body = { ...body, generationConfig: rest };
      continue;
    }
    break;
  }
  return { ok: false, status, model };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'Method not allowed' }, 405);

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
  const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const GEMINI_KEY = sid(Deno.env.get('GEMINI_API_KEY'));
  if (!SUPABASE_URL || !SERVICE_KEY || !ANON_KEY) return json({ ok: false, error: 'AI endpoint not configured.' }, 500);

  let body: any;
  try { body = await req.json(); } catch { return json({ ok: false, error: 'Invalid request body.' }, 400); }
  const action = String(body?.action || '');

  // ── who is asking (the same checks as customer-portal and admin-users) ──
  const bearer = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!bearer) return json({ ok: false, error: 'Missing authorization token.' }, 401);
  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const caller = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${bearer}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: callerAuth, error: callerErr } = await caller.auth.getUser();
  if (callerErr || !callerAuth?.user) return json({ ok: false, error: 'Your session is not valid. Please sign in again.' }, 401);
  const callerUser = callerAuth.user;
  const { data: callerRow, error: callerRowErr } = await admin.from('users').select('id, role, status, deleted_at, tenant_id').eq('id', callerUser.id).maybeSingle();
  if (callerRowErr) return json({ ok: false, error: LOGIN_CHECK_FAILED }, 503);
  const linkError = linkedCompanyMismatch(callerUser, callerRow?.tenant_id);
  if (linkError) return json({ ok: false, error: linkError }, 403);
  // Fix 11 A5: an unknown role is treated as a Customer (least access)
  // Fix 14 S6: a removed or turned-off login is refused here too, by the same shared rule as the other functions.
  const blocked = accountBlockedReason(callerRow);
  if (blocked) return json({ ok: false, error: blocked }, 403);
  const role = trustedRoleFor(callerUser, callerRow);
  if (role === 'customer') return json({ ok: false, error: AI_MESSAGES.staffOnly }, 403);
  const { data: demoTenant } = await admin.from('tenants').select('id').eq('code', 'INMUN1').maybeSingle();
  const tenantKey = workspaceKeyFor(callerUser, callerRow?.tenant_id, demoTenant?.id);
  if (!tenantKey) return json({ ok: false, error: 'Your login is not linked to a company yet.' }, 409);

  // ── the company switch and limits (Settings > AI) ──
  const { data: snapRow, error: snapErr } = await admin.from('tenant_workspace_state').select('ai:payload->aiSettings, roles:payload->customRoles').eq('tenant_id', tenantKey).maybeSingle();
  if (snapErr) return json({ ok: false, error: 'The company settings could not be read. Try again in a moment.' }, 500);
  const settings = cleanAiSettings((snapRow as any)?.ai);

  /** This month's use (IST). A failed call counts only when Google charged tokens for it. null = could not be read. */
  const usedThisMonth = async (what: 'read_document' | 'ask'): Promise<number | null> => {
    let q = admin.from('ai_usage').select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantKey).eq('action', what).gte('created_at', istMonthStart(new Date()).toISOString())
      .or('ok.eq.true,input_tokens.not.is.null');
    if (what === 'ask') q = q.eq('question_start', true);
    const { count, error } = await q;
    return error ? null : Number(count || 0);
  };
  const logUse = async (row: { action: 'read_document' | 'ask'; doc_kind?: string | null; model: string; input: number | null; output: number | null; ok: boolean; question_start?: boolean }) => {
    const { error } = await admin.from('ai_usage').insert({
      tenant_id: tenantKey, user_id: callerUser.id, action: row.action, doc_kind: row.doc_kind ?? null, model: row.model,
      input_tokens: row.input, output_tokens: row.output, ok: row.ok, question_start: row.question_start ?? false,
    });
    if (error) console.error('ai-assist: usage row not saved, code', error.code);
  };

  if (action === 'status') {
    return json({
      ok: true, keySet: Boolean(GEMINI_KEY), on: settings.enabled,
      docsThisMonth: await usedThisMonth('read_document'), questionsThisMonth: await usedThisMonth('ask'),
      monthlyDocLimit: settings.monthlyDocLimit, monthlyAskLimit: settings.monthlyAskLimit,
    });
  }

  if (action === 'read_document') {
    if (!settings.enabled) return json({ ok: false, off: true, error: AI_MESSAGES.off });
    if (!GEMINI_KEY) return json({ ok: false, error: AI_MESSAGES.noKey });
    const docKind = body?.docKind;
    if (!isAiDocKind(docKind)) return json({ ok: false, error: 'Unknown document kind.' }, 400);
    const used = await usedThisMonth('read_document');
    // the limit protects the bill: when the count can't be read, nothing is sent
    if (used === null) return json({ ok: false, error: "This month's AI use could not be read, so nothing was sent. The database update for AI has to be run once." }, 500);
    if (used >= settings.monthlyDocLimit) return json({ ok: false, limit: true, error: AI_MESSAGES.limit(settings.monthlyDocLimit) });

    let input: { text: string } | { mimeType: string; base64: string };
    let sourceText = '';
    const storagePath = sid(body?.storagePath);
    if (storagePath) {
      if (!pathBelongsTo(storagePath, tenantKey)) return json({ ok: false, error: AI_MESSAGES.notYours }, 403);
      const { data: file, error } = await admin.storage.from(FILES_BUCKET).download(storagePath);
      if (error || !file) return json({ ok: false, error: 'The file could not be opened. Upload it again.' }, 404);
      if (file.size > AI_MAX_BYTES) return json({ ok: false, error: AI_MESSAGES.split });
      const bytes = new Uint8Array(await file.arrayBuffer());
      const mimeType = sniffMime(bytes);
      if (!AI_MIME_TYPES.includes(mimeType)) return json({ ok: false, error: AI_MESSAGES.type });
      if (mimeType === 'application/pdf' && pdfPageCount(bytes) > AI_MAX_PAGES) return json({ ok: false, error: AI_MESSAGES.split });
      input = { mimeType, base64: toBase64(bytes) };
    } else {
      sourceText = String(body?.text || '');
      if (!sourceText.trim()) return json({ ok: false, error: 'The document has no text to read.' }, 400);
      if (sourceText.length > AI_MAX_TEXT) return json({ ok: false, error: AI_MESSAGES.split });
      input = { text: sourceText };
    }

    const res = await callGemini(GEMINI_KEY, buildGeminiRequest(docKind, input));
    if (!res.ok) {
      await logUse({ action: 'read_document', doc_kind: docKind, model: res.model, input: null, output: null, ok: false });
      return json({ ok: false, error: AI_MESSAGES.noAnswer });
    }
    const tokens = replyTokens(res.reply);
    let parsed: unknown = null;
    try { parsed = JSON.parse(replyText(res.reply)); } catch { parsed = null; }
    if (!parsed || typeof parsed !== 'object') {
      await logUse({ action: 'read_document', doc_kind: docKind, model: res.model, ...tokens, ok: false });
      return json({ ok: false, error: AI_MESSAGES.noAnswer });
    }
    let fields = validateAiReply(docKind, parsed);
    if (sourceText) fields = checkFoundText(fields, sourceText);
    await logUse({ action: 'read_document', doc_kind: docKind, model: res.model, ...tokens, ok: true });
    return json({ ok: true, docKind, fields, usage: { docsThisMonth: used + 1, limit: settings.monthlyDocLimit } });
  }

  if (action === 'ask') {
    if (!settings.enabled) return json({ ok: false, off: true, error: AI_MESSAGES.askOff });
    if (!GEMINI_KEY) return json({ ok: false, error: AI_MESSAGES.askNoKey });
    const talk = cleanAskContents(body?.contents);
    if (!talk.ok) return json({ ok: false, error: 'The question could not be read. Clear the chat and ask again.' }, 400);
    if (talk.rounds >= ASK_MAX_ROUNDS) return json({ ok: false, error: AI_MESSAGES.askTooLong });
    const used = await usedThisMonth('ask');
    if (used === null) return json({ ok: false, error: "This month's AI use could not be read, so nothing was sent. The database update for AI has to be run once." }, 500);
    if (talk.isQuestion && used >= settings.monthlyAskLimit) return json({ ok: false, limit: true, error: AI_MESSAGES.askLimit(settings.monthlyAskLimit) });
    if (!talk.isQuestion && used > settings.monthlyAskLimit) return json({ ok: false, limit: true, error: AI_MESSAGES.askLimit(settings.monthlyAskLimit) });
    // every round costs tokens: a question has at most 5, so the month can never have more rounds than that
    const { count: rounds, error: roundsErr } = await admin.from('ai_usage').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantKey).eq('action', 'ask').gte('created_at', istMonthStart(new Date()).toISOString());
    if (roundsErr || Number(rounds || 0) >= settings.monthlyAskLimit * ASK_MAX_ROUNDS) return json({ ok: false, limit: true, error: AI_MESSAGES.askLimit(settings.monthlyAskLimit) });

    const seesMoney = roleSeesMoney(role, (snapRow as any)?.roles);
    const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
    const res = await callGemini(GEMINI_KEY, buildAskRequest(talk.contents, seesMoney, today, talk.rounds === ASK_MAX_ROUNDS - 1));
    if (!res.ok) {
      await logUse({ action: 'ask', model: res.model, input: null, output: null, ok: false, question_start: talk.isQuestion });
      return json({ ok: false, error: AI_MESSAGES.askNoAnswer });
    }
    const answer = readAskReply(res.reply, seesMoney);
    await logUse({ action: 'ask', model: res.model, ...replyTokens(res.reply), ok: Boolean(answer), question_start: talk.isQuestion });
    if (!answer) return json({ ok: false, error: AI_MESSAGES.askNoAnswer });
    return json({ ok: true, ...answer, usage: { questionsThisMonth: used + (talk.isQuestion ? 1 : 0), limit: settings.monthlyAskLimit } });
  }

  return json({ ok: false, error: 'Unknown action.' }, 400);
});
