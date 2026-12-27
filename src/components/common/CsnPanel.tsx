import { useState } from 'react';
import { HBL, MBL, Shipment, HblCsn } from '../../types';
import { csnChecks, csnDueBadge, CSN_DRAFT_NOTE } from '../../lib/csnPack';
import { getSystemDate, formatDateStandard, getSystemDateISO } from '../../utils/systemClock';
import { can, canEditModule } from '../../utils/rbac';
import { ShieldAlert, Check, X } from 'lucide-react';

interface Props {
  hbl: HBL;
  job?: Shipment;
  mbl?: MBL;
  currentUser: { role?: string; name?: string };
  onSave: (csn: HblCsn) => void;
  /** Fix 13 D3: the one-page reference copy of this House B/L */
  onPrint?: () => void;
}

const inp = 'bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[11px] text-[#F4EFE6] w-full';

/** D2: the SCMTR / CSN fields typed back from ICEGATE 2.0, the sanity checks, and the import deadline (ETA − 72 h). */
export function CsnPanel({ hbl, job, mbl, currentUser, onSave, onPrint }: Props) {
  const isImport = job?.jobType === 'Import';
  const eta = job?.eta || mbl?.eta;
  const badge = csnDueBadge(eta, Boolean(isImport), getSystemDate());
  const checks = csnChecks(hbl, mbl, Boolean(isImport));
  // Fix 11 G2: the MBL edit action or edit rights on the HBL page (was a role-name check that locked custom roles out)
  const allowed = can(currentUser as any, 'mbl.edit') || canEditModule(currentUser.role, 'hbl');

  const c = hbl.csn || {};
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<HblCsn>({
    consigneeIec: c.consigneeIec || '', consigneePan: c.consigneePan || '', mblDate: c.mblDate || '',
    lineCode: c.lineCode || '', finalDestination: c.finalDestination || '', pcin: c.pcin || '', filedDate: c.filedDate || '',
  });
  const set = (k: keyof HblCsn, v: string) => setF(prev => ({ ...prev, [k]: v }));

  return (
    <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2" data-csn-panel>
      <div className="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-[#1C2D4A]">
        <span className="font-bold text-sm text-[#F4EFE6]">SCMTR / Cargo Summary Notification (CSN)</span>
        {onPrint && <button type="button" data-csn-print onClick={onPrint} className="ml-auto px-2.5 py-1 rounded bg-[#16263F] hover:bg-[#1D3251] text-sky-300 border border-[#26395A] font-semibold text-[11px]">Print CSN copy</button>}
        {badge && (
          <span
            data-csn-badge
            className={`px-2 py-0.5 rounded text-[10px] font-bold border ${badge.state === 'overdue' ? 'bg-rose-950 text-rose-300 border-rose-700' : badge.state === 'soon' ? 'bg-amber-950 text-amber-300 border-amber-700' : 'bg-[#16263F] text-[#A8A299] border-[#26395A]'}`}
          >
            {badge.text}
          </span>
        )}
      </div>

      <div className="flex items-start gap-1.5 text-[10px] text-amber-300/90 bg-amber-950/30 border border-amber-800/50 rounded p-1.5" data-csn-draft>
        <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
        <span>{CSN_DRAFT_NOTE}</span>
      </div>

      {/* SCMTR checks */}
      <div className="space-y-1">
        {checks.map((ch, i) => (
          <div key={i} className={`flex items-center gap-1.5 text-[11px] ${ch.ok ? 'text-emerald-300' : ch.level === 'error' ? 'text-rose-300' : 'text-amber-300'}`}>
            {ch.ok ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
            <span>{ch.message}</span>
          </div>
        ))}
      </div>

      {/* typed-back fields */}
      {!open ? (
        <div className="flex items-center justify-between gap-2">
          <div className="text-[11px] text-[#A8A299] font-mono">
            IEC: <span className="text-[#F4EFE6]">{c.consigneeIec || '—'}</span> · Line: <span className="text-[#F4EFE6]">{c.lineCode || '—'}</span> · PCIN: <span className="text-[#F4EFE6]">{c.pcin || '—'}</span>{c.filedDate ? ` · filed ${formatDateStandard(c.filedDate)}` : ''}
          </div>
          <button
            type="button"
            disabled={!allowed}
            title={allowed ? 'Edit CSN fields' : 'Only Operations or Super Admin can edit CSN fields'}
            onClick={() => setOpen(true)}
            data-csn-edit
            className="px-2.5 py-1 rounded bg-[#16263F] hover:bg-[#1D3251] text-[#E88B2A] border border-[#26395A] font-semibold text-[11px] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Edit CSN
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5" data-csn-form>
          <label className="block"><span className="text-[10px] text-[#A8A299]">Consignee IEC</span><input className={inp} value={f.consigneeIec} onChange={e => set('consigneeIec', e.target.value)} /></label>
          <label className="block"><span className="text-[10px] text-[#A8A299]">Consignee PAN</span><input className={inp} value={f.consigneePan} onChange={e => set('consigneePan', e.target.value)} /></label>
          <label className="block"><span className="text-[10px] text-[#A8A299]">Line code</span><input className={inp} value={f.lineCode} onChange={e => set('lineCode', e.target.value)} /></label>
          <label className="block"><span className="text-[10px] text-[#A8A299]">Final destination</span><input className={inp} value={f.finalDestination} onChange={e => set('finalDestination', e.target.value)} /></label>
          <label className="block"><span className="text-[10px] text-[#A8A299]">MBL date</span><input type="date" className={inp} value={f.mblDate ? getSystemDateISO(f.mblDate) : ''} onChange={e => set('mblDate', e.target.value ? formatDateStandard(e.target.value) : '')} /></label>
          <label className="block"><span className="text-[10px] text-[#A8A299]">PCIN / Ack No</span><input className={inp} value={f.pcin} onChange={e => set('pcin', e.target.value)} /></label>
          <label className="block"><span className="text-[10px] text-[#A8A299]">Filed date</span><input type="date" className={inp} value={f.filedDate ? getSystemDateISO(f.filedDate) : ''} onChange={e => set('filedDate', e.target.value ? formatDateStandard(e.target.value) : '')} /></label>
          <div className="col-span-2 sm:col-span-4 flex gap-1.5">
            <button type="button" onClick={() => { onSave({ ...hbl.csn, ...f, consigneeIec: (f.consigneeIec || '').trim(), lineCode: (f.lineCode || '').trim(), pcin: (f.pcin || '').trim() }); setOpen(false); }} className="px-3 py-1 rounded bg-emerald-600 text-white font-bold text-[11px]">Save CSN</button>
            <button type="button" onClick={() => setOpen(false)} className="px-3 py-1 rounded bg-[#16263F] text-[#A8A299] border border-[#26395A] font-semibold text-[11px]">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
