import React, { useEffect, useState } from 'react';
import { Download, FileText, Loader2 } from 'lucide-react';
import { getFileUrl, formatFileSize, isImageRef, isPdfRef, type FileRef } from '../../lib/fileStore';

/**
 * Fix 9 (B2): ONE preview for every stored file. PDF in a frame from the signed link, images inline, other types show
 * name, size and a Download link. Old base64 attachments open the same way (display only).
 */
export const FilePreview: React.FC<{ file: Partial<FileRef> | null | undefined; height?: number; compact?: boolean }> = ({ file, height = 420, compact = false }) => {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let alive = true;
    setUrl(''); setError('');
    if (!file) return;
    setLoading(true);
    getFileUrl(file).then(r => {
      if (!alive) return;
      setLoading(false);
      if (r.error) setError(r.error); else setUrl(r.url);
    });
    return () => { alive = false; };
  }, [file?.storagePath, file?.dataUrl, file?.fileName]);

  if (!file) return <p className="text-[11px] text-[#A8A299] italic">No file attached.</p>;
  const head = (
    <div className="flex items-center justify-between gap-2 text-[11px]">
      <span className="flex items-center gap-1.5 text-[#F4EFE6] min-w-0"><FileText className="w-3.5 h-3.5 shrink-0 text-[#E88B2A]" /><span className="truncate" title={file.fileName}>{file.fileName}</span></span>
      <span className="flex items-center gap-2 shrink-0 text-[#A8A299]">
        {file.sizeBytes ? formatFileSize(file.sizeBytes) : ''}
        {url && <a href={url} target="_blank" rel="noreferrer" download={file.fileName} className="flex items-center gap-1 text-sky-300 hover:text-sky-200"><Download className="w-3 h-3" />Download</a>}
      </span>
    </div>
  );
  return (
    <div className="space-y-2" data-file-preview>
      {head}
      {loading && <p className="text-[11px] text-[#A8A299] flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" />Opening the file…</p>}
      {error && <p className="text-[11px] text-rose-300" data-file-error>{error}</p>}
      {!compact && url && isPdfRef(file) && <iframe title={file.fileName} src={url} className="w-full rounded border border-[#26395A] bg-white" style={{ height }} />}
      {!compact && url && isImageRef(file) && <img src={url} alt={file.fileName} className="max-w-full rounded border border-[#26395A]" style={{ maxHeight: height }} />}
    </div>
  );
};
