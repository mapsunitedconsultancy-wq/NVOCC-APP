import React, { useMemo, useRef, useState } from 'react';
import { FileSpreadsheet, Loader2, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { AiReadButton } from '../../components/common/AiReadButton';
import { PortSelect } from '../../components/common/PortSelect';
import { canonicalCarrierKey, canonicalCarrierName } from '../../lib/carrierLabel';
import { readFileText } from '../../lib/fileText';
import { getLoadedFullPorts, loadFullPortList } from '../../lib/fullLists';
import { getAllPorts, type PortEntry } from '../../lib/portList';
import { resolveTenantKey } from '../../lib/tenantWorkspace';
import { guessMapping, lineName, mappingFits, mappingProblem, MAPPING_FIELDS, parseRateSheet, RATE_CURRENCIES, RATE_EQUIPMENT, rowsFromRead, uploadAuditText, type RateContext, type RateParse } from '../../lib/rateDesk';
import type { RateSheetMapping } from '../../lib/fix13Types';
import type { AiFields } from '../../../supabase/functions/_shared/aiSchemas';
import { insertUpload } from '../../services/rateRowsService';
import { QUOTE_CARRIERS } from '../../utils/quotationHelpers';
import { formatDateStandard } from '../../utils/systemClock';

const field = 'w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] min-h-9';
const primary = 'px-4 py-2 min-h-9 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold disabled:opacity-40 disabled:cursor-not-allowed';

/** The one choice per column of the sheet: "field:pol", "size:40'HC", "extra:BAF" or '' (not used). */
const useOf = (m: RateSheetMapping, i: number): string => {
  const f = Object.entries(m.columns).find(([, c]) => c === i); if (f) return `field:${f[0]}`;
  const e = Object.entries(m.equipmentColumns).find(([, c]) => c === i); if (e) return `size:${e[0]}`;
  const x = Object.entries(m.surchargeColumns).find(([, c]) => c === i); return x ? `extra:${x[0]}` : '';
};
const without = (o: Record<string, number>, i: number) => Object.fromEntries(Object.entries(o).filter(([, c]) => c !== i));
function withUse(m: RateSheetMapping, i: number, use: string, header: string): RateSheetMapping {
  const next = { ...m, columns: without(m.columns, i), equipmentColumns: without(m.equipmentColumns, i), surchargeColumns: without(m.surchargeColumns, i) };
  const key = use.slice(use.indexOf(':') + 1);
  if (use.startsWith('field:')) next.columns = { ...next.columns, [key]: i };
  else if (use.startsWith('size:')) next.equipmentColumns = { ...next.equipmentColumns, [key]: i };
  else if (use.startsWith('extra:')) next.surchargeColumns = { ...next.surchargeColumns, [(header || `EXTRA ${i + 1}`).toUpperCase().slice(0, 24)]: i };
  next.shape = Object.keys(next.equipmentColumns).length ? 'columns' : 'rows';
  return next;
}

/** Fix 13 E2: one shipping line's rate sheet: choose the file, check the columns once, see every row, add the good ones. */
export const RateUploadPanel: React.FC<{ onDone: () => void; onClose: () => void }> = ({ onDone, onClose }) => {
  const { parties, sailings, customPorts, rateSheetMappings, saveRateSheetMapping, aiSettings, firmDetails, currentUser, addAuditLog, showToast } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [carrier, setCarrier] = useState('');
  const [file, setFile] = useState<{ name: string; rows: string[][] } | null>(null);
  const [mapping, setMapping] = useState<RateSheetMapping | null>(null);
  const [remembered, setRemembered] = useState(false);
  const [showColumns, setShowColumns] = useState(false);
  const [defaults, setDefaults] = useState<Record<string, string>>({});
  const [read, setRead] = useState<{ name: string; fields: AiFields } | null>(null);
  const [portFixes, setPortFixes] = useState<Record<string, string>>({});
  const [fullPorts, setFullPorts] = useState<PortEntry[] | null>(() => getLoadedFullPorts());
  const [message, setMessage] = useState('');
  const [progress, setProgress] = useState('');
  const aiOn = Boolean(aiSettings?.enabled);

  const carriers = useMemo(() => {
    const m = new Map<string, string>();
    const add = (name?: string, code?: string) => { const n = lineName(name || '') || canonicalCarrierName('', code); if (n) m.set(canonicalCarrierKey(name || '', code), n); };
    parties.filter(p => p.type === 'Carrier' && !p.deleted_at).forEach(p => add(p.name, p.code)); sailings.forEach(x => add(x.carrierName)); QUOTE_CARRIERS.forEach(c => add(c)); Object.values(rateSheetMappings || {}).forEach(x => x && add(x.carrier));
    return [...m.values()].sort((a, b) => a.localeCompare(b));
  }, [parties, sailings, rateSheetMappings]);
  const ports = useMemo(() => {
    if (!fullPorts) return getAllPorts(customPorts);
    const own = (customPorts || []) as PortEntry[]; const codes = new Set(own.map(p => p.code).filter(Boolean));
    return [...own, ...fullPorts.filter(p => !(p.code && codes.has(p.code)))];
  }, [customPorts, fullPorts]);

  const reset = () => { setFile(null); setMapping(null); setRead(null); setPortFixes({}); setMessage(''); setRemembered(false); setShowColumns(false); setDefaults({}); };
  const readColumns = (rows: string[][], line: string) => {
    const saved = rateSheetMappings?.[canonicalCarrierKey(line)];
    const same = mappingFits(rows, saved);
    const m = same ? { ...saved!, carrier: lineName(line) } : guessMapping(rows, lineName(line));
    setRemembered(same); setShowColumns(!same); setDefaults(m.defaults || {}); setMapping(m);
  };
  /** Fix 14 T2: correcting the line's name keeps the chosen sheet; only its columns are looked up again for that line */
  const changeLine = (line: string) => { setCarrier(line); if (file) readColumns(file.rows, line); else reset(); };
  const open = async (f: File) => {
    reset(); setProgress('Opening the sheet…');
    void loadFullPortList().then(setFullPorts).catch(() => undefined);
    const name = f.name.toLowerCase();
    if (name.endsWith('.pdf')) { setProgress(''); setMessage(aiOn ? 'For a PDF use "Read a PDF rate sheet with AI".' : 'Rate sheet PDFs need AI reading; upload the Excel instead.'); return; }
    if (!/\.(xlsx|csv)$/.test(name)) { setProgress(''); setMessage('Choose an Excel (.xlsx) or CSV file. Save an old .xls file as .xlsx first.'); return; }
    const res = await readFileText(f);
    setProgress('');
    if (!res.ok || !res.rows?.length) { setMessage(res.ok ? 'The sheet is empty.' : res.error); return; }
    const rows = res.rows.map(r => r.map(c => String(c ?? '')));
    readColumns(rows, carrier); setFile({ name: f.name, rows });
  };

  const parsed: RateParse | null = useMemo(() => {
    const ctx: RateContext = { ports, portFixes, sourceFile: file?.name || read?.name };
    if (read) return rowsFromRead(read.fields, lineName(carrier), ctx);
    return file && mapping ? parseRateSheet(file.rows, { ...mapping, defaults }, ctx) : null;
  }, [ports, portFixes, file, read, mapping, defaults, carrier]);
  const problem = mapping && !read ? mappingProblem(mapping) : '';
  const unknownPorts = useMemo(() => { const m = new Map<string, PortEntry[]>(); parsed?.errors.forEach(e => { if (e.portText && !m.has(e.portText)) m.set(e.portText, e.suggestions || []); }); return [...m].slice(0, 20); }, [parsed]);
  const header = file && mapping ? file.rows[mapping.headerRow] || [] : [];
  const width = file ? Math.min(40, Math.max(header.length, ...file.rows.slice(0, 30).map(r => r.length))) : 0;
  const has = (k: string) => mapping?.columns[k] !== undefined;

  const add = async () => {
    if (!parsed?.rows.length) return;
    setProgress(`Adding ${parsed.rows.length} rates…`);
    const res = await insertUpload(parsed.rows, { tenantKey: resolveTenantKey(firmDetails as any), onProgress: (d, t) => setProgress(`Adding rates: ${d} of ${t}…`) });
    setProgress('');
    if (!res.ok) { setMessage(res.error); showToast('error', 'Rates not added', res.error); return; }
    const name = read ? [...new Set(parsed.rows.map(r => r.carrierName))].join(', ') : mapping!.carrier;
    if (mapping && !read) saveRateSheetMapping(canonicalCarrierKey(carrier), { ...mapping, defaults: defaults.currency && !has('currency') ? { currency: defaults.currency } : {}, savedAt: new Date().toISOString(), savedBy: currentUser.name });
    addAuditLog('Rate sheet uploaded', 'Quotations', name, uploadAuditText(name, parsed.rows));
    showToast('success', `${res.data.count} rates of ${name} added`, parsed.errors.length ? `${parsed.errors.length} line${parsed.errors.length === 1 ? ' was' : 's were'} left out.` : 'Search a lane to see them.');
    onDone();
  };

  return (
    <div className="bg-[#0F1D33] border border-[#E88B2A]/50 rounded-2xl p-4 sm:p-5 space-y-4" data-rate-upload-panel onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
      <div className="flex items-center justify-between gap-3"><h2 className="text-sm font-bold text-[#F4EFE6]">Upload a rate sheet</h2><button type="button" onClick={onClose} aria-label="Close upload" className="p-2 min-h-9 min-w-9 text-[#A8A299]"><X className="w-4 h-4" /></button></div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
        <label className="space-y-1"><span className="text-[#A8A299]">1. Shipping line</span><input autoFocus list="rate-carriers" aria-label="Rate sheet shipping line" value={carrier} onChange={e => changeLine(e.target.value)} placeholder="Type or pick the line" className={field} /><datalist id="rate-carriers">{carriers.map(c => <option key={c} value={c} />)}</datalist></label>
        <div className="space-y-1"><span className="text-[#A8A299]">2. The sheet they sent (Excel or CSV)</span>
          <input ref={input} type="file" accept=".xlsx,.csv,.pdf" className="hidden" data-rate-file onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void open(f); }} />
          <button type="button" disabled={!carrier.trim() || Boolean(progress)} onClick={() => input.current?.click()} title={carrier.trim() ? '' : 'Choose the shipping line first'} className={`${primary} flex items-center gap-1.5`}><FileSpreadsheet className="w-4 h-4" />{file ? 'Choose another file' : 'Choose the file'}</button></div>
      </div>
      {aiOn ? carrier.trim() && <AiReadButton docKind="rate_sheet" label="Read a PDF rate sheet with AI" module="rate-sheets" onAccepted={r => { reset(); void loadFullPortList().then(setFullPorts).catch(() => undefined); setRead({ name: r.source, fields: r.fields }); }} />
        : <p className="text-[11px] text-[#A8A299]">Rate sheet PDFs need AI reading; upload the Excel instead. AI reading is off (Settings &gt; AI).</p>}
      {!file && !read && <p className="text-[11px] text-[#A8A299]">Try with a sample file: <a className="underline text-[#E88B2A]" href="/samples/sample-rate-sheet-columns.xlsx" download>one column per container size</a> or <a className="underline text-[#E88B2A]" href="/samples/sample-rate-sheet-rows.xlsx" download>one row per container size</a>. Everything in them is made up.</p>}
      {progress && <p className="flex items-center gap-2 text-[#F4EFE6]"><Loader2 className="w-4 h-4 animate-spin" />{progress}</p>}
      {message && <p role="alert" className="text-amber-300">{message}</p>}

      {file && mapping && (
        <div className="border border-[#26395A] rounded-xl p-3 space-y-3" data-rate-mapping={remembered ? 'remembered' : 'new'}>
          <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-[#F4EFE6]">3. {remembered ? 'Same columns as last time' : 'Check what each column is'}</strong>
            <button type="button" className="underline text-[#A8A299] min-h-9" onClick={() => setShowColumns(v => !v)}>{showColumns ? 'Hide the columns' : 'Show the columns'}</button></div>
          {showColumns && (<>
            <label className="flex items-center gap-2 text-[#A8A299]">The column names are in row <select aria-label="Header row" value={mapping.headerRow} onChange={e => { const r = Number(e.target.value); setMapping({ ...guessMapping(file.rows.map((x, i) => (i < r ? [] : x)), mapping.carrier), headerRow: r }); }} className="bg-[#16263F] border border-[#26395A] rounded-lg p-1.5 text-[#F4EFE6]">{file.rows.slice(0, 20).map((_, i) => <option key={i} value={i}>{i + 1}</option>)}</select></label>
            <div className="overflow-x-auto max-h-96"><table className="w-full text-left min-w-[30rem]"><thead className="text-[#A8A299]"><tr><th className="p-1.5">Column in the sheet</th><th className="p-1.5">First value</th><th className="p-1.5">This is the…</th></tr></thead>
              <tbody>{Array.from({ length: width }, (_, i) => i).filter(i => (header[i] || '').trim() || file.rows.slice(mapping.headerRow + 1, mapping.headerRow + 6).some(r => (r[i] || '').trim())).map(i => { const use = useOf(mapping, i); return (
                <tr key={i} className="border-t border-[#1C2D4A]"><td className="p-1.5 font-semibold text-[#F4EFE6]">{(header[i] || '').trim() || `Column ${i + 1}`}</td><td className="p-1.5 text-[#A8A299]">{(file.rows.slice(mapping.headerRow + 1).find(r => (r[i] || '').trim())?.[i] || '—').slice(0, 40)}</td>
                  <td className="p-1.5"><select aria-label={`Column ${i + 1} is`} value={use} onChange={e => setMapping(withUse(mapping, i, e.target.value, (header[i] || '').trim()))} className={`${field} ${use ? '' : 'opacity-60'}`}>
                    <option value="">Not used</option>
                    <optgroup label="Details">{MAPPING_FIELDS.map(f => <option key={f.key} value={`field:${f.key}`}>{f.label}</option>)}</optgroup>
                    <optgroup label="Freight for a container size">{RATE_EQUIPMENT.map(eq => <option key={eq} value={`size:${eq}`}>Freight {eq}</option>)}</optgroup>
                    <optgroup label="Extra charge"><option value={use.startsWith('extra:') ? use : 'extra:new'}>Extra charge{use.startsWith('extra:') ? `: ${use.slice(6)}` : ''}</option></optgroup>
                  </select></td></tr>); })}</tbody></table></div>
          </>)}
          {(!has('currency') || (!has('validity') && !(has('validFrom') && has('validTo')))) && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {!has('currency') && <label className="space-y-1"><span className="text-[#A8A299]">Currency of this sheet</span><select aria-label="Sheet currency" value={defaults.currency || ''} onChange={e => setDefaults(d => ({ ...d, currency: e.target.value }))} className={field}><option value="">— Choose —</option>{RATE_CURRENCIES.map(c => <option key={c}>{c}</option>)}</select></label>}
              {!has('validity') && !has('validFrom') && <label className="space-y-1"><span className="text-[#A8A299]">Rates valid from</span><input aria-label="Sheet valid from" type="date" value={defaults.validFrom || ''} onChange={e => setDefaults(d => ({ ...d, validFrom: e.target.value }))} className={field} /></label>}
              {!has('validity') && !has('validTo') && <label className="space-y-1"><span className="text-[#A8A299]">Rates valid till</span><input aria-label="Sheet valid till" type="date" value={defaults.validTo || ''} onChange={e => setDefaults(d => ({ ...d, validTo: e.target.value }))} className={field} /></label>}
            </div>
          )}
          {problem && <p className="text-amber-300">{problem}</p>}
        </div>
      )}

      {parsed && !problem && (
        <div className="space-y-3" data-rate-preview={parsed.rows.length} data-rate-errors={parsed.errors.length}>
          <strong className="text-[#F4EFE6]">{read ? '3' : '4'}. {parsed.rows.length} rate{parsed.rows.length === 1 ? '' : 's'} ready{parsed.errors.length ? `, ${parsed.errors.length} line${parsed.errors.length === 1 ? '' : 's'} left out` : ''}</strong>
          {unknownPorts.length > 0 && (
            <div className="border border-amber-700/60 rounded-xl p-3 space-y-2"><p className="text-amber-300">These ports were not found. Pick the right one and their rates are added too.</p>
              {unknownPorts.map(([text, near]) => (
                <div key={text} className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center"><span className="text-[#F4EFE6]">"{text}"{near.length > 0 && <span className="text-[#A8A299]"> maybe {near.map((p, i) => <React.Fragment key={p.id}>{i ? ', ' : ''}<button type="button" className="underline" onClick={() => setPortFixes(f => ({ ...f, [text.toUpperCase()]: p.code }))}>{p.name} ({p.code})</button></React.Fragment>)}</span>}</span>
                  <PortSelect ariaLabel={`Port for ${text}`} value="" onChange={p => setPortFixes(f => ({ ...f, [text.toUpperCase()]: p.code }))} className={field} /></div>))}</div>
          )}
          {parsed.errors.filter(e => !e.portText).length > 0 && (
            <div className="border border-rose-800/60 rounded-xl p-3"><p className="text-rose-300 mb-1">Lines left out</p><ul className="text-[#A8A299] max-h-40 overflow-y-auto space-y-0.5">{parsed.errors.filter(e => !e.portText).slice(0, 100).map((e, i) => <li key={i}>Line {e.line}: {e.message}</li>)}</ul></div>
          )}
          {parsed.rows.length > 0 && (
            <div className="overflow-auto max-h-80 border border-[#26395A] rounded-xl"><table className="w-full text-left min-w-[40rem]"><thead className="text-[#A8A299] sticky top-0 bg-[#16263F]"><tr>{['Lane', 'Container', 'Freight', 'Extra charges', 'All-in', 'Valid', 'Transit', 'Service'].map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
              <tbody>{parsed.rows.slice(0, 100).map((r, i) => <tr key={i} className="border-t border-[#1C2D4A] text-[#F4EFE6]"><td className="p-2 whitespace-nowrap">{r.polCode} → {r.podCode}</td><td className="p-2">{r.equipment}</td><td className="p-2 font-mono">{r.currency} {r.baseFreight}</td><td className="p-2 text-[#A8A299]">{r.surcharges.map(x => `${x.code} ${x.currency} ${x.amount}`).join(', ') || '—'}</td><td className="p-2 font-mono font-bold">{r.allIn}</td><td className="p-2 whitespace-nowrap">{formatDateStandard(r.validFrom)} to {formatDateStandard(r.validTo)}</td><td className="p-2">{r.transitDays ?? '—'}</td><td className="p-2">{r.service || '—'}</td></tr>)}</tbody></table>
              {parsed.rows.length > 100 && <p className="p-2 text-[#A8A299]">and {parsed.rows.length - 100} more</p>}</div>
          )}
          <button type="button" data-rate-add disabled={!parsed.rows.length || Boolean(progress)} onClick={() => void add()} className={primary}>Add {parsed.rows.length} rate{parsed.rows.length === 1 ? '' : 's'}</button>
        </div>
      )}
    </div>
  );
};
