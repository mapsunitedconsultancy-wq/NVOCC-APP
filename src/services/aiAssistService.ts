/**
 * Fix 13 A3: browser client for the ai-assist Edge Function (AI reading and typed questions).
 * The Gemini key is on the server only; this file sends the signed-in person's own access token, like
 * customerPortalService.ts. Without an online workspace (local development) it answers { ok: false, off: true }.
 */
import { supabase, isSupabaseConfigured } from './supabase';
import type { AskContent, AskReply } from '../../supabase/functions/_shared/askTools';
import type { AiDocKind, AiFields } from '../../supabase/functions/_shared/aiSchemas';

export interface AiStatus {
  ok: boolean;
  off?: boolean;
  error?: string;
  /** Is the AI key set on the server (yes / no only). */
  keySet?: boolean;
  /** The company switch in Settings > AI. */
  on?: boolean;
  docsThisMonth?: number | null;
  questionsThisMonth?: number | null;
  monthlyDocLimit?: number;
  monthlyAskLimit?: number;
}
export type AiReadResult =
  | { ok: true; docKind: AiDocKind; fields: AiFields; usage?: { docsThisMonth: number; limit: number } }
  | { ok: false; off?: boolean; limit?: boolean; cancelled?: boolean; error?: string };

function functionsBaseUrl(): string {
  const url = (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_SUPABASE_URL) || '';
  return String(url).replace(/\/+$/, '') + '/functions/v1';
}

const NO_ANSWER: Record<string, string> = { ask: "The AI service didn't answer. Try again, or use the buttons above." };

async function callAi(action: string, extra: Record<string, unknown> = {}, signal?: AbortSignal): Promise<any> {
  if (!isSupabaseConfigured || !supabase) return { ok: false, off: true, error: 'AI needs the online workspace.' };
  let token = '';
  try { const { data } = await supabase.auth.getSession(); token = data?.session?.access_token || ''; } catch { /* ignore */ }
  if (!token) return { ok: false, error: 'Your session has expired. Please sign in again.' };
  try {
    const res = await fetch(`${functionsBaseUrl()}/ai-assist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action, ...extra }),
      signal,
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 404 && !json?.error) return { ok: false, error: 'The AI function is not deployed yet.' };
    if (!res.ok || json?.ok !== true) return { ...json, ok: false, error: json?.error || NO_ANSWER[action] || "The AI service didn't answer. Try again, or type the fields." };
    return json;
  } catch (err: any) {
    if (err?.name === 'AbortError') return { ok: false, cancelled: true, error: 'Cancelled.' };
    return { ok: false, error: 'The AI service could not be reached. Check the internet connection and try again.' };
  }
}

export async function aiStatus(): Promise<AiStatus> { return callAi('status'); }

export async function readDocument(docKind: AiDocKind, source: { storagePath: string } | { text: string }, signal?: AbortSignal): Promise<AiReadResult> {
  return callAi('read_document', { docKind, ...source }, signal);
}

export type AskStepResult = ({ ok: true; usage?: { questionsThisMonth: number; limit: number } } & AskReply) | { ok: false; off?: boolean; limit?: boolean; cancelled?: boolean; error?: string };
/** Fix 13 G3: one round of a typed question. The conversation goes up; the next step (tools to run here, or the answer) comes back. */
export async function askStep(contents: AskContent[], signal?: AbortSignal): Promise<AskStepResult> {
  return callAi('ask', { contents }, signal);
}
