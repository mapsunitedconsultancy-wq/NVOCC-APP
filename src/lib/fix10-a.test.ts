/**
 * Fix 10, Part A: must-fix bugs before real customers.
 * Pure rules are tested directly; screen wiring is checked as source text (same style as fix9-a.test.ts).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const sync = await import('./workspaceSync.ts');
const iso = await import('./workspaceIsolation.ts');

// ───────────────────────────── A1: saves refused because the baseline kept hidden demo records ─────────────────────────────
test('A1: a company whose snapshot still holds demo VGMs (hidden on screen) can still save a new quote', () => {
  // Reproduce Mapstesting: the saved row holds the 4 built-in demo VGMs plus one real quote. Fix 9 hides the demo
  // VGMs from the screen (stripDemoRecordsFromSnapshot), so the screen shows 0 VGMs.
  const demoIds = iso.getDemoRecordIds().vgmDeclarations;
  const demoVgms = [...demoIds].map(id => ({ id }));
  assert.ok(demoVgms.length > 1, 'there must be more than one demo VGM, else the guard never triggers');
  const realQuote = { id: 'q-real-1', quoteNumber: 'MT/Q/0001' };
  const savedRow = { vgmDeclarations: demoVgms, salesQuotations: [realQuote] };

  // What the screen receives (stripped) and what the baseline MUST be built from (the same stripped snapshot).
  const onScreen = iso.stripDemoRecordsFromSnapshot(savedRow);
  assert.equal(onScreen.vgmDeclarations.length, 0, 'demo VGMs are hidden from the screen');
  const goodBaseline = sync.buildWorkspacePayload(onScreen);

  // The user adds a second quote. VGMs on screen are still 0 (they never existed for this company).
  const candidate = sync.buildWorkspacePayload({
    vgmDeclarations: onScreen.vgmDeclarations,
    salesQuotations: [realQuote, { id: 'q-real-2', quoteNumber: 'MT/Q/0002' }],
  });

  // With the baseline built from the STRIPPED snapshot (the fix) the save is allowed.
  assert.deepEqual(sync.listDropGuard(goodBaseline, candidate), [], 'no list is reported as dropped');

  // With the OLD buggy baseline (built from the unstripped row) the save was wrongly refused.
  const buggyBaseline = sync.buildWorkspacePayload(savedRow);
  assert.deepEqual(sync.listDropGuard(buggyBaseline, candidate), ['vgmDeclarations'], 'the old code refused the save');
});

test('A1: after the fix both the real quote and the new quote survive a save and reload, no demo VGM is written back', () => {
  const demoVgms = [...iso.getDemoRecordIds().vgmDeclarations].map(id => ({ id }));
  const realQuote = { id: 'q-real-1', quoteNumber: 'MT/Q/0001' };
  const onScreen = iso.stripDemoRecordsFromSnapshot({ vgmDeclarations: demoVgms, salesQuotations: [realQuote] });

  const store = new sync.InMemoryWorkspaceStore();
  // save the state exactly as the screen holds it (stripped) with a new quote added
  const payload = sync.buildWorkspacePayload({
    vgmDeclarations: onScreen.vgmDeclarations,
    salesQuotations: [realQuote, { id: 'q-real-2', quoteNumber: 'MT/Q/0002' }],
  });
  const saved = store.save('T', payload, null);
  assert.equal(saved.ok, true);

  const back = store.load('T')!.payload;
  assert.equal(back.salesQuotations.length, 2, 'both real quotes come back');
  assert.equal((back.vgmDeclarations || []).length, 0, 'no demo VGM was written back');
});

test('A1: the drop guard still refuses a real list that a save really emptied', () => {
  const baseline = sync.buildWorkspacePayload({ invoices: [{ id: 'i1' }, { id: 'i2' }] });
  const candidate = sync.buildWorkspacePayload({ invoices: [] });
  assert.deepEqual(sync.listDropGuard(baseline, candidate), ['invoices'], 'emptying a real list is still refused');
});

test('A1: AppContext builds the save baseline from the stripped snapshot, not the raw row', () => {
  const app = read('../context/AppContext.tsx');
  // The baseline (markLoaded payload) is built from the same `snap` that is applied to the screen.
  assert.match(app, /markLoaded\([^)]*basePayload\)/);
  assert.doesNotMatch(app, /buildWorkspacePayload\(res\.snapshot as any\)/, 'the raw unstripped snapshot must not feed the baseline');
  // Fix 10 A4 renamed the baseline to the stripped SERVER snap (baselineSnap), still never the raw row.
  assert.match(app, /basePayload = res\.status === 'ok' \? buildWorkspacePayload\(\(baselineSnap \?\? appliedSnap/);
});
