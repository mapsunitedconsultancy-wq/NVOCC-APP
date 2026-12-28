import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { ConfirmDialog } from './ConfirmDialog';
import { currentAsk, subscribeAsk, type OpenAsk } from '../../lib/questionDialog';

const QuestionWindow: React.FC<{ q: OpenAsk }> = ({ q }) => {
  const [value, setValue] = useState(q.input?.initial || '');
  const [error, setError] = useState('');
  const submit = () => {
    const problem = q.input?.check?.(value.trim()) || '';
    if (problem) { setError(problem); return; }
    q.done(q.input ? value.trim() : '');
  };
  useEffect(() => {
    // Escape answers this question only, not the form underneath
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); q.done(null); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [q]);
  const field = 'w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]';
  return (
    <ConfirmDialog open title={q.title} message={q.message && <span className="whitespace-pre-line">{q.message}</span>} confirmLabel={q.confirmLabel} cancelLabel={q.cancelLabel} tone={q.tone} onConfirm={submit} onCancel={() => q.done(null)}>
      {q.input && (
        <form onSubmit={e => { e.preventDefault(); e.stopPropagation(); submit(); }} className="space-y-1">
          <label className="block text-[#A8A299] font-semibold">{q.input.label}
            {q.input.multiline
              ? <textarea autoFocus rows={q.input.readOnly ? 8 : 3} readOnly={q.input.readOnly} value={value} onChange={e => { setValue(e.target.value); setError(''); }} onFocus={e => { if (q.input?.readOnly) e.target.select(); }} placeholder={q.input.placeholder} className={`${field} mt-1 font-normal`} />
              : <input autoFocus value={value} maxLength={q.input.maxLength} onChange={e => { setValue(e.target.value); setError(''); }} placeholder={q.input.placeholder} className={`${field} mt-1 font-normal`} />}
          </label>
          {error && <p role="alert" className="text-rose-300 font-semibold">{error}</p>}
        </form>
      )}
    </ConfirmDialog>
  );
};

/** Draws the one open question (see lib/questionDialog). */
export const QuestionHost: React.FC = () => {
  const q = useSyncExternalStore(subscribeAsk, currentAsk, currentAsk);
  return q ? <QuestionWindow key={q.id} q={q} /> : null;
};
