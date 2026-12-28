/** Fix 14 N1: "open this job on that tab" (from search, Today, the reports). The job page takes the request once. */
export type JobTab = 'overview' | 'containers' | 'documents' | 'timeline' | 'charges' | 'communication' | 'notes' | 'audit' | 'doccheck';
let wanted: { jobId: string; tab: JobTab } | null = null;
const listeners = new Set<() => void>();
export function requestJobTab(jobId: string, tab: JobTab): void { wanted = { jobId, tab }; listeners.forEach(l => l()); }
/** The tab asked for this job, once; null when nothing (or another job) was asked. */
export function takeJobTab(jobId: string): JobTab | null { if (!wanted || wanted.jobId !== jobId) return null; const t = wanted.tab; wanted = null; return t; }
export function onJobTabRequest(l: () => void): () => void { listeners.add(l); return () => { listeners.delete(l); }; }
