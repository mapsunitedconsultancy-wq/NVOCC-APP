import React, { useMemo, useState } from 'react';
import { Anchor, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { can } from '../../utils/rbac';
import { COUNTRY_NAMES, PORT_KINDS, getAllPorts, searchPorts, type PortKind } from '../../lib/portList';

/**
 * Round 11c (C1): Settings > Ports. A Super Admin adds a port, ICD or CFS that is missing from the built-in world list.
 * It is saved for THIS company only and then appears in every port picker (booking, quote, MBL, LCL, EGM, IGM, DO).
 */
export const PortsSettings: React.FC = () => {
  const { customPorts, addCustomPort, removeCustomPort, currentUser } = useApp();
  const isSuperAdmin = can(currentUser, 'settings.edit'); // Fix 11 G2: through can() (was a role-name check)

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [country, setCountry] = useState('India');
  const [kind, setKind] = useState<PortKind>('Seaport');
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');

  const countries = useMemo(() => Object.values(COUNTRY_NAMES).sort((a, b) => a.localeCompare(b)), []);
  const total = useMemo(() => getAllPorts(customPorts).length, [customPorts]);
  const shown = useMemo(() => (filter.trim() ? searchPorts(filter, getAllPorts(customPorts), { limit: 12 }) : []), [filter, customPorts]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addCustomPort({ name, code, country, kind });
    if (!res.ok) { setError(res.error || 'The port could not be added.'); return; }
    setError('');
    setName('');
    setCode('');
  };

  return (
    <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-4" data-settings-ports>
      <div className="pb-2 border-b border-[#1C2D4A]">
        <span className="font-bold text-sm text-[#F4EFE6] flex items-center gap-2"><Anchor className="w-4 h-4 text-[#E88B2A]" /> Ports, ICDs &amp; CFS</span>
        <p className="text-[11px] text-[#A8A299]">
          The built-in list has {total.toLocaleString('en-IN')} seaports, ICDs and CFS (UN/LOCODE). If one is missing, add it here: it appears in every port picker for your company only.
        </p>
      </div>

      {isSuperAdmin ? (
        <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs items-end">
          <div className="lg:col-span-2">
            <label className="block text-[#A8A299] font-semibold mb-1">Name *</label>
            <input value={name} onChange={e => { setName(e.target.value); setError(''); }} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-[#F4EFE6]" placeholder="Port, ICD or CFS name" />
          </div>
          <div>
            <label className="block text-[#A8A299] font-semibold mb-1">UN/LOCODE (optional)</label>
            <input value={code} onChange={e => { setCode(e.target.value.toUpperCase()); setError(''); }} maxLength={5} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 font-mono text-[#F4EFE6]" placeholder="Leave blank if not sure" />
          </div>
          <div>
            <label className="block text-[#A8A299] font-semibold mb-1">Country *</label>
            <input value={country} list="ports-country-list" onChange={e => { setCountry(e.target.value); setError(''); }} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-[#F4EFE6]" />
            <datalist id="ports-country-list">
              {countries.map(c => <option key={c} value={c} />)}
            </datalist>
          </div>
          <div>
            <label className="block text-[#A8A299] font-semibold mb-1">Type *</label>
            <select value={kind} onChange={e => setKind(e.target.value as PortKind)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-[#F4EFE6]">
              {PORT_KINDS.map(k => <option key={k} value={k}>{k}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2 lg:col-span-5 flex items-center gap-3">
            <button type="submit" className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold">
              <Plus className="w-4 h-4" /> Add to my ports
            </button>
            {error && <span className="text-rose-300 font-semibold" role="alert">{error}</span>}
          </div>
        </form>
      ) : (
        <p className="text-[11px] text-amber-300 font-semibold">Only a Super Admin can add a port, ICD or CFS.</p>
      )}

      <div className="space-y-2">
        <label className="block text-[11px] font-semibold text-[#A8A299]">Check whether a port is already in the list</label>
        <input value={filter} onChange={e => setFilter(e.target.value)} className="w-full max-w-sm bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6]" placeholder="Search by name or UN/LOCODE" />
        {filter.trim() && (
          <ul className="text-xs text-[#F4EFE6] divide-y divide-[#1C2D4A] border border-[#26395A] rounded-lg max-w-xl">
            {shown.length === 0 && <li className="px-3 py-2 text-[#A8A299]">Not in the list yet: add it above.</li>}
            {shown.map(p => (
              <li key={p.id} className="px-3 py-1.5 flex items-center justify-between gap-2">
                <span>{p.name}{p.code ? ` · ${p.code}` : ''}</span>
                <span className="text-[10px] text-[#A8A299]">{p.kind} · {p.country}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <span className="block text-[11px] font-bold uppercase tracking-wider text-[#E88B2A] mb-1">Added by your company ({customPorts.length})</span>
        {customPorts.length === 0 ? (
          <p className="text-xs text-[#A8A299]">No data yet: ports you add appear here.</p>
        ) : (
          <div className="overflow-x-auto border border-[#26395A] rounded-lg">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#16263F] text-[#A8A299] uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="p-2">Name</th><th className="p-2">UN/LOCODE</th><th className="p-2">Country</th><th className="p-2">Type</th><th className="p-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A]">
                {customPorts.map(p => (
                  <tr key={p.id}>
                    <td className="p-2 font-semibold text-[#F4EFE6]">{p.name}</td>
                    <td className="p-2 font-mono text-[#E88B2A]">{p.code || '—'}</td>
                    <td className="p-2 text-[#F4EFE6]">{p.country}</td>
                    <td className="p-2 text-[#F4EFE6]">{p.kind}</td>
                    <td className="p-2 text-right">
                      <button
                        type="button"
                        disabled={!isSuperAdmin}
                        title={isSuperAdmin ? 'Remove from my ports (not allowed while a job uses it)' : 'Super Admin only'}
                        onClick={() => removeCustomPort(p.id)}
                        className="p-1.5 rounded bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-800 disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
