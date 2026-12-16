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

export function canAccessModule(role: UserRole | string | undefined, moduleId: string): boolean {
  if (PUBLIC_OR_AUTH_VIEWS.has(moduleId)) return true;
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

export function getDefaultViewForRole(role: UserRole | string | undefined): string {
  return role === 'customer' ? 'customer_portal' : 'dashboard';
}

export function canViewFinancialMetrics(role?: UserRole | string): boolean {
  return role === 'super_admin' || role === 'finance';
}
