/**
 * Fix 14 S1 / S16: writes the tables of docs/fix14-sync-map.md from the code itself, so no line is ever forgotten or stale.
 *   npx tsx scripts/build-sync-map.mts          writes the file
 * The text around the tables (between the GENERATED marks) is written by hand.
 */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { DB_TABLES, DB_RPCS, DB_BUCKETS } from '../src/lib/dbContract';
import { WORKSPACE_COLLECTION_KEYS } from '../src/lib/workspaceSync';
import { VIEW_TO_PATH } from '../src/utils/router';
import { canAccessModule } from '../src/utils/rbac';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'); const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const walk = (d: string): string[] => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(`${d}/${e.name}`) : /\.tsx?$/.test(e.name) && !/\.test\.ts$/.test(e.name) ? [`${d}/${e.name}`] : []);
const files = [...walk('src'), ...walk('supabase/functions')].filter(f => !/dbContract\.ts$/.test(f));

/** What fix 14 changed in a place: file, a word inside the call or its function name, what was wrong. First match wins. */
const FIXED: Array<[RegExp, RegExp, string]> = [
  [/supabaseSyncService/, /tenant_audit_events.*(upsert|select)/, 'a refused or failed history read or write was silent'],
  [/supabaseSyncService/, /users select/, 'a failed read was silent; removed logins are left out'], [/authService/, /users select/, 'a failed read silently lowered the role; removed logins are refused'],
  [/usersRowRules/, /./, 'read back after the write'], [/brandingService/, /tenants/, 'a failed read or save gave no reason'], [/brandingService/, /storage/, 'the upload is looked up after saving; a failed clean-up is reported'],
  [/customer-portal/, /tenant_audit_events/, 'an empty catch hid a lost history line'], [/customer-portal/, /tenant_workspace_state select/, 'a failed read looked like an empty company'], [/customer-portal/, /users select/, 'a failed read of the login was ignored'], [/customer-portal/, /list/, 'new: the server checks that the uploaded file is really there'], [/customer-portal/, /allocate_doc_number_service/, 'a retried or refused SI used up a number'],
  [/admin-users/, /(users (upsert|update|delete|select)|updateUserById)/, 'writes the users row and the login mark together and checks both; a removed login is kept, marked deleted'],
  [/authService/, /changeOwnPassword/, 'new: "Update Password" did nothing before'], [/rateRowsService/, /insert/, 'the number of rows saved is checked'],
];
const waits = (o: string, f: string) => /ai-assist/.test(f) || DB_TABLES[o]?.since === 'fix13' || DB_RPCS[o]?.since === 'fix13';
interface Row { file: string; line: number; fn: string; kind: string; object: string; op: string; cols: string; filters: string; status: string }
const rows: Row[] = [];
const bucketName = (s: string) => /FILES_BUCKET|workspace-files/.test(s) ? 'workspace-files' : /^bucket$/.test(s) ? 'workspace-files / firm-branding' : s.replace(/'/g, '');
for (const file of files) {
  const text = read(file); const code = text.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' ')).replace(/(^|[\s;{(])\/\/[^\n]*/g, m => m.replace(/[^\n]/g, ' ')); // a comment is not a call
  const re = /storage\s*\.from\(([^)]*)\)|\.from\('([a-z_]+)'\)|\.rpc\('([a-z_]+)'|\brpc\(fn, args\)|\.auth(?:\.admin)?\.([a-zA-Z]+)\(|functionsBaseUrl\(\)\}\/([a-z-]+)|\bbucket\(\)\s*\.([a-zA-Z]+)\(|GEMINI_BASE\}\//g;
  for (let m; (m = re.exec(code));) {
    const line = code.slice(0, m.index).split('\n').length; const rest = code.slice(m.index + m[0].length, m.index + 1400); const chain = rest.slice(0, rest.search(/;\s*\n|\n\s*\n/) + 1 || 700);
    const before = code.slice(0, m.index); const fn = [...before.matchAll(/^(?: {0,2}(?:export )?(?:async )?function\s+(\w+)| {0,2}(?:export )?const\s+(\w+)\s*=\s*(?:useCallback\()?(?:async\s*)?(?:<[^>]*>)?\((?!.*;[ \t]*$).*=>| {2,6}(?:if \(action === '|case ')([a-z_]+)'| {2}(?:static\s+)?async (\w+)\(|(Deno\.serve))/gm)].pop();
    const row: Row = { file, line, fn: fn ? (fn[5] ? 'who is asking' : (fn[1] || fn[2] || fn[3] || fn[4]) + (fn[3] ? ' (action)' : '')) : '—', kind: '', object: '', op: '', cols: '', filters: '', status: 'OK' };
    if (m[2]) {
      row.kind = 'table'; row.object = m[2]; const ops = [...chain.matchAll(/\.(select|insert|update|upsert|delete)\(/g)].map(x => x[1]!); row.op = ops[0] + (ops[0] !== 'select' && ops.includes('select') ? ' + read back' : ''); if (/head: true/.test(chain)) row.op = 'count';
      const sel = chain.match(/\.select\(\s*['"`]([^'"`]*)['"`]/)?.[1]; const known = Object.keys(DB_TABLES[m[2]]?.columns || {}); row.cols = ops[0] === 'select' && sel ? sel : known.filter(c => new RegExp(`\\b${c}\\b\\s*[:,}]`).test(chain)).join(', ') || (sel ?? 'the row built in ' + row.fn);
      row.filters = [...chain.matchAll(/\.(eq|is|in|gte|lte|neq|ilike|or)\('([^']+)'/g)].map(x => x[2]).join(', ');
    } else if (m[3] || m[0].startsWith('rpc(fn')) { row.kind = 'database function'; row.object = m[3] || 'email_is_registered'; row.op = 'call'; row.cols = [...chain.matchAll(/\b(p_[a-z_]+)\b/g)].map(x => x[1]).filter((v, i, a) => a.indexOf(v) === i).join(', ') || ((DB_RPCS[row.object] as any)?.args || []).map((a: any) => a.name || a).join(', '); }
    else if (m[1] !== undefined) { const o = chain.match(/^\s*\.([a-zA-Z]+)\(/)?.[1]; if (!o) continue; row.kind = 'files'; row.object = bucketName(m[1].trim()); row.op = o; }
    else if (m[6]) { row.kind = 'files'; row.object = 'workspace-files'; row.op = m[6]; }
    else if (m[4]) { if (/^(uid|role|admin)$/.test(m[4])) continue; row.kind = 'sign-in'; row.object = m[0].includes('admin') ? `auth.admin.${m[4]}` : `auth.${m[4]}`; row.op = 'call'; }
    else if (m[5]) { row.kind = 'server function'; row.object = m[5]; row.op = 'call'; }
    else continue;
    const tag = `${row.object} ${row.op}`; const fix = FIXED.find(([f, t]) => f.test(file) && (t.test(tag) || t.test(row.fn) || t.test(`${row.kind === 'files' ? 'storage ' : ''}${tag}`)));
    row.status = waits(row.object, file) ? 'WAITS FOR FIX 13 SQL' : fix ? `FIXED: ${fix[2]}` : 'OK'; rows.push(row);
  }
}
rows.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
const whoOf = (f: string) => /customer-portal\//.test(f) ? 'customer (own records), public link' : /ai-assist\//.test(f) ? 'staff' : /admin-users\//.test(f) ? 'Super Admin' : /customerPortalService/.test(f) ? 'customer; staff for the link' : /adminUserService/.test(f) ? 'Super Admin' : /authService|supabase\.ts|RegisterPage|usersRowRules/.test(f) ? 'the person signing in' : /brandingService/.test(f) ? 'staff; saving needs settings right' : /rateRowsService/.test(f) ? 'staff with Quotations' : 'staff';
const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim(); const count = (re: RegExp) => rows.filter(r => re.test(r.status)).length;
const summary = [`**Calls found: ${rows.length}** (${['table', 'database function', 'files', 'server function', 'sign-in'].map(k => `${rows.filter(r => r.kind === k).length} ${k}`).join(', ')}).`, '', '| Status | Count |', '|---|---|', `| OK: matches live today | ${count(/^OK/)} |`, `| FIXED in fix 14 | ${count(/^FIXED/)} |`, `| WAITS FOR FIX 13 SQL (and the \`ai-assist\` deploy) | ${count(/^WAITS/)} |`].join('\n');
const calls = ['| # | Place | In | Kind | Name | What | Columns / arguments | Filters | Who can reach it | Status |', '|---|---|---|---|---|---|---|---|---|---|', ...rows.map((r, i) => `| ${i + 1} | \`${r.file.replace(/^src\/|^supabase\/functions\//, '')}:${r.line}\` | ${r.fn} | ${r.kind} | \`${r.object}\` | ${r.op} | ${esc(r.cols) || '—'} | ${esc(r.filters) || '—'} | ${whoOf(r.file)} | ${r.status} |`)].join('\n');

// ---- screens: what each page takes from the shared data and which save functions it can call
const app = read('src/App.tsx'); const keys = [...WORKSPACE_COLLECTION_KEYS] as string[];
const ALIAS: Record<string, string> = { firmDetails: 'firmProfile' }; const WRITES = /^(add|update|save|delete|set(?!ActiveView|ViewParam|Active|Global)|create|issue|cancel|record|reverse|approve|reject|settle|generate|convert|mark|log|post|release|amend|archive|restore|import|bulk|allocate|roll|apply|confirm|decide|upload|dispute|surrender|extend|waive|link|move|file|submit)/;
const source = (f: string): string | null => ['.tsx', '.ts', '/index.ts', '/index.tsx'].map(x => f + x).find(x => fs.existsSync(path.join(root, x))) || null;
const imports = (f: string) => [...read(f).matchAll(/(?:from|import\()\s*'(\.[^']+)'/g)].map(m => source(path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1]!)))).filter((x): x is string => Boolean(x));
/** the page file and the parts it draws (components and hooks), never the shared context itself */
const partsOf = (f: string) => { const seen = new Set<string>(); const go = (x: string) => { if (seen.has(x) || /context\/|\/data\/|\/types/.test(x)) return; seen.add(x); if (/\/(pages|components)\/|\/lib\/use[A-Z]/.test(x)) imports(x).filter(y => /\/(pages|components)\/|\/lib\/use[A-Z]/.test(y)).forEach(go); }; go(f); return [...seen]; };
const usesOf = (f: string) => { const names = new Set<string>(); for (const p of partsOf(f)) for (const m of read(p).matchAll(/const\s*\{([^}]*)\}\s*=\s*useApp\(\)/g)) m[1]!.replace(/\/\/[^\n]*/g, '').split(',').map(x => x.split(':')[0]!.trim()).filter(Boolean).forEach(n => names.add(n)); return names; };
const componentOf = (v: string) => app.split(`effectiveView === '${v}'`).slice(1).map(x => x.slice(0, 900).split('effectiveView ===')[0]!.match(/<([A-Z]\w+(?:Page|Hub))\b/)?.[1]).find(Boolean) || '';
const fileOf = (c: string) => walk('src/pages').find(f => f.endsWith(`/${c}.tsx`)) || '';
const PROOF: Record<string, string> = {
  dashboard: 'fix14-n6, s8, s10; scripts/e2e/n6-today', shipments: 'fix14-n2, n5, t2; e2e n2, n5', shipping_instructions: 'fix14-t2; fix13-a', hbl: 'fix14-t2; r1-prints', mbl: 'fix14-t2; fix13-b', delivery_orders: 'fix14-t3', consolidation: 'round11c5; fix14-s8', export_manifest: 'fix14-s14; r1-prints', import_manifest: 'fix14-t3', arrival_notices: 'fix14-t3', tdr: 'fix14-s8 (TEU)', cargo_manifest: 'fix13-d (CSN); r1-prints',
  cha_tracker: 'fix14-links', dangerous_goods: 'r1-prints', vgm: 'fix13-b; r1-prints', container_control: 'fix14-n4, t6; e2e n4', trucking_jobs: 'r1-prints', quotation_pipeline: 'fix13-e; e2e s12-before-sql', invoicing: 'fix14-n3, s8, t5; e2e n3', payables: 'fix14-n2, s8', agent_accounting: 'r1-prints', crm: 'fix14-s8, n3, t2', vault: 'fix14-s5 (upload read back)', communication: 'fix14-s14', reports: 'fix14-n2, s8; e2e n2', intelligence: 'fix14-s8, s10', settings: 'fix14-s6 SQL, t5; local_stack_test', customer_portal: 'local_stack_test (own records only); fix13-f', tracking_hub: 'fix14-links', sailing_hub: 'fix13-c; fix14-n6',
};
const ROLES: Array<[string, string]> = [['super_admin', 'Admin'], ['operations', 'Ops'], ['finance', 'Finance'], ['sales', 'Sales'], ['customer', 'Customer']];
const views = Object.keys(VIEW_TO_PATH).filter(v => PROOF[v]);
const screens = ['| Screen | Address | Roles | Company data it reads | Saves through | Checked how |', '|---|---|---|---|---|---|', ...views.map(v => {
  const f = fileOf(componentOf(v)); const n = f ? usesOf(f) : new Set<string>(); const rd = [...new Set([...n].map(x => ALIAS[x] || x))].filter(x => keys.includes(x)); const wr = [...n].filter(x => WRITES.test(x) && !keys.includes(x));
  return `| ${v} | ${VIEW_TO_PATH[v]} | ${ROLES.filter(([r]) => canAccessModule(r as any, v as any)).map(([, l]) => l).join(', ')} | ${rd.join(', ') || (v === 'customer_portal' ? 'through `customer-portal` only' : '—')} | ${wr.slice(0, 14).join(', ') || '—'}${wr.length > 14 ? ` and ${wr.length - 14} more` : ''} | ${PROOF[v]}; page walk, all roles |`;
})].join('\n');

const put = (text: string, name: string, body: string) => { const a = `<!-- GENERATED ${name} -->`; const b = `<!-- END ${name} -->`; const i = text.indexOf(a); const j = text.indexOf(b); if (i < 0 || j < 0) throw new Error(`mark ${name} is missing`); return `${text.slice(0, i + a.length)}\n${body}\n${text.slice(j)}`; };
export const buildSyncMap = (doc: string) => put(put(put(doc, 'summary', summary), 'calls', calls), 'screens', screens);
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) { const f = 'docs/fix14-sync-map.md'; fs.writeFileSync(path.join(root, f), buildSyncMap(read(f))); console.log(summary); }
