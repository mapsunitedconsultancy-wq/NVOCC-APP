/**
 * Fix 15b S2: "Modules you use". A company can switch off optional modules it never uses, so the menu gets shorter.
 * Off = hidden from the sidebar, the phone menu, search and Today for every staff login of the company. Nothing is
 * deleted: switching back on shows it all again. Core modules can't be switched off. A Customer login keeps its own
 * pages (portal, tracking) whatever the switches say, so no customer is shut out.
 * Combined with canAccessModule (the role rule), never replacing it. Pure.
 */
import { canAccessModule, isCustomerLogin } from '../utils/rbac';

/** Saved as the snapshot object `moduleSwitches`: { hidden: ['consolidation', ...] }. Only Super Admin changes it. */
export interface ModuleSwitches { hidden?: string[] }

export const OPTIONAL_MODULES: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'consolidation', label: 'LCL Consolidation' },
  { id: 'dangerous_goods', label: 'Dangerous Goods' },
  { id: 'agent_accounting', label: 'Agent Accounting' },
  { id: 'trucking_jobs', label: 'Trucking & Drayage' },
  { id: 'intelligence', label: 'Corridor Intelligence' },
  { id: 'cargo_manifest', label: 'Cargo Manifest' },
  { id: 'tdr', label: 'TDR / Onboard List' },
  { id: 'customer_portal', label: 'Customer Portal' },
  { id: 'tracking_hub', label: 'Public Tracking' },
];
const OPTIONAL = new Set(OPTIONAL_MODULES.map(m => m.id));

/** Never hidden, whatever is saved. */
export const CORE_MODULES = ['dashboard', 'shipments', 'shipping_instructions', 'hbl', 'mbl', 'delivery_orders', 'export_manifest', 'import_manifest',
  'vgm', 'container_control', 'quotation_pipeline', 'invoicing', 'payables', 'crm', 'settings'] as const;

/** The hidden optional modules (anything else in the saved list is ignored). */
export function hiddenModules(sw: ModuleSwitches | null | undefined): Set<string> {
  return new Set((Array.isArray(sw?.hidden) ? sw!.hidden : []).filter(id => OPTIONAL.has(String(id))));
}

export function isModuleHidden(sw: ModuleSwitches | null | undefined, moduleId: string): boolean {
  return hiddenModules(sw).has(moduleId);
}

/** What a menu shows: the role may open it AND (for staff) the company has not switched it off. */
export function moduleShown(user: { role?: string; email?: string } | null | undefined, moduleId: string, sw: ModuleSwitches | null | undefined): boolean {
  if (!canAccessModule(user?.role, moduleId)) return false;
  if (user && isCustomerLogin(user as any)) return true;
  return !isModuleHidden(sw, moduleId);
}

/** The next saved value after one switch. Core or unknown modules are never added. */
export function withModule(sw: ModuleSwitches | null | undefined, moduleId: string, on: boolean): ModuleSwitches {
  const hidden = hiddenModules(sw);
  if (!OPTIONAL.has(moduleId)) return { hidden: [...hidden] };
  if (on) hidden.delete(moduleId); else hidden.add(moduleId);
  return { hidden: OPTIONAL_MODULES.map(m => m.id).filter(id => hidden.has(id)) };
}

/** Plain words for the audit line. */
export function moduleSwitchText(moduleId: string, on: boolean): string {
  const label = OPTIONAL_MODULES.find(m => m.id === moduleId)?.label || moduleId;
  return on ? `Switched on ${label} (shown in the menu again)` : `Switched off ${label} (hidden from the menu; its records are kept)`;
}
