/**
 * Fix 11 J3: two browsers of the same company working at the same moment, end to end, on the real sync engine
 * (tracker, merge, soft deletes, drop guard, one-at-a-time queue) and the real numbering (allocateNumber) with a
 * mocked server number function that follows the SQL rule of allocate_doc_number. The store is the in-memory copy of
 * tenant_workspace_state with the same version check (compare-and-swap) as the database.
 *
 * Script: both users create an invoice, a job, a vendor bill, a sailing and an approval at the same moment; user A
 * deletes a party; user B edits that party; user A goes offline, adds a quote, comes back.
 * Run: npx tsx src/lib/fix11-sync-sim.test.ts   (prints one line per case, exits non-zero on a failure)
 */
import {
  InMemoryWorkspaceStore, WorkspaceSyncTracker, SyncQueue, overlayLocalChanges, buildWorkspacePayload, workspaceSignature,
  captureRemovedRecords, splitLive, listDropGuard, baselineIndexOf, LIST_COLLECTION_KEYS, OBJECT_COLLECTION_KEYS,
  DELETED_BY_COLLEAGUE_MESSAGE, type Tombstones, type BaselineIndex,
} from './workspaceSync';
import { allocateNumber, NUMBER_OFFLINE_MESSAGE, type AllocateRpc, type DocType } from './docNumbers';
import { newRecordId } from './recordIds';
import { setTestNow } from './time';

setTestNow(new Date('2026-12-20T10:00:00+05:30'));
const TODAY = new Date('2026-12-20T10:00:00+05:30');

let passed = 0;
let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); }
};

const TENANT = 'T-SIM';
const CFG = { invoicePrefix: 'MT', hblPrefix: 'MT', quotePrefix: 'MT', doPrefix: 'MTDO', docPrefix: 'MT' };

// ── the server: snapshot table (CAS) + document counters (same rule as public.allocate_doc_number) ──
const store = new InMemoryWorkspaceStore();
const counters = new Map<string, number>();
let serverReachable = new Set<string>(['A', 'B']);
const rpcFor = (who: string): AllocateRpc => async a => {
  if (!serverReachable.has(who)) throw new TypeError('Failed to fetch');
  if (a.p_tenant_id !== TENANT) throw new Error('allocate_doc_number: only for your own company');
  await new Promise(r => setTimeout(r, 1));
  const k = [a.p_tenant_id, a.p_doc_type, a.p_fy, a.p_prefix].join('|');
  const next = Math.max(counters.get(k) ?? 0, Math.max(a.p_seed_max, 0)) + 1;
  counters.set(k, next);
  return next;
};

const NUMBER_FIELD: Partial<Record<DocType, [string, string]>> = {
  INVOICE: ['invoices', 'invoiceNumber'], JOB: ['shipments', 'id'], QUOTE: ['salesQuotations', 'quoteNumber'],
};

/** One browser: the pure parts of AppContext's save / load engine. */
class Browser {
  tracker = new WorkspaceSyncTracker();
  queue = new SyncQueue();
  state: Record<string, any> = {};
  tombstones: Tombstones = {};
  online = true;
  pendingIndex: BaselineIndex | null = null; // the "pending" note kept in the browser (B8)
  messages: string[] = [];
  refused: string[] = [];
  saves = 0;
  constructor(public who: string) {}

  payload() { return buildWorkspacePayload(this.state, this.tombstones); }

  private apply(snap: Record<string, any>) {
    const next: Record<string, any> = {};
    const tomb: Tombstones = {};
    for (const key of LIST_COLLECTION_KEYS) {
      if (!Array.isArray(snap[key])) continue;
      const { live, deleted } = splitLive(snap[key]);
      next[key] = live;
      if (deleted.length) tomb[key] = deleted;
    }
    for (const key of OBJECT_COLLECTION_KEYS) if (snap[key] !== undefined) next[key] = snap[key];
    this.state = next;
    this.tombstones = tomb;
  }

  /** load('load') at start / after a reload; load('stale') after a refused save and for the periodic pull */
  async load(reason: 'load' | 'stale'): Promise<void> {
    const row = store.load(TENANT);
    if (!row) { this.tracker.markLoaded(null, workspaceSignature(this.payload()), this.payload()); return; }
    const server = row.payload;
    let snap = server;
    let changed = false;
    const base = reason === 'stale' ? this.tracker.lastKnownPayload : this.pendingIndex;
    if (base) {
      const ov = overlayLocalChanges(base as any, server, this.payload());
      snap = ov.merged;
      changed = ov.changed;
      for (const ref of ov.deletedByColleague) this.messages.push(`${ref}: ${DELETED_BY_COLLEAGUE_MESSAGE}`);
      for (const ref of ov.conflicts) this.messages.push(`${ref}: please re-check`);
    }
    this.apply(snap);
    const serverPayload = buildWorkspacePayload(server);
    if (changed) {
      this.tracker.markMerged(String(row.version), workspaceSignature(serverPayload), serverPayload);
    } else {
      this.tracker.markLoaded(String(row.version), undefined, serverPayload);
      this.tracker.decide(workspaceSignature(this.payload())); // the copy on screen is the starting point
      this.pendingIndex = null;
    }
    if (changed) await this.saveNow();
  }

  /** a person's change (records leaving a list become soft-deleted records, B5) */
  edit(fn: (s: Record<string, any>) => void): void {
    const prev = { ...this.state };
    const draft: Record<string, any> = { ...this.state };
    fn(draft);
    this.state = draft;
    const cap = captureRemovedRecords(prev, draft, this.tombstones, this.who, TODAY.toISOString());
    this.tombstones = cap.tombstones;
    this.tracker.noteUserActivity();
  }

  async number(docType: DocType, docDate: string): Promise<{ ok: true; number: string } | { ok: false; error: string }> {
    const [key, field] = NUMBER_FIELD[docType]!;
    const used = (this.state[key] || []).map((r: any) => String(r[field] || '')).filter(Boolean);
    const r = await allocateNumber(docType, docDate, { cfg: CFG, legacy: false, used, tenantKey: TENANT, rpc: rpcFor(this.who), today: TODAY });
    return r.ok ? { ok: true, number: r.number } : { ok: false, error: r.error };
  }

  save(): Promise<void> { return this.queue.run(() => this.saveNow()); }

  private async saveNow(): Promise<void> {
    const p = this.payload();
    const d = this.tracker.decide(workspaceSignature(p));
    if (d !== 'save') return;
    const dropped = listDropGuard(this.tracker.lastKnownPayload, p, this.tracker.intentionalDeletes);
    if (dropped.length) { this.refused.push(`Save refused: would drop ${dropped.join(', ')}`); return; }
    if (!this.online) { this.pendingIndex = baselineIndexOf(this.tracker.lastKnownPayload); return; }
    const res = store.save(TENANT, p, this.tracker.version == null ? null : Number(this.tracker.version));
    if (res.ok) {
      this.saves++;
      this.tracker.markSaved(res.version, workspaceSignature(p), p);
      this.pendingIndex = null;
      return;
    }
    if (res.reason === 'stale') { await this.load('stale'); return; }
    this.refused.push(`error: ${res.message}`);
  }

  /** the browser comes back online: retry the save (the app's 'online' listener) */
  async backOnline(): Promise<void> { this.online = true; serverReachable.add(this.who); await this.save(); }
}

const run = async () => {
  // ── a company with two parties; both browsers load it ──
  const A = new Browser('A');
  const B = new Browser('B');
  await A.load('load');
  A.edit(s => { s.parties = [{ id: 'P1', name: 'Ravi Exports' }, { id: 'P2', name: 'Sea Line Agency' }]; });
  await A.save();
  await B.load('load');
  ok('setup: both browsers hold the same two parties', (B.state.parties || []).length === 2 && store.load(TENANT)!.version === 1);

  // ── both users create an invoice, a job, a vendor bill, a sailing and an approval at the same moment ──
  const create = async (u: Browser, tag: string) => {
    const [inv, job] = await Promise.all([u.number('INVOICE', '2026-12-20'), u.number('JOB', '2026-12-20')]);
    if (!inv.ok || !job.ok) throw new Error(`numbering failed for ${tag}`);
    u.edit(s => {
      s.invoices = [...(s.invoices || []), { id: newRecordId('inv'), invoiceNumber: inv.number, status: 'Issued', billToPartyId: 'P1', grandTotal: 1180 }];
      s.shipments = [...(s.shipments || []), { id: job.number, status: 'booked', shipperName: 'Ravi Exports' }];
      s.vendorBills = [...(s.vendorBills || []), { id: newRecordId('vb'), vendorBillNumber: `VB-${tag}`, amountINR: 500 }];
      s.sailings = [...(s.sailings || []), { id: newRecordId('sail'), vesselName: `VESSEL ${tag}`, voyageNo: '01E', status: 'OPEN' }];
      s.approvalRequests = [...(s.approvalRequests || []), { id: newRecordId('appr'), type: 'Discount', status: 'Pending', requestedBy: tag }];
    });
  };
  await Promise.all([create(A, 'A'), create(B, 'B')]);

  // ── user A deletes party P1; user B (still on the old copy) edits P1 ──
  A.edit(s => { s.parties = (s.parties || []).filter((p: any) => p.id !== 'P1'); });
  B.edit(s => { s.parties = (s.parties || []).map((p: any) => (p.id === 'P1' ? { ...p, name: 'Ravi Exports Pvt Ltd' } : p)); });

  // both save at the same moment: one is based on an old copy, is refused by the version check, merges and saves again
  await Promise.all([A.save(), B.save()]);
  // the periodic pull (45 s) in each browser
  await A.load('stale');
  await B.load('stale');

  // ── user A goes offline, adds a quote, comes back ──
  // The app (QuotationPipelinePage) asks the server for the quote number first; offline it gets none, so it saves
  // nothing, keeps the form open with what was typed and says so. No browser number is ever made. Work that needs no
  // number (here a vendor bill) is kept in the browser as "pending" and sent once the browser is back online.
  A.online = false;
  serverReachable.delete('A');
  const typedQuote = { stage: 'Sent', customerName: 'Ravi Exports' }; // still in the open form
  const q = await A.number('QUOTE', '2026-12-20');
  ok('offline: no quote number from the browser, so nothing is saved and the form keeps what was typed', !q.ok && (q as any).error === NUMBER_OFFLINE_MESSAGE && !(A.state.salesQuotations || []).length);
  const offlineBillA = newRecordId('vb');
  A.edit(s => { s.vendorBills = [...(s.vendorBills || []), { id: offlineBillA, vendorBillNumber: 'VB-A-OFFLINE', amountINR: 120 }]; });
  await A.save();
  ok('offline: nothing reached the server; the work is noted as pending in the browser', !(store.load(TENANT)!.payload.vendorBills || []).some((x: any) => x.id === offlineBillA) && A.pendingIndex !== null);
  // meanwhile B keeps working (so A's copy is old when it comes back)
  B.edit(s => { s.sailings = (s.sailings || []).map((x: any, i: number) => (i === 0 ? { ...x, status: 'CLOSED' } : x)); });
  await B.save();
  await A.backOnline();
  // back online, A clicks Save on the quote form again: the number comes from the server series
  const quoteId = newRecordId('sq');
  const q2 = await A.number('QUOTE', '2026-12-20');
  if (q2.ok) A.edit(s => { s.salesQuotations = [...(s.salesQuotations || []), { id: quoteId, quoteNumber: q2.number, ...typedQuote }]; });
  await A.save();
  await A.load('stale');
  await B.load('stale');

  // ── checks on what the database holds and what each browser shows ──
  const srv = store.load(TENANT)!.payload;
  const liveOf = (k: string) => (srv[k] || []).filter((r: any) => !r.deletedAt);
  const uniqueIds = (k: string) => new Set((srv[k] || []).map((r: any) => r.id)).size === (srv[k] || []).length;
  for (const k of ['invoices', 'shipments', 'vendorBills', 'sailings', 'approvalRequests']) {
    const expected = k === 'vendorBills' ? 3 : 2; // + A's offline vendor bill
    ok(`J3: ${k}: both users' records exist, each once`, liveOf(k).length === expected && uniqueIds(k), srv[k]);
  }
  const invNos = liveOf('invoices').map((r: any) => r.invoiceNumber);
  ok('J3: the two invoices have two different numbers from the series', new Set(invNos).size === 2 && invNos.every((n: string) => /^MT\/26-27\/\d{4}$/.test(n)), invNos);
  const jobNos = liveOf('shipments').map((r: any) => r.id);
  ok('J3: the two jobs have two different job numbers', new Set(jobNos).size === 2 && jobNos.every((n: string) => /^MT-26\d{4}$/.test(n)), jobNos);
  const p1 = (srv.parties || []).find((p: any) => p.id === 'P1');
  ok('J3: the party A deleted is deleted (kept as a deleted record, never removed)', p1 && p1.deletedAt && p1.deletedBy === 'A' && p1.name === 'Ravi Exports', p1);
  ok('J3: the other party is untouched', liveOf('parties').length === 1 && liveOf('parties')[0].id === 'P2');
  ok('J3: B was told its change to the deleted party was not saved', B.messages.some(m => m.startsWith('parties:P1') && m.includes(DELETED_BY_COLLEAGUE_MESSAGE)), B.messages);
  ok('J3: neither browser shows the deleted party', !A.state.parties.some((p: any) => p.id === 'P1') && !B.state.parties.some((p: any) => p.id === 'P1'));
  const quote = (srv.salesQuotations || []).find((x: any) => x.id === quoteId);
  ok('J3: the quote A typed while offline is saved once A is back online, with a number from the server', quote && /^MT\/QTN\/26-27\/\d+$/.test(String(quote.quoteNumber)), quote);
  ok('J3: the vendor bill A added while offline is saved once A is back online', liveOf('vendorBills').some((x: any) => x.id === offlineBillA));
  ok('J3: B\'s sailing change made while A was offline is kept', liveOf('sailings').some((x: any) => x.status === 'CLOSED'));
  ok('J3: no "Save refused" in either browser', A.refused.length === 0 && B.refused.length === 0, { A: A.refused, B: B.refused });
  const same = (u: Browser) => JSON.stringify(workspaceSignature(buildWorkspacePayload(u.state, u.tombstones))) === JSON.stringify(workspaceSignature(buildWorkspacePayload(srv)));
  ok('J3: after the pull, both browsers show exactly what the database holds', same(A) && same(B));
  ok('J3: nothing is waiting to be saved in either browser', A.pendingIndex === null && B.pendingIndex === null);

  // ── variant: A closes the tab while offline and opens it later (the pending note is merged, B8) ──
  const A2 = new Browser('A');
  await A2.load('load');
  A2.online = false;
  serverReachable.delete('A');
  const offlineBill = newRecordId('vb');
  A2.edit(s => { s.vendorBills = [...(s.vendorBills || []), { id: offlineBill, vendorBillNumber: 'VB-OFFLINE', amountINR: 75 }]; });
  await A2.save();
  const kept = { state: A2.state, tombstones: A2.tombstones, pending: A2.pendingIndex }; // what the browser keeps
  B.edit(s => { s.approvalRequests = [...s.approvalRequests, { id: newRecordId('appr'), type: 'Credit', status: 'Pending', requestedBy: 'B' }]; });
  await B.save();
  const A3 = new Browser('A');
  A3.state = kept.state; A3.tombstones = kept.tombstones; A3.pendingIndex = kept.pending;
  serverReachable.add('A');
  await A3.load('load');
  const srv2 = store.load(TENANT)!.payload;
  ok('J3: work done offline before the tab was closed is merged and saved on the next open', (srv2.vendorBills || []).some((x: any) => x.id === offlineBill) && (srv2.approvalRequests || []).filter((x: any) => !x.deletedAt).length === 3);
  ok('J3: the colleague\'s record made meanwhile is kept too', (srv2.approvalRequests || []).some((x: any) => x.type === 'Credit'));
};

await run();
setTestNow(null);
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
