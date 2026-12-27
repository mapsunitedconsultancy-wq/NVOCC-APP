/**
 * Round 11c fix 5 (C4): a plain EIR form (no camera, no sample containers). The EIR is saved on the container, with the same
 * audit line and stage-history note as a stage change.
 */
import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { ManagedContainer } from '../../data/container-control';
import { validateISO6346 } from '../../utils/formatters';
import { formatDocDate } from '../../lib/manifestDocs';
import { boxStageGate } from '../../lib/boxStageGate';
import { eirNextStage } from '../../lib/containerStageSync';
import { can } from '../../utils/rbac';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** every box of this company (job boxes + saved containers) so a box that was never moved can still take an EIR */
  fleet: ManagedContainer[];
}

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const EirEntryModal: React.FC<Props> = ({ isOpen, onClose, fleet }) => {
  const { recordContainerEir, shipments, vgmDeclarations, deliveryOrders, dgShipments, currentUser } = useApp();
  const [overrideReason, setOverrideReason] = useState('');
  const [gateProblems, setGateProblems] = useState<string[]>([]);
  const [overrideBlocked, setOverrideBlocked] = useState('');
  const [containerNo, setContainerNo] = useState('');
  const [eirNumber, setEirNumber] = useState('');
  const [date, setDate] = useState(todayIso());
  const [time, setTime] = useState('');
  const [direction, setDirection] = useState<'IN' | 'OUT'>('IN');
  const [condition, setCondition] = useState('');
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const no = containerNo.trim().toUpperCase();
    if (!no) return setError('Enter the container number.');
    if (!validateISO6346(no).isValid) return setError('That container number does not pass the ISO 6346 check. Please re-check it.');
    const box = fleet.find(c => c.containerNumber.toUpperCase() === no);
    if (!box) return setError('This container is not on any of your jobs yet. Add it to a job first.');
    if (!eirNumber.trim()) return setError('Enter the EIR number.');
    if (!date) return setError('Choose the EIR date.');
    // Fix 11 D2 / E5: the same gate as the stage button, shown before saving
    const dir: 'Import' | 'Export' = box.direction === 'Import' ? 'Import' : 'Export';
    const next = eirNextStage(dir, box.currentStage, direction);
    if (next) {
      const job = shipments.find(j => j.id === box.shipmentId);
      const gate = boxStageGate(box as any, next, { job: job as any, vgms: vgmDeclarations as any[], deliveryOrders: deliveryOrders as any[], dgShipments: dgShipments as any[] });
      const problems = gate.problems.map(p => p.message);
      setGateProblems(problems);
      setOverrideBlocked(gate.overrideAction && !can(currentUser, gate.overrideAction) ? 'Only Finance or a Super Admin can override the Delivery Order check.' : '');
      if (problems.length > 0 && (!overrideReason.trim() || (gate.overrideAction && !can(currentUser, gate.overrideAction)))) {
        return setError(`This EIR would move ${no} to ${next}, which is blocked. Fix the items below${gate.overrideAction && !can(currentUser, gate.overrideAction) ? '' : ' or enter an override reason'}.`);
      }
    }
    const ok = recordContainerEir(box, { eirNumber: eirNumber.trim(), date, time, direction, condition: condition.trim(), overrideReason: overrideReason.trim() || undefined });
    if (ok) {
      setContainerNo(''); setEirNumber(''); setTime(''); setCondition(''); setError(''); setOverrideReason(''); setGateProblems([]);
      onClose();
    }
  };

  const input = 'w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6]';
  const label = 'text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block mb-1';
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 no-print">
      <form onSubmit={submit} data-eir-form className="relative w-full max-w-md bg-[#0F1D33] border border-[#26395A] rounded-2xl shadow-2xl p-5 space-y-3 text-xs">
        <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
          <div>
            <h2 className="text-sm font-bold text-[#F4EFE6] uppercase tracking-wider">Record EIR</h2>
            <p className="text-[11px] text-[#A8A299]">Equipment Interchange Receipt: saved on the container</p>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-[#A8A299] hover:text-[#F4EFE6]"><X className="w-5 h-5" /></button>
        </div>
        <label className="block"><span className={label}>Container number</span>
          <input list="eir-containers" value={containerNo} onChange={e => setContainerNo(e.target.value.toUpperCase())} className={`${input} font-mono`} placeholder="MSKU1234567" />
          <datalist id="eir-containers">{fleet.map(c => <option key={c.id} value={c.containerNumber} />)}</datalist></label>
        <label className="block"><span className={label}>EIR number</span>
          <input value={eirNumber} onChange={e => setEirNumber(e.target.value)} className={`${input} font-mono`} /></label>
        <div className="grid grid-cols-3 gap-2">
          <label className="block col-span-1"><span className={label}>Date</span>
            <input type="date" value={date} max={todayIso()} onChange={e => setDate(e.target.value)} className={`${input} font-mono`} /></label>
          <label className="block col-span-1"><span className={label}>Time</span>
            <input type="time" value={time} onChange={e => setTime(e.target.value)} className={`${input} font-mono`} /></label>
          <label className="block col-span-1"><span className={label}>In / Out</span>
            <select value={direction} onChange={e => setDirection(e.target.value as 'IN' | 'OUT')} className={input}><option value="IN">In</option><option value="OUT">Out</option></select></label>
        </div>
        <label className="block"><span className={label}>Condition notes</span>
          <textarea value={condition} onChange={e => setCondition(e.target.value)} rows={3} className={input} placeholder="e.g. no damage, door seal intact" /></label>
        {date && <p className="text-[10px] text-[#6E6A64]">Will be saved as {formatDocDate(new Date(`${date}T00:00:00`))}{time ? ` ${time}` : ''}.</p>}
        {error && <p className="text-[11px] text-rose-400 font-semibold">{error}</p>}
        {gateProblems.length > 0 && (
          <div data-eir-gate className="bg-rose-950/40 border border-rose-700/70 rounded-xl p-3 space-y-2">
            <ul className="list-disc pl-4 text-[11px] text-rose-100 space-y-0.5">{gateProblems.map(p => <li key={p}>{p}</li>)}</ul>
            {overrideBlocked
              ? <p className="text-[11px] text-amber-200 font-semibold">{overrideBlocked}</p>
              : <label className="block"><span className={label}>Override reason (saved in the audit log)</span>
                  <input value={overrideReason} onChange={e => setOverrideReason(e.target.value)} className={input} placeholder="Why this box may move anyway" /></label>}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2 border-t border-[#1C2D4A]">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg bg-[#16263F] border border-[#26395A] text-[#F4EFE6] font-semibold">Cancel</button>
          <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold">Save EIR</button>
        </div>
      </form>
    </div>
  );
};
