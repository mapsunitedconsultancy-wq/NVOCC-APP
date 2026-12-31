/** Fix 15b X: speed changes give the same answers. Run: npx tsx src/lib/fix15b-x.test.ts */
import { chargeBilledBy, chargeBillingIndex } from './jobChargeBilling';
import { invoiceMoney } from './invoicePayments';
import { fixtureCompany, XL } from '../../scripts/e2e/fixtureCompany';
import { getSystemDateISO } from '../utils/systemClock';
import { buildWorkspacePayload, InMemoryWorkspaceStore } from './workspaceSync';
import { stripDemoRecordsFromSnapshot } from './workspaceIsolation';
import { hiddenModules, moduleShown } from './moduleSwitches';
import { defaultsFor } from './partyDefaults';
import { laneChargesFor } from './laneCharges';

let pass = 0, fail = 0; const ok = (n: string, c: boolean, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };
type Rec = Record<string, any>;

// the rule as it was before fix 15b (one charge, every invoice read), kept here only to compare against
const oldBillable = (inv: Rec | undefined, all: Rec[]): boolean => {
  if (!inv || inv.deletedAt) return false;
  if (inv.status === 'Draft' || inv.status === 'Cancelled') return false;
  if (inv.invoiceType === 'Proforma' || inv.invoiceType === 'Credit Note') return false;
  try { if (invoiceMoney(inv as any, all as any).status === 'Credited') return false; } catch { /* stays billable */ }
  return true;
};
function oldBilledBy(charge: Rec, all: Rec[]): string {
  if (!charge) return '';
  const byLine = all.find(inv => oldBillable(inv, all) && (inv.lineItems || []).some((l: Rec) => l && l.sourceChargeId && l.sourceChargeId === charge.id));
  if (byLine) return String(byLine.invoiceNumber || byLine.id);
  if (charge.status === 'invoiced' || charge.status === 'paid') {
    if (!charge.invoiceId) return 'an earlier invoice';
    const inv = all.find(i => i.id === charge.invoiceId || i.invoiceNumber === charge.invoiceId);
    if (oldBillable(inv, all)) return String(inv!.invoiceNumber || inv!.id);
  }
  return '';
}

// made-up cases: every status, type, credit note, deleted, duplicate numbers, a charge on two invoices
let seed = 7; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
const STATUS = ['Issued', 'Draft', 'Cancelled', 'Paid', 'Partially Paid', 'Credited'];
const TYPE = ['Tax Invoice', 'Proforma', 'Credit Note', 'Export Invoice'];
let cases = 0, same = 0, billed = 0; const diffs: unknown[] = [];
for (let round = 0; round < 60; round++) {
  const invoices: Rec[] = []; const charges: Rec[] = [];
  for (let c = 0; c < 12; c++) charges.push({ id: `c${c}`, status: ['pending', 'invoiced', 'paid', 'pending'][rnd(4)], invoiceId: rnd(3) ? `I${rnd(10)}` : (rnd(2) ? `N${rnd(10)}` : '') });
  charges.push({ status: 'invoiced' }, { id: '', status: 'pending' });
  for (let i = 0; i < 10; i++) {
    const type = TYPE[rnd(4)];
    invoices.push({
      id: `I${i}`, invoiceNumber: rnd(5) ? `N${i}` : `N${rnd(10)}`, status: STATUS[rnd(6)], invoiceType: type, grandTotal: 1000, balanceDue: rnd(2) ? 0 : 1000,
      ...(rnd(4) === 0 ? { deletedAt: 'x' } : {}), ...(rnd(3) === 0 ? { payments: [] } : {}),
      ...(type === 'Credit Note' ? { creditNoteForInvoiceId: rnd(2) ? `I${rnd(10)}` : `N${rnd(10)}` } : {}),
      lineItems: Array.from({ length: rnd(4) }, () => ({ sourceChargeId: rnd(5) ? `c${rnd(12)}` : undefined })),
    });
  }
  const idx = chargeBillingIndex(invoices);
  for (const c of charges) { cases++; const a = oldBilledBy(c, invoices); const b = idx(c); const one = chargeBilledBy(c, invoices); if (a) billed++; if (a === b && b === one) same++; else if (diffs.length < 3) diffs.push({ c, a, b, one }); }
}
ok(`made-up cases: the new rule answers exactly as the old one (${cases} charges, ${billed} billed)`, same === cases && billed > 50 && cases - billed > 50, diffs);

// the 1,000-job company: every charge the same, and much faster
const d: any = fixtureCompany(getSystemDateISO(new Date()), XL);
const charges = (d.shipments as Rec[]).flatMap(j => j.charges || []);
const t0 = performance.now(); const oldAns = charges.map(c => oldBilledBy(c, d.invoices)); const tOld = performance.now() - t0;
const t1 = performance.now(); const idx = chargeBillingIndex(d.invoices); const newAns = charges.map(c => idx(c)); const tNew = performance.now() - t1;
ok(`1,000 jobs: all ${charges.length} charges answer the same`, oldAns.every((a, i) => a === newAns[i]));
ok(`1,000 jobs: at least 10 times faster (${Math.round(tOld)} ms before, ${Math.round(tNew)} ms now)`, tNew * 10 < tOld, { tOld, tNew });

// X5: every new saved field goes through the same save and load as the rest, and an old company still opens
{
  const fresh = {
    moduleSwitches: { hidden: ['consolidation', 'dangerous_goods'] },
    parties: [{ id: 'P1', name: 'Made-up Foods', type: 'Shipper', usualDetails: { counterPartyId: 'P2', polCode: 'INMUN', podCode: 'AEJEA', commodity: 'Frozen food', hsCode: '16041400', equipmentType: '40HC', freeDays: 14, freightTerms: 'Prepaid' } }],
    quoteLaneTemplates: [{ id: 'T1', name: 'Mundra to Jebel Ali', polCode: 'INMUN', podCode: 'AEJEA', equipment: '40HC', lines: [{ code: 'OFT', rate: 900, currency: 'USD', basis: 'Per Container' }] }],
  };
  const store = new InMemoryWorkspaceStore();
  store.save('T', buildWorkspacePayload(fresh as any), null);
  const back = store.load('T')?.payload as any;
  ok('round trip: module switches come back exactly', JSON.stringify(back?.moduleSwitches) === JSON.stringify(fresh.moduleSwitches), back?.moduleSwitches);
  ok('round trip: a party\'s Usual details come back exactly', JSON.stringify(back?.parties) === JSON.stringify(fresh.parties), back?.parties);
  ok('round trip: a lane template with its lane comes back exactly', JSON.stringify(back?.quoteLaneTemplates) === JSON.stringify(fresh.quoteLaneTemplates), back?.quoteLaneTemplates);
  const stripped = stripDemoRecordsFromSnapshot(JSON.parse(JSON.stringify(back)));
  const fromTpl = laneChargesFor('INMUN', 'AEJEA', '40HC', undefined, { shipments: [], templates: back?.quoteLaneTemplates }, { withBuy: false });
  ok('the saved lane set still fills after the round trip', Boolean(fromTpl && fromTpl.from.startsWith('saved lane set') && fromTpl.lines.length === 1), fromTpl);
  ok('the demo filter a real company\'s new fields', JSON.stringify(stripped.moduleSwitches) === JSON.stringify(fresh.moduleSwitches) && stripped.parties?.[0]?.usualDetails?.hsCode === '16041400');

  // an old snapshot, from before fix 15b: none of the new fields
  const old = { parties: [{ id: 'P1', name: 'Made-up Foods', type: 'Shipper' }], shipments: [{ id: 'J1', shipperId: 'P1', pol: 'INMUN', pod: 'AEJEA', status: 'Delivered' }], quoteLaneTemplates: [{ id: 'T1', name: 'Old template', lines: [] }] };
  const store2 = new InMemoryWorkspaceStore();
  store2.save('T', buildWorkspacePayload(old as any), null);
  const back2 = store2.load('T')?.payload as any;
  let threw = '';
  try {
    hiddenModules(back2?.moduleSwitches); moduleShown({ role: 'operations' }, 'consolidation', back2?.moduleSwitches);
    defaultsFor('P1', { shipments: back2.shipments, parties: back2.parties });
    laneChargesFor('INMUN', 'AEJEA', undefined, 'P1', { shipments: back2.shipments, templates: back2.quoteLaneTemplates }, { withBuy: false });
  } catch (e: any) { threw = String(e?.message || e); }
  ok('an old snapshot (no new fields) loads and every new rule copes', !threw, threw);
  ok('an old snapshot: nothing hidden, every module shown', hiddenModules(back2?.moduleSwitches).size === 0 && moduleShown({ role: 'operations' }, 'consolidation', back2?.moduleSwitches));
  ok('an old snapshot: nothing dropped', JSON.stringify(back2.parties) === JSON.stringify(old.parties) && JSON.stringify(back2.shipments) === JSON.stringify(old.shipments) && JSON.stringify(back2.quoteLaneTemplates) === JSON.stringify(old.quoteLaneTemplates));
}

console.log(`\nFix 15b X: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
