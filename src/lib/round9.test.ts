/**
 * Round 9: a brand-new company sees no demo content and no pre-filled forms;
 * the demo company still sees its samples.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

class FakeStorage {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}
const g: any = globalThis;
const fakeLocal = new FakeStorage();
g.localStorage = fakeLocal;
g.sessionStorage = new FakeStorage();
g.window = { location: { reload: () => {} }, indexedDB: { deleteDatabase: () => {} } };

const tw = await import('./tenantWorkspace.ts');
const metrics = await import('./dashboardMetrics.ts');
const qa = await import('./quoteAnalytics.ts');
const fleet = await import('./containerFleet.ts');
const numbering = await import('./invoiceNumbering.ts');

const SAMPLE_ALERTS = [{ id: 'n1', title: 'Krishna Ceramics RTGS' }, { id: 'n2', title: 'MRKU8891235 demurrage' }];

function asNewCompany() { fakeLocal.setItem(tw.WORKSPACE_OWNER_KEY, 'bbbbbbbb-0000-4000-8000-00000000000b'); }
function asDemoCompany() { fakeLocal.setItem(tw.WORKSPACE_OWNER_KEY, tw.DEMO_TENANT_KEY); }

test('new company: alerts bell starts empty, demo company keeps its sample alerts', () => {
  asNewCompany();
  assert.deepEqual(tw.demoOnly(SAMPLE_ALERTS), []);
  asDemoCompany();
  assert.equal(tw.demoOnly(SAMPLE_ALERTS).length, 2);
});

test('new company: forms open blank; demo company keeps sample values', () => {
  asNewCompany();
  assert.equal(tw.demoSample('Jebel Ali', ''), '');
  assert.equal(tw.demoSample(18500, 0), 0);
  assert.equal(tw.demoSample('DEHAM', ''), '');
  asDemoCompany();
  assert.equal(tw.demoSample('Jebel Ali', ''), 'Jebel Ali');
  assert.equal(tw.demoSample(18500, 0), 18500);
  assert.equal(tw.demoSample('DEHAM', ''), 'DEHAM');
});

test('empty company: dashboard numbers are empty, not made-up', () => {
  assert.deepEqual(metrics.shipmentStatusMix([]), []);
  assert.deepEqual(metrics.topShippersByRevenue([], [], []), []);
  assert.deepEqual(metrics.portThroughput([]), []);
  assert.equal(fleet.sumContainerExposureINR([], []), 0);
  assert.deepEqual(fleet.cfsDwellStats([]), []);
});

test('empty company: quote analytics has no corridors, win rates, lost reasons or close time', () => {
  assert.deepEqual(qa.corridorStats([]), []);
  assert.deepEqual(qa.salespersonStats([]), []);
  assert.deepEqual(qa.lostReasonBreakdown([]), []);
  assert.deepEqual(qa.carrierMarginStats([]), []);
  assert.equal(qa.avgQuoteToCloseDays([]), null);
});

test('voyage range label is taken from real dates, not a fixed "October - November 2026"', () => {
  const label = metrics.voyageRangeLabel([]);
  assert.ok(!/October - November 2026/.test(label));
  const real = metrics.voyageRangeLabel([
    { status: 'booked', etd: '2027-03-05', eta: '2027-03-28' } as any,
  ]);
  assert.match(real, /2027/);
});

test('new company numbering uses a neutral prefix from its own name, never MAPS', () => {
  assert.equal(numbering.derivePrefixFromName('Sunrise Exports Pvt Ltd'), 'SE');
  assert.equal(numbering.derivePrefixFromName('Acme'), 'ACME');
  assert.equal(numbering.derivePrefixFromName(''), '');
  assert.equal(numbering.seriesPrefix(''), 'DOC');
  assert.equal(numbering.buildSeriesNumber('', '26-27', 1, false), 'DOC/26-27/0001');
});

// ---- guards on the screens (read the source so a later edit cannot quietly bring the problem back) ----
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('booking wizard: step tabs go through the same checks and Save re-checks every step', () => {
  const src = read('../pages/shipments/CreateShipmentModal.tsx');
  assert.match(src, /onClick=\{\(\) => goToStep\(st\.s\)\}/);
  assert.match(src, /firstFailingStep\(7\)/);
  assert.ok(!/onClick=\{\(\) => setStep\(st\.s\)\}/.test(src));
  assert.match(src, /Pending — select the \$\{jobType === 'Import' \? 'consignee' : 'shipper'\}/);
});

test('delivery order gates: waiver is Finance or Super Admin only and is logged', () => {
  const src = read('../pages/delivery-orders/CreateDeliveryOrderModal.tsx');
  // Round 11 fix 1 (A3): the role rule lives in doRelease.ts (canWaiveDoGate) and the audit row is written by the data layer
  assert.match(src, /canWaiveDoGate\(currentUser\?\.role\)/);
  assert.match(src, /requestDoGateOverride\(/);
  assert.match(read('../context/AppContext.tsx'), /'DO_RELEASE_WAIVER'/);
  const page = read('../pages/delivery-orders/DeliveryOrderPage.tsx');
  // Fix 10 B7: the DO-release waiver now goes through can('approval.decide') with the finance-fallback context,
  // so Super Admin can decide only when the company has no active Finance user.
  assert.match(page, /const isApprover = can\(currentUser, 'approval\.decide', doApproverCtx\);/);
  assert.match(read('../lib/approvalRules.ts'), /Finance or Super Admin/);
});

test('wipe sample data needs a typed confirmation; vault no longer opens an empty wizard', () => {
  const settings = read('../pages/settings/SettingsPage.tsx');
  assert.match(settings, /wipeConfirmMatches/);
  assert.match(settings, /disabled=\{!wipeConfirmMatches\}/);
  const vault = read('../pages/documents/DocumentVaultPage.tsx');
  assert.ok(!/Create Shipment from Scanned Invoice/.test(vault)); // F4: the dead button is hidden
});

test('small items: TDS defaults to none, seal wording agrees, test buttons hidden for new companies', () => {
  // Fix 10 B4: TDS state is now a section+deductee key with an editable rate; it still defaults to "no TDS".
  assert.match(read('../pages/payables/PayablesPage.tsx'), /useState<string>\(TDS_DEFAULT_KEY\)/);
  assert.ok(!/Default Carrier Seal/.test(read('../components/common/AccountSettingsModal.tsx')));
  assert.match(read('../pages/manifests/ImportManifestPage.tsx'), /!isNewTenantWorkspace\(\) && \(/);
  assert.match(read('../pages/container-control/ContainerControlPage.tsx'), /!isNewTenantWorkspace\(\) && \(/);
});

test('letterhead shows only the company\'s own saved details (no fixed IEC or phone)', () => {
  const src = read('../pages/rates-quotes/QuotationPipelinePage.tsx');
  assert.ok(!/AARCM6698J|8160024858/.test(src));
  assert.match(src, /firmDetails\.iec && `IEC:/);
});

test('invoicing: open-receivables subtext is a real count, not fixed text', () => {
  const src = read('../pages/invoicing/InvoicingPage.tsx');
  assert.ok(!/Morbi|Kutch shippers/.test(src));
  assert.match(src, /\{unpaidInvoices\.length\} unpaid invoice/);
  assert.match(src, /unpaidInvoices\.length > 0 &&/);
});
