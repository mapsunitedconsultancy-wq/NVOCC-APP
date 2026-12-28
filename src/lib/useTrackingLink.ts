import { useEffect, useState } from 'react';
import { createOrGetTrackingToken } from '../services/customerPortalService';
import { getStoredWorkspaceOwner } from './tenantWorkspace';

/**
 * Fix 14 S1: the ONE customer tracking link of a job: a random address the server knows, showing milestones only. A link
 * made from the job number, or to a staff page, opens nothing for a customer, so nothing hands those out any more.
 */
const known = new Map<string, string>();
export async function jobTrackingToken(jobId: string): Promise<{ token?: string; error?: string }> {
  const owner = getStoredWorkspaceOwner(); const key = `${owner}|${jobId}`;
  if (!jobId) return { error: 'This record is not on a job yet, so it has no tracking link.' };
  if (known.has(key)) return { token: known.get(key) };
  const made = await createOrGetTrackingToken(owner, jobId);
  if (!made.ok || !made.token) return { error: made.error || 'The tracking link could not be made. Try again.' };
  known.set(key, made.token);
  return { token: made.token };
}
export const trackingUrlOf = (token: string): string => `${window.location.origin}/tracking/${encodeURIComponent(token)}`;
/** The job's tracking code for a message being written now; '' until the server has answered (the "Track" line is left out). */
export function useJobTrackingToken(jobId?: string): string {
  const [got, setGot] = useState<{ jobId: string; token: string }>({ jobId: '', token: '' });
  useEffect(() => {
    if (!jobId) return undefined;
    let alive = true;
    void jobTrackingToken(jobId).then(r => { if (alive) setGot({ jobId, token: r.token || '' }); });
    return () => { alive = false; };
  }, [jobId]);
  return jobId && got.jobId === jobId ? got.token : '';
}
