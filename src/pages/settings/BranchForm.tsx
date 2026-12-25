import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { INDIAN_STATES } from '../../lib/gstCompliance';
import { checkBranch, type BranchOffice } from '../../lib/branchOffices';
import { usePermission } from '../../utils/usePermission';

/**
 * Fix 9 (A9): "+ Add Branch Office" saves a real branch (name, address, state, GSTIN). GSTIN checks warn, never block.
 * B27: the same form edits a saved branch when `edit` is passed (updateBranchOffice, never a delete).
 */
export const BranchForm: React.FC<{ onDone: () => void; edit?: BranchOffice }> = ({ onDone, edit }) => {
  const { addBranchOffice, updateBranchOffice, firmDetails } = useApp();
  const perm = usePermission();
  const [name, setName] = useState(edit?.name || '');
  const [code, setCode] = useState(edit?.code || '');
  const [address, setAddress] = useState(edit?.address || '');
  const [stateCode, setStateCode] = useState(edit?.stateCode || '');
  const [gstin, setGstin] = useState(edit?.gstin || '');
  const live = checkBranch({ name, address, stateCode, gstin }, firmDetails?.pan);
  const save = () => {
    const res = edit
      ? updateBranchOffice(edit.id, { name, code, address, stateCode, gstin })
      : addBranchOffice({ name, code, address, stateCode, gstin });
    if (res.ok) onDone();
  };
  const field = 'w-full bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6] text-xs';
  return (
    <div className="p-3 rounded-lg bg-[#16263F] border border-[#26395A] space-y-2 text-xs" data-branch-form>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <input className={field} placeholder="Branch name *" value={name} onChange={e => setName(e.target.value)} />
        <input className={field} placeholder="Short code (optional, e.g. MUN-OPS)" value={code} onChange={e => setCode(e.target.value)} />
        <input className={`${field} sm:col-span-2`} placeholder="Address *" value={address} onChange={e => setAddress(e.target.value)} />
        <select className={field} value={stateCode} onChange={e => setStateCode(e.target.value)} aria-label="State">
          <option value="">State *</option>
          {INDIAN_STATES.filter(s => s.code !== '96' && s.code !== '97').map(s => <option key={s.code} value={s.code}>{s.code} — {s.name}</option>)}
        </select>
        <input className={`${field} font-mono`} placeholder="GSTIN (optional)" value={gstin} maxLength={15} onChange={e => setGstin(e.target.value.toUpperCase())} />
      </div>
      {live.warnings.length > 0 && gstin.trim() && (
        <ul className="text-[11px] text-amber-300 space-y-0.5" data-branch-warnings>
          {live.warnings.map(w => <li key={w}>⚠ {w}</li>)}
        </ul>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="px-3 py-1.5 rounded bg-[#0F1D33] border border-[#26395A] text-[#A8A299]">Cancel</button>
        <button type="button" {...perm.btn('settings.edit')} onClick={save} className="px-3 py-1.5 rounded bg-emerald-600 text-white font-bold disabled:opacity-40 disabled:cursor-not-allowed">{edit ? 'Save changes' : 'Save branch'}</button>
      </div>
    </div>
  );
};
