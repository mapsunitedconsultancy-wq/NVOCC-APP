/**
 * Fix 10 A4: two people editing at once never lose each other's work.
 *  - a browser pulls a colleague's changes (focus / every 45s when idle);
 *  - on a stale save refusal, this browser's own changed records are laid back on top of the latest copy and saved
 *    again, so both sides survive; a record changed on BOTH sides is kept locally and flagged to re-check.
 * The AppContext wiring is checked by regex; the merge logic is proven end-to-end through the in-memory store.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const { overlayLocalChanges, InMemoryWorkspaceStore, buildWorkspacePayload } = await import('./workspaceSync.ts');

const inv = (id: string, extra: Record<string, any> = {}) => ({ id, invoiceNumber: id, grandTotal: 100, ...extra });

// ───────────────────────────── the overlay keeps a new local record ─────────────────────────────
test('A4: a record the server does not have (new here) is kept', () => {
  const baseline = { invoices: [inv('INV-0')] };
  const server = { invoices: [inv('INV-0'), inv('INV-X')] }; // colleague added X
  const local = { invoices: [inv('INV-0'), inv('INV-Y')] };  // this browser added Y
  const { merged, reAdded, conflicts } = overlayLocalChanges(baseline, server, local);
  const ids = (merged.invoices as any[]).map(i => i.id).sort();
  assert.deepEqual(ids, ['INV-0', 'INV-X', 'INV-Y'], 'both X and Y survive');
  assert.equal(reAdded, 1);
  assert.deepEqual(conflicts, []);
});

test('A4: a colleague edit to a record this browser did NOT touch is honoured', () => {
  const baseline = { invoices: [inv('INV-0', { grandTotal: 100 })] };
  const server = { invoices: [inv('INV-0', { grandTotal: 250 })] }; // colleague changed the amount
  const local = { invoices: [inv('INV-0', { grandTotal: 100 })] };  // unchanged here
  const { merged, conflicts } = overlayLocalChanges(baseline, server, local);
  assert.equal((merged.invoices as any[])[0].grandTotal, 250);
  assert.deepEqual(conflicts, []);
});

test('A4: a colleague delete of a record this browser did NOT touch stays deleted', () => {
  const baseline = { invoices: [inv('INV-0'), inv('INV-1')] };
  const server = { invoices: [inv('INV-0')] }; // colleague deleted INV-1
  const local = { invoices: [inv('INV-0'), inv('INV-1')] };
  const { merged } = overlayLocalChanges(baseline, server, local);
  assert.deepEqual((merged.invoices as any[]).map(i => i.id), ['INV-0']);
});

test('A4: a record changed on BOTH sides keeps the local copy and is flagged as a conflict', () => {
  const baseline = { invoices: [inv('INV-0', { grandTotal: 100 })] };
  const server = { invoices: [inv('INV-0', { grandTotal: 250 })] };
  const local = { invoices: [inv('INV-0', { grandTotal: 180 })] };
  const { merged, conflicts } = overlayLocalChanges(baseline, server, local);
  assert.equal((merged.invoices as any[])[0].grandTotal, 180, 'local change is kept (never lost)');
  assert.deepEqual(conflicts, ['invoices:INV-0']);
});

// ───────────────────────────── end-to-end: two browsers, the store's compare-and-swap ─────────────────────────────
test('A4: user A adds X and saves; user B (stale) adds Y — both X and Y end up stored', () => {
  const store = new InMemoryWorkspaceStore();
  const T = 'TENANT-1';
  // v1 both browsers loaded
  store.save(T, buildWorkspacePayload({ invoices: [inv('INV-0')] }), null);
  const loadedA = store.load(T)!;
  const loadedB = store.load(T)!;
  const baseA = loadedA.payload;
  const baseB = loadedB.payload;

  // A adds X, saves on its base version -> accepted
  const aSave = store.save(T, buildWorkspacePayload({ invoices: [inv('INV-0'), inv('INV-X')] }), loadedA.version);
  assert.equal(aSave.ok, true);

  // B adds Y, saves on its (now stale) base version -> refused
  const bLocal = { invoices: [inv('INV-0'), inv('INV-Y')] };
  const bSave = store.save(T, buildWorkspacePayload(bLocal), loadedB.version);
  assert.equal(bSave.ok, false);
  assert.equal((bSave as any).reason, 'stale');

  // B reloads the latest, overlays its own changes, and saves again on the fresh version
  const latest = store.load(T)!;
  const { merged } = overlayLocalChanges(baseB, latest.payload, buildWorkspacePayload(bLocal));
  const bSave2 = store.save(T, merged, latest.version);
  assert.equal(bSave2.ok, true);

  const final = store.load(T)!.payload.invoices.map((i: any) => i.id).sort();
  assert.deepEqual(final, ['INV-0', 'INV-X', 'INV-Y'], 'neither browser lost its record');
  // the baseline for B was the server copy, so the merged save really pushed Y (not a no-op)
  assert.ok(baseA.invoices.length === 1 && baseB.invoices.length === 1);
});

// ───────────────────────────── AppContext wiring ─────────────────────────────
test('A4: AppContext overlays local records on a stale reload', () => {
  const app = read('../context/AppContext.tsx');
  assert.match(app, /overlayLocalChanges\(syncTrackerRef\.current\.lastKnownPayload/);
  // the baseline stays the SERVER copy so the merged save is pushed back
  assert.match(app, /baselineSnap \?\? appliedSnap \?\? res\.snapshot/);
});

test('A4: AppContext pulls the latest snapshot on focus and on a 45s idle timer', () => {
  const app = read('../context/AppContext.tsx');
  assert.match(app, /pullWorkspaceIfIdle/);
  assert.match(app, /setInterval\(pullWorkspaceIfIdle, 45_000\)/);
  // the idle pull is skipped while there are un-saved local edits
  assert.match(app, /tracker\.changedSince\(sig\)\.length > 0\) return;/);
});
