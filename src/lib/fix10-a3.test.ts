/**
 * Fix 10 A3: collections that used to live only in one browser now reach Supabase through the snapshot.
 * A7: the WhatsApp share number comes from the party, never an invented default.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const { syncProblems } = await import('./syncProof.ts');
const wa = await import('./waNumber.ts');

// ───────────────────────────── A3: every lifted collection really syncs ─────────────────────────────
const cases = [
  { storageKey: 'maps_nvocc_lcl_boxes_v1', snapshotKey: 'consolidationBoxes', list: true },
  { storageKey: 'maps_agent_tx', snapshotKey: 'agentTransactions', list: true },
  { storageKey: 'maps_egm_filings', snapshotKey: 'egmFilings', list: true },
  { storageKey: 'maps_srrs', snapshotKey: 'srrs', list: true },
  { storageKey: 'maps_rates', snapshotKey: 'carrierRates', list: true },
  { storageKey: 'maps_quotes', snapshotKey: 'oldQuotes', stateVar: 'quotations', list: true },
  { storageKey: 'maps_quote_lane_templates_v1', snapshotKey: 'quoteLaneTemplates', list: true },
  { storageKey: 'maps_wa_optouts', snapshotKey: 'waOptOuts', list: false },
  { storageKey: 'maps_an_clauses', snapshotKey: 'arrivalNoticeClauses', list: false },
];
for (const c of cases) {
  test(`A3: ${c.snapshotKey} reaches Supabase`, () => {
    assert.deepEqual(syncProblems(c as any), []);
  });
}

test('A3: brandingService no longer evicts EGM filings on a quota pinch', () => {
  const svc = read('../services/brandingService.ts');
  assert.doesNotMatch(svc, /'maps_egm_filings'/, 'EGM filings must not be in the eviction list');
});

test('A3: purgeForeignWorkspaceData clears only the Supabase-backed keys', () => {
  const tw = read('./tenantWorkspace.ts');
  assert.match(tw, /SUPABASE_BACKED_DATA_KEYS\.forEach\(k => localStorage\.removeItem\(k\)\)/);
});

// ───────────────────────────── A7: WhatsApp number ─────────────────────────────
test('A7: the party WhatsApp number is used, no invented +91 98250 12345 default', () => {
  const parties = [
    { name: 'Tapi Chem Industries Pvt Ltd', phone: '+91 97250 77889' },
    { name: 'Acme Metals', whatsapp: '+91 90000 11111', phone: '+91 22 1111 2222' },
  ];
  assert.equal(wa.partyWhatsAppNumber(parties, 'Tapi Chem Industries Pvt Ltd'), '+91 97250 77889');
  assert.equal(wa.partyWhatsAppNumber(parties, 'Acme Metals'), '+91 90000 11111', 'whatsapp wins over phone');
  assert.equal(wa.partyWhatsAppNumber(parties, 'Unknown Co'), '', 'no match => blank, never a fake number');
  assert.equal(wa.partyWhatsAppNumber(parties, ''), '');
  assert.equal(wa.hasDialableWhatsApp('+91 98250 12345'), true);
  assert.equal(wa.hasDialableWhatsApp('12'), false);
  assert.equal(wa.hasDialableWhatsApp(''), false);

  const modal = read('../components/common/WhatsAppPreviewModal.tsx');
  assert.doesNotMatch(modal, /\+91 98250 12345/, 'the invented default number is gone');
  assert.match(modal, /phoneNumber = ''/);
  assert.match(modal, /const canDial = waDigits\(phone\)\.length >= 8;/);
  assert.match(modal, /data-wa-open onClick=\{openWhatsApp\} disabled=\{!canDial \|\| optedOut \|\| missing\}/, 'Open in WhatsApp is disabled until a number is present');
  const hbl = read('../pages/hbl/HblPage.tsx');
  assert.equal((hbl.match(/partyWhatsAppNumber\(parties, selectedHblForWa\.shipperName\)/g) || []).length, 2, 'both HBL share buttons pass the party number');
});
