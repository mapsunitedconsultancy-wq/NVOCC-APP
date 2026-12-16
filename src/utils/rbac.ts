import { UserRole } from '../types';

/**
 * Canonical module access matrix per role.
 * - super_admin: Full access to every module and administrative tool.
 * - operations: Operational, documentation, customs/ICEGATE EDI, and fleet/container modules.
 * - finance: Billing/GST invoicing, payables/margins, agent accounting, MIS reports, and billing-linked DO/D&D/CRM views.
 * - sales: Commercial quotation pipeline, CRM trade accounts, shipment booking overview, SI intake, client comms, and tracking links.
 * - customer: Self-service Customer Portal and Public Tracking only.
 */
export const ROLE_ALLOWED_MODULES: Record<UserRole, readonly string[]> = {
  super_admin: [
    'dashboard',
    'sailing_hub',
    'shipments',
    'shipping_instructions',
    'hbl',
    'mbl',
    'delivery_orders',
    'consolidation',
    'export_manifest',
    'import_manifest',
    'arrival_notices',
    'tdr',
    'cargo_manifest',
    'cha_tracker',
    'dangerous_goods',
    'vgm',
    'container_control',
    'trucking_jobs',
    'quotation_pipeline',
    'invoicing',
    'payables',
    'agent_accounting',
    'crm',
    'vault',
    'communication',
    'reports',
    'intelligence',
    'settings',
    'customer_portal',
    'tracking_hub',
  ],
  operations: [
    'dashboard',
    'sailing_hub',
    'shipments',
    'shipping_instructions',
    'hbl',
    'mbl',
    'delivery_orders',
    'consolidation',
    'export_manifest',
    'import_manifest',
    'arrival_notices',
    'tdr',
    'cargo_manifest',
    'cha_tracker',
    'dangerous_goods',
    'vgm',
    'container_control',
    'trucking_jobs',
    'vault',
    'communication',
    'tracking_hub',
  ],
  finance: [
    'dashboard',
    'invoicing',
    'payables',
    'agent_accounting',
    'delivery_orders',
    'arrival_notices',
    'container_control',
    'crm',
    'vault',
    'reports',
  ],
  sales: [
    'dashboard',
    'quotation_pipeline',
    'crm',
    'shipments',
    'shipping_instructions',
    'communication',
    'tracking_hub',
  ],
  customer: [
    'customer_portal',
    'tracking_hub',
  ],
};

const PUBLIC_OR_AUTH_VIEWS = new Set([
  'login',
  'register',
  'public_tracking',
  'ccontrol_public',
  // Round 11c fix 2 (Part 2.7): the 404 view is reachable from any role.
  'not_found',
]);

/**
 * Round 11c fix 4 (D1): a Super Admin can add custom roles. A custom role is a name plus the modules it can view and the
 * modules it can edit, in the same module ids as the fixed roles above. Its id is "custom_<name>". The company's custom
 * roles are loaded here by the app (setCustomRoleRegistry); an unknown custom id can see nothing (never more).
 */
export interface CustomRoleDef {
  id: string;
  name: string;
  /** Modules the role can open. */
  view: string[];
  /** Modules the role can change. Always a subset of `view`. */
  edit: string[];
}

export const CUSTOM_ROLE_ID_PATTERN = /^custom_[a-z0-9_]{1,40}$/;

export function isCustomRoleId(v: unknown): boolean {
  return typeof v === 'string' && CUSTOM_ROLE_ID_PATTERN.test(v);
}

let customRoleRegistry: CustomRoleDef[] = [];

export function setCustomRoleRegistry(roles: CustomRoleDef[] | null | undefined): void {
  customRoleRegistry = Array.isArray(roles) ? roles.filter(r => r && isCustomRoleId(r.id)) : [];
}

export function getCustomRole(id: string | null | undefined): CustomRoleDef | undefined {
  return customRoleRegistry.find(r => r.id === id);
}

export function canAccessModule(role: UserRole | string | undefined, moduleId: string): boolean {
  if (PUBLIC_OR_AUTH_VIEWS.has(moduleId)) return true;
  if (isCustomRoleId(role)) {
    return Boolean(getCustomRole(role as string)?.view.includes(moduleId));
  }
  if (
    role !== 'super_admin' &&
    role !== 'operations' &&
    role !== 'finance' &&
    role !== 'sales' &&
    role !== 'customer'
  ) {
    return false;
  }
  return ROLE_ALLOWED_MODULES[role].includes(moduleId);
}

/** Fixed roles change what they can open. A custom role changes only the modules ticked "Edit". */
export function canEditModule(role: UserRole | string | undefined, moduleId: string): boolean {
  if (PUBLIC_OR_AUTH_VIEWS.has(moduleId)) return true;
  if (isCustomRoleId(role)) {
    const def = getCustomRole(role as string);
    return Boolean(def && def.view.includes(moduleId) && def.edit.includes(moduleId));
  }
  return canAccessModule(role, moduleId);
}

export function getDefaultViewForRole(role: UserRole | string | undefined): string {
  if (role === 'customer') return 'customer_portal';
  if (isCustomRoleId(role)) {
    const def = getCustomRole(role as string);
    if (!def || def.view.length === 0) return 'dashboard';
    return def.view.includes('dashboard') ? 'dashboard' : def.view[0];
  }
  return 'dashboard';
}

export function canViewFinancialMetrics(role?: UserRole | string): boolean {
  return role === 'super_admin' || role === 'finance';
}
