/** Fix 15b S2: hide unused modules. Run: npx tsx src/lib/fix15b-s2.test.ts */
import { readFileSync } from 'node:fs';
import { CORE_MODULES, OPTIONAL_MODULES, hiddenModules, moduleShown, withModule, moduleSwitchText } from './moduleSwitches';
import { canAccessModule } from '../utils/rbac';
import { OBJECT_COLLECTION_KEYS, WORKSPACE_COLLECTION_KEYS } from './workspaceSync';
import { WORKSPACE_DATA_KEYS } from './tenantWorkspace';
import { syncProblems } from './syncProof';

let pass = 0, fail = 0; const ok = (n: string, c: boolean, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };

const off = withModule(withModule({}, 'consolidation', false), 'dangerous_goods', false);
ok('switching off adds the module to the saved list, in a fixed order', JSON.stringify(off) === JSON.stringify({ hidden: ['consolidation', 'dangerous_goods'] }), off);
ok('switching back on removes it', JSON.stringify(withModule(off, 'consolidation', true)) === JSON.stringify({ hidden: ['dangerous_goods'] }));
ok('a core module can never be switched off', CORE_MODULES.every(id => !hiddenModules(withModule({}, id, false)).has(id)));
ok('a saved core or unknown id is ignored', hiddenModules({ hidden: ['shipments', 'invoicing', 'nonsense', 'tdr'] }).size === 1);
ok('no core module is optional', OPTIONAL_MODULES.every(m => !(CORE_MODULES as readonly string[]).includes(m.id)));
ok('an old snapshot without the key: nothing hidden', hiddenModules(undefined).size === 0 && hiddenModules({} as any).size === 0 && hiddenModules({ hidden: 'x' } as any).size === 0);

const roles = ['super_admin', 'operations', 'finance', 'sales'];
ok('a hidden module does not show for any staff role', roles.every(r => !moduleShown({ role: r }, 'consolidation', off) && !moduleShown({ role: r }, 'dangerous_goods', off)));
ok('a custom role: hidden too', !moduleShown({ role: 'custom_x' }, 'consolidation', off));
ok('combined with the role rule, not replacing it: a module the role can\'t open stays closed when switched on', roles.every(r => moduleShown({ role: r }, 'agent_accounting', {}) === canAccessModule(r, 'agent_accounting')));
ok('modules left on are unchanged for every role', roles.every(r => OPTIONAL_MODULES.filter(m => !off.hidden!.includes(m.id)).every(m => moduleShown({ role: r }, m.id, off) === canAccessModule(r, m.id))));
ok('core modules always follow the role rule', roles.every(r => CORE_MODULES.every(id => moduleShown({ role: r }, id, { hidden: [...CORE_MODULES] }) === canAccessModule(r, id))));
const portalOff = withModule(withModule({}, 'customer_portal', false), 'tracking_hub', false);
ok('a Customer login keeps its own pages', moduleShown({ role: 'customer' }, 'customer_portal', portalOff) === canAccessModule('customer', 'customer_portal') && canAccessModule('customer', 'customer_portal'));
ok('staff no longer see the portal in the menu', !moduleShown({ role: 'super_admin' }, 'customer_portal', portalOff));
ok('plain audit words', moduleSwitchText('consolidation', false) === 'Switched off LCL Consolidation (hidden from the menu; its records are kept)');

// R4: the switches are one synced company setting
ok('moduleSwitches is a synced settings object', (WORKSPACE_COLLECTION_KEYS as readonly string[]).includes('moduleSwitches') && (OBJECT_COLLECTION_KEYS as readonly string[]).includes('moduleSwitches'));
ok('its browser key is a company key', (WORKSPACE_DATA_KEYS as readonly string[]).includes('maps_module_switches_v1'));
const problems = syncProblems({ storageKey: 'maps_module_switches_v1', snapshotKey: 'moduleSwitches' });
ok('it is saved, loaded and in the payload', problems.length === 0, problems);
const portal = readFileSync(new URL('./customerPortalScope.ts', import.meta.url), 'utf8');
ok('the customer portal is not given the switches', !/moduleSwitches\s*:/.test(portal));

// screens: every menu reads the same rule
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
ok('sidebar uses moduleShown', /moduleShown\(/.test(read('../components/layout/Sidebar.tsx')));
ok('phone menu uses moduleShown', /moduleShown\(/.test(read('../components/layout/MobileBottomNav.tsx')));
ok('search uses moduleShown', /moduleShown\(/.test(read('../components/common/GlobalSearchModal.tsx')));
ok('Today\'s tasks leave hidden modules out', /moduleShown\(/.test(read('../pages/dashboard/DashboardPage.tsx')));

console.log(`\nFix 15b S2: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
