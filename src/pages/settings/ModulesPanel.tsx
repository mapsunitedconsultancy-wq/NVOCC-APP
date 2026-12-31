/**
 * Fix 15b S2: "Modules you use" under Settings > Firm Identity & Tax. One switch per optional module; off hides it from
 * the menu, phone menu, search and Today for every staff login of this company. Nothing is deleted. Saved at once
 * (one company setting, synced) and audited. Only people who can change settings (Super Admin) can switch.
 */
import React from 'react';
import { useApp } from '../../context/AppContext';
import { OPTIONAL_MODULES, isModuleHidden } from '../../lib/moduleSwitches';
import { usePermission } from '../../utils/usePermission';

export const ModulesPanel: React.FC = () => {
  const { moduleSwitches, setModuleOn, showToast } = useApp();
  const perm = usePermission();
  const mayEdit = perm.can('settings.edit');
  return (
    <section data-modules-panel className="bg-[#0D1B2E] border border-[#26395A] rounded-xl p-4 space-y-3 mt-4">
      <div>
        <h3 className="font-bold text-sm text-[#F4EFE6]">Modules you use</h3>
        <p className="text-[11px] text-[#A8A299]">Switch off what your company never uses, so the menu is shorter for everyone. Nothing is deleted: switch it back on and it is all there.</p>
      </div>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {OPTIONAL_MODULES.map(m => {
          const on = !isModuleHidden(moduleSwitches, m.id);
          return (
            <li key={m.id}>
              <label className={`flex items-center justify-between gap-3 px-3 py-2 rounded-lg border min-h-[44px] ${on ? 'bg-[#16263F] border-[#26395A]' : 'bg-[#0A1628] border-[#1C2D4A]'} ${mayEdit ? 'cursor-pointer' : 'opacity-70'}`}>
                <span className={`text-xs ${on ? 'text-[#F4EFE6]' : 'text-[#6E6A64]'}`}>{m.label}{!on && <span className="ml-1 text-[10px]">(hidden)</span>}</span>
                <input type="checkbox" role="switch" aria-label={`${m.label}: ${on ? 'on' : 'off'}`} data-module-switch={m.id} checked={on} disabled={!mayEdit}
                  onChange={e => { if (setModuleOn(m.id, e.target.checked)) showToast('success', e.target.checked ? `${m.label} switched on` : `${m.label} hidden`, e.target.checked ? 'It is back in the menu.' : 'It is gone from the menu. Its records are kept.'); }}
                  className="w-4 h-4 accent-[#E88B2A] shrink-0" />
              </label>
            </li>
          );
        })}
      </ul>
      {!mayEdit && <p className="text-[11px] text-[#A8A299]">Only a Super Admin can change these.</p>}
    </section>
  );
};

export default ModulesPanel;
