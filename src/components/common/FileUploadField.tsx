import React, { useRef, useState } from 'react';
import { Upload, Loader2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { ACCEPT_ATTR, ALLOWED_EXTENSIONS, uploadWorkspaceFile, type FileRef } from '../../lib/fileStore';

/**
 * Fix 9 (B1): the one upload control. The file goes to Supabase Storage (company folder) and `onUploaded` gets its FileRef.
 * Problems (too big, wrong type, upload failed) are shown on the page under the button.
 */
export const FileUploadField: React.FC<{
  module: string;
  recordId: string;
  label?: string;
  allowed?: string[];
  disabled?: boolean;
  disabledReason?: string;
  onUploaded: (ref: FileRef, file: File) => void;
}> = ({ module, recordId, label = 'Upload file', allowed = ALLOWED_EXTENSIONS, disabled, disabledReason, onUploaded }) => {
  const { currentUser } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const accept = allowed === ALLOWED_EXTENSIONS ? ACCEPT_ATTR : allowed.map(e => `.${e}`).join(',');
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(''); setBusy(true);
    const res = await uploadWorkspaceFile(file, { module, recordId, uploadedBy: currentUser?.name || 'User', allowed });
    setBusy(false);
    if (input.current) input.current.value = '';
    if (!res.ok) { setError(res.error); return; }
    onUploaded(res.ref, file);
  };
  return (
    <div className="space-y-1" data-file-upload={module}>
      <input ref={input} type="file" accept={accept} className="hidden" onChange={e => pick(e.target.files?.[0])} />
      <button
        type="button"
        disabled={disabled || busy}
        title={disabled ? disabledReason : undefined}
        onClick={() => input.current?.click()}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
        {busy ? 'Uploading…' : label}
      </button>
      {error && <p className="text-[11px] text-rose-300" role="alert" data-upload-error>{error}</p>}
    </div>
  );
};
