import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { aiStatus, type AiStatus } from '../../services/aiAssistService';
import { cannotReason, can } from '../../utils/rbac';
import { cleanAiSettings } from '../../../supabase/functions/_shared/aiSettings';

const card = 'bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3';
const input = 'w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono disabled:opacity-60';

export const SAMPLE_FILES: Array<{ href: string; label: string }> = [
  { href: '/samples/sample-line-booking.pdf', label: "Line's booking (PDF)" },
  { href: '/samples/sample-shipper-si.xlsx', label: "Shipper's SI (Excel)" },
  { href: '/samples/sample-rate-sheet-columns.xlsx', label: 'Rate sheet, one column per box (Excel)' },
  { href: '/samples/sample-rate-sheet-rows.xlsx', label: 'Rate sheet, one row per box (Excel)' },
];

/** Fix 13 A5: Settings > AI. The company switch, the monthly limits, this month's use and whether the server has its key. */
export const AiPanel: React.FC = () => {
  const { aiSettings, updateAiSettings, currentUser, showToast } = useApp();
  const saved = cleanAiSettings(aiSettings);
  const canEdit = can(currentUser, 'settings.edit');
  const reason = canEdit ? '' : cannotReason(currentUser, 'settings.edit');
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [docs, setDocs] = useState(String(saved.monthlyDocLimit));
  const [asks, setAsks] = useState(String(saved.monthlyAskLimit));
  useEffect(() => { setDocs(String(saved.monthlyDocLimit)); setAsks(String(saved.monthlyAskLimit)); }, [saved.monthlyDocLimit, saved.monthlyAskLimit]);
  useEffect(() => { let on = true; void aiStatus().then(s => { if (on) setStatus(s); }); return () => { on = false; }; }, [saved.enabled]);

  const toggle = () => {
    if (updateAiSettings({ ...saved, enabled: !saved.enabled })) showToast('success', saved.enabled ? 'AI is off' : 'AI is on', saved.enabled ? 'Nothing is sent to Google any more. Text files are still read free.' : 'Staff can now read scans and photos, and type questions.');
  };
  const saveLimits = () => {
    const d = Number(docs); const a = Number(asks);
    if (!Number.isInteger(d) || d < 0 || !Number.isInteger(a) || a < 0) { showToast('error', 'Check the limits', 'Type whole numbers, 0 or more.'); return; }
    if (updateAiSettings({ ...saved, monthlyDocLimit: d, monthlyAskLimit: a })) showToast('success', 'Limits saved', `${d} documents and ${a} questions a month.`);
  };
  const meter = (label: string, used: number | null | undefined, limit: number) => {
    const known = typeof used === 'number';
    const pct = known && limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
    return (
      <div className="space-y-1" data-ai-meter={label}>
        <div className="flex justify-between"><span className="text-[#A8A299]">{label}</span><span className="font-mono font-bold text-[#F4EFE6]">{known ? used : '—'} / {limit}</span></div>
        <div className="h-2 rounded-full bg-[#16263F] overflow-hidden"><div className={`h-full ${pct >= 100 ? 'bg-rose-500' : pct >= 80 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${pct}%` }} /></div>
      </div>
    );
  };

  return (
    <div className="space-y-4" data-ai-panel>
      <p className="text-[#A8A299]">Lets the app read bookings, SIs, MBLs, bills and rate sheets from scans and photos, and answer typed questions.</p>
      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="font-bold text-sm text-[#F4EFE6]">AI reading and typed questions</span>
            <p className={saved.enabled ? 'text-emerald-300' : 'text-[#A8A299]'}>{saved.enabled ? 'On for this company' : 'Off for this company'}</p>
          </div>
          <button type="button" role="switch" aria-checked={saved.enabled} aria-label="AI reading and typed questions" disabled={!canEdit} title={reason} onClick={toggle}
            className={`px-4 py-2 min-h-9 rounded-lg font-bold disabled:opacity-40 disabled:cursor-not-allowed ${saved.enabled ? 'bg-[#16263F] text-[#F4EFE6] border border-[#26395A]' : 'bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628]'}`}>{saved.enabled ? 'Switch off' : 'Switch on'}</button>
        </div>
        {!canEdit && <p className="text-[11px] text-amber-300">{reason}</p>}
        <p className="text-[#A8A299] leading-relaxed">When on, the documents you choose to read and the questions you ask are sent to Google's Gemini service to be read. Use a paid Gemini key: Google does not use paid-tier data to improve its products; it does use free-tier data. Nothing is sent while this is off.</p>
        <p className="text-[#A8A299]">Server key: <span className="font-bold text-[#F4EFE6]" data-ai-key>{!status ? 'checking…' : status.ok ? (status.keySet ? 'set' : 'not set yet (reading will not work until it is added on the server)') : status.error || 'not known'}</span></p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className={card}>
          <span className="font-bold text-sm text-[#F4EFE6]">Used this month</span>
          {meter('Documents read', status?.docsThisMonth, saved.monthlyDocLimit)}
          {meter('Questions asked', status?.questionsThisMonth, saved.monthlyAskLimit)}
          <p className="text-[11px] text-[#A8A299]">Free reading of text files and the quick-question buttons are not counted.</p>
        </div>
        <div className={card}>
          <span className="font-bold text-sm text-[#F4EFE6]">Monthly limits</span>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1"><span className="text-[#A8A299]">Documents</span><input type="number" min={0} disabled={!canEdit} value={docs} onChange={e => setDocs(e.target.value)} className={input} /></label>
            <label className="space-y-1"><span className="text-[#A8A299]">Questions</span><input type="number" min={0} disabled={!canEdit} value={asks} onChange={e => setAsks(e.target.value)} className={input} /></label>
          </div>
          <button type="button" disabled={!canEdit} title={reason} onClick={saveLimits} className="px-3 py-2 min-h-9 rounded-lg bg-[#16263F] border border-[#26395A] text-[#F4EFE6] font-bold disabled:opacity-40 disabled:cursor-not-allowed">Save limits</button>
        </div>
      </div>
      <div className={card}>
        <span className="font-bold text-sm text-[#F4EFE6]">Try with a sample file</span>
        <p className="text-[#A8A299]">Made-up documents. They are read free, even with AI off: download one, then use "Start from the line's booking PDF" in a new job, "Read SI with AI" in the SI inbox, or "Upload a rate sheet" under Quotations &gt; Rates.</p>
        <div className="flex flex-wrap gap-2">{SAMPLE_FILES.map(f => <a key={f.href} href={f.href} download className="px-3 py-2 rounded-lg bg-[#16263F] border border-[#26395A] text-sky-300 font-semibold">{f.label}</a>)}</div>
      </div>
    </div>
  );
};
