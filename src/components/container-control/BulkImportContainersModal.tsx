import React, { useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { X, Upload, FileSpreadsheet, CheckCircle2, AlertTriangle, ArrowRight, Loader2 } from 'lucide-react';
import { parseContainerImport, ContainerImportReject } from '../../lib/containerImport';

interface BulkImportContainersModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const BulkImportContainersModal: React.FC<BulkImportContainersModalProps> = ({
  isOpen,
  onClose
}) => {
  const { addContainer, managedContainers, shipments, showToast } = useApp();
  const [isProcessing, setIsProcessing] = useState(false);
  const [importCompleted, setImportCompleted] = useState(false);
  const [importedCount, setImportedCount] = useState(0);
  const [rejected, setRejected] = useState<ContainerImportReject[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  // Reads the CSV the user picks. Every row must be a valid ISO 6346 number on one of
  // the company's own jobs; nothing is invented and nothing is added from a sample list.
  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setIsProcessing(true);
    try {
      // Fix 10 D10: accept .xlsx as well as .csv — read the sheet and turn it into CSV text for the same parser.
      let text: string;
      if (/\.xlsx$/i.test(file.name)) {
        const { readSheet } = await import('read-excel-file/browser');
        const aoa = (await readSheet(file)) as unknown as any[][];
        text = aoa.map(r => (r || []).map(c => {
          const s = String(c ?? '');
          return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        }).join(',')).join('\n');
      } else {
        text = await file.text();
      }
      const parsed = parseContainerImport(
        text,
        shipments.filter(s => !s.deleted_at),
        managedContainers.map(c => c.containerNumber)
      );
      parsed.rows.forEach(row => {
        addContainer({
          containerNumber: row.containerNumber,
          shipmentId: row.shipmentId,
          equipmentType: row.equipmentType as any,
          direction: row.direction,
          cfsName: row.cfsName,
          freeTimeDays: row.freeTimeDays,
          sealNumber: row.sealNumber,
          currentStage: row.direction === 'Export' ? 'STUFFING' : 'AT CFS',
        });
      });
      setRejected(parsed.rejected);
      setImportedCount(parsed.rows.length);
      setImportCompleted(true);
      if (parsed.rows.length > 0) {
        showToast('success', 'Containers imported', `${parsed.rows.length} container(s) added from your file.`);
      } else {
        showToast('warning', 'Nothing imported', 'No row in the file could be added. See the list for the reason.');
      }
    } catch {
      showToast('error', 'Could not read the file', 'Choose a .csv or .xlsx file with a Container # column and a Job column.');
    } finally {
      setIsProcessing(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-fade-in no-print">
      <div className="relative w-full max-w-xl bg-[#0F1D33] border border-[#26395A] rounded-2xl shadow-2xl overflow-hidden flex flex-col" data-bulk-import>
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#1C2D4A] bg-[#16263F] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#F4EFE6] uppercase tracking-wider">
                Bulk Container Import (CSV)
              </h2>
              <p className="text-[11px] text-[#A8A299]">
                ISO 6346 check-digit verification on every row
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-[#A8A299] hover:text-[#F4EFE6] hover:bg-[#1D3251]">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4 text-xs">
          {!importCompleted ? (
            <>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="hidden"
                data-bulk-file
                onChange={e => handleFile(e.target.files?.[0])}
              />
              <div
                onClick={() => fileRef.current?.click()}
                className="border-2 border-dashed border-[#26395A] hover:border-[#E88B2A] rounded-2xl p-8 text-center cursor-pointer transition-colors bg-[#16263F]/50 flex flex-col items-center justify-center gap-2 group"
              >
                <div className="w-12 h-12 rounded-full bg-[#E88B2A]/20 text-[#E88B2A] flex items-center justify-center group-hover:scale-110 transition-transform">
                  {isProcessing ? <Loader2 className="w-6 h-6 animate-spin" /> : <Upload className="w-6 h-6" />}
                </div>
                <h3 className="font-bold text-[#F4EFE6] text-sm">
                  {isProcessing ? 'Reading your file…' : 'Click to choose a CSV file'}
                </h3>
                <p className="text-[11px] text-[#A8A299] max-w-sm">
                  Columns: Container #, Job (your job no. or booking no.), Equipment Type, CFS Depot, Free Days, Seal #
                </p>
              </div>

              <div className="bg-[#16263F] border border-[#26395A] rounded-xl p-3.5 space-y-2">
                <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block">
                  How rows are checked:
                </span>
                <p className="text-[11px] text-[#F4EFE6] leading-relaxed">
                  Each row needs a valid ISO 6346 container number, an equipment type and one of your own jobs. Rows that fail are listed with the reason and are not added.
                </p>
              </div>
            </>
          ) : (
            <div className="py-4 text-center space-y-4">
              <div className="w-14 h-14 rounded-full bg-emerald-950 text-emerald-400 border border-emerald-800 flex items-center justify-center mx-auto shadow-lg">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#F4EFE6]" data-bulk-result>
                  {importedCount} Container{importedCount === 1 ? '' : 's'} Imported
                </h3>
                {rejected.length > 0 && (
                  <p className="text-xs text-amber-300 mt-1">{rejected.length} row(s) were not added</p>
                )}
              </div>
              {rejected.length > 0 && (
                <ul className="text-left max-h-40 overflow-y-auto space-y-1 bg-[#16263F] border border-[#26395A] rounded-xl p-3" data-bulk-rejected>
                  {rejected.map(r => (
                    <li key={`${r.line}-${r.containerNumber}`} className="text-[11px] text-[#F4EFE6] flex gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                      <span>Line {r.line}{r.containerNumber ? ` · ${r.containerNumber}` : ''}: {r.reason}</span>
                    </li>
                  ))}
                </ul>
              )}
              <button
                onClick={onClose}
                className="px-6 py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs shadow-md transition-colors"
              >
                View Updated Fleet
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
