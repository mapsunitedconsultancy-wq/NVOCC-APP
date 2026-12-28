/**
 * Fix 9 (B1): ONE file helper. Every new upload goes to the private Supabase Storage bucket "workspace-files", under the
 * company's own folder:  <workspaceKey>/<module>/<recordId>/<timestamp>-<safe file name>
 * The record keeps only a FileRef (path, name, type, size, who, when). No new file is ever stored as base64 in the snapshot.
 * Old base64 attachments (dataUrl) still open, for display only.
 */
import { can } from '../utils/rbac';
import { proveUpload } from '../services/writeProof';

export const WORKSPACE_FILES_BUCKET = 'workspace-files';
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

export interface FileRef {
  /** path inside the bucket (new files) */
  storagePath?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedBy: string;
  /** OLD attachments only: a base64 data URL saved before fix 9. Display only; never written for a new file. */
  dataUrl?: string;
  /** Fix 11 A7: a short-lived link the customer-portal function signed (Customer logins cannot read Storage). Never saved. */
  signedUrl?: string;
}

const TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  csv: 'text/csv',
  txt: 'text/plain',
  eml: 'message/rfc822',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
export const ALLOWED_EXTENSIONS = Object.keys(TYPES);
export const ACCEPT_ATTR = ALLOWED_EXTENSIONS.map(e => `.${e}`).join(',');

export function extensionOf(name: string): string {
  const m = /\.([A-Za-z0-9]+)$/.exec(String(name || '').trim());
  return m ? m[1].toLowerCase() : '';
}

/** The file name made safe for a storage path (letters, digits, dot, dash, underscore). */
export function safeFileName(name: string): string {
  const base = String(name || 'file').trim().replace(/[\\/]+/g, '_');
  const cleaned = base.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_+/g, '_').replace(/^[._]+/, '');
  return (cleaned || 'file').slice(0, 120);
}

export function safeSegment(v: string): string {
  return String(v || '').trim().replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+/, '').slice(0, 80) || 'unlinked';
}

/** '' when the file may be uploaded; otherwise the message shown on the page. */
export function fileProblem(file: { name: string; size: number }, allowed: string[] = ALLOWED_EXTENSIONS): string {
  const ext = extensionOf(file?.name);
  if (!file || !file.name) return 'Choose a file first.';
  if (!ext || !allowed.includes(ext)) return `This file type is not allowed (${ext ? `.${ext}` : 'no extension'}). Allowed: ${allowed.map(e => e.toUpperCase()).join(', ')}.`;
  if (!(file.size > 0)) return 'This file is empty.';
  if (file.size > MAX_FILE_BYTES) return `This file is ${(file.size / 1048576).toFixed(1)} MB. The limit is 20 MB.`;
  return '';
}

export function mimeFor(name: string, given?: string): string {
  return TYPES[extensionOf(name)] || given || 'application/octet-stream';
}

export function buildStoragePath(workspaceKey: string, module: string, recordId: string, fileName: string, now: Date = new Date()): string {
  const stamp = now.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  return `${safeSegment(workspaceKey)}/${safeSegment(module)}/${safeSegment(recordId)}/${stamp}-${safeFileName(fileName)}`;
}

export function formatFileSize(bytes: number): string {
  const b = Number(bytes) || 0;
  if (b >= 1048576) return `${(b / 1048576).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(b / 1024))} KB`;
}

export function isImageRef(ref: Partial<FileRef>): boolean {
  return /^image\//.test(String(ref?.mimeType || '')) || /^data:image\//.test(String(ref?.dataUrl || ''));
}
export function isPdfRef(ref: Partial<FileRef>): boolean {
  return String(ref?.mimeType || '') === 'application/pdf' || /^data:application\/pdf/.test(String(ref?.dataUrl || '')) || extensionOf(String(ref?.fileName || '')) === 'pdf';
}

// ─── the storage client (Supabase in the app, a fake in the tests) ───────────────────────────────

export interface FileStorageClient {
  upload(path: string, file: Blob, opts: { contentType: string; upsert: boolean }): Promise<{ error: { message: string } | null }>;
  signedUrl(path: string, seconds: number): Promise<{ url: string | null; error: { message: string } | null }>;
  remove(paths: string[]): Promise<{ error: { message: string } | null }>;
  /** Fix 14 S5: how many bytes the storage really holds for this path (null = nothing there). Used to prove an upload. */
  storedSize?(path: string): Promise<{ bytes: number | null; error: { message: string } | null }>;
}

let client: FileStorageClient | null = null;
let workspaceKeyProvider: () => string = () => '';

export function setFileStorageClient(c: FileStorageClient | null): void { client = c; }
export function setFileWorkspaceKeyProvider(fn: () => string): void { workspaceKeyProvider = fn; }

/**
 * Fix 11 A7/A8: a Customer login has no access to Storage (fix11.sql A4). Its uploads go through the customer-portal
 * function instead: it hands out a one-time signed upload link into the company's portal folder for that customer.
 * The app sets this uploader for Customer logins only.
 */
export type PortalUploader = (file: Blob & { name: string }, mimeType: string) => Promise<{ ok: true; storagePath: string } | { ok: false; error: string }>;
let portalUploader: PortalUploader | null = null;
export function setPortalUploader(fn: PortalUploader | null): void { portalUploader = fn; }

async function defaultClient(): Promise<FileStorageClient | null> {
  if (client) return client;
  try {
    const mod = await import('../services/supabase');
    const sb: any = (mod as any).supabase;
    if (!sb || !(mod as any).isSupabaseConfigured) return null;
    const bucket = () => sb.storage.from(WORKSPACE_FILES_BUCKET);
    client = {
      upload: async (path, file, opts) => { const { error } = await bucket().upload(path, file, opts); return { error: error ? { message: error.message } : null }; },
      signedUrl: async (path, seconds) => { const { data, error } = await bucket().createSignedUrl(path, seconds); return { url: data?.signedUrl || null, error: error ? { message: error.message } : null }; },
      remove: async paths => { const { error } = await bucket().remove(paths); return { error: error ? { message: error.message } : null }; },
      storedSize: async path => {
        const cut = path.lastIndexOf('/');
        const { data, error } = await bucket().list(path.slice(0, cut), { search: path.slice(cut + 1), limit: 5 });
        if (error) return { bytes: null, error: { message: error.message } };
        const hit = (data || []).find((f: any) => f.name === path.slice(cut + 1));
        return { bytes: hit ? Number(hit.metadata?.size ?? 0) : null, error: null };
      },
    };
    return client;
  } catch {
    return null;
  }
}

export type UploadResult = { ok: true; ref: FileRef } | { ok: false; error: string };

/** Upload one file for a record. Clear page errors for too big / wrong type / upload failed. No base64 fallback. */
export async function uploadWorkspaceFile(
  file: File | (Blob & { name: string }),
  opts: { module: string; recordId: string; uploadedBy: string; allowed?: string[]; now?: Date },
): Promise<UploadResult> {
  const problem = fileProblem(file as any, opts.allowed);
  if (problem) return { ok: false, error: problem };
  if (portalUploader) {
    const mime = mimeFor((file as any).name, (file as any).type);
    const now = opts.now || new Date();
    try {
      const r = await portalUploader(file as any, mime);
      if (!r.ok) return { ok: false, error: `Upload failed: ${r.error} Nothing was saved.` };
      return { ok: true, ref: { storagePath: r.storagePath, fileName: (file as any).name, mimeType: mime, sizeBytes: (file as any).size, uploadedAt: now.toISOString(), uploadedBy: opts.uploadedBy } };
    } catch (e: any) {
      return { ok: false, error: `Upload failed: ${e?.message || 'network error'}. Nothing was saved.` };
    }
  }
  const key = workspaceKeyProvider();
  if (!key) return { ok: false, error: 'Upload failed: the company workspace is not known yet. Refresh the page and try again.' };
  const c = await defaultClient();
  if (!c) return { ok: false, error: 'Upload failed: file storage is not connected. Nothing was saved.' };
  const now = opts.now || new Date();
  const path = buildStoragePath(key, opts.module, opts.recordId, (file as any).name, now);
  const mimeType = mimeFor((file as any).name, (file as any).type);
  try {
    const { error } = await c.upload(path, file, { contentType: mimeType, upsert: false });
    if (error) return { ok: false, error: `Upload failed: ${error.message}. Nothing was saved.` };
    // Fix 14 S5: ask the storage what it really kept, so a record never points at a file that is missing or cut short.
    if (c.storedSize) {
      const back = await c.storedSize(path);
      if (back.error) return { ok: false, error: `The file could not be checked after the upload: ${back.error.message}. Try again.` };
      const notProved = proveUpload(Number((file as any).size) || 0, back.bytes, (file as any).name);
      if (notProved) return { ok: false, error: notProved.message };
    }
  } catch (e: any) {
    return { ok: false, error: `Upload failed: ${e?.message || 'network error'}. Nothing was saved.` };
  }
  return {
    ok: true,
    ref: { storagePath: path, fileName: (file as any).name, mimeType, sizeBytes: (file as any).size, uploadedAt: now.toISOString(), uploadedBy: opts.uploadedBy },
  };
}

/** A link to open the file: a signed URL valid 1 hour for a stored file, or the old base64 data URL. */
/** Fix 13: the stored file itself, to read it (null when it cannot be opened). */
export async function fileFromRef(ref: Partial<FileRef> | null | undefined): Promise<File | null> {
  const { url } = await getFileUrl(ref);
  if (!url || !ref) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return new File([await res.blob()], ref.fileName || 'file', { type: ref.mimeType || '' });
  } catch { return null; }
}

export async function getFileUrl(ref: Partial<FileRef> | null | undefined): Promise<{ url: string; error?: string }> {
  if (!ref) return { url: '', error: 'No file.' };
  if (ref.signedUrl) return { url: ref.signedUrl };
  if (ref.storagePath) {
    const c = await defaultClient();
    if (!c) return { url: '', error: 'File storage is not connected.' };
    const res = await c.signedUrl(ref.storagePath, 3600);
    if (res.error || !res.url) return { url: '', error: `The file could not be opened: ${res.error?.message || 'no link'}.` };
    return { url: res.url };
  }
  if (ref.dataUrl) return { url: ref.dataUrl };
  return { url: '', error: 'This record has only the file name; the file itself was not saved.' };
}

/** Remove a stored file. Only for a user who may delete documents (can doc.delete). Old base64 files are not touched here. */
export async function deleteWorkspaceFile(ref: Partial<FileRef>, user: { role?: string } | null | undefined): Promise<{ ok: boolean; error?: string }> {
  if (!can(user, 'doc.delete')) return { ok: false, error: 'Needs Operations or Super Admin' };
  if (!ref?.storagePath) return { ok: true };
  const c = await defaultClient();
  if (!c) return { ok: false, error: 'File storage is not connected.' };
  const { error } = await c.remove([ref.storagePath]);
  return error ? { ok: false, error: `The file could not be removed: ${error.message}` } : { ok: true };
}

/** A FileRef for an old record that stored a base64 data URL (display only). */
export function legacyFileRef(dataUrl: string | undefined, fileName: string, sizeText?: string): FileRef | null {
  if (!dataUrl) return null;
  const mime = /^data:([^;,]+)/.exec(dataUrl)?.[1] || mimeFor(fileName);
  return { dataUrl, fileName: fileName || 'file', mimeType: mime, sizeBytes: 0, uploadedAt: '', uploadedBy: sizeText || '' };
}
