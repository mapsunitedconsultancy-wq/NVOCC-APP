/**
 * Fix 10 A2: the firm profile is a company setting shared by every login, carried in the snapshot.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const fp = await import('./firmProfile.ts');
const sync = await import('./workspaceSync.ts');

test('A2: toStorableFirmProfile keeps cloud URLs but drops base64 and the product brand', () => {
  const firm = {
    legalName: 'Acme Logistics Pvt Ltd', gstin: '27ABCDE1234F1Z5', registeredAddress: 'Mumbai',
    bankAccounts: [{ id: 'b1', bankName: 'HDFC', accountNumber: '123' }],
    logoUrl: 'data:image/png;base64,AAA', letterheadUrl: 'https://cdn/x/letterhead.png',
    signatureUrl: 'data:image/png;base64,SIG', brandName: 'MAPS NVOCC Pro',
  };
  const stored = fp.toStorableFirmProfile(firm, 'data:image/png;base64,SEAL');
  assert.equal(stored.logoUrl, '', 'base64 logo is not stored in the snapshot');
  assert.equal(stored.letterheadUrl, 'https://cdn/x/letterhead.png', 'cloud letterhead URL travels');
  assert.equal(stored.sealUrl, '', 'base64 seal is not stored');
  assert.equal(stored.brandName, undefined, 'the MAPS product brand is not a company setting');
  assert.equal(stored.bankAccounts.length, 1);
});

test('A2: two users of one company — user 1 adds a bank, user 2 loads it from the snapshot', () => {
  // user 1 saves a profile with a bank into the snapshot
  const user1Firm = { legalName: 'Acme', gstin: '27ABCDE1234F1Z5', bankAccounts: [{ id: 'b1', bankName: 'HDFC', accountNumber: '50200012345678', ifsc: 'HDFC0000123' }] };
  const store = new sync.InMemoryWorkspaceStore();
  store.save('T', sync.buildWorkspacePayload({ firmProfile: fp.toStorableFirmProfile(user1Firm) }), null);

  // user 2 starts with an empty firm profile and loads the snapshot
  const user2Firm = { legalName: '', gstin: '', bankAccounts: [] };
  const loaded = store.load('T')!.payload.firmProfile;
  const merged = fp.mergeFirmProfileFromSnapshot(user2Firm, loaded)!;
  assert.ok(merged, 'a profile with content is merged');
  assert.equal(merged.firm.bankAccounts.length, 1, 'user 2 now has the bank');
  assert.equal(merged.firm.bankAccounts[0].accountNumber, '50200012345678');
  assert.equal(merged.firm.gstin, '27ABCDE1234F1Z5');
});

test('A2: an empty snapshot profile never overwrites a profile the browser already has (one-time copy is safe)', () => {
  const current = { legalName: 'Acme', gstin: '27ABCDE1234F1Z5', bankAccounts: [{ id: 'b1' }] };
  assert.equal(fp.mergeFirmProfileFromSnapshot(current, {}), null);
  assert.equal(fp.mergeFirmProfileFromSnapshot(current, null), null);
  assert.equal(fp.firmProfileHasContent({ legalName: 'Acme' }), false, 'a name alone is not enough to share');
});

// Fix 11 B10: an older copy in this browser no longer wins over the company's image (a replaced logo stayed old in
// other browsers). This browser's copy is used only when it is the copy of the company's saved path.
test('A2: the company image wins over an older copy kept in this browser; the copy of the same path is used', () => {
  const loaded = { gstin: '27ABCDE1234F1Z5', logoUrl: 'https://cdn/logo.png', bankAccounts: [{ id: 'b1' }] };
  const merged = fp.mergeFirmProfileFromSnapshot({}, loaded, { logoUrl: 'data:image/png;base64,LOCAL' })!;
  assert.equal(merged.firm.logoUrl, 'https://cdn/logo.png');
  const byPath = (p: string) => (p === 'T/branding/logo-1.png' ? 'data:image/png;base64,SAME_PATH' : '');
  const withPath = fp.mergeFirmProfileFromSnapshot({}, { ...loaded, logoPath: 'T/branding/logo-1.png' }, { logoUrl: 'data:image/png;base64,LOCAL' }, byPath)!;
  assert.equal(withPath.firm.logoUrl, 'data:image/png;base64,SAME_PATH');
});

test('A2: firmProfile is a synced snapshot collection and AppContext wires it', () => {
  assert.ok((sync.WORKSPACE_COLLECTION_KEYS as readonly string[]).includes('firmProfile'), 'firmProfile is synced');
  assert.ok(!(sync.LIST_DROP_GUARD_KEYS as readonly string[]).includes('firmProfile'), 'firmProfile is an object, not a drop-guarded list');
  const app = read('../context/AppContext.tsx');
  assert.match(app, /firmProfile: toStorableFirmProfile\(/, 'the live payload carries the firm profile');
  assert.match(app, /mergeFirmProfileFromSnapshot\(/, 'the snapshot profile is merged in on load');
  const svc = read('../services/supabaseSyncService.ts');
  assert.match(svc, /firmProfile\?:/, 'firmProfile is typed on WorkspaceSnapshot');
});
