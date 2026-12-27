import React, { useMemo, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { can } from '../../utils/rbac';
import { Upload, Download, AlertTriangle, CheckCircle2, Copy } from 'lucide-react';
import {
  ImportType, IMPORT_SCHEMAS, parseImportRows, importableRows, buildTemplateCsv, csvToAoa,
  type ImportParseResult,
} from '../../lib/excelImport';

/**
 * Fix 10 D10: Settings > Import. Load a .xlsx / .csv of parties, charge master, D&D tariffs or opening balances,
 * see each row's errors, and import only the valid, non-duplicate rows. Containers keep their own importer in
 * Container Control (this panel links there). Nothing is invented; a blank required cell is an error (R-c).
 */
const TYPES: ImportType[] = ['parties', 'charges', 'ddTariffs', 'openingBalances'];

export const ImportPanel: React.FC = () => {
  const { currentUser, parties, chargeMaster, ddTariffs, invoices, openingBalances, importRecords, setActiveView } = useApp();
  const canImport = can(currentUser, 'data.import');
  const [type, setType] = useState<ImportType>('parties');
  const [result, setResult] = useState<ImportParseResult | null>(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const schema = IMPORT_SCHEMAS[type];

  // the keys already in the workspace, so a duplicate is caught before import
  const existingKeys = useMemo(() => {
    if (type === 'parties') return parties.map(p => p.gstin || '').filter(Boolean);
    if (type === 'charges') return chargeMaster.map(c => c.code || '');
    if (type === 'ddTariffs') return ddTariffs.map(t => `${t.line}|${t.port}|${t.size}|${t.direction}`);
    if (type === 'openingBalances') return [...invoices.map(i => i.invoiceNumber || ''), ...openingBalances.map(o => o.invoiceNo || '')];
    return [];
  }, [type, parties, chargeMaster, ddTariffs, invoices, openingBalances]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      let aoa: any[][];
      if (/\.xlsx$/i.test(file.name)) {
        const { readSheet } = await import('read-excel-file/browser');
        aoa = (await readSheet(file)) as unknown as any[][];
      } else {
        aoa = csvToAoa(await file.text());
      }
      setFileName(file.name);
      setResult(parseImportRows(type, aoa, existingKeys));
    } catch {
      setResult(null);
      setFileName('');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const downloadTemplate = () => {
    const blob = new Blob([buildTemplateCsv(type)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `import_template_${type}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const doImport = () => {
    if (!result || type === undefined) return;
    const rows = importableRows(result);
    if (rows.length === 0) return;
    const bulkType = type as 'parties' | 'charges' | 'ddTariffs' | 'openingBalances';
    importRecords(bulkType, rows);
    setResult(null);
    setFileName('');
  };

  const columns = schema.columns;

  return (
    <div className="space-y-4" data-import-panel>
      <div>
        <h3 className="text-lg font-bold text-[#F4EFE6]">Import from a spreadsheet</h3>
        <p className="text-xs text-[#A8A299] mt-1">Download a template, fill it in Excel, then upload it here. Only valid rows are imported, and a row whose key ({schema.keyLabel}) already exists is skipped — nothing is overwritten.</p>
      </div>

      {!canImport && (
        <div className="rounded-lg border border-[#26395A] bg-[#0F1D33] text-[#A8A299] text-xs p-3">
          You can view this, but importing needs Operations, Finance or Super Admin. Ask your admin.
        </div>
      )}

      {/* Type picker */}
      <div className="flex flex-wrap gap-2">
        {TYPES.map(t => (
          <button
            key={t}
            data-import-type={t}
            onClick={() => { setType(t); setResult(null); setFileName(''); }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${type === t ? 'bg-[#E88B2A] text-[#0A1628] border-[#E88B2A]' : 'bg-[#0F1D33] text-[#A8A299] border-[#26395A]'}`}
          >
            {IMPORT_SCHEMAS[t].label}
          </button>
        ))}
      </div>

      {/* Containers link to their own importer */}
      <div className="rounded-lg border border-[#26395A] bg-[#0F1D33] text-xs text-[#A8A299] p-3">
        Importing <strong className="text-[#F4EFE6]">containers</strong>? Use <button className="text-[#E88B2A] underline" onClick={() => setActiveView('container_control')}>Container Control → Bulk import</button> — it now reads .xlsx as well as .csv and checks every box against your jobs.
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button onClick={downloadTemplate} data-import-template className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F1D33] border border-[#26395A] text-[#F4EFE6] font-semibold text-xs">
          <Download className="w-3.5 h-3.5" /> Download {schema.label} template (.csv)
        </button>
        <button
          disabled={!canImport || busy}
          onClick={() => fileRef.current?.click()}
          data-import-upload
          title={canImport ? 'Choose a .xlsx or .csv file' : 'Needs Operations, Finance or Super Admin'}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold text-xs ${canImport ? 'bg-[#E88B2A] text-[#0A1628]' : 'bg-[#26395A] text-[#6E6A64] cursor-not-allowed'}`}
        >
          <Upload className="w-3.5 h-3.5" /> {busy ? 'Reading…' : 'Upload file'}
        </button>
        <input ref={fileRef} type="file" accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" data-import-file onChange={e => handleFile(e.target.files?.[0])} />
        {fileName && <span className="text-xs text-[#A8A299]">{fileName}</span>}
      </div>

      {/* Preview */}
      {result && (
        <div className="space-y-3" data-import-preview>
          <div className="flex flex-wrap gap-3 text-xs">
            <span className="flex items-center gap-1 text-emerald-300" data-import-valid-count><CheckCircle2 className="w-3.5 h-3.5" /> {result.validCount} ready to import</span>
            <span className="flex items-center gap-1 text-amber-300" data-import-error-count><AlertTriangle className="w-3.5 h-3.5" /> {result.errorCount} with errors</span>
            <span className="flex items-center gap-1 text-[#A8A299]" data-import-dup-count><Copy className="w-3.5 h-3.5" /> {result.duplicateCount} already exist (skipped)</span>
          </div>

          <div className="overflow-x-auto border border-[#26395A] rounded-lg">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="bg-[#0F1D33] text-[#A8A299]">
                  <th className="p-2 text-left">Row</th>
                  {columns.map(c => <th key={c.key} className="p-2 text-left whitespace-nowrap">{c.label}</th>)}
                  <th className="p-2 text-left">Status</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map(row => {
                  const good = row.errors.length === 0 && !row.duplicate;
                  return (
                    <tr key={row.rowNumber} className={`border-t border-[#1C2D4A] ${good ? '' : 'bg-amber-950/20'}`} data-import-row>
                      <td className="p-2 text-[#6E6A64]">{row.rowNumber}</td>
                      {columns.map(c => <td key={c.key} className="p-2 text-[#E6E1D6] whitespace-nowrap">{String(row.data[c.key] ?? '') || '—'}</td>)}
                      <td className="p-2">
                        {good && <span className="text-emerald-300">Ready</span>}
                        {row.errors.length > 0 && <span className="text-amber-300" data-import-row-error>{row.errors.join('; ')}</span>}
                        {row.errors.length === 0 && row.duplicate && <span className="text-[#A8A299]">Already exists — skipped</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <button
            disabled={!canImport || result.validCount === 0}
            onClick={doImport}
            data-import-commit
            className={`px-4 py-2 rounded-lg font-bold text-xs ${canImport && result.validCount > 0 ? 'bg-[#E88B2A] text-[#0A1628]' : 'bg-[#26395A] text-[#6E6A64] cursor-not-allowed'}`}
          >
            Import {result.validCount} valid row(s)
          </button>
        </div>
      )}
    </div>
  );
};
