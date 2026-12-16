import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { classifyVoyageErrors } from '../../lib/voyageReadiness';
import { useApp } from '../../context/AppContext';

/**
 * P10: lists exactly which field blocks the export, per B/L and container, with a button that opens the screen where
 * it is fixed. Used by the TDR and the Cargo Manifest.
 */
export const VoyageBlockers: React.FC<{ title: string; errors: string[]; hbls: Array<{ hblNumber?: string; shipmentId?: string }>; tone?: 'error' | 'warning' }> = ({ title, errors, hbls, tone = 'error' }) => {
  const warn = tone === 'warning';
  const { setActiveView, setViewParam } = useApp();
  const rows = classifyVoyageErrors(errors, hbls);
  return (
    <div
      className={`p-3.5 rounded-xl border space-y-2 ${warn ? 'bg-amber-950/40 border-amber-700 text-amber-200' : 'bg-rose-950/60 border-rose-700 text-rose-200'}`}
      {...(warn ? { 'data-voyage-warnings': true } : { 'data-voyage-blockers': true })}
    >
      <div className="font-bold flex items-center gap-2">
        <AlertTriangle className={`w-4 h-4 ${warn ? 'text-amber-400' : 'text-rose-400'}`} />
        <span>{title} — {rows.length} {warn ? 'warning' : 'problem'}{rows.length === 1 ? '' : 's'}{warn ? ' (the download is still allowed)' : ' to fix'}:</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[11px]">
          <thead className={`${warn ? 'text-amber-300/80' : 'text-rose-300/80'} uppercase text-[10px]`}>
            <tr>
              <th className="py-1 pr-3">B/L</th>
              <th className="py-1 pr-3">Container</th>
              <th className="py-1 pr-3">Field</th>
              <th className="py-1 pr-3">What is wrong</th>
              <th className="py-1 text-right">Fix</th>
            </tr>
          </thead>
          <tbody className={`divide-y ${warn ? 'divide-amber-900/60' : 'divide-rose-900/60'}`}>
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="py-1 pr-3 font-mono">{r.hblNumber || '—'}</td>
                <td className="py-1 pr-3 font-mono">{r.container || '—'}</td>
                <td className="py-1 pr-3 font-semibold">{r.field}</td>
                <td className="py-1 pr-3">{r.message}</td>
                <td className="py-1 text-right">
                  <button
                    type="button"
                    onClick={() => { setActiveView(r.fix.view as any); if (r.fix.param) setViewParam(r.fix.param); }}
                    className="px-2 py-0.5 rounded bg-[#E88B2A] text-slate-950 font-bold text-[10px] whitespace-nowrap"
                  >
                    {r.fix.label}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
