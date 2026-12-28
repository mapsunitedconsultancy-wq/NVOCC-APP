/** Fix 13 A5: the company's AI switch and monthly limits (snapshot key aiSettings). Used by the app and by ai-assist. */
export const DEFAULT_DOC_LIMIT = 300;
export const DEFAULT_ASK_LIMIT = 500;

export interface AiSettings { enabled?: boolean; monthlyDocLimit?: number; monthlyAskLimit?: number }
export function cleanAiSettings(raw: unknown): Required<AiSettings> {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as AiSettings;
  const lim = (v: unknown, dflt: number) => { const x = Number(v); return v !== undefined && v !== null && v !== '' && Number.isFinite(x) && x >= 0 ? Math.floor(x) : dflt; };
  return { enabled: r.enabled === true, monthlyDocLimit: lim(r.monthlyDocLimit, DEFAULT_DOC_LIMIT), monthlyAskLimit: lim(r.monthlyAskLimit, DEFAULT_ASK_LIMIT) };
}
