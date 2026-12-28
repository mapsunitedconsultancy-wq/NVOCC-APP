/**
 * Fix 10 — D12 server-scoped customer portal. Run: npx tsx src/lib/fix10-d12.test.ts
 * The scope filter is the single source of truth the Edge Function mirrors. Scope is by PARTY ID only (A12).
 */
import { scopeCustomerPortal, jobBelongsToParty, invoiceBelongsToParty, partyIdForCustomer, publicTrackingFor } from './customerPortalScope';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const snap = {
  shipments: [
    { id: 'J1', jobNumber: 'MT-1', referenceNo: 'PO-1', shipperId: 'P-TAPI', consigneeId: 'P-GULF', polName: 'Mundra', podName: 'Jebel Ali', status: 'sailed', statusLabel: 'Sailed', events: [{ title: 'Booking confirmed', timestamp: '01-Dec-2026' }, { title: 'Sailed', timestamp: '05-Dec-2026', location: 'Mundra' }] },
    { id: 'J2', referenceNo: 'MT-2', shipperId: 'P-OTHER', consigneeId: 'P-OTHER2' },
    { id: 'J3', referenceNo: 'MT-3', billToPartyId: 'P-TAPI' },
    { id: 'J4', referenceNo: 'MT-4', shipperId: 'P-TAPI', deleted_at: '2026-12-01' }, // deleted, excluded
  ],
  hbls: [{ id: 'H1', shipmentId: 'J1', hblNumber: 'HB-1' }, { id: 'H2', shipmentId: 'J2', hblNumber: 'HB-2' }],
  mbls: [{ id: 'M1', shipmentId: 'J1' }],
  invoices: [
    { id: 'I1', invoiceNumber: 'INV-1', billToPartyId: 'P-TAPI' },
    { id: 'I2', invoiceNumber: 'INV-2', billToPartyId: 'P-OTHER' },
    { id: 'I3', invoiceNumber: 'INV-3', shipmentId: 'J1' },           // by the customer's job
  ],
  // Fix 11 A7: a staff document reaches the customer only when marked visible; notices match by HBL number
  documents: [{ id: 'D1', shipmentId: 'J1', customerVisible: true }, { id: 'D2', shipmentId: 'J2', customerVisible: true }, { id: 'D3', shipmentId: 'J1' }],
  arrivalNotices: [{ id: 'AN1', hblNumber: 'HB-1' }],
  deliveryOrders: [{ id: 'DO1', shipmentId: 'J2' }],
  customerPartyLinks: { 'tapi@buyer.com': 'P-TAPI' },
};

console.log('D12 — party membership (by id only, A12)');
ok('job as shipper belongs', jobBelongsToParty(snap.shipments[0], 'P-TAPI'));
ok('job as consignee belongs (Gulf)', jobBelongsToParty(snap.shipments[0], 'P-GULF'));
ok('job as bill-to belongs', jobBelongsToParty(snap.shipments[2], 'P-TAPI'));
ok('another party does NOT match a lookalike', !jobBelongsToParty({ shipperId: 'P-TAPIX', shipperName: 'Tapi Chem' }, 'P-TAPI'));
ok('invoice by bill-to id', invoiceBelongsToParty(snap.invoices[0], 'P-TAPI') && !invoiceBelongsToParty(snap.invoices[1], 'P-TAPI'));

console.log('D12 — scope returns ONLY the customer slice');
const s = scopeCustomerPortal({ partyId: 'P-TAPI', ...snap });
ok('jobs J1 + J3 only (J2 other, J4 deleted)', s.shipments.map(j => j.id).sort().join(',') === 'J1,J3');
ok('HBLs scoped to the jobs (H1 only)', s.hbls.map(h => h.id).join(',') === 'H1');
ok('MBLs scoped (M1)', s.mbls.map(m => m.id).join(',') === 'M1');
// Fix 11 A7: invoices billed to this party only (I3 is on the customer's job but billed to nobody / someone else)
ok('invoices: own bill-to only, not others on the same job', s.invoices.map(i => i.id).sort().join(',') === 'I1');
ok('documents scoped (D1 visible; D3 not marked visible)', s.documents.map(d => d.id).join(',') === 'D1');
ok('arrival notices scoped (AN1)', s.arrivalNotices.map(a => a.id).join(',') === 'AN1');
ok('delivery orders NOT leaked (DO1 is for J2)', s.deliveryOrders.length === 0);

console.log('D12 — a different party sees its own, nothing of Tapi');
const other = scopeCustomerPortal({ partyId: 'P-OTHER', ...snap });
ok('P-OTHER sees J2 only', other.shipments.map(j => j.id).join(',') === 'J2');
ok('P-OTHER never sees Tapi invoices', !other.invoices.some(i => i.id === 'I1' || i.id === 'I3'));

console.log('D12 — partyId comes from the company map, by email');
ok('known email → party', partyIdForCustomer(snap.customerPartyLinks, 'TAPI@buyer.com') === 'P-TAPI');
ok('unknown email → empty (no access)', partyIdForCustomer(snap.customerPartyLinks, 'stranger@x.com') === '');

console.log('D12 — public tracking: milestones only, by token');
const tokenMap = { 'tok-abc': 'J1' };
const pt = publicTrackingFor(snap.shipments, tokenMap, 'tok-abc');
ok('resolves the job', pt.found && pt.jobRef === 'MT-1');
ok('returns milestones', (pt.milestones || []).length === 2 && pt.milestones[1].location === 'Mundra');
ok('a bad token finds nothing', publicTrackingFor(snap.shipments, tokenMap, 'nope').found === false);
// the view object carries no money/invoice fields
ok('no financial fields in the public view', !('invoices' in pt) && !('billToPartyId' in pt));

console.log('D12 — wiring (migration, edge function, client, no snapshot for customers)');
ok('ONE fix10 migration exists', /fix10_no_customer_snapshot/.test(read('supabase/migrations/20261226000001_fix10.sql')));
ok('migration blocks customer from tenant_workspace_state', /tenant_workspace_state[\s\S]*current_user_role\(\) <> 'customer'/.test(read('supabase/migrations/20261226000001_fix10.sql')));
ok('customer_portal_tokens table created', /create table if not exists public\.customer_portal_tokens/.test(read('supabase/migrations/20261226000001_fix10.sql')));
ok('edge function exists with both paths', /action === 'track'/.test(read('supabase/functions/customer-portal/index.ts')) && /buildCustomerPortalSlice/.test(read('supabase/functions/customer-portal/index.ts')));
ok('client loads slice for customer role only', /isCustomerLogin\(currentUserRoleRef\.current\)/.test(read('src/context/AppContext.tsx')) && /fetchCustomerPortalSlice/.test(read('src/context/AppContext.tsx')));
ok('customer never saves the snapshot', /if \(isCustomerLogin\(currentUserRoleRef\.current\)\) return;/.test(read('src/context/AppContext.tsx')));
ok('public tracking page resolves a token for outsiders', /fetchPublicTracking/.test(read('src/pages/tracking/PublicTrackingPage.tsx')) && /data-public-track-remote/.test(read('src/pages/tracking/PublicTrackingPage.tsx')));

console.log(`\nfix10-d12: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
