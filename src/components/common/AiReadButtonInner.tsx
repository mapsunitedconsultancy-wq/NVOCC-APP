import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { FileSearch, Loader2, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { isCustomerLogin } from '../../utils/rbac';
import { AI_KINDS, AI_MAX_BYTES, AI_MAX_PAGES, AI_MESSAGES, cleanAiSettings, type AiDocKind, type AiFields } from '../../../supabase/functions/_shared/aiSchemas';
import { readDocument } from '../../services/aiAssistService';
import { extensionOf, uploadWorkspaceFile, type FileRef } from '../../lib/fileStore';
import { readFileText } from '../../lib/fileText';
import { freeReadFields } from '../../lib/freeRead';
import * as lib from '../../lib/aiRead';
import type { AiReadButtonProps } from './AiReadButton';

const { countValues } = lib;

const AiReadReview = lazy(() => import('./AiReadReview'));

export const SCAN_AI_OFF_MESSAGE = 'This is a scan. AI reading is off (Settings > AI), so type the fields.';
const PICTURES = ['png', 'jpg', 'jpeg', 'webp'];
const TEXT_FILES = ['xlsx', 'csv', 'txt', 'eml'];
const ACCEPTED = ['pdf', ...PICTURES, ...TEXT_FILES];

/**
 * Fix 13 A4: the one "read this document" button. AI on: the file (or its text) goes to the ai-assist function. AI off: the
 * free reading runs in the browser for text PDFs, Excel, CSV and e-mail; a scan says so. Either way nothing is saved: the
 * review panel opens and the person accepts each field.
 */
const AiReadButtonInner: React.FC<AiReadButtonProps> = ({ docKind, label, onAccepted, module = 'ai-reads', recordId = 'new', existing, className, disabled, disabledReason, compact }) => {
  const { aiSettings, currentUser, showToast } = useApp();
  const aiOn = cleanAiSettings(aiSettings).enabled;
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const runId = useRef(0);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [review, setReview] = useState<{ fields: AiFields; method: 'ai' | 'text'; source: string; file: File | null; ref?: FileRef } | null>(null);
  useEffect(() => () => { runId.current++; abort.current?.abort(); }, []);
  if (isCustomerLogin(currentUser)) return null;

  const cancel = () => { runId.current++; abort.current?.abort(); setProgress(''); showToast('info', 'Reading cancelled', 'Nothing was filled.'); };

  const read = async (file: File | null, ref?: FileRef) => {
    if (!file) { setError('The file could not be opened.'); return; }
    const run = ++runId.current;
    const current = () => run === runId.current;
    const ext = extensionOf(file.name);
    const stop = (msg: string) => { if (current()) { setProgress(''); setError(msg); } };
    setError('');
    if (!ACCEPTED.includes(ext)) return stop(`A .${ext || '?'} file cannot be read here. Use PDF, a photo (JPG, PNG, WEBP), Excel (.xlsx), CSV, TXT or e-mail (.eml).`);
    setProgress('Opening the file…');
    const isPicture = PICTURES.includes(ext);
    const parsed = isPicture ? null : await readFileText(file, (p, n) => { if (current()) setProgress(`Reading page ${p} of ${n}…`); });
    if (!current()) return;
    if (!aiOn) {
      if (isPicture || (parsed && !parsed.ok && parsed.scanned)) return stop(SCAN_AI_OFF_MESSAGE);
      if (!parsed || !parsed.ok) return stop(parsed ? parsed.error : 'The file could not be read.');
      const fields = freeReadFields(docKind, parsed.text);
      if (countValues(docKind, fields) === 0) return stop('No fields were found in this file. Type them, or switch on AI reading (Settings > AI).');
      setProgress('');
      setReview({ fields, method: 'text', source: file.name, file, ref });
      return;
    }
    // AI on
    let source: { storagePath: string } | { text: string };
    let usedRef = ref;
    if (TEXT_FILES.includes(ext)) {
      if (!parsed || !parsed.ok) return stop(parsed ? parsed.error : 'The file could not be read.');
      source = { text: parsed.text };
    } else {
      if (file.size > AI_MAX_BYTES || (parsed?.pages || 0) > AI_MAX_PAGES) return stop(AI_MESSAGES.split);
      if (!usedRef?.storagePath) {
        setProgress('Uploading the file…');
        const up = await uploadWorkspaceFile(file, { module, recordId, uploadedBy: currentUser?.name || 'User' });
        if (!current()) return;
        if (!up.ok) return stop(up.error);
        usedRef = up.ref;
      }
      source = { storagePath: usedRef.storagePath! };
    }
    const pages = parsed?.pages;
    setProgress(pages && pages > 1 ? `AI is reading ${pages} pages…` : 'AI is reading the document…');
    abort.current = new AbortController();
    const res = await readDocument(docKind, source, abort.current.signal);
    if (!current()) return;
    if (!res.ok) return stop(res.error || AI_MESSAGES.noAnswer);
    if (countValues(docKind, res.fields) === 0) return stop(`Nothing was found. Is this file the ${AI_KINDS[docKind].title.toLowerCase()}?`);
    setProgress('');
    setReview({ fields: res.fields, method: 'ai', source: file.name, file, ref: usedRef });
  };

  const start = async () => {
    if (!existing) { input.current?.click(); return; }
    setProgress('Opening the file…'); setError('');
    const file = existing.file || (existing.getFile ? await existing.getFile().catch(() => null) : null);
    await read(file, existing.ref || undefined);
  };

  return (
    <div className="space-y-1 min-w-0" data-ai-read={docKind} data-ai-on={aiOn ? 'yes' : 'no'}>
      <input ref={input} type="file" className="hidden" accept={ACCEPTED.map(e => `.${e}`).join(',')} onChange={e => { const f = e.target.files?.[0] || null; e.target.value = ''; if (f) void read(f); }} />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => { void start(); }}
          disabled={disabled || Boolean(progress)}
          title={disabled ? disabledReason : aiOn ? 'Read with AI. You check every field before it is used.' : 'AI reading is off (Settings > AI). Text files are still read free.'}
          className={className || 'flex items-center gap-1.5 px-3 py-1.5 min-h-9 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#E88B2A]/60 text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed'}
        >
          {progress ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSearch className="w-3.5 h-3.5 text-[#E88B2A]" />}
          <span>{label}</span>
        </button>
        {progress && (
          <>
            <span className="text-[11px] text-sky-300" role="status" data-ai-progress>{progress}</span>
            <button type="button" onClick={cancel} className="flex items-center gap-1 text-[11px] text-[#A8A299] hover:text-[#F4EFE6] underline"><X className="w-3 h-3" /> Cancel</button>
          </>
        )}
      </div>
      {!compact && !progress && !error && (
        <p className="text-[10px] text-[#A8A299]" data-ai-note>
          {aiOn ? 'Read with AI: PDF, scan, photo, Excel or e-mail. You check every field before it is used.' : 'AI reading is off (Settings > AI). Text PDFs, Excel and e-mail are still read free.'}
        </p>
      )}
      {error && <p className="text-[11px] text-amber-300" role="alert" data-ai-error>{error}</p>}
      {review && (
        <Suspense fallback={null}>
          <AiReadReview
            docKind={docKind}
            fields={review.fields}
            method={review.method}
            source={review.source}
            onClose={() => setReview(null)}
            onAccept={(fields, acceptedCount, leftCount) => {
              const r = review;
              setReview(null);
              onAccepted({ docKind, fields, acceptedCount, leftCount, method: r.method, source: r.source, file: r.file, fileRef: r.ref, lib });
            }}
          />
        </Suspense>
      )}
    </div>
  );
};
export default AiReadButtonInner;
