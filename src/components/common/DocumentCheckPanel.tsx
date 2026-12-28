import { copyText, COPY_REFUSED } from '../../lib/copyText';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, FileSearch } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useDocMatch } from '../../lib/useDocMatch';
import { comparedText, differencesText, fixFor, hasDocuments, lineCorrectionText, type Fix, type MatchCell, type MatchColumn, type MatchRow } from '../../lib/docMatch';
import { offerAmendment } from '../../lib/amendHandoff';
import { isCustomerLogin } from '../../utils/rbac';
import { shortIst } from '../../lib/readBasics';
import { mailtoLink, waMeLink } from '../../lib/messagingAdapter';

/**
 * Fix 13 B2: the Document check grid of one job. Fields down the side, documents across, a red cell where a document says
 * something else. Choosing a red cell shows who says what; "Use ..." changes the record through its own update function.
 */
const TONE: Record<MatchCell['status'], string> = {
  match: 'text-emerald-300', differs: 'bg-rose-950/70 text-rose-200 font-bold', missing: 'bg-amber-950/50 text-amber-200', 'n/a': 'text-[#6E6A64]',
};
const VIEW_OF: Partial<Record<MatchColumn['kind'], string>> = { job: 'shipments', si: 'shipping_instructions', hbl: 'hbl', mbl: 'mbl', vgm: 'vgm', sb: 'cha_tracker', box: 'container_control' };

const DocumentCheckPanel: React.FC<{ jobId: string; showJob?: boolean; onLeave?: () => void }> = ({ jobId, showJob, onLeave }) => {
  const { currentUser, updateShipment, updateShippingInstruction, updateHBL, editMBL, addAuditLog, showToast, setActiveView, setViewParam, parties, logDrafts, firmDetails } = useApp();
  const { match, lib } = useDocMatch();
  const m = match(jobId);
  const [onlyProblems, setOnlyProblems] = useState(true);
  const [picked, setPicked] = useState<{ row: string; col: string } | null>(null);
  const [askLine, setAskLine] = useState<string | null>(null);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => { if (picked) card.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [picked]);

  const problems = useMemo(() => (m ? m.rows.filter(r => Object.values(r.cells).some(c => c.status === 'differs' || c.status === 'missing')) : []), [m]);
  if (isCustomerLogin(currentUser)) return null;
  if (!lib) return <p className="text-xs text-[#A8A299]">Comparing the documents…</p>;
  if (!m) return <p className="text-xs text-[#A8A299]">This job is not in the list any more.</p>;

  if (!hasDocuments(m)) {
    return (
      <div className="p-8 rounded-xl border border-dashed border-[#26395A] bg-[#0F1D33] text-center" data-doc-check-empty>
        <FileSearch className="w-6 h-6 mx-auto text-[#E88B2A]" />
        <p className="text-sm font-semibold text-[#F4EFE6] mt-2">Nothing to compare yet</p>
        <p className="text-xs text-[#A8A299] mt-1">Add the shipper's SI, the HBL or the line's booking for this job. They are compared here field by field.</p>
        <button type="button" onClick={() => { onLeave?.(); setActiveView('shipping_instructions'); }} className="mt-3 px-3 py-1.5 rounded-lg bg-[#E88B2A] text-[#0A1628] text-xs font-bold">Add the SI</button>
      </div>
    );
  }

  const row = picked ? m.rows.find(r => r.key === picked.row) : undefined;
  const pickedCell = row && picked ? row.cells[picked.col] : undefined;
  const shown = onlyProblems ? problems : m.rows;
  const mblCols = m.columns.filter(c => c.kind === 'mbl');

  const openRecord = (c: MatchColumn) => {
    const view = VIEW_OF[c.kind];
    if (!view) return;
    onLeave?.();
    setActiveView(view as any);
    setViewParam(['job', 'hbl', 'mbl', 'vgm'].includes(c.kind) ? (c.kind === 'vgm' ? m.jobId : c.recordId) : undefined);
  };

  const apply = (r: MatchRow, target: MatchColumn, fix: Fix, value: string, from: string) => {
    if (fix.type === 'blocked') return;
    const what = `${r.label.toLowerCase().replace(/ \(.*\)$/, '')}${r.box ? ` on ${r.box}` : ''}`;
    if (fix.type === 'amend') {
      offerAmendment({ hblId: fix.hblId, values: fix.values, patch: fix.patch });
      onLeave?.();
      setActiveView('hbl'); setViewParam(fix.hblId);
      showToast('info', 'HBL amendment opened', `The ${what} is filled in. Type the reason and save the amendment.`);
      return;
    }
    const ok = fix.record === 'job' ? updateShipment(fix.id, fix.patch) : fix.record === 'si' ? updateShippingInstruction(fix.id, fix.patch) : fix.record === 'hbl' ? updateHBL(fix.id, fix.patch) : editMBL(fix.id, fix.patch, 'Document check');
    if (ok === false) return; // the update function has already said why
    addAuditLog('Document check', 'Shipments', m.jobId, `Document check: ${what} set to ${value} on ${fix.label}, taken from ${from}.`, r.cells[target.id].value, value);
    showToast('success', 'Document corrected', `${r.label.replace(/ \(.*\)$/, '')}${r.box ? ` of ${r.box}` : ''} on ${fix.label} is now ${value}.`);
    setPicked(null);
  };

  /** the different values of the chosen row, each with the documents that say it */
  const groups = (r: MatchRow): Array<{ value: string; raw: unknown; cols: MatchColumn[] }> => {
    const out: Array<{ value: string; raw: unknown; cols: MatchColumn[]; ok: boolean }> = [];
    for (const c of m.columns) {
      const cell = r.cells[c.id];
      if (cell.raw === undefined || cell.status === 'n/a') continue;
      const at = out.find(g => (cell.status === 'match' ? g.ok : !g.ok && JSON.stringify(g.raw) === JSON.stringify(cell.raw)));
      if (at) at.cols.push(c); else out.push({ value: cell.value, raw: cell.status === 'match' && r.agreed ? r.agreed.raw : cell.raw, cols: [c], ok: cell.status === 'match' });
    }
    if (r.agreed && !out.some(g => g.ok)) return out;
    return out.sort((a, b) => Number(b.ok) - Number(a.ok)).map(g => ({ ...g, value: g.ok && r.agreed ? r.agreed.value : g.value }));
  };
  const lineText = askLine ? lineCorrectionText(m, askLine, firmDetails?.legalName || firmDetails?.tradeName || '') : '';
  const line = askLine ? parties.find(p => p.type === 'Carrier' && !p.deleted_at && p.name.toLowerCase() === String(m.columns.find(c => c.id === askLine)?.rec.carrierName || '').toLowerCase()) : undefined;
  const lineWa = line ? waMeLink((line as any).whatsapp || line.phone || '', lineText) : '';
  const log = (channel: 'WhatsApp' | 'Email') => logDrafts([{ shipmentId: m.jobId, channel, direction: 'Outbound', sender: currentUser.name, recipient: line?.name || 'Shipping line', recipientContact: channel === 'Email' ? line?.email || '' : line?.phone || '', message: lineText, status: 'Opened' } as any]);

  return (
    <section className="space-y-3 text-xs" data-doc-check={m.jobId}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-[#F4EFE6] flex items-center gap-2">
            Document check{showJob ? ` · ${m.jobId}` : ''}
            {m.differs > 0
              ? <span className="px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-800 text-[10px]" data-doc-differs>{differencesText(m.differs)}</span>
              : <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800 text-[10px] inline-flex items-center gap-1" data-doc-differs="0"><CheckCircle2 className="w-3 h-3" /> No differences</span>}
            {m.missing > 0 && <span className="px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-800 text-[10px]">{m.missing} not filled in</span>}
          </h4>
          <p className="text-[11px] text-[#A8A299] mt-0.5">Compares {comparedText(m)} field by field, so a mistake is caught before the draft goes to the line. Checked {shortIst(m.checkedAt)} IST.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {mblCols.filter(c => m.rows.some(r => r.cells[c.id].status === 'differs')).map(c => (
            <button key={c.id} type="button" data-ask-line onClick={() => setAskLine(askLine === c.id ? null : c.id)} className="px-2.5 py-1.5 rounded-lg border border-[#26395A] bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] font-semibold">Ask the line to correct the {mblCols.length > 1 ? c.label : 'draft'}</button>
          ))}
          <label className="flex items-center gap-1.5 text-[#A8A299] cursor-pointer min-h-8"><input type="checkbox" checked={onlyProblems} onChange={e => setOnlyProblems(e.target.checked)} /> Only rows that need a look</label>
        </div>
      </div>

      {askLine && (
        <div className="rounded-xl border border-[#26395A] bg-[#16263F]/60 p-3 space-y-2" data-line-correction>
          <p className="font-semibold text-[#F4EFE6]">Message to the line (nothing is sent by the app)</p>
          <pre className="whitespace-pre-wrap font-sans text-[11px] text-[#F4EFE6] bg-[#0F1D33] border border-[#26395A] rounded-lg p-2.5 max-h-56 overflow-y-auto">{lineText}</pre>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => { void copyText(lineText).then(ok => (ok ? showToast('success', 'Copied', 'Paste it in your mail to the line.') : showToast('error', 'Not copied', COPY_REFUSED))); }} className="px-3 py-1.5 rounded-lg bg-[#E88B2A] text-[#0A1628] font-bold inline-flex items-center gap-1.5"><Copy className="w-3.5 h-3.5" /> Copy</button>
            <a href={mailtoLink({ to: line?.email || '', subject: `Correction to draft B/L ${m.columns.find(c => c.id === askLine)?.recordNo}`, body: lineText } as any)} onClick={() => log('Email')} className="px-3 py-1.5 rounded-lg border border-[#26395A] text-[#F4EFE6] font-semibold">Email</a>
            {lineWa ? <a href={lineWa} target="_blank" rel="noopener noreferrer" onClick={() => log('WhatsApp')} className="px-3 py-1.5 rounded-lg border border-[#26395A] text-[#F4EFE6] font-semibold">Open in WhatsApp</a>
              : <button type="button" disabled title="Add a WhatsApp number to the line in Party Master" className="px-3 py-1.5 rounded-lg border border-[#26395A] text-[#A8A299] opacity-50 cursor-not-allowed">Open in WhatsApp</button>}
          </div>
        </div>
      )}

      {row && pickedCell && (
        <div ref={card} className="rounded-xl border border-rose-800 bg-rose-950/30 p-3 space-y-2" data-doc-fix>
          <div className="flex items-start justify-between gap-2">
            <p className="font-bold text-[#F4EFE6]">{row.label}{row.box ? ` · ${row.box}` : ''}</p>
            <button type="button" onClick={() => setPicked(null)} className="text-[#A8A299] hover:text-[#F4EFE6]">Close</button>
          </div>
          {pickedCell.note && <p className="text-rose-200">{pickedCell.note}</p>}
          {groups(row).map((g, i) => {
            const targets = m.columns.filter(c => !g.cols.includes(c) && (['differs', 'missing', 'match'] as const).includes(row.cells[c.id].status as any) && !(row.field === 'vgm' || row.field === 'blNumbers' || row.field === 'sbLeo') && !(c.kind === 'csn' && row.field !== 'iec'));
            return (
              <div key={i} className="border-t border-[#26395A] pt-2">
                <p className="text-[#F4EFE6] break-words"><strong>{g.value}</strong> <span className="text-[#A8A299]">— {g.cols.map(c => c.label).join(', ')}</span></p>
                <div className="flex flex-wrap gap-2 mt-1.5">
                  {targets.map(t => {
                    const fix = fixFor(m, row.key, t.id, g.raw);
                    if (fix.type === 'blocked') return <span key={t.id} className="text-[11px] text-[#A8A299] py-1">{t.label}: {fix.why}</span>;
                    return (
                      <button key={t.id} type="button" data-use-value={t.kind} onClick={() => apply(row, t, fix, g.value, g.cols.map(c => c.label).join(', '))}
                        className={`px-2.5 py-1.5 rounded-lg font-semibold border ${i === 0 ? 'bg-emerald-600 hover:bg-emerald-500 text-slate-950 border-emerald-600' : 'border-[#26395A] bg-[#16263F] text-[#F4EFE6]'}`}>
                        {fix.type === 'amend' ? `${t.label} is issued: change it through an HBL amendment` : `Use this value in the ${t.label}`}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {picked && VIEW_OF[m.columns.find(c => c.id === picked.col)!.kind] && (
            <button type="button" onClick={() => openRecord(m.columns.find(c => c.id === picked.col)!)} className="text-[#E88B2A] font-semibold underline">Open the {m.columns.find(c => c.id === picked.col)!.label}</button>
          )}
        </div>
      )}

      {shown.length === 0 ? (
        <div className="p-6 rounded-xl border border-emerald-800 bg-emerald-950/30 text-center text-emerald-200" data-doc-all-ok>
          <CheckCircle2 className="w-5 h-5 mx-auto mb-1" /> Every document agrees. The draft can go to the line.
        </div>
      ) : (
        <div className="overflow-auto max-h-[60vh] rounded-xl border border-[#26395A]">
          <table className="text-left border-separate border-spacing-0 min-w-full">
            <thead>
              <tr>
                <th className="sticky left-0 top-0 z-20 bg-[#16263F] p-2 text-[10px] uppercase text-[#A8A299] border-b border-r border-[#26395A] min-w-32">Field</th>
                {m.columns.map(c => <th key={c.id} className="sticky top-0 z-10 bg-[#16263F] p-2 text-[10px] uppercase text-[#A8A299] border-b border-[#26395A] min-w-32 whitespace-nowrap">{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {shown.map(r => (
                <tr key={r.key} data-doc-row={r.key}>
                  <th scope="row" className="sticky left-0 z-10 bg-[#0F1D33] p-2 font-semibold text-[#F4EFE6] border-b border-r border-[#1C2D4A] align-top">
                    {r.label}{r.box && <span className="block font-mono text-[10px] text-[#A8A299]">{r.box}</span>}
                  </th>
                  {m.columns.map(c => {
                    const cell = r.cells[c.id];
                    const active = picked?.row === r.key && picked?.col === c.id;
                    const body = <span className="block max-w-56 break-words line-clamp-3">{cell.status === 'differs' && <AlertTriangle className="w-3 h-3 inline mr-1 -mt-0.5" aria-label="Differs" />}{cell.value}</span>;
                    return (
                      <td key={c.id} title={cell.note || undefined} data-doc-cell={`${c.kind}:${cell.status}`} className={`border-b border-[#1C2D4A] align-top p-0 ${TONE[cell.status]} ${active ? 'outline outline-2 outline-[#E88B2A] -outline-offset-2' : ''}`}>
                        {cell.status === 'differs' || cell.status === 'missing'
                          ? <button type="button" onClick={() => setPicked({ row: r.key, col: c.id })} className="w-full h-full text-left p-2 min-h-9">{body}</button>
                          : <div className="p-2">{body}</div>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[10px] text-[#A8A299]"><span className="text-emerald-300">Green</span> agrees · <span className="text-amber-300">amber</span> is not filled in · <span className="text-rose-300">red</span> differs: tap it to see who says what and to correct it · grey does not carry this field.</p>
    </section>
  );
};

export default DocumentCheckPanel;
