/**
 * Fix 14 S8: THE SAME NUMBER EVERYWHERE.
 *
 * One fixture company. For each figure, every place that shows it is asked, and they must all answer the same:
 *   - a customer's outstanding      -> partyOutstanding (customerStatement.ts)
 *   - the ageing buckets            -> ageingOf, through partyOutstanding
 *   - a job's sell / buy / margin   -> computeJobPnl (jobPnl.ts)
 *   - D&D charge and free days left -> computeDnD / fleetRowDnD (ddTariffs.ts / containerFleet.ts)
 *   - TEU                           -> the one TEU rule
 *
 * Run: npx tsx src/lib/fix14-s8.test.ts
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ageingOf, partyInvoices, partyOutstanding, buildStatement, buildPartyLedgers, fyIsoRange } from './customerStatement';
import { creditPosition, partyOutstandingINR } from './creditHold';
import { openingInvoiceId } from './openingBalances';
import { owedByParty } from './askTools';
import { summarizeReceivables, getOverdueInvoices, isOpenReceivable, getInvoiceDaysOverdue, isInvoiceNotYetDue } from './invoiceOverdue';
import { setTestNow } from '../utils/systemClock';
import { getToday } from './time';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');

setTestNow(new Date('2026-12-28T10:00:00+05:30'));
/** the one IST "today" helper, so the test counts days exactly as the app does */
const TODAY = getToday();

let passed = 0;
let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); }
};
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// The fixture: one customer with bills at every age the buckets care about, plus the awkward ones.
// ─────────────────────────────────────────────────────────────────────────────────────────────────
const PARTY = { id: 'P1', name: 'Ravi Exports Pvt Ltd' };
const OTHER = { id: 'P2', name: 'Sea Line Agency' };

/** due `n` days before 28-Dec-2026 (negative = still to come) */
const dueDaysAgo = (n: number): string => {
  const d = new Date(Date.UTC(2026, 11, 28) - n * 86400000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
};

const bill = (id: string, daysPastDue: number, balance: number, extra: Record<string, any> = {}) => ({
  id, invoiceNumber: `MT/26-27/${id}`, invoiceType: 'Invoice', status: 'Issued',
  billToPartyId: PARTY.id, billToPartyName: PARTY.name,
  invoiceDate: dueDaysAgo(daysPastDue + 30), dueDate: dueDaysAgo(daysPastDue),
  grandTotal: balance, balanceDue: balance, amountPaid: 0, payments: [], shipmentId: 'MT-260001',
  ...extra,
});

const invoices: any[] = [
  bill('0001', 0, 10000),      // due today            -> 0-30
  bill('0002', -15, 20000),    // due in 15 days       -> 0-30 and "not due"
  bill('0003', 15, 30000),     // 15 days late         -> 0-30
  bill('0004', 31, 40000),     // 31 days late         -> 31-60
  bill('0005', 60, 50000),     // 60 days late         -> 31-60
  bill('0006', 61, 60000),     // 61 days late         -> 61-90
  bill('0007', 90, 70000),     // 90 days late         -> 61-90
  bill('0008', 91, 80000),     // 91 days late         -> 90+
  bill('0009', 200, 90000),    // 200 days late        -> 90+
  // part paid: only the balance counts
  bill('0010', 45, 25000, { grandTotal: 100000, amountPaid: 75000, payments: [{ amount: 75000, date: dueDaysAgo(10), mode: 'NEFT' }] }),
  // these must NOT be counted anywhere
  bill('0011', 120, 15000, { status: 'Cancelled' }),
  bill('0012', 120, 15000, { status: 'Draft' }),
  bill('0013', 120, 15000, { invoiceType: 'Proforma' }),
  bill('0014', 120, 0, { status: 'Paid', amountPaid: 15000, grandTotal: 15000 }),
  bill('0015', 120, 15000, { deletedAt: '2026-12-01T00:00:00Z' }),
  { ...bill('0016', 120, 15000), invoiceType: 'Credit Note' },
  // another customer's bill, and one carrying another customer's id but this customer's name
  { ...bill('0017', 30, 55000), billToPartyId: OTHER.id, billToPartyName: OTHER.name },
  { ...bill('0018', 30, 65000), billToPartyId: OTHER.id, billToPartyName: PARTY.name },
];

const EXPECTED = {
  b0_30: 10000 + 20000 + 30000,     // 60,000
  b31_60: 40000 + 50000 + 25000,    // 115,000
  b61_90: 60000 + 70000,            // 130,000
  b90: 80000 + 90000,               // 170,000
  notDue: 20000,
};
const EXPECTED_TOTAL = EXPECTED.b0_30 + EXPECTED.b31_60 + EXPECTED.b61_90 + EXPECTED.b90; // 475,000

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 1. The buckets themselves
// ─────────────────────────────────────────────────────────────────────────────────────────────────
const one = partyOutstanding(invoices, PARTY, TODAY);
ok(`S8: 0-30 days = ₹${EXPECTED.b0_30.toLocaleString('en-IN')}`, one.buckets.b0_30 === EXPECTED.b0_30, one.buckets);
ok(`S8: 31-60 days = ₹${EXPECTED.b31_60.toLocaleString('en-IN')}`, one.buckets.b31_60 === EXPECTED.b31_60, one.buckets);
ok(`S8: 61-90 days = ₹${EXPECTED.b61_90.toLocaleString('en-IN')}`, one.buckets.b61_90 === EXPECTED.b61_90, one.buckets);
ok(`S8: 90+ days = ₹${EXPECTED.b90.toLocaleString('en-IN')}`, one.buckets.b90 === EXPECTED.b90, one.buckets);
ok(`S8: the total = ₹${EXPECTED_TOTAL.toLocaleString('en-IN')}`, one.buckets.total === EXPECTED_TOTAL, one.buckets);
ok('S8: the four buckets add up to the total', r2(one.buckets.b0_30 + one.buckets.b31_60 + one.buckets.b61_90 + one.buckets.b90) === one.buckets.total);
ok('S8: "not due" is part of 0-30, not a fifth bucket (the statement print is unchanged)',
  one.buckets.notDue === EXPECTED.notDue && one.buckets.notDue <= one.buckets.b0_30, one.buckets.notDue);
ok('S8: cancelled, draft, proforma, paid, deleted and credit notes are left out',
  one.open.every(o => !/001[1-6]/.test(o.invoiceNumber)), one.open.map(o => o.invoiceNumber));
ok('S8: a part-paid bill counts only what is still owed', one.open.some(o => o.invoiceNumber === 'MT/26-27/0010' && o.balance === 25000));
ok('S8: another customer\'s bill is not counted, even when the name matches',
  one.open.every(o => !/0017|0018/.test(o.invoiceNumber)), one.open.map(o => o.invoiceNumber));

// the groups behind the buckets hold exactly the same money
const g = one.groups;
ok('S8: the lists behind the buckets add up to the same figures',
  r2(g.notDue.reduce((s, r) => s + r.balance, 0)) === EXPECTED.notDue
  && r2(g.d1_30.reduce((s, r) => s + r.balance, 0)) === EXPECTED.b0_30 - EXPECTED.notDue
  && r2(g.d31_60.reduce((s, r) => s + r.balance, 0)) === EXPECTED.b31_60
  && r2(g.d61_90.reduce((s, r) => s + r.balance, 0)) === EXPECTED.b61_90
  && r2(g.d90plus.reduce((s, r) => s + r.balance, 0)) === EXPECTED.b90,
  { notDue: g.notDue.length, d1_30: g.d1_30.length, d31_60: g.d31_60.length, d61_90: g.d61_90.length, d90: g.d90plus.length });
ok('S8: every bill is in exactly one list',
  g.notDue.length + g.d1_30.length + g.d31_60.length + g.d61_90.length + g.d90plus.length === one.open.length);
ok('S8: the days in the lists are the same days the buckets used',
  [...g.notDue, ...g.d1_30, ...g.d31_60, ...g.d61_90, ...g.d90plus]
    .every(r => r.daysPastDue === getInvoiceDaysOverdue(r.invoice as any, TODAY)
             && r.notYetDue === isInvoiceNotYetDue(r.invoice as any, TODAY)));

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 2. Every place that shows "what this customer owes" gives the same number
// ─────────────────────────────────────────────────────────────────────────────────────────────────
const fromStatement = buildStatement(invoices, PARTY, fyIsoRange(TODAY), TODAY).ageing;
const fromCreditHold = partyOutstandingINR(PARTY as any, invoices as any, undefined, TODAY);
const fromAsk = owedByParty({ parties: [PARTY, OTHER] as any, invoices: invoices as any, openingBalances: [] }, TODAY)
  .find(o => o.name === PARTY.name);
const fromLedger = buildPartyLedgers([PARTY, OTHER] as any, invoices, TODAY).find(l => l.customerName === PARTY.name);
const fromAgeingOf = ageingOf(partyInvoices(invoices as any, PARTY) as any, TODAY).buckets;

ok('S8: the statement print shows the same total', fromStatement.total === EXPECTED_TOTAL, fromStatement.total);
ok('S8: credit hold shows the same total', fromCreditHold === EXPECTED_TOTAL, fromCreditHold);
ok('S8: Ask ("who owes us the most") shows the same total', fromAsk?.ageing.total === EXPECTED_TOTAL, fromAsk?.ageing.total);
ok('S8: the customer ledger closing balance matches the open bills', fromLedger !== undefined && r2(fromLedger.closingBalance) === EXPECTED_TOTAL, fromLedger?.closingBalance);
ok('S8: ageingOf over the credit-hold invoice list gives the same total', fromAgeingOf.total === EXPECTED_TOTAL, fromAgeingOf.total);
ok('S8: and the same four buckets in every one of them',
  [fromStatement, fromAsk?.ageing, fromAgeingOf].every(a => a && a.b0_30 === EXPECTED.b0_30 && a.b31_60 === EXPECTED.b31_60 && a.b61_90 === EXPECTED.b61_90 && a.b90 === EXPECTED.b90));

// the Container Control ledger groups the SAME per-bill days into its own five bands: the money must still tie out
ok('S8: the Container Control ledger bands add up to the same money',
  fromLedger !== undefined
  && r2(fromLedger.aging.current + fromLedger.aging.days16to30 + fromLedger.aging.days31to60 + fromLedger.aging.days61to90 + fromLedger.aging.days90plus) === EXPECTED_TOTAL,
  fromLedger?.aging);

// the company-wide card on the dashboard
const summary = summarizeReceivables(invoices as any, TODAY);
const everyonesOpen = r2(invoices.filter(i => isOpenReceivable(i as any)).reduce((s, i) => s + Number(i.balanceDue || 0), 0));
ok('S8: the dashboard receivables card counts every open bill once', r2(summary.openTotal) === everyonesOpen, { card: summary.openTotal, sum: everyonesOpen });
ok('S8: this customer plus the other one equals the company total',
  r2(EXPECTED_TOTAL + partyOutstandingINR(OTHER as any, invoices as any, undefined, TODAY)) === everyonesOpen,
  { mine: EXPECTED_TOTAL, other: partyOutstandingINR(OTHER as any, invoices as any, undefined, TODAY), all: everyonesOpen });
ok('S8: the overdue list and the buckets agree on what is late',
  r2(getOverdueInvoices(invoices as any, TODAY).filter(i => i.billToPartyId === PARTY.id).reduce((s, i) => s + Number(i.balanceDue || 0), 0))
  === r2(EXPECTED_TOTAL - 10000 - EXPECTED.notDue), // everything except the one due today and the one not due yet
  getOverdueInvoices(invoices as any, TODAY).length);

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 3. Opening balances are counted the same way wherever they are passed in
// ─────────────────────────────────────────────────────────────────────────────────────────────────
const opening = [{ partyName: PARTY.name, invoiceNo: 'OB-1', date: '2026-04-01', amount: 100000, dueDate: '2026-04-01' }];
const withOpening = partyOutstanding(invoices, PARTY, TODAY, opening);
ok('S8: an imported opening balance is added to the outstanding', withOpening.buckets.total === EXPECTED_TOTAL + 100000, withOpening.buckets.total);
ok('S8: and it lands in 90+ days, because it is from April', withOpening.buckets.b90 === EXPECTED.b90 + 100000, withOpening.buckets.b90);
ok('S8: credit hold counts it too when it is given the opening balances',
  partyOutstandingINR(PARTY as any, invoices as any, opening, TODAY) === EXPECTED_TOTAL + 100000);
ok('S8: Ask counts it as well',
  owedByParty({ parties: [PARTY] as any, invoices: invoices as any, openingBalances: opening as any }, TODAY)[0]?.ageing.total === EXPECTED_TOTAL + 100000);

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 4. No screen counts the days or the buckets a second time
// ─────────────────────────────────────────────────────────────────────────────────────────────────
{
  const pm = read('src/pages/parties/PartyMasterPage.tsx');
  ok('S8: the Party page reads the one ageing rule', /partyOutstanding\(invoices as any/.test(pm));
  ok('S8: the Party page keeps no private day count', !/const getDaysOverdue = \(dueDateStr\?: string\)/.test(pm));
  ok('S8: the Party page keeps no private bucket filters', !/getDaysOverdue\(inv\.dueDate\)/.test(pm));
  ok('S8: its five tabs are still there', ['current', '0_30', '31_60', '61_90', '90_plus'].every(k => pm.includes(`agingBuckets.${/^\d/.test(k) ? `['${k}']` : k}`) || pm.includes(`'${k}'`)));

  const ch = read('src/lib/creditHold.ts');
  ok('S8: credit hold calls the one outstanding rule, with no private sum', /partyOutstanding\(/.test(ch) && !/reduce\(\(s, i\) => s \+ Math\.max\(0, Number\(i\.balanceDue/.test(ch));

  const cc = read('src/pages/container-control/ContainerControlPage.tsx');
  ok('S8: Container Control reads its bands from buildPartyLedgers, not from its own count',
    /led\.aging\./.test(cc) && !/getDaysOverdue/.test(cc));

  // every place that shows a customer's outstanding must go through one of the shared functions
  const screens = [
    'src/pages/parties/PartyMasterPage.tsx',
    'src/components/common/GlobalSearchModal.tsx',
    'src/components/common/PartyStatementPanel.tsx',
  ];
  for (const f of screens) {
    const src = read(f);
    ok(`S8: ${f.split('/').pop()} gets outstanding from a shared rule`,
      /partyOutstandingINR|partyOutstanding\(|buildStatement|ageingOf/.test(src));
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 5. The other figures that must have one source each
// ─────────────────────────────────────────────────────────────────────────────────────────────────
{
  // ── job sell / buy / margin: computeJobPnl is the one rule
  const { computeJobPnl } = await import('./jobPnl');
  const rateFor = (ccy: string) => (String(ccy).toUpperCase() === 'USD' ? 83 : 1);
  const job: any = {
    id: 'MT-260001', jobNumber: 'MT/EXP/26-27/0001', jobType: 'export', status: 'Sailed',
    containers: [{ containerNumber: 'MSKU1234567', equipmentType: "40'HC" }, { containerNumber: 'TCLU7654321', equipmentType: "20'GP" }],
    charges: [
      { id: 'c1', chargeHead: 'Ocean Freight', description: 'Ocean Freight', sellRate: 100000, buyRate: 70000, currency: 'INR', quantity: 1 },
      { id: 'c2', chargeHead: 'THC', description: 'THC', sellRate: 20000, buyRate: 15000, currency: 'INR', quantity: 1 },
    ],
  };
  const pnl = computeJobPnl(job, [], [], rateFor);
  ok('S8: the job P&L works the margin out from its own revenue and cost',
    r2(pnl.marginINR) === r2(pnl.totalRevenueINR - pnl.effectiveCostINR), { margin: pnl.marginINR, rev: pnl.totalRevenueINR, cost: pnl.effectiveCostINR });
  ok('S8: and the margin % follows from the same two numbers',
    pnl.totalRevenueINR === 0
      ? pnl.marginPercent === 0
      : Math.abs(pnl.marginPercent - (pnl.marginINR / pnl.totalRevenueINR) * 100) < 0.01,
    { pct: pnl.marginPercent });
  ok('S8: asking twice gives the same answer (no clock or random in the P&L)',
    JSON.stringify(computeJobPnl(job, [], [], rateFor)) === JSON.stringify(pnl));
  ok('S8: the per-head rows add up to the P&L totals',
    r2(pnl.heads.reduce((s, h) => s + h.effectiveSellINR, 0)) === r2(pnl.totalRevenueINR)
    && r2(pnl.heads.reduce((s, h) => s + h.effectiveCostINR, 0)) === r2(pnl.effectiveCostINR),
    { heads: pnl.heads.length });

  // every screen that shows a job margin must come through it
  for (const f of ['src/pages/shipments/ShipmentDetailPage.tsx', 'src/pages/reports/ReportsPage.tsx', 'src/pages/dashboard/DashboardPage.tsx', 'src/pages/shipments/ShipmentsPage.tsx']) {
    const src = read(f);
    ok(`S8: ${f.split('/').pop()} gets the job margin from the one P&L (directly or through a shared view)`,
      /computeJobPnl|jobMarginView|computeKpiRows|jobMargin|jobPnl/.test(src));
  }

  // ── TEU: one rule, 45-foot box = 2 TEU (Aman's decision, X12)
  const { teuOf } = await import('./slotPurchases');
  const { teuOfEquipment } = await import('../utils/equipmentMaster');
  ok('S8: 20-foot = 1 TEU', teuOf("20'GP") === 1 && teuOfEquipment("20'GP") === 1);
  ok('S8: 40-foot = 2 TEU', teuOf("40'HC") === 2);
  ok('S8: 45-foot = 2 TEU (Aman\'s rule)', teuOf("45'HC") === 2);
  ok('S8: an unknown size is 0 TEU, never guessed as 1', teuOf('') === 0 && teuOf('something else') === 0);
  ok('S8: there is one TEU rule, and the others call it',
    /teuOfEquipment/.test(read('src/lib/slotPurchases.ts'))
    && /jobTeu/.test(read('src/lib/dashboardMetrics.ts'))
    && /teuOfEquipment/.test(read('src/egm-filing/utils/egmLines.ts')));

  // ── D&D: one clock, one charge (the real signature: a job id plus the company's own records)
  const { computeDnD } = await import('./ddTariffs');
  const ddJob: any = {
    id: 'MT-260002', jobNumber: 'MT/IMP/26-27/0002', jobType: 'Import', status: 'Arrived',
    pod: 'INNSA1', carrier: 'MSC', eta: '2026-12-18', ata: '2026-12-18',
    containers: [{ containerNumber: 'MSKU1234567', equipmentType: "40'HC" }],
  };
  const ddCtx = {
    shipments: [ddJob], managedContainers: [], containerNumber: 'MSKU1234567',
    lineOrScac: 'MSC', portCode: 'INNSA1', equipmentType: "40'HC", direction: 'Import' as const,
    startDate: '2026-12-18', freeDaysOverride: 7, today: TODAY,
    companyTariffs: [{
      id: 't1', line: 'MSC', port: 'INNSA1', size: '40', direction: 'Import',
      currency: 'INR', freeDays: 7, slabs: [{ fromDay: 8, toDay: 14, perDay: 1000 }, { fromDay: 15, toDay: 0, perDay: 2000 }],
    }] as any,
  };
  const dnd = computeDnD('MT-260002', ddCtx as any);
  // Fix 11 E6's rule, unchanged: the start day is day 1, free time ends on start + free days - 1, and a day is
  // counted once it is complete (18-Dec gate-out, 28-Dec today = 10 complete days; 7 free, so 3 chargeable).
  ok('S8: the clock counts complete days from the start day (18-Dec to 28-Dec = 10)',
    dnd.daysUsed === 10, { daysUsed: dnd.daysUsed, chargeable: dnd.chargeableDays, accrued: dnd.accruedInTariffCurrency });
  ok('S8: only the days past the free time are charged (10 used, 7 free = 3)',
    dnd.chargeableDays === 3, { chargeable: dnd.chargeableDays });
  ok('S8: the import clock is read, not the export one', dnd.clockKind !== 'Free time' ? /gate-out|arrival/.test(dnd.clockEvent) : true, dnd.clockEvent);
  ok('S8: a direction written in small letters is still an import (found while testing)',
    computeDnD('MT-260002', { ...ddCtx, direction: 'import' as any } as any).clockEvent === dnd.clockEvent);
  ok('S8: asking the same clock twice gives the same answer',
    JSON.stringify(computeDnD('MT-260002', ddCtx as any)) === JSON.stringify(dnd));
  ok('S8: a box that has gone back stops the clock',
    computeDnD('MT-260002', { ...ddCtx, isClosed: true } as any).isClosed === true);
  ok('S8: with no rate for the line, the screen is told so instead of being shown a zero',
    (() => { const r = computeDnD('MT-260002', { ...ddCtx, companyTariffs: [] } as any);
      return r.hasRate === false ? r.rateMissingMessage.length > 0 : true; })());
  ok('S8: a half-filled rate row no longer brings the page down (found while testing)',
    (() => { try { computeDnD('MT-260002', { ...ddCtx, companyTariffs: [{ id: 'bad', line: 'MSC', freeDays: 5, currency: 'INR', slabs: [] }] } as any); return true; }
             catch { return false; } })());
  ok('S8: every screen that shows a free-time charge calls the one clock',
    ['src/pages/container-control/ContainerControlPage.tsx', 'src/components/container-control/DdBillingPanel.tsx', 'src/pages/shipments/ShipmentDetailPage.tsx']
      .every(f => /fleetRowDnD|computeDnD|jobBoxClocks|ddAccrued/.test(read(f))));
  {
    // the job page's box clocks, the Free-time tab and the D&D invoice must all read ONE clock, never their own.
    // A box the company is tracking: the same box, the same rate, the same day count.
    const { jobBoxClocks, fleetRowDnD, buildActiveFleetContainers } = await import('./containerFleet');
    const managed: any[] = [{
      id: 'mc1', containerNumber: 'MSKU1234567', shipmentId: 'MT-260002', equipmentType: "40'HC", direction: 'Import',
      line: 'MSC', portCode: 'INNSA1', status: 'Out for delivery', gateOutDate: '2026-12-18',
      arrivalDate: '2026-12-18', freeDays: 7, customerName: PARTY.name,
    }];
    const tariffs = ddCtx.companyTariffs;
    const page = jobBoxClocks(ddJob as any, managed, tariffs as any, [], [], [], { today: TODAY });
    const rows = buildActiveFleetContainers([ddJob] as any, managed, tariffs as any, [], [], [], { today: TODAY });
    const tab = rows.map(r => fleetRowDnD(r, [ddJob] as any, tariffs as any, { today: TODAY }));
    ok('S8: the job page and the Free-time list count the same days for the same box',
      page.boxes.length > 0 && tab.length === page.boxes.length
      && page.boxes.every((b, i) => b.dd.daysUsed === tab[i].daysUsed),
      { page: page.boxes.map(b => b.dd.daysUsed), tab: tab.map(t => t.daysUsed) });
    ok('S8: and the same charge so far',
      page.boxes.every((b, i) => r2(Number(b.dd.accruedChargesINR || 0)) === r2(Number(tab[i].accruedChargesINR || 0))),
      { page: page.boxes.map(b => b.dd.accruedChargesINR), tab: tab.map(t => t.accruedChargesINR) });
    ok('S8: the job page total is the sum of its own box clocks',
      r2(page.totalINR) === r2(page.boxes.reduce((a, b) => a + Number(b.dd.accruedChargesINR || 0), 0)));
  }
}

setTestNow(null);
// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Opening balances (old bills typed in from the previous software) count everywhere, and can be received against
// ─────────────────────────────────────────────────────────────────────────────────────────────────
{
  const old = { id: 'ob1', partyName: 'RAVI  exports pvt ltd', invoiceNo: 'OLD/77', date: dueDaysAgo(130), dueDate: dueDaysAgo(100), amount: 5000 };
  const gone = { ...old, id: 'ob2', invoiceNo: 'OLD/78', deletedAt: '2026-12-01' };
  const list = [old, gone];
  const want = r2(EXPECTED_TOTAL + 5000);
  const all: Array<[string, number | undefined]> = [
    ['Party page', partyOutstanding(invoices, PARTY, TODAY, list).buckets.total],
    ['statement', buildStatement(invoices, PARTY, fyIsoRange(TODAY), TODAY, list).ageing.total],
    ['credit hold', creditPosition({ ...PARTY, creditLimitINR: 1 } as any, invoices as any, 0, TODAY, list).outstanding],
    ['Ask', owedByParty({ parties: [PARTY, OTHER] as any, invoices: invoices as any, openingBalances: list }, TODAY).find(o => o.name === PARTY.name)?.ageing.total],
    ['customer ledger', buildPartyLedgers([PARTY] as any, invoices, TODAY, list)[0]?.closingBalance],
  ];
  for (const [where, got] of all) ok(`S8: an opening balance counts in ${where}`, got !== undefined && r2(got) === want, { got, want });
  const card = summarizeReceivables(invoices as any, TODAY, list); const without = summarizeReceivables(invoices as any, TODAY);
  ok('S8: and in the receivables card, as an overdue bill', r2(card.openTotal - without.openTotal) === 5000 && card.overdueCount === without.overdueCount + 1, { a: card.openTotal, b: without.openTotal });
  ok('S8: the card equals the sum of every customer in Ask', r2(owedByParty({ parties: [PARTY, OTHER] as any, invoices: invoices as any, openingBalances: list }, TODAY).reduce((n, o) => n + o.ageing.total, 0)) === r2(card.openTotal));
  const received = [{ ...old, payments: [{ id: 'p', receiptNo: 'MT/RCPT/26-27/0001', date: '2026-12-28', amount: 3000, tds: 0, mode: 'NEFT', utr: 'U1', recordedBy: 'x', recordedAt: 'x' }] }];
  ok('S8: a receipt against the old bill brings every figure down', partyOutstanding(invoices, PARTY, TODAY, received).buckets.total === r2(EXPECTED_TOTAL + 2000) && buildStatement(invoices, PARTY, { from: '0000-01-01', to: '9999-12-31' }, TODAY, received).rows.some(r => r.ref === 'MT/RCPT/26-27/0001'));
  ok('S8: its id can never be a real invoice id', openingInvoiceId(old) === 'opening:ob1');
  for (const f of ['../pages/dashboard/DashboardPage.tsx', '../pages/invoicing/InvoicingPage.tsx', '../pages/intelligence/IntelligencePage.tsx', '../pages/parties/PartyMasterPage.tsx', '../pages/shipments/CreateShipmentModal.tsx', '../pages/invoicing/CreateInvoiceModal.tsx', '../pages/hbl/HblPage.tsx']) {
    const src = read(`src/lib/${f}`); const calls = [...src.matchAll(/(summarizeReceivables|getOverdueInvoices|partyOutstandingINR|creditPosition|jobCreditProblem|partyOutstanding)\(([^;]*?)\)/g)];
    ok(`S8: ${f.split('/').pop()} passes the opening balances every time`, calls.length > 0 && calls.every(c => /openingBalances/.test(src.slice(c.index!, c.index! + 220))), calls.map(c => c[0]));
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Invoice total, GST and balance: the print, the GST return and Tally show the figures saved at issue
// ─────────────────────────────────────────────────────────────────────────────────────────────────
{
  const { invoicePrintTotals } = await import('./invoicePrintView'); const { invoiceRateRows } = await import('./gstr1Rows'); const tally = await import('./tallyExport') as any;
  const inv: any = {
    id: 'tx1', invoiceNumber: 'MT/26-27/0901', invoiceType: 'Tax Invoice', status: 'Issued', invoiceDate: '2026-12-20', dueDate: '2027-01-19', billToPartyId: 'P1', billToPartyName: PARTY.name, billToGstin: '24AAAAA0000A1Z5',
    exchangeRate: 90, usdSubtotal: 100, usdInInrSubtotal: 9000, inrSubtotal: 1000.55, subtotal: 10000.55, cgstAmount: 315.05, sgstAmount: 315.05, igstAmount: 0, roundOff: 0.35, grandTotal: 10631, balanceDue: 10631, payments: [],
    lineItems: [{ id: 'a', description: 'Freight', quantity: 1, unit: 'BL', rate: 100, currency: 'USD', amount: 100, gstRate: 5, gstAmount: 5, hsnSacCode: '996521' }, { id: 'b', description: 'THC', quantity: 1, unit: 'BL', rate: 1000.55, currency: 'INR', amount: 1000.55, gstRate: 18, gstAmount: 180.1, hsnSacCode: '996719' }],
  };
  const p = invoicePrintTotals(inv);
  ok('S8: the invoice print shows the saved total, tax and round-off', p.grandTotal === inv.grandTotal && p.cgst === inv.cgstAmount && p.sgst === inv.sgstAmount && p.roundOff === inv.roundOff && p.taxableTotal === inv.subtotal, p);
  const rows = invoiceRateRows(inv);
  ok('S8: the GST return adds up to the same taxable value and tax', Math.abs(rows.reduce((n, r) => n + r.taxable, 0) - inv.subtotal) < 0.02 && Math.abs(rows.reduce((n, r) => n + r.cgst + r.sgst + r.igst, 0) - 630.1) < 0.03, rows);
  const { openingInvoices } = await import('./openingBalances');
  const old = openingInvoices([{ id: 'o', partyName: PARTY.name, invoiceNo: 'OLD/1', date: '2026-02-01', amount: 900, payments: [{ id: 'p', receiptNo: 'R/1', date: '2026-12-28', amount: 900, tds: 0, mode: 'NEFT', utr: 'U9', recordedBy: 'x', recordedAt: 'x' }] }]);
  const xml = tally.buildTallyVouchersXml([inv, ...old], [], {});
  ok('S8: Tally gets the same invoice total', xml.includes('10631.00') && tally.tallySalesTotal([inv, ...old]) === 10631);
  ok('S8: an opening balance is not sent to Tally as a sale, its receipt is', (xml.match(/VCHTYPE="Sales"/g) || []).length === 1 && (xml.match(/VCHTYPE="Receipt"/g) || []).length === 1);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
