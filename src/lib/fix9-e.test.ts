/**
 * Fix 9, Part E: small fixes. Pure rules are tested directly; screen wiring is checked as source text.
 * Every test passes its own "today" so none depends on the real clock.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const userAdmin = await import('./userAdmin.ts');
const doForm = await import('./doForm.ts');
const quotes = await import('./quoteAnalytics.ts');
const carriers = await import('./carrierOptions.ts');
const dashView = await import('./dashboardView.ts');
const comm = await import('./commHonesty.ts');
const dd = await import('./ddTariffs.ts');
const clock = await import('../utils/systemClock.ts');
const quick = await import('./invoiceQuickAdd.ts');

const TODAY = new Date(2026, 11, 23); // 23-Dec-2026

test('E1: the greeting and "Assigned" show a person, never a role code', () => {
  assert.equal(userAdmin.personDisplayName('Super Admin', 'utsav.shah@firm.in'), 'Utsav Shah');
  assert.equal(userAdmin.assignedPersonText('super_admin'), 'Super Admin');
  assert.equal(userAdmin.assignedPersonText('ravi@firm.in'), 'Ravi');
  assert.equal(userAdmin.assignedPersonText(''), '—');
  assert.equal(userAdmin.assignedPersonText('Priya Patel'), 'Priya Patel');
  assert.match(read('../pages/dashboard/DashboardPage.tsx'), /personDisplayName\(currentUser\.name, currentUser\.email\)/);
  assert.match(read('../pages/shipments/ShipmentsPage.tsx'), /assignedPersonText\(shipment\.assignedTo\)/);
  assert.doesNotMatch(read('../components/common/ApprovalQueueModal.tsx'), /currentUser\.role\.replace\('_', ' '\)/);
  assert.doesNotMatch(read('../pages/manifests/CargoManifestPage.tsx'), /currentUser\.role\.replace\('_', ' '\)/);
});

test('E2: the dashboard says "Records ready", not "Vault Docs"', () => {
  const dash = read('../pages/dashboard/DashboardPage.tsx');
  assert.match(dash, />Records ready</);
  assert.doesNotMatch(dash, /Vault Docs/);
});

test('E3: the tracker reads the DO document issue date before the job doIssuedAt', () => {
  const src = read('./trackingMilestones.ts');
  const i = src.indexOf('const doDate =');
  const block = src.slice(i, i + 300);
  assert.ok(block.indexOf('myDos.find') < block.indexOf('job.doIssuedAt'), 'DO document date comes first');
});

test('E4: a saved managed container is never swapped for a sample record at start', () => {
  const ctx = read('../context/AppContext.tsx');
  assert.doesNotMatch(ctx, /MOCK_MANAGED_CONTAINERS\.find\(m => m\.id === c\.id/);
  assert.doesNotMatch(ctx, /\(09\|10\)-/);
});

test('E5: the DO print carries an MBL No. line (DO, else the MBL holding its HBL, else the job, else "—")', () => {
  assert.equal(doForm.doMblNumber({ mblNumber: 'MEDU123' }), 'MEDU123');
  assert.equal(doForm.doMblNumber({ blNumber: 'HBL-1' }, [], [{ mblNumber: 'MAEU9', linkedHbls: ['hbl-1'] }]), 'MAEU9');
  assert.equal(doForm.doMblNumber({ blNumber: 'HBL-1' }, [], [{ mblNumber: 'X', linkedHbls: ['HBL-1'], status: 'Cancelled' }]), '—');
  assert.equal(doForm.doMblNumber({ shipmentId: 'J1' }, [{ id: 'J1', mblNo: 'ONEY55' }]), 'ONEY55');
  assert.equal(doForm.doMblNumber({}), '—');
  assert.match(read('../components/common/PrintModal.tsx'), /MBL No\.:<\/span>/);
});

test('E6: quote age from the issue date; quote-to-close to the booking date', () => {
  assert.equal(quotes.quoteAgeDays({ issueDate: '13-Dec-2026' } as any, TODAY), 10);
  assert.equal(quotes.quoteAgeDays({ issueDate: '' } as any, TODAY), null);
  const q = { issueDate: '01-Dec-2026', bookingCreatedId: 'J1', stage: 'Won' } as any;
  assert.equal(quotes.quoteCloseDays(q, [{ id: 'J1', bookingDate: '2026-12-06' }]), 5);
  assert.equal(quotes.avgQuoteToCloseDays([q, { ...q, issueDate: '03-Dec-2026' }], [{ id: 'J1', bookingDate: '2026-12-06' }]), 4);
  assert.equal(quotes.avgQuoteToCloseDays([], []), null);
  assert.doesNotMatch(read('../pages/rates-quotes/QuotationPipelinePage.tsx'), /\{quote\.ageDays\}d/);
});

test('E7 / Fix 10 C13: DO card dates in DD-MMM-YYYY; Delivered before any arrival date asks to confirm', () => {
  const jobs = [{ id: 'J1', jobType: 'Import', containers: [] }, { id: 'J2', jobType: 'Import', actualArrival: '15-Dec-2026', containers: [] }];
  assert.equal(doForm.doDeliveredBeforeArrival({ shipmentId: 'J1' }, jobs), true);
  assert.equal(doForm.doDeliveredBeforeArrival({ shipmentId: 'J2' }, jobs), false);
  const page = read('../pages/delivery-orders/DeliveryOrderPage.tsx');
  assert.doesNotMatch(page, /formatDateStandard\(extendedDate\)\.replace/);
  assert.match(page, /doDeliveredBeforeArrival\(doRec/);
  // Fix 10 C13: a DO marked Delivered before the vessel's arrival now asks the user to confirm first.
  assert.match(page, /setDeliverConfirmId\(doId\)/);
  assert.match(page, /Mark Delivered before arrival\?/);
});

test('E8: DSR prints the Party Master carrier name; dashboard active sailings count like the Sailing Hub', () => {
  const parties = [{ name: 'Mediterranean Shipping Company (MSC)', code: 'MEDU', type: 'Carrier' }, { name: 'MSC Shipper', type: 'Shipper' }];
  assert.equal(carriers.carrierMasterName('MSC', 'MEDU', parties), 'Mediterranean Shipping Company (MSC)');
  assert.equal(carriers.carrierMasterName('Hapag', '', parties), 'Hapag');
  const sailings = [
    { status: 'OPEN', polCode: 'INMUN', podCode: 'AEJEA' },
    { status: 'SAILED', polCode: 'INMUN', podCode: 'AEJEA' },
    { status: 'OPEN', polCode: 'INMUN', podCode: 'INMUN' },
    { status: 'OPEN', polCode: 'INMUN', podCode: 'DEHAM', deleted_at: '2026-12-01' },
  ];
  assert.equal(dashView.hubActiveSailingCount(sailings), 1);
  assert.match(read('../pages/reports/ReportsPage.tsx'), /carrierMasterName\(/);
});

test('E9: an empty "(Ref: )" is hidden on old messages; a real reference stays', () => {
  assert.equal(comm.cleanCommBody('Received ₹500 via NEFT (Ref: ) against Invoice X'), 'Received ₹500 via NEFT against Invoice X');
  assert.equal(comm.cleanCommBody('via NEFT (Ref: UTR123) ok'), 'via NEFT (Ref: UTR123) ok');
});

test('E10: built-in DEHAM / AEJEA rows are examples only and never make a charge', () => {
  for (const [line, port] of [['MAEU', 'DEHAM'], ['CMDU', 'AEJEA'], ['MEDU', 'DEHAM']]) {
    const t = dd.resolveDdTariff({ lineOrScac: line, portCode: port, equipmentType: "40'HC", direction: 'Import Demurrage', companyTariffs: [] });
    assert.equal(t.hasRate, false);
  }
  const own = [{ id: 'o', line: 'MAEU', port: 'DEHAM', size: '40', direction: 'Import Demurrage', freeDays: 7, currency: 'INR', slabs: [{ fromDay: 1, toDay: null, ratePerDay: 900 }] }] as any;
  const t = dd.resolveDdTariff({ lineOrScac: 'MAEU', portCode: 'DEHAM', equipmentType: "40'HC", direction: 'Import Demurrage', companyTariffs: own });
  assert.equal(t.source, 'company');
  assert.equal(t.slabs[0].ratePerDay, 900);
  assert.match(read('../components/container-control/DdTariffManager.tsx'), /Examples \(not used\)/);
  const wiz = read('../pages/shipments/CreateShipmentModal.tsx');
  assert.doesNotMatch(wiz, /\|\| 3500/);
  assert.doesNotMatch(read('../pages/container-control/ContainerControlPage.tsx'), /defaultTariffsForPairs\(pairs\)/);
});

test('E11: closing a preview while its PDF builds is not logged as an error', () => {
  const pm = read('../components/common/PrintModal.tsx');
  assert.match(pm, /if \(isCancelled \|\| !targetEl\.isConnected\) return;\s*console\.error\('Auto preview PDF generation failed:'/);
});

test('E12: app start reads the newest 200 audit rows; the Audit Log tab reads the rest; one user lookup', () => {
  const ctx = read('../context/AppContext.tsx');
  assert.match(ctx, /const AUDIT_START_LIMIT = 200;/);
  assert.match(ctx, /fetchAuditEvents\(owner, limit \?\? AUDIT_START_LIMIT\)/);
  assert.match(ctx, /trustedUserLookupRef\.current = \{ id: uid, at: Date\.now\(\), promise: loadTrustedAuthUser\(rawSession\.user\) \}/);
  assert.match(read('../pages/settings/SettingsPage.tsx'), /if \(activeTab === 'audit'\) loadFullAuditLog\(\);/);
});

test('E13: audit / event times show in one IST format and a missing time is never "now"', () => {
  assert.equal(clock.auditTimeText(''), '—');
  assert.equal(clock.auditTimeText('23 Dec 2026 10:05 IST'), '23-Dec-2026 10:05 IST'); // Fix 14 X10: dates read 28-Dec-2026
  assert.match(clock.auditTimeText('2026-12-20T04:30:00Z'), /^20-Dec-2026 10:00 IST$/);
  assert.equal(clock.auditTimeText('not a date'), 'not a date');
  const page = read('../pages/shipments/ShipmentDetailPage.tsx');
  assert.match(read('./jobHistory.ts'), /auditTimeText\(t\)/); // Fix 14 N5: the job's history is built there
  assert.doesNotMatch(page, /shipment\.createdDate \|\| formatSystemTimestamp\(\)/);
});

test('E14: the Corridor Intelligence tooltip is plain wording', () => {
  const side = read('../components/layout/Sidebar.tsx');
  assert.doesNotMatch(side, /Real-Time Port Alerts/);
  assert.doesNotMatch(side, /Telemetry'/);
});

test('E15: win rate counts the last 30 days; no 84.25 fallback; new buy rates start empty', () => {
  const qs = [
    { stage: 'Won', decidedAt: '2026-12-20' },
    { stage: 'Lost', decidedAt: '2026-12-01' },
    { stage: 'Won', decidedAt: '2026-10-01' },
    { stage: 'Sent', issueDate: '20-Dec-2026' },
  ] as any;
  assert.deepEqual(quotes.winRateLast30Days(qs, TODAY), { won: 1, lost: 1, pct: 50 });
  assert.deepEqual(quotes.winRateLast30Days([], TODAY), { won: 0, lost: 0, pct: null });
  assert.equal(quotes.quoteUsdRate({ USD: 84.25 }, { rate: 84.25, source: 'default' }, 84.25), null);
  assert.equal(quotes.quoteUsdRate({ USD: 84.25 }, { rate: 85.1, source: 'invoice' }, 84.25), 85.1);
  assert.equal(quotes.quoteUsdRate({ USD: 83.9 }, { rate: 85.1, source: 'invoice' }, 84.25), 83.9);
  const page = read('../pages/rates-quotes/QuotationPipelinePage.tsx');
  assert.doesNotMatch(page, /\|\| 84\.25/);
  assert.doesNotMatch(page, /\* 0\.82\),\n/);
  assert.doesNotMatch(page, /buyRate: Math\.round\(/);
  assert.match(page, /set FX rate/);
  assert.match(read('../pages/rates-quotes/QuoteRateBuilder.tsx'), /buyRate: 0, \/\/ Fix 9 E15/);
});

test('E16: invoice Quick Add rate = job charge, else Charge Master, else empty', () => {
  const job = { charges: [{ chargeName: 'Ocean Freight', currency: 'USD', amount: 2400, quantity: 2, isCost: false }, { chargeName: 'THC', currency: 'INR', amount: 9000, isCost: true }] };
  assert.deepEqual(quick.quickAddRate('Ocean Freight', job), { rate: 1200, currency: 'USD', source: 'job' });
  const master = [{ name: 'Terminal Handling Charge', code: 'THC', defaultRate: 15500, defaultCurrency: 'INR' }];
  assert.deepEqual(quick.quickAddRate('Terminal Handling Charge — Origin', job, master), { rate: 15500, currency: 'INR', source: 'charge master' });
  assert.deepEqual(quick.quickAddRate('Seal Charges', job, master), { rate: 0, source: 'none' });
  const modal = read('../pages/invoicing/CreateInvoiceModal.tsx');
  assert.match(modal, /value=\{item\.rate \|\| ''\}/);
  assert.match(modal, /quickAddRate\(dynamicDesc/);
});

test('E17: the DO gate waiver asks for a typed reason and saves it in the audit row', () => {
  const page = read('../pages/delivery-orders/DeliveryOrderPage.tsx');
  assert.match(page, /if \(!approvedReq && !reason\)/);
  assert.match(page, /Reason: \$\{reason\}/);
  assert.match(page, /data-do-waiver-reason/);
});
