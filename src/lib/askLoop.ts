/**
 * Fix 13 G4: one typed question. The server says which questions to run (or gives the answer), the browser runs them and
 * sends back only their small results: at most 5 rounds. The "Based on" links are built here, from the results.
 */
import { ASK_MAX_QUESTION, ASK_MAX_ROUNDS, type AskContent } from '../../supabase/functions/_shared/askTools';
import type { AskStepResult } from '../services/aiAssistService';
import { resultForModel, type AskLink, type AskResult } from './askTools';

export interface AskDeps {
  step: (contents: AskContent[], signal?: AbortSignal) => Promise<AskStepResult>;
  run: (name: string, args: Record<string, unknown>) => Promise<AskResult>;
  onProgress?: (text: string) => void;
  signal?: AbortSignal;
}
export type AskOutcome =
  | { ok: true; text: string; basedOn: AskLink[]; history: AskContent[]; rounds: number }
  | { ok: false; error: string; off?: boolean; cancelled?: boolean; history: AskContent[]; rounds: number };

/** The records behind an answer, from the tool results only; those the answer names come first. */
export function basedOnLinks(results: AskResult[], answer = ''): AskLink[] {
  const seen = new Map<string, AskLink>();
  for (const r of results) for (const row of r.rows) if (row.link) { const k = `${row.link.view}|${row.link.param || ''}|${row.link.label}`; if (!seen.has(k)) seen.set(k, row.link); }
  const named = (l: AskLink) => (answer.includes(l.label) ? 0 : 1);
  return [...seen.values()].map((l, i) => ({ l, i })).sort((a, b) => named(a.l) - named(b.l) || a.i - b.i).map(x => x.l);
}

/** Only the last few questions go along, so a long chat stays small. */
export function trimHistory(history: AskContent[], keep = 4): AskContent[] {
  const starts = history.flatMap((c, i) => (c.role === 'user' && c.parts.some(p => p.text) ? [i] : []));
  return starts.length > keep ? history.slice(starts[starts.length - keep]) : history;
}

export async function askQuestion(question: string, history: AskContent[], deps: AskDeps): Promise<AskOutcome> {
  const before = trimHistory(history); let contents: AskContent[] = [...before, { role: 'user', parts: [{ text: question.trim().slice(0, ASK_MAX_QUESTION) }] }];
  const results: AskResult[] = [];
  for (let round = 1; round <= ASK_MAX_ROUNDS; round++) {
    deps.onProgress?.(round === 1 ? 'Reading your question…' : 'Putting the answer together…');
    const r = await deps.step(contents, deps.signal);
    // a question that failed is left out of the chat, so the next one starts clean
    if (!r.ok) return { ok: false, error: r.error || 'The question could not be answered.', off: r.off, cancelled: r.cancelled, history: before, rounds: round };
    if (r.type === 'answer') return { ok: true, text: r.text, basedOn: basedOnLinks(results, r.text), history: [...contents, r.content], rounds: round };
    if (round === ASK_MAX_ROUNDS) break;
    deps.onProgress?.('Looking in your records…');
    const parts: AskContent['parts'] = [];
    for (const c of r.calls) { const res = await deps.run(c.name, c.args); results.push(res); parts.push({ functionResponse: { ...(c.id ? { id: c.id } : {}), name: c.name, response: resultForModel(res) } }); }
    if (deps.signal?.aborted) return { ok: false, error: 'Cancelled.', cancelled: true, history: before, rounds: round };
    contents = [...contents, r.content, { role: 'user', parts }];
  }
  return { ok: false, error: 'That question needs too many steps. Ask for one thing at a time.', history: before, rounds: ASK_MAX_ROUNDS };
}
