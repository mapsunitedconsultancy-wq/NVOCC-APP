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
    // Fix 16: Tariff (price list + customer rates) and Rate requests
    'tariff',
    'rate_requests',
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
    // Fix 16: operations read the tariff (to price jobs) and the approved rate requests (to make bookings)
    'tariff',
    'rate_requests',
  ],
  finance: [
    'dashboard',
    'invoicing',
    // Fix 16
    'tariff',
    'rate_requests',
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
    // Fix 16: sales see the tariff (sell rates only) and make rate requests
    'tariff',
    'rate_requests',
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
  /** Fix 9 (A7): the risky actions this role may do (ticks in Settings > Roles > Actions). Old roles have none. */
  actions?: string[];
}

export const CUSTOM_ROLE_ID_PATTERN = /^custom_[a-z0-9_]{1,40}$/;

export function isCustomRoleId(v: unknown): v is `custom_${string}` {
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
  // Fix 15b O1: the Owner screen is for whoever may see the company's money (Super Admin, Finance, a custom role with
  // "finance.view"); never a Customer login. It follows that permission, so it needs no tick of its own.
  if (moduleId === 'owner') return Boolean(role) && !isCustomerLogin(String(role)) && roleHasAction(String(role), 'finance.view');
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
  // Fix 11 G2: through can() (Super Admin and Finance, as before; a custom role with the action ticked too)
  return can(role, 'finance.view');
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// Fix 9 (A7): ONE permission helper for risky actions: can(user, action).
// These limits are enforced in the app (buttons and the AppContext functions). The database enforces company isolation only.
// ═══════════════════════════════════════════════════════════════════════════════════════════════

export const PERMISSION_ACTIONS = [
  'hbl.issueFinal', 'hbl.amend', 'hbl.cancel', 'mbl.edit', 'mbl.cancel', 'do.release', 'do.waiveGate',
  'invoice.issue', 'invoice.cancel', 'invoice.recordPayment', 'invoice.reversePayment', 'creditNote.create',
  'vendorBill.pay', 'vendorBill.delete', 'party.archive', 'agent.settle', 'approval.decide', 'dd.createInvoice',
  'doc.delete', 'templates.edit', 'settings.edit', 'users.manage', 'data.wipe',
  // Fix 10 D1: type exchange rates (Finance or Super Admin)
  'exchangeRate.edit',
  // Fix 10 D19: record a slot / co-loading purchase on a job (Operations, Finance or Super Admin)
  'slot.edit',
  // Fix 10 D3: edit the Tally ledger mapping (Finance or Super Admin)
  'tally.edit',
  // Fix 10 D10: import records from a spreadsheet (Operations, Finance or Super Admin)
  'data.import',
  // Fix 11 G1: move a job's status back (with a reason), edit VGM status, extend a DO, approve a vendor bill,
  // release a credit hold
  'job.status.revert', 'job.status.override', 'mbl.override', 'vgm.edit', 'do.extend', 'vendorBill.approve', 'credit.release', 'invoice.overbill',
  // Fix 11 G2: the limits that were role-name checks on screens ("role === 'super_admin'") become actions, so a custom
  // role can be given them and every screen and AppContext asks the same can()
  'finance.view', 'contacts.viewFull', 'creditNote.large', 'manifest.override', 'hbl.amendReleased', 'job.delete', 'quote.backdate',
  // Fix 16: keep the Tariff and Customer rates (Super Admin and Finance by default)
  'tariff.edit',
  // Fix 16 2.3: approve a rate request sent to HQ (Super Admin by default; a custom role can be given it)
  'rates.approve',
] as const;
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

/** Plain words for each action (Settings > Roles > Actions, and the "why not" text). */
export const PERMISSION_ACTION_LABELS: Record<PermissionAction, string> = {
  'hbl.issueFinal': 'Issue HBL final',
  'hbl.amend': 'Amend an issued HBL',
  'hbl.cancel': 'Cancel an HBL',
  'mbl.edit': 'Edit an MBL',
  'mbl.cancel': 'Cancel an MBL',
  'do.release': 'Release a Delivery Order',
  'do.waiveGate': 'Waive a DO release check',
  'invoice.issue': 'Issue an invoice',
  'invoice.cancel': 'Cancel an invoice',
  'invoice.recordPayment': 'Record a payment receipt',
  'invoice.reversePayment': 'Reverse a payment receipt',
  'creditNote.create': 'Create a credit note',
  'vendorBill.pay': 'Pay a vendor bill',
  'vendorBill.delete': 'Delete a vendor bill',
  'party.archive': 'Archive a party',
  'agent.settle': 'Settle an agent wire',
  'approval.decide': 'Approve / reject requests',
  'dd.createInvoice': 'Create a D&D invoice',
  'doc.delete': 'Delete a document',
  'templates.edit': 'Edit message templates',
  'settings.edit': 'Change company settings',
  'users.manage': 'Manage users and roles',
  'data.wipe': 'Wipe sample data',
  'exchangeRate.edit': 'Set exchange rates',
  'tally.edit': 'Edit the Tally ledger mapping',
  'data.import': 'Import records from a spreadsheet',
  'slot.edit': 'Record a slot / co-loading purchase',
  'job.status.revert': "Move a job's status back (with a reason)",
  'job.status.override': 'Move an export past the LEO / VGM / container-number gates (with a reason)',
  'mbl.override': 'Save an MBL that still has open issues (with a reason)',
  'vgm.edit': 'Change a VGM status (sent to line, rejected)',
  'do.extend': "Extend a Delivery Order's validity",
  'vendorBill.approve': 'Approve or dispute a vendor bill',
  'credit.release': 'Release a credit hold',
  'invoice.overbill': 'Issue an invoice over 105% of the planned revenue (Director)',
  'finance.view': 'See cost, margin and revenue figures',
  'contacts.viewFull': 'See full phone numbers and emails of parties',
  'creditNote.large': 'Create a credit note over ₹25,000 without an approval',
  'manifest.override': 'Change the Cargo Manifest cargo text (with a reason)',
  'hbl.amendReleased': 'Amend an HBL after the original is released or surrendered (with a reason)',
  'job.delete': 'Delete a job',
  'quote.backdate': 'Back-date a quotation',
  'tariff.edit': 'Keep the Tariff and Customer rates',
  'rates.approve': 'Approve a rate request (HQ)',
};

type FixedRole = 'super_admin' | 'operations' | 'finance' | 'sales' | 'customer';

/** Default actions per fixed role (approval.decide is decided per request, see can()). */
export const FIXED_ROLE_ACTIONS: Record<FixedRole, readonly PermissionAction[]> = {
  super_admin: PERMISSION_ACTIONS,
  finance: ['invoice.issue', 'invoice.cancel', 'invoice.recordPayment', 'invoice.reversePayment', 'creditNote.create', 'vendorBill.pay', 'vendorBill.delete', 'agent.settle', 'do.waiveGate', 'dd.createInvoice', 'approval.decide', 'exchangeRate.edit', 'slot.edit', 'tally.edit', 'data.import', 'vendorBill.approve', 'credit.release', 'do.extend', 'finance.view', 'tariff.edit'],
  operations: ['hbl.issueFinal', 'hbl.amend', 'hbl.cancel', 'mbl.edit', 'mbl.cancel', 'do.release', 'doc.delete', 'templates.edit', 'approval.decide', 'slot.edit', 'data.import', 'vgm.edit', 'job.status.revert', 'contacts.viewFull'],
  sales: [],
  customer: [],
};

const ROLE_WORDS: Record<string, string> = { super_admin: 'Super Admin', operations: 'Operations', finance: 'Finance', sales: 'Sales', customer: 'Customer' };

export interface CanContext {
  /** for approval.decide: the role the request needs ("finance", "operations", "super_admin") */
  approverRole?: string | null;
  /** B7: for a Finance-approver request, whether the company has an active Finance user. When it has none,
   *  Super Admin may decide the request so work is not stuck with no one able to approve. */
  hasActiveFinanceUser?: boolean;
}

type UserLike = { role?: string | null } | string | null | undefined;
const roleOf = (u: UserLike): string => (typeof u === 'string' ? u : String(u?.role || ''));
const isFixedRole = (r: string): r is FixedRole => r === 'super_admin' || r === 'operations' || r === 'finance' || r === 'sales' || r === 'customer';

function roleHasAction(role: string, action: PermissionAction): boolean {
  if (isFixedRole(role)) return FIXED_ROLE_ACTIONS[role].includes(action);
  if (isCustomRoleId(role)) return Boolean(getCustomRole(role)?.actions?.includes(action));
  return false;
}

/**
 * May this user do this action? Super Admin may do everything, except decide a request whose approver is Finance (Finance only).
 * Finance / Operations decide only requests for their own role. A custom role may do only the actions ticked on it.
 */
export function can(user: UserLike, action: PermissionAction, ctx: CanContext = {}): boolean {
  const role = roleOf(user);
  if (!role) return false;
  if (action === 'approval.decide') {
    const need = String(ctx.approverRole || 'super_admin').toLowerCase();
    if (need === 'finance') {
      // B7: Super Admin may step in only when the company has no active Finance user.
      const superAdminFallback = role === 'super_admin' && ctx.hasActiveFinanceUser === false;
      return role === 'finance' || superAdminFallback || (isCustomRoleId(role) && roleHasAction(role, action));
    }
    if (need === 'operations') return role === 'operations' || role === 'super_admin' || (isCustomRoleId(role) && roleHasAction(role, action));
    return role === 'super_admin';
  }
  return roleHasAction(role, action);
}

/**
 * Fix 16 2.3: the one rule for deciding an item of the approval inbox (the inbox, the Owner screen and AppContext ask
 * it). A rate request needs "Approve a rate request" and is never decided by the person who asked; every other request
 * keeps the approval.decide rule.
 */
export function canDecideApproval(
  user: { id?: string | null; name?: string | null; role?: string | null } | null | undefined,
  req: { entityType?: string; requiredRole?: string | null; requestedById?: string; requestedBy?: string },
  ctx: { hasActiveFinanceUser?: boolean } = {},
): boolean {
  if (!user) return false;
  if (req.entityType === 'RATE_REQUEST') {
    if (!can(user, 'rates.approve')) return false;
    const mine = req.requestedById ? String(req.requestedById) === String(user.id || '') : String(req.requestedBy || '').trim().toLowerCase() === String(user.name || '').trim().toLowerCase();
    return !mine;
  }
  return can(user, 'approval.decide', { approverRole: req.requiredRole, hasActiveFinanceUser: ctx.hasActiveFinanceUser });
}

/**
 * Fix 11 G2: may this user open the Approvals queue? Yes when they can decide some request (any approver role), approve
 * vendor bills or manage users. A custom role with "Approve / reject requests" ticked sees it too.
 */
export function canOpenApprovals(user: UserLike): boolean {
  return can(user, 'approval.decide', { approverRole: 'finance', hasActiveFinanceUser: true })
    || can(user, 'rates.approve')
    || can(user, 'approval.decide', { approverRole: 'operations' })
    || can(user, 'approval.decide', { approverRole: 'super_admin' })
    || can(user, 'vendorBill.approve')
    || can(user, 'users.manage');
}

/** The roles that may do an action, in words: "Finance or Super Admin". */
export function rolesAllowedText(action: PermissionAction, ctx: CanContext = {}): string {
  if (action === 'approval.decide') {
    const need = String(ctx.approverRole || 'super_admin').toLowerCase();
    if (need === 'finance') return ctx.hasActiveFinanceUser === false ? 'Finance or Super Admin' : 'Finance';
    if (need === 'operations') return 'Operations or Super Admin';
    return 'Super Admin';
  }
  const roles = (['finance', 'operations', 'super_admin'] as FixedRole[]).filter(r => FIXED_ROLE_ACTIONS[r].includes(action)).map(r => ROLE_WORDS[r]);
  return roles.length > 1 ? `${roles.slice(0, -1).join(', ')} or ${roles[roles.length - 1]}` : roles[0] || 'Super Admin';
}

/** '' when allowed; otherwise the reason shown on the disabled button ("Needs Finance or Super Admin"). */
export function cannotReason(user: UserLike, action: PermissionAction, ctx: CanContext = {}): string {
  if (can(user, action, ctx)) return '';
  if (action === 'approval.decide' && String(ctx.approverRole || '').toLowerCase() === 'finance') return 'Finance approval needed';
  return `Needs ${rolesAllowedText(action, ctx)}`;
}

/**
 * Fix 11 R13: props for a button that edits a module (the module rights ticked on the role): disabled with the reason
 * when the role may not edit it, never hidden.
 */
export function moduleEditButtonProps(user: UserLike, moduleId: string, label = 'this page'): { disabled: boolean; title?: string } {
  return canEditModule(roleOf(user), moduleId) ? { disabled: false } : { disabled: true, title: `Your role cannot edit ${label}` };
}

/** Props for a button that runs an action: shown disabled with the reason when not allowed (never hidden). */
export function permissionButtonProps(user: UserLike, action: PermissionAction, ctx: CanContext = {}): { disabled: boolean; title?: string; 'data-perm'?: string } {
  const why = cannotReason(user, action, ctx);
  return why ? { disabled: true, title: why, 'data-perm': action } : { disabled: false, 'data-perm': action };
}

/**
 * Fix 11 A7/A8: a Customer login reads its own slice from the customer-portal function and writes nothing to the
 * company workspace itself (uploads and shipping instructions go through that function). This says which data path a
 * login uses; it is not a permission check.
 */
export function isCustomerLogin(user: { role?: string | null } | string | null | undefined): boolean {
  return (typeof user === 'string' ? user : String(user?.role || '')) === 'customer';
}

/** Only known action ids are kept on a custom role, in the fixed order. */
export function cleanRoleActions(actions: unknown): PermissionAction[] {
  const set = new Set(Array.isArray(actions) ? actions.map(String) : []);
  return PERMISSION_ACTIONS.filter(a => set.has(a));
}
