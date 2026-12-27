import test from 'node:test';
import assert from 'node:assert/strict';
import { workspaceOwnerForUser, DEMO_TENANT_KEY } from './tenantWorkspace.ts';
import { sortAuditNewestFirst } from './auditOrder.ts';
import { pickUpcomingCutoffs } from './time.ts';
import { teuInMonth, monthlyRevenueTrend, currentMonthRevenue } from './dashboardMetrics.ts';
import { getIssueDoBlockReason, isArrivalNoticeSentForHbl } from './arrivalNoticeRules.ts';
import { quoteHasBooking } from './quoteBooking.ts';

test('Bug 1: new sign-ups never get the demo workspace', () => {
  const newUser = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'new@firm.com', created_at: '2026-12-15T10:00:00Z', user_metadata: {} };
  assert.equal(workspaceOwnerForUser(newUser), newUser.id);
  // Round 11 fix 1 (A2): the company is app_metadata.tenantId; a tenantId written into user_metadata is ignored
  const saved = { ...newUser, app_metadata: { tenantId: 'own-1' } };
  assert.equal(workspaceOwnerForUser(saved), 'own-1');
  const forged = { ...newUser, user_metadata: { firm: { tenantId: 'INMUN1' }, tenantId: 'own-1' } };
  assert.equal(workspaceOwnerForUser(forged), newUser.id, 'a self-written user_metadata company is not trusted');
  const legacy = { id: 'x', email: 'old@firm.com', created_at: '2026-03-01T10:00:00Z', user_metadata: {} };
  assert.equal(workspaceOwnerForUser(legacy), DEMO_TENANT_KEY);
  // Fix 12 S10: info@mapsai.in is a real company login now (not a demo email): created after the cut-off = its own id
  const director = { ...newUser, email: 'INFO@mapsai.in' };
  assert.equal(workspaceOwnerForUser(director), newUser.id);
  assert.equal(workspaceOwnerForUser({ ...newUser, email: 'a@mapsfreight.com' }), DEMO_TENANT_KEY);
});

test('Bug 2: audit entries are newest first by real time', () => {
  const rows = [
    { id: 'a', timestamp: '10 Dec 2026 09:00 IST' },
    { id: 'b', timestamp: '14 Dec 2026 16:05 IST' },
    { id: 'c', timestamp: '2026-12-12T11:30:00+05:30' },
    { id: 'd', timestamp: '14 Dec 2026 08:00 IST' },
  ];
  assert.deepEqual(sortAuditNewestFirst(rows).map(r => r.id), ['b', 'd', 'c', 'a']);
});

test('Bug 5: only future cutoffs, soonest first', () => {
  const list = [
    { n: 'past', diffMs: -5000, isPast: true },
    { n: 'later', diffMs: 90000, isPast: false },
    { n: 'soon', diffMs: 1000, isPast: false },
    { n: 'now', diffMs: 0, isPast: false },
  ];
  assert.deepEqual(pickUpcomingCutoffs(list).map(x => x.n), ['soon', 'later']);
});

const job = (id: string, created: string, boxes: string[], service = 'FCL'): any => ({
  id, createdDate: created, serviceType: service, status: 'booked', containers: boxes.map(e => ({ equipmentType: e })),
});

test('Bug 6: TEU counts only the current calendar month', () => {
  const jobs = [job('1', '04-12-2026', ["40'HC", "20'GP"]), job('2', '20-11-2026', ["40'HC"]), job('3', '10-12-2025', ["20'GP"])];
  assert.equal(teuInMonth(jobs, 2026, 11).total, 3);
  assert.equal(teuInMonth(jobs, 2026, 10).total, 2);
});

test('Bug 4: revenue card equals the last bar of the trend', () => {
  const today = new Date(2026, 11, 14);
  const jobs = [job('1', '04-12-2026 10:15 IST', ["40'HC"])];
  const trend = monthlyRevenueTrend(jobs, [], [], today);
  assert.equal(currentMonthRevenue(jobs, [], [], today), trend[trend.length - 1].valueINR);
});

test('Bug 7: Issue DO blocked on mismatch or missing IEC', () => {
  assert.match(getIssueDoBlockReason({ isIecVerified: true, consigneeIec: '1234567890' }, { matched: false, reason: 'MBL X not in MBL Register' })!, /MBL X/);
  assert.match(getIssueDoBlockReason({ isIecVerified: false, consigneeIec: '' }, { matched: true, reason: '' })!, /IEC/);
  assert.equal(getIssueDoBlockReason({ isIecVerified: true, consigneeIec: '1234567890' }, { matched: true, reason: '' }), null);
});

test('Bug 8: arrival notice status comes from the notice record', () => {
  const notices = [{ hblNumber: 'H1', status: 'DRAFT' }, { hblNumber: 'H2', status: 'SENT' }];
  assert.equal(isArrivalNoticeSentForHbl('H1', notices, true), false);
  assert.equal(isArrivalNoticeSentForHbl('h2', notices, false), true);
  assert.equal(isArrivalNoticeSentForHbl('H3', notices, true), true);
  assert.equal(isArrivalNoticeSentForHbl('H3', notices, false), false);
});

test('Bug 9: booked quotes have no +Book', () => {
  // Fix 11 D1: a booking id counts only while that job exists and is live
  assert.equal(quoteHasBooking({ quoteNumber: 'Q-1', bookingCreatedId: 'MAPS-1' }, [{ id: 'MAPS-1', status: 'booked' }]), true);
  assert.equal(quoteHasBooking({ quoteNumber: 'Q-1', bookingCreatedId: 'MAPS-1' }, []), false);
  assert.equal(quoteHasBooking({ quoteNumber: 'Q-2' }, [{ referenceNo: 'q-2', status: 'booked' }]), true);
  assert.equal(quoteHasBooking({ quoteNumber: 'Q-2' }, [{ referenceNo: 'Q-2', status: 'cancelled' }]), false);
  assert.equal(quoteHasBooking({ quoteNumber: 'Q-3' }, []), false);
});
