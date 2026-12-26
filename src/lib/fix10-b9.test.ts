/**
 * Fix 10 — B7 (Super Admin may decide a Finance request when no Finance user) and
 *          B10 (job P&L shows "Estimate" and the estimate can be cleared).
 * Run: npx tsx src/lib/fix10-b9.test.ts
 */
import { can, rolesAllowedText, cannotReason } from '../utils/rbac';
import { computeJobPnl } from './jobPnl';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function check(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

console.log('B7 — Finance request: Super Admin decides only when no active Finance user');
const finReq = { approverRole: 'finance' };
check('Finance always decides a Finance request', can('finance', 'approval.decide', finReq) === true);
check('Super Admin cannot when a Finance user exists', can('super_admin', 'approval.decide', { approverRole: 'finance', hasActiveFinanceUser: true }) === false);
check('Super Admin CAN when there is no Finance user', can('super_admin', 'approval.decide', { approverRole: 'finance', hasActiveFinanceUser: false }) === true);
check('wording names the fallback when no Finance user', rolesAllowedText('approval.decide', { approverRole: 'finance', hasActiveFinanceUser: false }) === 'Finance or Super Admin');
check('wording is Finance only when a Finance user exists', rolesAllowedText('approval.decide', { approverRole: 'finance', hasActiveFinanceUser: true }) === 'Finance');
check('Sales still cannot decide a Finance request', can('sales', 'approval.decide', { approverRole: 'finance', hasActiveFinanceUser: false }) === false);
check('reason empty once Super Admin is allowed', cannotReason('super_admin', 'approval.decide', { approverRole: 'finance', hasActiveFinanceUser: false }) === '');

console.log('B7 — screens pass hasActiveFinanceUser');
check('Approval queue computes active Finance user', /hasActiveFinanceUser = \(users \|\| \[\]\)\.some/.test(read('src/components/common/ApprovalQueueModal.tsx')));
check('DO page uses can() with the fallback ctx', /can\(currentUser, 'approval\.decide', doApproverCtx\)/.test(read('src/pages/delivery-orders/DeliveryOrderPage.tsx')));

console.log('B10 — job P&L marks estimated cost, and the estimate can be cleared');
const job: any = { id: 'J1', jobType: 'Export', totalCostINR: 50000, charges: [{ chargeName: 'Ocean Freight', category: 'Ocean Freight', amount: 100000, amountInINR: 100000, currency: 'INR', billedTo: 'shipper' }] };
const pnl = computeJobPnl(job, [], [], () => 0);
check('no vendor bill → cost source is Estimate', pnl.costSourceSummary === 'Estimate');
const page = read('src/pages/shipments/ShipmentDetailPage.tsx');
check('header shows the Estimate label', /marginBasisNow === 'Estimate' \? 'Estimate' : 'Part estimate'/.test(page));
check('a "Clear estimate" control exists', /data-clear-estimate/.test(page));
check('clearing zeroes planned cost and drops cost lines', /totalCostINR: 0,[\s\S]{0,80}filter\(c => !\(c as any\)\.isCost\)/.test(page));

console.log(`\nfix10-b9: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
