/**
 * Tenant workspace helpers.
 *
 * - The DEMO workspace is "INMUN1". It is the only workspace that loads the built-in sample records.
 * - Every NEW sign-up gets its own tenant id (a UUID saved inside its firm profile when onboarding finishes).
 *   A workspace whose owner is not INMUN1 always starts completely empty.
 * - Accounts created before this change have no tenant id and keep working as INMUN1 (nothing moves).
 */

export const DEMO_TENANT_KEY = 'INMUN1';
export const WORKSPACE_OWNER_KEY = 'maps_workspace_owner';

const isBrowser = typeof window !== 'undefined' && typeof localStorage !== 'undefined';

/** Which workspace the data held in this browser belongs to. Legacy browsers = demo workspace. */
export function getStoredWorkspaceOwner(): string {
  if (!isBrowser) return DEMO_TENANT_KEY;
  try {
    return localStorage.getItem(WORKSPACE_OWNER_KEY) || DEMO_TENANT_KEY;
  } catch {
    return DEMO_TENANT_KEY;
  }
}

/** True when the workspace in this browser belongs to a new (non-demo) tenant: it must start empty. */
export function isNewTenantWorkspace(): boolean {
  return getStoredWorkspaceOwner() !== DEMO_TENANT_KEY;
}

/** Single place that decides the tenant key used for Supabase saves, audit logs and number series. */
export function resolveTenantKey(firm?: { tenantId?: string } | null): string {
  return (firm && firm.tenantId) || DEMO_TENANT_KEY;
}

/** Owner of the workspace for a signed-in Supabase user. Demo logins (@mapsfreight.com) are always INMUN1. */
export function workspaceOwnerForUser(authUser: any): string {
  const email = String(authUser?.email || '').toLowerCase();
  if (email.endsWith('@mapsfreight.com')) return DEMO_TENANT_KEY;
  return resolveTenantKey(authUser?.user_metadata?.firm);
}

/** Browser keys that hold business records of ONE workspace. */
const WORKSPACE_DATA_KEYS = [
  'maps_agent_tx', 'maps_an_clauses', 'maps_approval_requests', 'maps_arrival_notices', 'maps_audit',
  'maps_cc_invoices', 'maps_cha_jobs', 'maps_charge_master_v1', 'maps_comms', 'maps_delivery_orders',
  'maps_dg_shipments', 'maps_docs', 'maps_egm_filings', 'maps_hbls', 'maps_igm_records', 'maps_invoices_v3',
  'maps_managed_containers_v2', 'maps_manifests', 'maps_mbls', 'maps_numbering_config', 'maps_nvocc_lcl_boxes_v1',
  'maps_parties', 'maps_quotes', 'maps_rates', 'maps_sailings', 'maps_sales_quotations', 'maps_shipments',
  'maps_shipping_instructions', 'maps_srrs', 'maps_trucking_trips', 'maps_users_v1', 'maps_vendor_bills',
  'maps_vgm_declarations', 'maps_wa_optouts', 'maps_company_seal', 'maps_firm_logo', 'maps_firm_letterhead',
  'maps_firm_signature',
];

/**
 * Called right after sign-in. If the data saved in this browser belongs to a different workspace,
 * it is removed from THIS BROWSER ONLY (nothing in the database is touched) and the page reloads once
 * so the right workspace starts clean. Returns true when a reload was triggered.
 */
export function reconcileWorkspaceOwner(authUser: any): boolean {
  if (!isBrowser || !authUser) return false;
  const nextOwner = workspaceOwnerForUser(authUser);
  const prevOwner = getStoredWorkspaceOwner();
  if (nextOwner === prevOwner) {
    try { localStorage.setItem(WORKSPACE_OWNER_KEY, nextOwner); } catch {}
    return false;
  }
  try {
    WORKSPACE_DATA_KEYS.forEach(k => localStorage.removeItem(k));
    const firmRaw = localStorage.getItem('maps_firm_details');
    const keepFirm = (() => {
      try { return resolveTenantKey(JSON.parse(firmRaw || '{}')) === nextOwner; } catch { return false; }
    })();
    if (!keepFirm) {
      localStorage.removeItem('maps_firm_details');
      localStorage.removeItem('maps_firm_identity');
    }
    localStorage.setItem(WORKSPACE_OWNER_KEY, nextOwner);
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}
