/**
 * Fix 10 D12 — browser client for the customer-portal Edge Function.
 *
 * This file never sees the service-role key. For a signed-in Customer login it forwards the caller's own access
 * token so the server can confirm who is asking; the server returns ONLY that party's slice. For the public
 * tracking link it sends a per-job token with no sign-in and gets back milestones only.
 */
import { supabase, isSupabaseConfigured } from './supabase';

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
  milestones?: Array<{ title: string; date?: string; location?: string }>;
}

export function isPortalApiAvailable(): boolean {
  return isSupabaseConfigured && !!supabase;
}

function functionsBaseUrl(): string {
  const url =
    (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_SUPABASE_URL) || '';
  return String(url).replace(/\/+$/, '') + '/functions/v1';
}

/** The signed-in Customer's own party slice (jobs, B/Ls, invoices, documents, DOs). */
export async function fetchCustomerPortalSlice(): Promise<PortalSlice> {
  if (!isPortalApiAvailable() || !supabase) return { ok: false, error: 'The customer portal needs the online workspace.' };
  let token = '';
  try { const { data } = await supabase.auth.getSession(); token = data?.session?.access_token || ''; } catch { /* ignore */ }
  if (!token) return { ok: false, error: 'Your session has expired. Please sign in again.' };
  try {
    const res = await fetch(`${functionsBaseUrl()}/customer-portal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'portal' }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.ok === false) return { ok: false, error: json?.error || `Portal request failed (HTTP ${res.status}).` };
    return { ok: true, ...json };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error contacting the portal endpoint.' };
  }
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
    if (existing.data?.token) return { ok: true, token: existing.data.token };
    const token = (crypto as any)?.randomUUID ? crypto.randomUUID().replace(/-/g, '') : `${Date.now()}${Math.random().toString(36).slice(2)}`;
    const ins = await supabase.from('customer_portal_tokens').insert({ tenant_id: tenantKey, shipment_id: shipmentId, token }).select('token').maybeSingle();
    if (ins.error) return { ok: false, error: ins.error.message };
    return { ok: true, token: ins.data?.token || token };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Could not create a tracking link.' };
  }
}
