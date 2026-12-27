import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Undo2 } from 'lucide-react';
import { Modal } from './Modal';
import { useTopEscape } from './useTopEscape';
import { AI_KINDS, type AiDocKind, type AiFields } from '../../../supabase/functions/_shared/aiSchemas';
import { acceptProblem, acceptedFields, CONFIDENCE_WORDS, reviewItems, shownConfidence, sureItemIds, type ReviewItem } from '../../lib/aiRead';

const DOT = { high: 'bg-emerald-400', medium: 'bg-amber-400', low: 'bg-rose-500' } as const;
const WORD = { high: 'text-emerald-300', medium: 'text-amber-300', low: 'text-rose-300' } as const;

interface Props {
  docKind: AiDocKind;
  fields: AiFields;
  method: 'ai' | 'text';
  source: string;
  onClose: () => void;
  onAccept: (fields: AiFields, acceptedCount: number, leftCount: number) => void;
}

/**
 * Fix 13 A4: the check screen of a document reading. Every value is shown with how sure it is and the words on the page it
 * came from. Only accepted values go on; amber and red ones are never accepted by "Accept all sure fields".
 */
const AiReadReview: React.FC<Props> = ({ docKind, fields, method, source, onClose, onAccept }) => {
  useTopEscape(onClose);
  const items = useMemo(() => reviewItems(docKind, fields), [docKind, fields]);
  const [accepted, setAccepted] = useState<ReadonlySet<string>>(new Set());
  const [edits, setEdits] = useState<Record<string, string>>({});
  const valueOf = (i: ReviewItem) => (i.id in edits ? edits[i.id] : i.field.value === null ? '' : String(i.field.value));
  const found = items.filter(i => i.field.value !== null);
  const missing = items.filter(i => i.field.value === null && !i.group && !(i.id in edits));
  const sure = sureItemIds(items);
  const shown = items.filter(i => i.field.value !== null || i.id in edits);
  const groups = useMemo(() => [...new Set(shown.map(i => i.group))], [shown]);
  const toggle = (i: ReviewItem) => {
    if (!accepted.has(i.id) && acceptProblem(i, valueOf(i))) return;
    setAccepted(prev => { const n = new Set(prev); if (n.has(i.id)) n.delete(i.id); else n.add(i.id); return n; });
  };
  const edit = (i: ReviewItem, v: string) => {
    setEdits(prev => ({ ...prev, [i.id]: v }));
    // a changed value has to be accepted again
    setAccepted(prev => { if (!prev.has(i.id)) return prev; const n = new Set(prev); n.delete(i.id); return n; });
  };
  const finish = () => {
    if (accepted.size === 0) return;
    onAccept(acceptedFields(docKind, fields, accepted, edits), accepted.size, found.filter(i => !accepted.has(i.id)).length);
  };
  const inputType = (i: ReviewItem) => (i.def.type === 'date' ? 'date' : i.def.type === 'datetime' ? 'datetime-local' : 'text');
  const typedValue = (i: ReviewItem, v: string) => {
    if (i.def.type === 'date') return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : '';
    // no time written: nothing is made up, the box stays empty and the words show the date
    if (i.def.type === 'datetime') return /T\d{2}:\d{2}/.test(v) ? v.slice(0, 16) : '';
    return v;
  };

  const line = (i: ReviewItem) => {
    const v = valueOf(i);
    const conf = i.id in edits ? null : shownConfidence(i);
    const problem = v ? acceptProblem(i, v) : '';
    const isOn = accepted.has(i.id);
    const dateOnly = i.def.type === 'datetime' && /^\d{4}-\d{2}-\d{2}$/.test(v);
    return (
      <div key={i.id} data-ai-field={i.id} data-ai-confidence={conf || 'edited'} data-ai-accepted={isOn ? 'yes' : 'no'} className={`grid grid-cols-1 sm:grid-cols-[150px_1fr_auto] gap-x-3 gap-y-1 items-start p-2 rounded-lg border ${isOn ? 'border-emerald-700 bg-emerald-950/20' : 'border-[#26395A] bg-[#16263F]/50'}`}>
        <div>
          <label htmlFor={`ai-${i.id}`} className="text-[11px] font-semibold text-[#F4EFE6]">{i.def.label}</label>
          <div className="flex items-center gap-1.5 text-[10px]">
            <span className={`w-2 h-2 rounded-full ${conf ? DOT[conf] : 'bg-sky-400'}`} aria-hidden="true" />
            <span className={conf ? WORD[conf] : 'text-sky-300'}>{conf ? CONFIDENCE_WORDS[conf] : 'typed by you'}</span>
          </div>
        </div>
        <div className="min-w-0">
          {i.def.options ? (
            <select id={`ai-${i.id}`} value={i.def.options.includes(v) ? v : ''} onChange={e => edit(i, e.target.value)} className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6]">
              <option value="">—</option>
              {i.def.options.map(o => <option key={o} value={o}>{o}</option>)}
            </select>
          ) : v.length > 60 || v.includes('\n') ? (
            <textarea id={`ai-${i.id}`} rows={2} value={v} onChange={e => edit(i, e.target.value)} className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6]" />
          ) : (
            <input id={`ai-${i.id}`} type={inputType(i)} value={typedValue(i, v)} onChange={e => edit(i, e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); toggle(i); } }}
              className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6]" />
          )}
          {dateOnly && <p className="text-[10px] text-amber-300">The document gives the date {v} without a time. Add the time if you know it.</p>}
          {!dateOnly && (i.def.type === 'date' || i.def.type === 'datetime') && v && !typedValue(i, v) && <p className="text-[10px] text-amber-300">Written as "{v}".</p>}
          {i.field.foundText && <p className="text-[10px] text-[#A8A299] truncate" title={i.field.foundText}>On the page: "{i.field.foundText}"</p>}
          {problem && <p className="text-[10px] text-rose-300" role="alert">{problem}</p>}
        </div>
        <button type="button" onClick={() => toggle(i)} disabled={!isOn && (!v || Boolean(problem))} title={problem || undefined}
          className={`min-h-9 px-2.5 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed ${isOn ? 'bg-emerald-600 text-white' : 'bg-[#0F1D33] border border-[#26395A] text-[#F4EFE6]'}`}>
          {isOn ? <><Undo2 className="w-3 h-3" /> Accepted</> : <><Check className="w-3 h-3" /> Accept</>}
        </button>
      </div>
    );
  };

  return createPortal(
    <div className="relative z-[70]" data-ai-review={docKind}>
      <Modal isOpen onClose={onClose} title={`Check what was read: ${AI_KINDS[docKind].title}`} subtitle={`${source} · ${method === 'ai' ? 'read with AI' : 'free text reading (AI is off)'} · nothing is saved until you accept`} maxWidth="4xl">
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 sticky -top-6 z-10 bg-[#0F1D33] py-2">
            <button type="button" data-ai-accept-sure disabled={sure.length === 0} onClick={() => setAccepted(prev => new Set([...prev, ...sure.filter(id => !(id in edits))]))} className="min-h-9 px-3 rounded-lg bg-[#16263F] border border-emerald-700 text-emerald-300 font-semibold disabled:opacity-40">Accept all sure fields ({sure.length})</button>
            <button type="button" data-ai-continue disabled={accepted.size === 0} onClick={finish} className="min-h-9 px-3 rounded-lg bg-[#E88B2A] text-[#0A1628] font-bold disabled:opacity-40">Accept and continue ({accepted.size})</button>
            <span className="text-[11px] text-[#A8A299]">{found.length} found · {found.length - sure.length} need a look · {missing.length} not found</span>
          </div>
          {groups.map(g => (
            <div key={g || 'main'} className="space-y-1.5">
              {g && <h4 className="text-[11px] font-bold text-[#E88B2A] pt-1">{g}</h4>}
              {shown.filter(i => i.group === g).map(line)}
            </div>
          ))}
          {missing.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <h4 className="text-[11px] font-bold text-[#A8A299]">Not found in the document</h4>
              <div className="flex flex-wrap gap-1.5">
                {missing.map(i => (
                  <button key={i.id} type="button" data-ai-missing={i.id} onClick={() => edit(i, '')} title="Type it yourself" className="px-2 py-1 rounded border border-[#26395A] text-[11px] text-[#A8A299] hover:text-[#F4EFE6]">{i.def.label}: not found</button>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>,
    document.body,
  );
};
export default AiReadReview;
