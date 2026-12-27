/**
 * Round 8c: company isolation.
 * A second company must see none of the first company's jobs, containers, settings, bank accounts or revenue.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

// ---- a tiny fake browser (localStorage / sessionStorage / IndexedDB / reload) -------------------------------
class FakeStorage {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
  keys() { return [...this.m.keys()]; }
}
const g: any = globalThis;
const fakeLocal = new FakeStorage();
const fakeSession = new FakeStorage();
const state = { reloads: 0, deletedDbs: [] as string[] };
g.localStorage = fakeLocal;
g.sessionStorage = fakeSession;
g.window = {
  location: { reload: () => { state.reloads++; } },
  indexedDB: { deleteDatabase: (n: string) => { state.deletedDbs.push(n); } },
};

// import AFTER the fake browser exists (the module looks for localStorage when it loads)
const tw = await import('./tenantWorkspace.ts');
const iso = await import('./workspaceIsolation.ts');
const metrics = await import('./dashboardMetrics.ts');
const dnd = await import('./ddTariffs.ts');
const mock = await import('../data/mockData.ts');

tw.installWorkspaceWriteGuard();

const COMPANY_A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const COMPANY_B = 'bbbbbbbb-0000-4000-8000-00000000000b';
const userB = { id: COMPANY_B, email: 'owner@company-b.com', created_at: '2026-12-16T10:00:00Z', user_metadata: {} };

function putCompanyAData() {
  fakeLocal.setItem(tw.WORKSPACE_OWNER_KEY, COMPANY_A);
  fakeLocal.setItem('maps_shipments', JSON.stringify([{ id: 'A-JOB-1' }]));
  fakeLocal.setItem('maps_managed_containers_v2', JSON.stringify([{ id: 'A-BOX-1' }]));
  fakeLocal.setItem('maps_invoices_v3', JSON.stringify([{ id: 'A-INV-1' }]));
  fakeLocal.setItem('maps_firm_details', JSON.stringify({ tenantId: COMPANY_A, gstin: '24AAAAA0000A1Z5', bankAccounts: [{ id: 'bank-A' }], branches: [{ id: 'br-A' }] }));
  fakeLocal.setItem('maps_firm_identity', JSON.stringify({ gstin: '24AAAAA0000A1Z5' }));
  fakeSession.setItem('maps_firm_identity', JSON.stringify({ gstin: '24AAAAA0000A1Z5' }));
}

test('company data found in the browser with another company stamp is thrown away on load', () => {
  fakeLocal.clear(); fakeSession.clear();
  fakeLocal.setItem(tw.WORKSPACE_OWNER_KEY, COMPANY_B);
  fakeLocal.setItem('maps_shipments', JSON.stringify([{ id: 'MAPS-249289' }]));
  fakeLocal.setItem('maps_firm_details', JSON.stringify({ gstin: '24DEMO' }));
  fakeLocal.setItem(tw.WORKSPACE_DATA_STAMP_KEY, COMPANY_A); // written by company A's session, after its data
  assert.equal(tw.purgeForeignWorkspaceData(), true);
  assert.equal(fakeLocal.getItem('maps_shipments'), null);
  assert.equal(fakeLocal.getItem('maps_firm_details'), null);
  assert.equal(fakeLocal.getItem(tw.WORKSPACE_DATA_STAMP_KEY), COMPANY_B);
});

test('the demo company browser data is never purged', () => {
  fakeLocal.clear();
  fakeLocal.setItem(tw.WORKSPACE_OWNER_KEY, tw.DEMO_TENANT_KEY);
  fakeLocal.setItem('maps_shipments', JSON.stringify([{ id: 'MAPS-249289' }]));
  assert.equal(tw.purgeForeignWorkspaceData(), false);
  assert.ok(fakeLocal.getItem('maps_shipments'));
});

test('a new company has no demo lists, and its own name in the sidebar', () => {
  fakeLocal.clear();
  fakeLocal.setItem(tw.WORKSPACE_OWNER_KEY, COMPANY_B);
  assert.equal(tw.isNewTenantWorkspace(), true);
  assert.deepEqual(tw.demoOnly([{ id: 'demo-rate' }]), []);
  const label = tw.getWorkspaceLabel({ tradeName: 'Company B Logistics' }, COMPANY_B);
  assert.equal(label.title, 'Company B Logistics');
  assert.ok(!label.title.includes('INMUN1') && !label.title.includes('Mundra'));
  // the demo company keeps its label and lists
  fakeLocal.setItem(tw.WORKSPACE_OWNER_KEY, tw.DEMO_TENANT_KEY);
  assert.equal(tw.getWorkspaceLabel(null, tw.DEMO_TENANT_KEY).title, 'Mundra Hub (INMUN1)');
  assert.deepEqual(tw.demoOnly([1, 2]), [1, 2]);
});

test('a snapshot polluted with demo jobs, containers, invoices and parties is cleaned for a new company', () => {
  const ids = iso.getDemoRecordIds();
  const demoJob = [...ids.shipments][0];
  const demoBox = [...ids.managedContainers][0];
  const demoInvoice = [...ids.invoices][0];
  const demoParty = [...ids.parties][0];
  assert.ok(demoJob && demoBox && demoInvoice && demoParty, 'demo data exists to test against');
  const polluted = {
    shipments: [{ id: demoJob }, { id: 'B-JOB-1' }],
    managedContainers: [{ id: demoBox }, { id: 'B-BOX-1' }],
    invoices: [{ id: demoInvoice }],
    parties: [{ id: demoParty }, { id: 'B-PARTY-1' }],
    firmDetails: { gstin: 'keep-as-is' },
  };
  const clean = iso.stripDemoRecordsFromSnapshot(polluted);
  assert.deepEqual(clean.shipments.map((r: any) => r.id), ['B-JOB-1']);
  assert.deepEqual(clean.managedContainers.map((r: any) => r.id), ['B-BOX-1']);
  assert.deepEqual(clean.invoices, []);
  assert.deepEqual(clean.parties.map((r: any) => r.id), ['B-PARTY-1']);
  assert.equal(polluted.shipments.length, 2, 'the original object is not changed');
});

test('revenue, TEU and trade lanes of an empty company are all empty, and never use the demo company numbers', () => {
  const today = new Date(2026, 11, 16);
  assert.equal(metrics.currentMonthRevenue([], [], [], today), 0);
  assert.equal(metrics.teuThisMonth([], today).total, 0);
  assert.deepEqual(metrics.topLanesThisMonth([], [], [], today), []);
  assert.ok(metrics.monthlyRevenueTrend([], [], [], today).every((m: any) => !m.valueINR));
  // demo jobs do exist in the code, so this proves the empty company is not reading them
  assert.ok((mock.MOCK_SHIPMENTS as any[]).length > 0);
});

test('revenue and lanes only count the company\'s own jobs, in the current month (IST)', () => {
  const today = new Date(2026, 11, 16);
  const job = (id: string, created: string, pol: string, pod: string, boxes: string[]): any => ({
    id, createdDate: created, status: 'booked', serviceType: 'FCL', polCode: pol, podCode: pod,
    containers: boxes.map(e => ({ equipmentType: e })),
  });
  const own = [job('B1', '04-12-2026', 'INNSA', 'AEJEA', ["40'HC", "20'GP"]), job('B2', '10-11-2026', 'INMUN', 'DEHAM', ["40'HC"])];
  const lanes = metrics.topLanesThisMonth(own, [], [], today);
  assert.equal(lanes.length, 1, 'November job is not counted');
  assert.equal(lanes[0].key, 'INNSA → AEJEA');
  assert.equal(lanes[0].teu, 3);
  assert.equal(lanes[0].teu, metrics.teuThisMonth(own, today).total, 'same month rule as the TEU This Month card');
});

test('free days come from the job, not from a fixed 14; day-1 storage stays 0 within free days', () => {
  const job: any = {
    id: 'B-JOB-1', status: 'booked', carrierScac: 'MAEU', podCode: 'AEJEA', freeDaysQty: 7,
    containers: [{ containerNumber: 'MSKU8880016', equipmentType: "40'HC" }],
  };
  const r: any = dnd.computeDnD('B-JOB-1', { shipments: [job], managedContainers: [] });
  assert.equal(r.freeDays, 7);
  // Fix 11 C10: the box's own record on THIS job (a record of another job with the same number is another occurrence)
  const own: any = { id: 'c1', containerNumber: 'MSKU8880016', shipmentId: 'B-JOB-2', freeTimeDays: 10, freeTimeDaysManual: true };
  const plain: any = { id: 'B-JOB-2', status: 'booked', carrierScac: 'MAEU', podCode: 'AEJEA', containers: [{ containerNumber: 'MSKU8880016', equipmentType: "40'HC" }] };
  assert.equal((dnd.computeDnD('B-JOB-2', { shipments: [plain], managedContainers: [own] }) as any).freeDays, 10);
});

// NOTE: the next two tests switch the page into "reloading" mode, which cannot be undone, so they run last.
test('B signs in on a browser that held company A: every A record, setting and bank account is cleared', () => {
  fakeLocal.clear(); fakeSession.clear(); state.reloads = 0; state.deletedDbs = [];
  putCompanyAData();
  const reloading = tw.reconcileWorkspaceOwner(userB);
  assert.equal(reloading, true);
  assert.equal(state.reloads, 1);
  assert.equal(fakeLocal.getItem(tw.WORKSPACE_OWNER_KEY), COMPANY_B);
  for (const key of ['maps_shipments', 'maps_managed_containers_v2', 'maps_invoices_v3', 'maps_firm_details', 'maps_firm_identity']) {
    assert.equal(fakeLocal.getItem(key), null, `${key} must be empty for company B`);
  }
  assert.equal(fakeSession.getItem('maps_firm_identity'), null);
  assert.ok(state.deletedDbs.includes('maps_nvocc_firm_db'), 'company profile copy in IndexedDB is removed');
});

test('while the page switches company, the old company screens cannot write their records back', () => {
  // (the previous test left the page in "reloading" mode)
  assert.equal(tw.isWorkspaceReloading(), true);
  fakeLocal.setItem('maps_shipments', JSON.stringify([{ id: 'A-JOB-1' }, { id: 'DEMO-JOB' }]));
  assert.equal(fakeLocal.getItem('maps_shipments'), null);
});
