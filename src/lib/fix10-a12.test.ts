/**
 * Fix 10 A12: a Customer login is tied to one party id; the portal scopes by that id only, never by name.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const portal = await import('./portalIdentity.ts');
const { syncProblems } = await import('./syncProof.ts');

test('A12: recordMatchesPartyId matches strictly by id, never by name', () => {
  assert.equal(portal.recordMatchesPartyId(['p-tapi', undefined], 'p-tapi'), true);
  assert.equal(portal.recordMatchesPartyId([' p-tapi '], 'p-tapi'), true);
  assert.equal(portal.recordMatchesPartyId(['p-other'], 'p-tapi'), false);
  assert.equal(portal.recordMatchesPartyId([], 'p-tapi'), false);
  assert.equal(portal.recordMatchesPartyId(['p-tapi'], ''), false, 'no id => matches nothing');
  assert.equal(portal.recordMatchesPartyId(['p-tapi'], undefined), false);
});

test('A12: the customer-party link map syncs to Supabase', () => {
  assert.deepEqual(syncProblems({ storageKey: 'maps_customer_party_links_v1', snapshotKey: 'customerPartyLinks', list: false }), []);
});

test('A12: the portal resolves the login party from the link map and matches by id only', () => {
  const page = read('../pages/customer-portal/CustomerPortalPage.tsx');
  assert.match(page, /customerPartyLinks \|\| \{\}/);
  // Fix 11 A7: shipper, consignee, notify or bill-to (same rule as the server slice)
  assert.match(page, /recordMatchesPartyId\(\[s\.shipperId, s\.consigneeId, \(s as any\)\.notifyPartyId, \(s as any\)\.billToPartyId\], customerPartyId\)/);
  assert.match(page, /recordMatchesPartyId\(\[i\.billToPartyId\], customerPartyId\)/);
});

test('A12: Settings > Users lets a Super Admin link a party to a Customer login', () => {
  const settings = read('../pages/settings/SettingsPage.tsx');
  // Fix 11 G2: isCustomerLogin(u.role) instead of a role-name comparison
  assert.match(settings, /isCustomerLogin\(u\.role\)/);
  assert.match(settings, /setCustomerPartyLinks\(/);
  assert.match(settings, /No party linked/);
});
