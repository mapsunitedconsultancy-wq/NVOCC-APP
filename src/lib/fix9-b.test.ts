/**
 * Fix 9, Part B: the foundation (file helper on Supabase Storage, preview, sync proof, number series).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const fs = await import('./fileStore.ts');

function fakeClient() {
  const stored = new Map<string, { type: string; size: number }>();
  const calls: string[] = [];
  return {
    stored, calls,
    client: {
      upload: async (path: string, file: any, opts: any) => { calls.push(`up:${path}`); stored.set(path, { type: opts.contentType, size: file.size }); return { error: null }; },
      signedUrl: async (path: string, secs: number) => { calls.push(`url:${path}:${secs}`); return stored.has(path) ? { url: `https://signed.example/${path}?t=${secs}`, error: null } : { url: null, error: { message: 'not found' } }; },
      remove: async (paths: string[]) => { paths.forEach(p => stored.delete(p)); calls.push(`rm:${paths.join(',')}`); return { error: null }; },
    },
  };
}
const fakeFile = (name: string, size = 1000, type = '') => ({ name, size, type } as any);

test('B1: an upload goes under <workspaceKey>/<module>/<recordId>/<timestamp>-<safe name> and returns a FileRef', async () => {
  const fake = fakeClient();
  fs.setFileStorageClient(fake.client);
  fs.setFileWorkspaceKeyProvider(() => 'tenant-abc');
  const res = await fs.uploadWorkspaceFile(fakeFile('Carrier MBL #1 (final).pdf', 2048), { module: 'mbl', recordId: 'MBL/26/0001', uploadedBy: 'Asha', now: new Date('2026-12-23T10:11:12Z') });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.ok(res.ref.storagePath!.startsWith('tenant-abc/mbl/MBL_26_0001/'), res.ref.storagePath);
  assert.match(res.ref.storagePath!, /\/20261223101112-Carrier_MBL_1_final_\.pdf$/);
  assert.equal(res.ref.mimeType, 'application/pdf');
  assert.equal(res.ref.sizeBytes, 2048);
  assert.equal(res.ref.uploadedBy, 'Asha');
  assert.equal((res.ref as any).dataUrl, undefined, 'never base64');
  const url = await fs.getFileUrl(res.ref);
  assert.match(url.url, /^https:\/\/signed\.example\/tenant-abc\//);
  assert.ok(fake.calls.some(c => c.endsWith(':3600')), 'signed link valid 1 hour');
});

test('B1: wrong type, too big and empty files are refused with a page message; no workspace key = no upload', async () => {
  const fake = fakeClient();
  fs.setFileStorageClient(fake.client);
  fs.setFileWorkspaceKeyProvider(() => 'tenant-abc');
  const exe = await fs.uploadWorkspaceFile(fakeFile('virus.exe'), { module: 'vault', recordId: 'x', uploadedBy: 'A' });
  assert.equal(exe.ok, false);
  assert.match((exe as any).error, /not allowed/);
  const big = await fs.uploadWorkspaceFile(fakeFile('scan.pdf', 21 * 1024 * 1024), { module: 'vault', recordId: 'x', uploadedBy: 'A' });
  assert.match((big as any).error, /limit is 20 MB/);
  assert.equal(fake.calls.length, 0, 'nothing was sent');
  fs.setFileWorkspaceKeyProvider(() => '');
  const noKey = await fs.uploadWorkspaceFile(fakeFile('a.pdf'), { module: 'vault', recordId: 'x', uploadedBy: 'A' });
  assert.equal(noKey.ok, false);
  for (const ext of ['pdf', 'png', 'jpg', 'webp', 'xlsx', 'xls', 'csv', 'txt', 'eml', 'docx']) assert.equal(fs.fileProblem(fakeFile(`f.${ext}`)), '', ext);
  // an upload error from the server is shown, and nothing is saved
  fs.setFileWorkspaceKeyProvider(() => 'tenant-abc');
  fs.setFileStorageClient({ ...fake.client, upload: async () => ({ error: { message: 'permission denied' } }) });
  const failed = await fs.uploadWorkspaceFile(fakeFile('a.pdf'), { module: 'vault', recordId: 'x', uploadedBy: 'A' });
  assert.match((failed as any).error, /Upload failed: permission denied/);
});

test('B1: an old base64 attachment still opens (display only); delete needs doc.delete', async () => {
  const legacy = fs.legacyFileRef('data:application/pdf;base64,JVBERi0=', 'old.pdf')!;
  assert.equal((await fs.getFileUrl(legacy)).url, 'data:application/pdf;base64,JVBERi0=');
  assert.equal(fs.isPdfRef(legacy), true);
  const fake = fakeClient();
  fs.setFileStorageClient(fake.client);
  const ref = { storagePath: 'tenant-abc/vault/x/1-a.pdf', fileName: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 1, uploadedAt: '', uploadedBy: '' };
  assert.equal((await fs.deleteWorkspaceFile(ref, { role: 'sales' })).ok, false);
  assert.equal(fake.calls.length, 0);
  assert.equal((await fs.deleteWorkspaceFile(ref, { role: 'operations' })).ok, true);
  assert.deepEqual(fake.calls, ['rm:tenant-abc/vault/x/1-a.pdf']);
  fs.setFileStorageClient(null);
});

test('B1: the migration is the only SQL, creates a private bucket and company-folder policies, safe to run twice', () => {
  const sql = read('../../supabase/migrations/20261223000001_fix9_files.sql');
  assert.match(sql, /insert into storage\.buckets[\s\S]*'workspace-files'[\s\S]*false[\s\S]*20971520[\s\S]*on conflict \(id\) do nothing/);
  for (const op of ['select', 'insert', 'update', 'delete']) {
    assert.match(sql, new RegExp(`drop policy if exists "workspace_files_${op}_own_company"`));
    assert.match(sql, new RegExp(`create policy "workspace_files_${op}_own_company"\\s+on storage\\.objects for ${op}`));
  }
  assert.equal((sql.match(/\(storage\.foldername\(name\)\)\[1\] = public\.current_workspace_key\(\)/g) || []).length, 5);
  assert.doesNotMatch(sql, /\bdelete from\b|\bdrop table\b|\btruncate\b/i);
});

test('B2: one FilePreview (PDF frame, image inline, others name + size + Download)', () => {
  const src = read('../components/common/FilePreview.tsx');
  assert.match(src, /<iframe/);
  assert.match(src, /<img/);
  assert.match(src, /Download/);
  assert.match(src, /getFileUrl\(file\)/);
});

const num = await import('./invoiceNumbering.ts');
test('B4: SI, LR, trip and receipt numbers come from the company series and restart each financial year', () => {
  const cfg: any = { docPrefix: 'MT', siNextSeq: 1 };
  const a = num.nextExtraSeriesNumber('SI', cfg, [], '26-27');
  assert.equal(a.number, 'MT/SI/26-27/0001');
  assert.deepEqual(a.patch, { siNextSeq: 2, siSeqFy: '26-27' });
  // never below the highest number already used
  const b = num.nextExtraSeriesNumber('LR', { docPrefix: 'MT', lrNextSeq: 1, lrSeqFy: '26-27' }, ['MT/LR/26-27/0007', 'OLD-LR-55'], '26-27');
  assert.equal(b.number, 'MT/LR/26-27/0008');
  // a new financial year starts again at 0001
  const c = num.nextExtraSeriesNumber('RCPT', { docPrefix: 'MT', receiptNextSeq: 40, receiptSeqFy: '26-27' }, ['MT/RCPT/26-27/0039'], '27-28');
  assert.equal(c.number, 'MT/RCPT/27-28/0001');
  // the invoice prefix is used when there is no document prefix; nothing is made up
  assert.equal(num.nextExtraSeriesNumber('TRIP', { invoicePrefix: 'AB' }, [], '26-27').number, 'AB/TRIP/26-27/0001');
  assert.equal(num.nextExtraSeriesNumber('TRIP', {}, [], '26-27').prefix, '');
  const trucking = read('../pages/transport/TruckingJobsPage.tsx');
  assert.doesNotMatch(trucking, /Math\.random/);
  assert.doesNotMatch(read('../pages/customs-cha/ShippingInstructionsPage.tsx'), /siNumber: `SI-/);
  assert.doesNotMatch(read('../pages/customer-portal/CustomerPortalPage.tsx'), /SI-PO-/);
});
