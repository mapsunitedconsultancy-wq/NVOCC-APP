/**
 * Fix 10 D12 — browser client for the customer-portal Edge Function.
 *
 * This file never sees the service-role key. For a signed-in Customer login it forwards the caller's own access
 * token so the server can confirm who is asking; the server returns ONLY that party's slice. For the public
 * tracking link it sends a per-job token with no sign-in and gets back milestones only.
 */
import { supabase, isSupabaseConfigured, functionsBaseUrl } from './supabase';
import { plainDbError } from '../lib/dbResult';
import { writeNotProved } from './writeProof';

export interface PortalSlice {
  ok: boolean;
  error?: string;
  partyId?: string;
  shipments?: any[];
  hbls?: any[];
  mbls?: any[];
  invoices?: any[];
  documents?: any[];
  arrivalNotices?: any[];
  deliveryOrders?: any[];
  managedContainers?: any[];
  sailings?: any[];
  shippingInstructions?: any[];
  parties?: any[];
  shipmentIds?: string[];
  tracking?: Record<string, any>;
  /** Fix 13 F4: per job, what is pending and the free time left (for the status report) */
  dsr?: Record<string, any>;
  firmProfile?: any;
}

export interface PublicTrackResult {
  ok: boolean;
  error?: string;
  jobRef?: string;
  status?: string;
  statusLabel?: string;
  pol?: string;
  pod?: string;
  etd?: string;
  eta?: string;
  /** Fix 11 A7: the real arrival date (DD-MMM-YYYY), never the ETA */
  arrivedDate?: string;
  milestones?: Array<{ title: string; date?: string; location?: string }>;
}

export function isPortalApiAvailable(): boolean {
  return isSupabaseConfigured && !!supabase;
}

async function callPortal(action: string, extra: Record<string, unknown> = {}): Promise<any> {
  if (!isPortalApiAvailable() || !supabase) return { ok: false, error: 'The customer portal needs the online workspace.' };
  let token = '';
  try { const { data } = await supabase.auth.getSession(); token = data?.session?.access_token || ''; } catch { /* ignore */ }
  if (!token) return { ok: false, error: 'Your session has expired. Please sign in again.' };
  try {
    const res = await fetch(`${functionsBaseUrl()}/customer-portal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action, ...extra }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.ok === false) return { ok: false, error: json?.error || `Portal request failed (HTTP ${res.status}).`, status: res.status };
    return { ok: true, ...json };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error contacting the portal endpoint.' };
  }
}

/** The signed-in Customer's own party slice (jobs, B/Ls, invoices, documents, DOs, containers, sailings, tracking). */
export async function fetchCustomerPortalSlice(): Promise<PortalSlice> {
  return callPortal('portal');
}

/**
 * Fix 11 A8: a customer's file goes to the company's portal folder through a one-time signed upload link the server
 * makes (a Customer login has no Storage access of its own).
 */
export async function uploadPortalFile(file: Blob & { name: string }, mimeType: string): Promise<{ ok: true; storagePath: string } | { ok: false; error: string }> {
  const link = await callPortal('upload_url', { fileName: file.name, sizeBytes: file.size, mimeType });
  if (!link.ok) return { ok: false, error: link.error };
  try {
    const { error } = await (supabase as any).storage.from('workspace-files').uploadToSignedUrl(link.storagePath, link.token, file, { contentType: mimeType });
    if (error) return { ok: false, error: error.message };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'network error' };
  }
  return { ok: true, storagePath: link.storagePath };
}

/** Fix 11 A8: the server adds the customer's document to the company workspace; ok only once it is saved there. */
export async function submitPortalDocument(record: Record<string, unknown>): Promise<{ ok: true; record: any } | { ok: false; error: string }> {
  const r = await callPortal('submit_document', { record });
  return r.ok ? { ok: true, record: r.record } : { ok: false, error: r.error };
}

/** Fix 11 A8: the server numbers and saves the customer's shipping instruction; ok only once it is saved there. */
export async function submitPortalShippingInstruction(record: Record<string, unknown>): Promise<{ ok: true; record: any } | { ok: false; error: string }> {
  const r = await callPortal('submit_si', { record });
  return r.ok ? { ok: true, record: r.record } : { ok: false, error: r.error };
}

/** Public tracking (B23): milestones only, for an outsider holding a per-job link token. No sign-in. */
export async function fetchPublicTracking(token: string): Promise<PublicTrackResult> {
  if (!isPortalApiAvailable()) return { ok: false, error: 'Tracking needs the online workspace.' };
  try {
    const res = await fetch(`${functionsBaseUrl()}/customer-portal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'track', token }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.ok === false) return { ok: false, error: json?.error || 'This tracking link is not valid.' };
    return { ok: true, ...json };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error.' };
  }
}

/**
 * Staff action (B23 re-enable): mint a per-job public tracking token and store it. The company-scoped RLS lets a
 * staff login insert; a customer cannot. Returns the shareable token (append it to the public tracking URL).
 */
export async function createOrGetTrackingToken(tenantKey: string, shipmentId: string): Promise<{ ok: boolean; token?: string; error?: string }> {
  if (!isPortalApiAvailable() || !supabase) return { ok: false, error: 'Tracking links need the online workspace.' };
  try {
    const existing = await supabase.from('customer_portal_tokens').select('token').eq('tenant_id', tenantKey).eq('shipment_id', shipmentId).maybeSingle();
    // Fix 14 S9: a failed read is not "no link yet" (it used to go on and try to make a second one)
    if (existing.error) return { ok: false, error: plainDbError(existing.error, 'the tracking link', 'load').message };
    if (existing.data?.token) return { ok: true, token: existing.data.token };
    // R6: a real random token only (never Math.random)
    if (!(globalThis.crypto as any)?.randomUUID) return { ok: false, error: 'This browser cannot make a secure tracking link. Use a current browser.' };
    const token = crypto.randomUUID().replace(/-/g, '');
    const ins = await supabase.from('customer_portal_tokens').insert({ tenant_id: tenantKey, shipment_id: shipmentId, token }).select('token').maybeSingle();
    if (ins.error) return { ok: false, error: plainDbError(ins.error, 'the tracking link', 'save').message };
    // Fix 14 S5: only a link the server really stored is handed out; an unsaved one would open nothing for the customer
    if (ins.data?.token !== token) return { ok: false, error: writeNotProved('The tracking link was not saved. Try again.').message };
    return { ok: true, token };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Could not create a tracking link.' };
  }
}
