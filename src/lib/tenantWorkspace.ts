/**
 * Tenant workspace helpers.
 *
 * - The DEMO workspace is "INMUN1". It is the only workspace that loads the built-in sample records.
 * - Every NEW sign-up gets its own tenant id (a UUID saved inside its firm profile when onboarding finishes).
 *   A workspace whose owner is not INMUN1 always starts completely empty.
 * - Accounts created before the new-tenant rule went live (LEGACY_ACCOUNT_CUTOFF) have no tenant id and keep working
 *   as INMUN1 (nothing moves).
 * - Any account created AFTER that moment is a new sign-up. It always owns its own empty workspace, whose key is its
 *   own sign-in id (or the tenant id saved on it). It does not wait for the last onboarding step, so a new sign-up
 *   can never fall back to the demo workspace.
 */

import { isLegacyAuthAccount, trustedWorkspaceKey } from './trustedIdentity';

export const DEMO_TENANT_KEY = 'INMUN1';
/**
 * Extra demo company logins besides @mapsfreight.com. Fix 12 S10: none. info@mapsai.in is the Director's real login and
 * opens its own company (Mapstesting) once its app_metadata names it; until then it is an old account (demo workspace).
 */
export const DEMO_ACCOUNT_EMAILS: string[] = [];
/** Moment the "every new sign-up gets its own company" rule went live (PR #27 merged). Older accounts are legacy. */
export const LEGACY_ACCOUNT_CUTOFF = '2026-12-14T19:08:29+05:30';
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
  return (firm && firm.tenantId) || getStoredWorkspaceOwner();
}

/** True for accounts that existed before the new-tenant rule (they stay on the demo workspace). */
export function isLegacyAccount(authUser: any): boolean {
  // Fix 11 B11 / Fix 12 S5: a login whose creation date can't be read is NOT opened in the demo workspace
  return isLegacyAuthAccount(authUser);
}

/**
 * Owner of the workspace for a signed-in Supabase user. Fix 12 S5: the ONE shared rule (trustedWorkspaceKey, same order
 * as the server): demo email (@mapsfreight.com) -> app_metadata.tenantId -> old account = demo -> users row company ->
 * own id. user_metadata is editable by the person, so it is NEVER read.
 */
export function workspaceOwnerForUser(authUser: any): string {
  return trustedWorkspaceKey(authUser);
}

let workspaceReloading = false;
/** True while the page is about to reload into a different workspace: nothing may be saved to the database then. */
export function isWorkspaceReloading(): boolean {
  return workspaceReloading;
}

/** Browser keys that hold business records of ONE workspace. */
export const WORKSPACE_DATA_KEYS = [
  'maps_agent_tx', 'maps_an_clauses', 'maps_approval_requests', 'maps_arrival_notices', 'maps_audit', 'maps_audit_pending',
  'maps_cc_invoices', 'maps_cha_jobs', 'maps_charge_master_v1', 'maps_comms', 'maps_custom_ports', 'maps_custom_roles_v1', 'maps_dd_tariffs_v1', 'maps_delivery_orders',
  'maps_dg_shipments', 'maps_docs', 'maps_egm_filings', 'maps_hbls', 'maps_igm_records', 'maps_invoices_v3',
  'maps_managed_containers_v2', 'maps_mbls', 'maps_numbering_config', 'maps_numbering_prefix_set', 'maps_nvocc_lcl_boxes_v1',
  'maps_parties', 'maps_quotes', 'maps_rates', 'maps_sailings', 'maps_sales_quotations', 'maps_shipments',
  'maps_shipping_instructions', 'maps_srrs', 'maps_trucking_trips', 'maps_users_v1', 'maps_vendor_bills',
  'maps_vgm_declarations', 'maps_wa_optouts', 'maps_company_seal', 'maps_firm_logo', 'maps_firm_letterhead',
  'maps_firm_signature', 'maps_firm_details', 'maps_firm_identity',
  // Fix 9: new synced collections
  'maps_branch_offices_v1',
  'maps_wa_templates_v1', 'maps_wa_rules_v1',
  // Fix 9 D9: Cargo Manifest overrides per voyage
  'maps_cargo_manifests_v1',
  // Fix 10 A3 / D1 / A12: lane templates, exchange rates and customer-party links now sync
  'maps_quote_lane_templates_v1', 'maps_exchange_rates_v1', 'maps_customer_party_links_v1',
  // Fix 11 B11: opening balances and repositioning moves (synced, were missing here), the deleted-records list (B5),
  // the "not saved yet" note (B8) and this browser's integration drafts log
  'maps_opening_balances_v1', 'maps_repositioning_moves_v1', 'maps_deleted_records_v1', 'maps_ws_pending_v1',
  'maps_integration_logs',
  // Fix 13: document reads, AI settings, cut-off settings, rate-sheet mappings, quote margin rules (all synced)
  'maps_ai_reads_v1', 'maps_ai_settings_v1', 'maps_cutoff_settings_v1', 'maps_rate_sheet_mappings_v1', 'maps_quote_margin_rules_v1',
  // Fix 15b S2
  'maps_module_switches_v1',
  // Fix 16: Company workflow switches
  'maps_flow_settings_v1',
  // Fix 16: customer rates
  'maps_customer_rates_v1',
  // Fix 16: tariff rows
  'maps_tariff_rates_v1',
  // Fix 14 N1: ids of the last five records opened from search (this browser only, never synced)
  'maps_recent_searches_v1',
];

/**
 * Fix 11 B1/B11: settings of THIS DEVICE (not company data): theme, density, display preferences, notification
 * toggles and the page to open after sign-in. They are never synced and never cleared when the company changes.
 */
export const DEVICE_ONLY_KEYS = [
  'maps_theme', 'maps_density', 'maps_pref_currency', 'maps_pref_date_format', 'maps_pref_port',
  'maps_muted_notif_cats', 'maps_notif_digest', 'maps_notif_snooze', 'maps_intended_route',
  // Fix 15b: one-time hints and "Not yet" answers of this person on this device (UI preferences, not company records)
  'maps_fix15b_caps_hint_seen', 'maps_fix15b_not_yet', 'maps_fix15b_setup_hidden',
];

/**
 * Fix 11 B1: keys of the sign-in itself (the login, its session and the workspace it opens), cleared by sign-out,
 * plus the IndexedDB name and image-cache prefixes. Not company records.
 */
export const LOGIN_SESSION_KEYS = [
  'maps_current_user', 'maps_authenticated_role', 'maps_user_role', 'maps_supabase_session', 'maps_demo_mode',
  'maps_onboarding_completed', 'maps_staged_reg', 'maps_password_recovery', 'maps_local_credentials',
  'maps_workspace_owner', 'maps_workspace_data_owner', 'maps_audit_migrated_', 'maps_nvocc_firm_db',
  'maps_branding_img', 'maps_img_cache',
  // a value written into the sign-up record ("registered_via"), not a browser key
  'maps_nvocc_pro_portal',
];

/** Keys an older version of the app wrote and no longer uses: only removed (company data of another company). */
export const RETIRED_COMPANY_KEYS = ['maps_manifests', 'maps_igm_autolisted', 'maps_sailing_autolisted'];

/**
 * Fix 11 B11: the purge list = every company key (nothing of another company may stay). Every company key is either
 * synced to Supabase (so the next load brings this company's own copy back) or a cache of it.
 */
export const SUPABASE_BACKED_DATA_KEYS = [...WORKSPACE_DATA_KEYS, ...RETIRED_COMPANY_KEYS];

/** Stamp saved next to the workspace data: which company this browser data belongs to. */
export const WORKSPACE_DATA_STAMP_KEY = 'maps_workspace_data_owner';
const FIRM_IDB_NAME = 'maps_nvocc_firm_db';

let writeGuardInstalled = false;
let originalSetItem: ((k: string, v: string) => void) | null = null;
/**
 * Safety net for the browser copy of the data:
 *  - while the page is switching to another company, nothing is written to the browser store (the old company's
 *    screens could otherwise write their records back after they were cleared);
 *  - every write of company data is stamped with the company it belongs to.
 */
export function installWorkspaceWriteGuard(): void {
  if (!isBrowser || writeGuardInstalled) return;
  writeGuardInstalled = true;
  try {
    const proto = Object.getPrototypeOf(localStorage) as Storage;
    const original = proto.setItem;
    originalSetItem = (k: string, v: string) => original.call(localStorage, k, v);
    const keys = new Set(WORKSPACE_DATA_KEYS);
    proto.setItem = function (this: Storage, key: string, value: string) {
      if (this === localStorage && keys.has(key)) {
        if (workspaceReloading) return; // dropped on purpose
        original.call(this, WORKSPACE_DATA_STAMP_KEY, getStoredWorkspaceOwner());
      }
      return original.call(this, key, value);
    };
  } catch {}
}

/** Remove the saved company data from this browser only (nothing in the database is touched). */
export function clearWorkspaceBrowserData(): void {
  if (!isBrowser) return;
  try { [...WORKSPACE_DATA_KEYS, ...RETIRED_COMPANY_KEYS].forEach(k => localStorage.removeItem(k)); } catch {}
  // Fix 11 B10/B11: the cached company images too (they are fetched again by storage path)
  try { Object.keys(localStorage).filter(k => k.startsWith('maps_branding_img:') || k.startsWith('maps_img_cache:')).forEach(k => localStorage.removeItem(k)); } catch {}
  try { sessionStorage.removeItem('maps_firm_identity'); } catch {}
  try { window.indexedDB?.deleteDatabase(FIRM_IDB_NAME); } catch {}
}

/**
 * Run once before the app builds its state. If the data saved in this browser was written for a different company
 * than the one that is open now, it is thrown away so a company can never start with another company's records.
 * The demo workspace (INMUN1) is never purged here (browsers that predate the stamp are demo browsers).
 */
export function purgeForeignWorkspaceData(): boolean {
  if (!isBrowser) return false;
  const owner = getStoredWorkspaceOwner();
  if (owner === DEMO_TENANT_KEY) return false;
  let stamp: string | null = null;
  try { stamp = localStorage.getItem(WORKSPACE_DATA_STAMP_KEY); } catch {}
  if (stamp === owner) return false;
  // Fix 11 B11: every company key is cleared (each is synced to Supabase or a cache of it), so another company's
  // receivables, users or images can never show here; the stamp is reset so the next load brings this company's copy.
  try { SUPABASE_BACKED_DATA_KEYS.forEach(k => localStorage.removeItem(k)); } catch {}
  try { sessionStorage.removeItem('maps_firm_identity'); } catch {}
  try { localStorage.setItem(WORKSPACE_DATA_STAMP_KEY, owner); } catch {}
  return true;
}

/**
 * Called right after sign-in. If the data saved in this browser belongs to a different workspace,
 * it is removed from THIS BROWSER ONLY (nothing in the database is touched) and the page reloads once
 * so the right workspace starts clean. Returns true when a reload was triggered.
 * Fix 14 S14: `landingPath` is the page a person who has just signed in should see after that reload. Without it the
 * reload came back to an empty sign-in form (on every new browser), and people had to sign in twice.
 */
export function reconcileWorkspaceOwner(authUser: any, landingPath?: string): boolean {
  if (!isBrowser || !authUser) return false;
  const nextOwner = workspaceOwnerForUser(authUser);
  const prevOwner = getStoredWorkspaceOwner();
  if (nextOwner !== prevOwner) workspaceReloading = true;
  if (nextOwner === prevOwner) {
    try { localStorage.setItem(WORKSPACE_OWNER_KEY, nextOwner); } catch {}
    return false;
  }
  try {
    // Everything saved in this browser belongs to the previous company: clear it ALL (including the company
    // profile copies in IndexedDB / session storage), then stop any further writes until the page reloads.
    // The company profile that belongs to the NEW company (just registered) is kept; nothing else survives.
    let keepFirm: string | null = null;
    let keepIdentity: string | null = null;
    try {
      const firmRaw = localStorage.getItem('maps_firm_details');
      if (firmRaw && (JSON.parse(firmRaw).tenantId || '') === nextOwner) {
        keepFirm = firmRaw;
        keepIdentity = localStorage.getItem('maps_firm_identity');
      }
    } catch {}
    clearWorkspaceBrowserData();
    localStorage.setItem(WORKSPACE_OWNER_KEY, nextOwner);
    localStorage.setItem(WORKSPACE_DATA_STAMP_KEY, nextOwner);
    const put = originalSetItem || ((k: string, v: string) => localStorage.setItem(k, v));
    if (keepFirm) put('maps_firm_details', keepFirm);
    if (keepIdentity) put('maps_firm_identity', keepIdentity);
    if (landingPath) { try { window.history.replaceState(null, '', landingPath); } catch { /* the reload still works; it only opens the sign-in page */ } }
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

/**
 * Text under the app name in the sidebar. The demo company keeps its Mundra hub label; every other company shows
 * its OWN trade name (and its own primary port code when it chose one).
 */
export function getWorkspaceLabel(firm?: { tradeName?: string; legalName?: string; primaryPort?: string } | null, owner: string = getStoredWorkspaceOwner()): { title: string; code: string } {
  if (owner === DEMO_TENANT_KEY) return { title: 'Mundra Hub (INMUN1)', code: 'INMUN1' };
  const name = (firm?.tradeName || firm?.legalName || '').trim() || 'Your Company';
  const port = (firm?.primaryPort || '').trim();
  return { title: port ? `${name} (${port})` : name, code: port };
}

/** Built-in sample list for the demo company only; every other company gets an empty list. */
export function demoOnly<T>(demoRecords: T[]): T[] {
  return isNewTenantWorkspace() ? [] : demoRecords;
}

/** A sample value for the demo company; a blank (or other) value for every other company. */
export function demoSample<T>(demoValue: T, blankValue: T): T {
  return isNewTenantWorkspace() ? blankValue : demoValue;
}
