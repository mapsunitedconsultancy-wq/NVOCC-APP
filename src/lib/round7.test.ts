import test from 'node:test';
import assert from 'node:assert/strict';
import { percentChange, formatPercentChange, monthlyRevenueTrend, cutoffsMetPercent, newBookingsToday, carrierOnTimePercent, bookingsGrowth7d } from './dashboardMetrics.ts';
import { DEMO_TENANT_KEY, resolveTenantKey, workspaceOwnerForUser, isNewTenantWorkspace } from './tenantWorkspace.ts';

// ---------- Group A ----------
test('A: dashboard numbers show a dash when there is no data', () => {
  assert.equal(percentChange(5, 0), null);
  assert.equal(formatPercentChange(null), '—');
  assert.equal(formatPercentChange(14), '+14%');
  assert.equal(bookingsGrowth7d([]), null);
  assert.equal(cutoffsMetPercent([]), null);
  assert.equal(newBookingsToday([]), null);
  assert.equal(carrierOnTimePercent([], 'MSC'), null);
  const months = monthlyRevenueTrend([], [], []);
  assert.equal(months.length, 6);
  assert.ok(months.every(m => m.valueINR === 0));
});

test('A: carrier on-time % comes from the tenant own arrived jobs', () => {
  const rows: any[] = [
    { carrierName: 'MSC', eta: '2026-10-10', actualArrival: '2026-10-09' },
    { carrierName: 'MSC', eta: '2026-10-10', actualArrival: '2026-10-14' },
    { carrierName: 'Maersk', eta: '2026-10-10', actualArrival: '' },
  ];
  assert.equal(carrierOnTimePercent(rows, 'msc'), 50);
  assert.equal(carrierOnTimePercent(rows, 'Maersk'), null);
});

test('A: new sign-ups get their own tenant key; old accounts stay on the demo key', () => {
  assert.equal(resolveTenantKey({}), DEMO_TENANT_KEY);
  assert.equal(resolveTenantKey({ tenantId: 'abc' }), 'abc');
  assert.equal(workspaceOwnerForUser({ email: 'x@mapsfreight.com', user_metadata: { firm: { tenantId: 'abc' } } }), DEMO_TENANT_KEY);
  // Round 11 fix 1 (A2): the company comes from app_metadata (service-role only), never from user_metadata
  assert.equal(workspaceOwnerForUser({ email: 'new@client.com', app_metadata: { tenantId: 'abc' } }), 'abc');
  assert.equal(workspaceOwnerForUser({ email: 'new@client.com', user_metadata: { firm: { tenantId: 'abc' } } }), DEMO_TENANT_KEY, 'user_metadata is ignored (legacy account without an id stays on demo)');
  assert.equal(isNewTenantWorkspace(), false);
});
