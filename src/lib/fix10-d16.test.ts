/**
 * Fix 10 — D16 mobile layout & approvals. Run: npx tsx src/lib/fix10-d16.test.ts
 * These are layout guarantees, so the test checks the structural rules are in place (no page-wide horizontal scroll,
 * a drawer sidebar, a phone-friendly approvals view with approve/reject + reason).
 */
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

console.log('D16 — no page-wide horizontal scroll');
const css = read('src/index.css');
ok('body hides horizontal overflow', /body\s*\{[^}]*overflow-x:\s*hidden/s.test(css));
ok('main content wrappers are min-width:0', /main,[\s\S]*min-width:\s*0/.test(css));
const app = read('src/App.tsx');
ok('main area is overflow-x-hidden', /<main[^>]*overflow-x-hidden/.test(app));

console.log('D16 — sidebar is a drawer on small screens');
const side = read('src/components/layout/Sidebar.tsx');
ok('desktop sidebar hidden below lg', /hidden lg:flex/.test(side));
ok('mobile drawer with overlay + close', /lg:hidden/.test(side) && /onCloseMobile/.test(side));

console.log('D16 — approvals usable on a phone');
const appr = read('src/components/common/ApprovalQueueModal.tsx');
ok('modal padding + width are responsive', /p-3 sm:p-4/.test(appr) && /w-full max-w-3xl/.test(appr));
ok('rows stack on phone (flex-col sm:flex-row)', /flex-col sm:flex-row/.test(appr));
ok('approve + reject with a reason note', /decisionNotes/.test(appr) && /handleDecide\(req, 'Approved'\)/.test(appr) && /handleDecide\(req, 'Rejected'\)/.test(appr));

console.log('D16 — key tables scroll inside their card (not the page)');
for (const [f, label] of [
  ['src/pages/dashboard/DashboardPage.tsx', 'Dashboard'],
  ['src/pages/shipments/ShipmentsPage.tsx', 'Shipments'],
  ['src/pages/container-control/ContainerControlPage.tsx', 'Container Control'],
  ['src/pages/invoicing/InvoicingPage.tsx', 'Invoicing'],
] as const) {
  const src = read(f);
  const tables = (src.match(/<table/g) || []).length;
  const wraps = (src.match(/overflow-x-auto/g) || []).length;
  ok(`${label}: every table has an overflow-x-auto wrapper`, wraps >= tables);
}

console.log(`\nfix10-d16: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
