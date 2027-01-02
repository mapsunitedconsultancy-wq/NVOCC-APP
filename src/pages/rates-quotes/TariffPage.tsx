import React, { useMemo, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { Tags, Plus, Upload, Download, Copy, Archive, RotateCcw, Pencil, X } from 'lucide-react';
import { RateForm } from './RateForm';
import { PickList } from '../../components/common/PickList';
import { PortSelect } from '../../components/common/PortSelect';
import { can, canViewFinancialMetrics, permissionButtonProps } from '../../utils/rbac';
import { dateText, laneText, previewRateImport, rateExportAoa, rateTemplateAoa, RATE_CONTAINER_TYPES, type CustomerRate, type RateImportPreview } from '../../lib/tariff';
import { csvToAoa } from '../../lib/excelImport';
import { askYesNo } from '../../lib/questionDialog';
import { newRecordId } from '../../lib/recordIds';
import { takeOpenHint } from '../../lib/openHint';
import { downloadXlsx } from '../../utils/xlsxExporter';

/**
 * Fix 16 1.2 / 1.3: Commercial > Tariff. The company price list (one row = one charge head for a lane, line, box and
 * cargo, with dates) and the Customer rates (special rates of one customer, which win over the tariff for that customer
 * only). Every price that is filled anywhere in the app comes from here through the one price finder.
 * Buy rates only for people who see the company's money. A Customer login never opens this page.
 */
type Tab = 'tariff' | 'customer';
const cell = 'p-2 whitespace-nowrap';

const xlsxFrom = (aoa: (string | number)[][], name: string, sheet: string) => {
  const cells = aoa.flatMap((r, i) => r.map((v, j) => ({ row: i + 1, col: j + 1, value: v, style: i === 0 ? 'header' as const : undefined, isNumber: typeof v === 'number' })));
  downloadXlsx({ sheetName: sheet, cells, freezeRow: 1 }, name);
};

export const TariffPage: React.FC = () => {
  const { tariffRates, customerRates, archivedTariffRates, archivedCustomerRates, archiveRateRow, restoreRateRow, importRateRows, copyLaneRates, chargeMaster, parties, currentUser, showToast } = useApp();
  const [tab, setTab] = useState<Tab>(() => (takeOpenHint('tariff') === 'customer' ? 'customer' : 'tariff'));
  const [editing, setEditing] = useState<Partial<CustomerRate> | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [f, setF] = useState({ direction: '', code: '', lane: '', box: '', party: '' });
  const [preview, setPreview] = useState<RateImportPreview<CustomerRate> | null>(null);
  const [copy, setCopy] = useState<{ fromPol: string; fromPod: string; toPol: string; toPod: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const canEdit = can(currentUser, 'tariff.edit');
  const showBuy = canViewFinancialMetrics(currentUser?.role);
  const partyName = (id: string) => parties.find(p => p.id === id)?.name || '—';
  const rows = (tab === 'tariff' ? (showArchived ? archivedTariffRates : tariffRates) : (showArchived ? archivedCustomerRates : customerRates)) as CustomerRate[];
  const heads = useMemo(() => chargeMaster.map(h => ({ value: h.code, label: `${h.code} — ${h.name}` })), [chargeMaster]);
  const shown = useMemo(() => {
    const lane = f.lane.trim().toUpperCase();
    return rows.filter(r => (!f.direction || r.direction === f.direction) && (!f.code || r.chargeCode === f.code) && (!f.box || r.containerType === f.box)
      && (!lane || [r.pol, r.pod, r.fpod, r.shippingLine].some(v => String(v || '').toUpperCase().includes(lane)))
      && (tab !== 'customer' || !f.party || r.partyId === f.party))
      .sort((a, b) => a.chargeCode.localeCompare(b.chargeCode) || laneText(a).localeCompare(laneText(b)) || String(b.validFrom).localeCompare(String(a.validFrom)));
  }, [rows, f, tab]);
  const live = (tab === 'tariff' ? tariffRates : customerRates) as CustomerRate[];

  const onFile = async (file?: File) => {
    if (!file) return;
    try {
      let aoa: unknown[][];
      if (/\.xlsx$/i.test(file.name)) { const { readSheet } = await import('read-excel-file/browser'); aoa = (await readSheet(file)) as unknown as unknown[][]; }
      else aoa = csvToAoa(await file.text());
      setPreview(previewRateImport(aoa, { heads: chargeMaster, rows: live, existing: live, customer: tab === 'customer', parties: parties as any[], newId: () => newRecordId(tab === 'tariff' ? 'tr' : 'cr'), stamp: { by: currentUser.name, at: new Date().toISOString() } }));
    } catch {
      showToast('error', 'Could not read the file', 'Use the template (.xlsx or .csv) and try again.');
    } finally { if (fileRef.current) fileRef.current.value = ''; }
  };

  return (
    <div className="space-y-4" data-tariff-page>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-[#F4EFE6] flex items-center gap-2"><Tags className="w-5 h-5 text-[#E88B2A]" />Tariff</h1>
          <p className="text-xs text-[#A8A299] max-w-2xl">Your prices, by charge head, lane, line, box and dates. Quotes, bookings, job charges, arrival notices and invoices fill from here. A customer rate wins over the tariff for that customer only.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" data-tariff-add {...permissionButtonProps(currentUser, 'tariff.edit')} onClick={() => setEditing({})} className="px-3 py-2 rounded bg-[#E88B2A] text-[#0A1628] text-xs font-bold flex items-center gap-1 disabled:opacity-40"><Plus className="w-3.5 h-3.5" />Add rate</button>
          <button type="button" {...permissionButtonProps(currentUser, 'tariff.edit')} onClick={() => setCopy({ fromPol: '', fromPod: '', toPol: '', toPod: '' })} className="px-3 py-2 rounded border border-[#26395A] text-xs text-[#F4EFE6] flex items-center gap-1 disabled:opacity-40"><Copy className="w-3.5 h-3.5" />Copy lane</button>
          <button type="button" data-tariff-import {...permissionButtonProps(currentUser, 'tariff.edit')} onClick={() => fileRef.current?.click()} className="px-3 py-2 rounded border border-[#26395A] text-xs text-[#F4EFE6] flex items-center gap-1 disabled:opacity-40"><Upload className="w-3.5 h-3.5" />Import Excel</button>
          <input ref={fileRef} type="file" accept=".xlsx,.csv" className="hidden" onChange={e => void onFile(e.target.files?.[0])} />
          <button type="button" onClick={() => xlsxFrom(rateTemplateAoa(tab === 'customer'), `${tab === 'tariff' ? 'tariff' : 'customer-rates'}-template.xlsx`, 'Template')} className="px-3 py-2 rounded border border-[#26395A] text-xs text-[#A8A299] flex items-center gap-1"><Download className="w-3.5 h-3.5" />Template</button>
          <button type="button" data-tariff-export onClick={() => xlsxFrom(rateExportAoa(live, { customer: tab === 'customer', withBuy: showBuy, partyName }), `${tab === 'tariff' ? 'tariff' : 'customer-rates'}.xlsx`, tab === 'tariff' ? 'Tariff' : 'Customer rates')} className="px-3 py-2 rounded border border-[#26395A] text-xs text-[#A8A299] flex items-center gap-1"><Download className="w-3.5 h-3.5" />Export Excel</button>
        </div>
      </div>

      <div className="flex gap-1 border-b border-[#1C2D4A]">
        {(['tariff', 'customer'] as Tab[]).map(t => (
          <button key={t} type="button" data-tariff-tab={t} onClick={() => { setTab(t); setEditing(null); setPreview(null); }} className={`px-3 py-2 text-xs font-bold border-b-2 ${tab === t ? 'border-[#E88B2A] text-[#E88B2A]' : 'border-transparent text-[#A8A299]'}`}>
            {t === 'tariff' ? `Tariff (${tariffRates.length})` : `Customer rates (${customerRates.length})`}
          </button>
        ))}
      </div>

      {editing && <RateForm key={editing.id || 'new'} kind={tab} initial={editing} onDone={() => setEditing(null)} />}

      {copy && (
        <div className="rounded-xl border border-[#26395A] bg-[#16263F] p-3 space-y-2" data-copy-lane>
          <p className="text-xs font-bold text-[#F4EFE6]">Copy every live row of one lane to another lane (same prices, new rows). A row that would overlap is skipped.</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <PortSelect value={copy.fromPol} onChange={p => setCopy({ ...copy, fromPol: p.code || p.name })} placeholder="From POL" ariaLabel="From POL" />
            <PortSelect value={copy.fromPod} onChange={p => setCopy({ ...copy, fromPod: p.code || p.name })} placeholder="From POD" ariaLabel="From POD" />
            <PortSelect value={copy.toPol} onChange={p => setCopy({ ...copy, toPol: p.code || p.name })} placeholder="To POL" ariaLabel="To POL" />
            <PortSelect value={copy.toPod} onChange={p => setCopy({ ...copy, toPod: p.code || p.name })} placeholder="To POD" ariaLabel="To POD" />
          </div>
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={() => setCopy(null)} className="px-3 py-1.5 rounded border border-[#26395A] text-xs text-[#A8A299]">Cancel</button>
            <button type="button" disabled={!copy.toPol || !copy.toPod} onClick={() => {
              const res = copyLaneRates(tab, { pol: copy.fromPol, pod: copy.fromPod }, { pol: copy.toPol, pod: copy.toPod });
              showToast(res.made ? 'success' : 'info', res.made ? `${res.made} rows copied` : 'Nothing copied', res.skipped.length ? `${res.skipped.length} skipped: ${res.skipped[0]}` : 'Check the new lane in the list.');
              if (res.made) setCopy(null);
            }} className="px-3 py-1.5 rounded bg-[#E88B2A] text-[#0A1628] text-xs font-bold disabled:opacity-40">Copy</button>
          </div>
        </div>
      )}

      {preview && (
        <div className="rounded-xl border border-[#26395A] bg-[#16263F] p-3 space-y-2" data-import-preview>
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-[#F4EFE6]">Before saving: {preview.add.length} to add, {preview.change.length} to change, {preview.reject.length} refused</p>
            <button type="button" onClick={() => setPreview(null)} aria-label="Close"><X className="w-4 h-4 text-[#A8A299]" /></button>
          </div>
          <div className="max-h-72 overflow-auto border border-[#26395A] rounded">
            <table className="w-full text-[11px]">
              <tbody className="divide-y divide-[#1C2D4A]">
                {preview.add.map(r => <tr key={r.id} className="text-emerald-300"><td className={cell}>Add</td><td className={cell}>{r.chargeCode} {r.direction} {laneText(r)} {r.containerType}</td><td className={cell}>{r.currency} {r.sellRate}</td><td className={cell}>{dateText(r.validFrom)} – {dateText(r.validTo)}</td></tr>)}
                {preview.change.map(c => <tr key={c.id} className="text-amber-300"><td className={cell}>Change</td><td className={cell}>{c.after.chargeCode} {c.after.direction} {laneText(c.after)} {c.after.containerType}</td><td className={cell}>{c.before.currency} {c.before.sellRate} → {c.after.currency} {c.after.sellRate}</td><td className={cell}>{dateText(c.after.validFrom)}</td></tr>)}
                {preview.reject.map(r => <tr key={`r${r.line}`} className="text-rose-300"><td className={cell}>Line {r.line}</td><td className="p-2" colSpan={3}>{r.reason}</td></tr>)}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPreview(null)} className="px-3 py-1.5 rounded border border-[#26395A] text-xs text-[#A8A299]">Cancel</button>
            <button type="button" data-import-save disabled={preview.add.length + preview.change.length === 0} onClick={() => { if (importRateRows(tab, preview)) setPreview(null); }} className="px-3 py-1.5 rounded bg-[#E88B2A] text-[#0A1628] text-xs font-bold disabled:opacity-40">Save {preview.add.length + preview.change.length} rows</button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
        <select value={f.direction} onChange={e => setF({ ...f, direction: e.target.value })} className="bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1.5 text-xs text-[#F4EFE6]" aria-label="Direction"><option value="">Export and import</option><option>Export</option><option>Import</option></select>
        <PickList value={f.code} options={heads} onChange={v => setF({ ...f, code: v })} emptyLabel="Every charge" ariaLabel="Charge" />
        <select value={f.box} onChange={e => setF({ ...f, box: e.target.value })} className="bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1.5 text-xs text-[#F4EFE6]" aria-label="Box type"><option value="">Every box type</option>{RATE_CONTAINER_TYPES.map(t => <option key={t}>{t}</option>)}</select>
        <input value={f.lane} onChange={e => setF({ ...f, lane: e.target.value })} placeholder="Port or line (INMUN, MSC …)" className="bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1.5 text-xs text-[#F4EFE6]" aria-label="Lane or line" />
        {tab === 'customer' ? <PickList value={f.party} options={parties.filter(p => !p.deleted_at).map(p => ({ value: p.id, label: p.name }))} onChange={v => setF({ ...f, party: v })} emptyLabel="Every customer" ariaLabel="Customer" /> : <span />}
        <label className="flex items-center gap-1.5 text-xs text-[#A8A299]"><input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} />Show archived</label>
      </div>

      <div className="border border-[#26395A] rounded-xl overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#16263F] text-[#A8A299] text-[10px] uppercase">
            <tr>
              {tab === 'customer' && <th className={cell}>Customer</th>}
              <th className={cell}>Charge</th><th className={cell}>Dir.</th><th className={cell}>Service</th><th className={cell}>Lane</th><th className={cell}>Line</th><th className={cell}>Box</th><th className={cell}>Cargo</th><th className={cell}>Basis</th>
              <th className={`${cell} text-right`}>Sell</th>{showBuy && <th className={`${cell} text-right`}>Buy</th>}<th className={`${cell} text-right`}>Min.</th><th className={cell}>Valid</th><th className={`${cell} hidden 2xl:table-cell`}>From</th><th className={cell}><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1C2D4A]">
            {shown.length === 0 && (
              <tr><td colSpan={16} className="p-6 text-center text-[#A8A299]" data-tariff-empty>
                {showArchived ? 'Nothing archived.' : rows.length === 0 ? (tab === 'tariff' ? 'No tariff rows yet. Add a rate, or import your price list from Excel (download the template first).' : 'No customer rates yet. They are added here, on the party page, or made by an approved rate request.') : 'No row matches these filters.'}
              </td></tr>
            )}
            {shown.map(r => (
              <tr key={r.id} data-tariff-row={r.chargeCode} className="hover:bg-[#16263F]/40 text-[#F4EFE6]">
                {tab === 'customer' && <td className={cell}>{partyName(r.partyId)}</td>}
                <td className={`${cell} font-mono font-bold text-[#E88B2A]`}>{r.chargeCode}</td>
                <td className={cell}>{r.direction}</td>
                <td className={cell}>{r.serviceType || 'Any'}</td>
                <td className={`${cell} font-mono`}>{laneText(r)}</td>
                <td className={cell}>{r.shippingLine || 'Any'}</td>
                <td className={cell}>{r.containerType}</td>
                <td className={cell}>{r.cargoCategory}</td>
                <td className={cell}>{r.basis}</td>
                <td className={`${cell} text-right font-mono`}>{r.currency} {Number(r.sellRate).toLocaleString('en-IN')}</td>
                {showBuy && <td className={`${cell} text-right font-mono text-[#A8A299]`}>{r.buyRate !== undefined ? `${r.currency} ${Number(r.buyRate).toLocaleString('en-IN')}` : '—'}</td>}
                <td className={`${cell} text-right font-mono`}>{r.minAmount ? Number(r.minAmount).toLocaleString('en-IN') : '—'}</td>
                <td className={cell}>{dateText(r.validFrom)} – {r.validTo ? dateText(r.validTo) : 'open'}</td>
                <td className={`${cell} hidden 2xl:table-cell text-[10px] text-[#A8A299]`}>{r.source === 'Rate request' ? 'Rate request' : r.createdBy || '—'}</td>
                <td className={cell}>
                  {showArchived ? (
                    <button type="button" disabled={!canEdit} onClick={() => restoreRateRow(tab, r.id)} className="px-2 py-0.5 rounded border border-[#26395A] text-[10px] flex items-center gap-1 disabled:opacity-40"><RotateCcw className="w-3 h-3" />Restore</button>
                  ) : (
                    <span className="flex gap-1">
                      <button type="button" disabled={!canEdit} onClick={() => setEditing(r)} aria-label="Edit" className="p-1 rounded border border-[#26395A] disabled:opacity-40"><Pencil className="w-3 h-3" /></button>
                      <button type="button" disabled={!canEdit} onClick={() => { const { id: _id, createdAt: _c, createdBy: _b, updatedAt: _u, updatedBy: _ub, ...rest } = r; setEditing(rest); }} aria-label="Copy" title="Copy this row (change the box, lane or dates, then save)" className="p-1 rounded border border-[#26395A] disabled:opacity-40"><Copy className="w-3 h-3" /></button>
                      <button type="button" disabled={!canEdit} onClick={async () => { if (await askYesNo({ title: `Archive ${r.chargeCode} ${laneText(r)}?`, message: 'New prices will no longer use it. Saved quotes, jobs and invoices keep their lines. You can restore it.', confirmLabel: 'Archive', tone: 'danger' })) archiveRateRow(tab, r.id); }} aria-label="Archive" className="p-1 rounded border border-[#26395A] disabled:opacity-40"><Archive className="w-3 h-3" /></button>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!canEdit && <p className="text-[11px] text-[#A8A299]">Your role can read the tariff. Changing it needs "Keep the Tariff and Customer rates" (Super Admin or Finance, or a role given it in Settings &gt; Roles).</p>}
    </div>
  );
};

export default TariffPage;
