import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { can } from '../../utils/rbac';
import { DEFAULT_TALLY_LEDGERS, TallyLedgerMap, TALLY_DRAFT_NOTE } from '../../lib/tallyExport';

/**
 * Fix 10 D3: Settings > Tally. The company's own ledger names so "Export for Tally" writes vouchers against
 * the right ledgers. Stored in the firm profile (synced). Finance / Super Admin edit; blank falls back to a default.
 */
const FIELDS: Array<{ key: keyof TallyLedgerMap; label: string }> = [
  { key: 'salesLedger', label: 'Sales ledger (domestic)' },
  { key: 'salesExportLedger', label: 'Sales ledger (export / LUT)' },
  { key: 'purchaseLedger', label: 'Purchase ledger' },
  { key: 'cgstLedger', label: 'Output CGST ledger' },
  { key: 'sgstLedger', label: 'Output SGST ledger' },
  { key: 'igstLedger', label: 'Output IGST ledger' },
  { key: 'roundOffLedger', label: 'Round-off ledger' },
  { key: 'bankLedger', label: 'Bank ledger (receipts / payments)' },
  { key: 'inputGstLedger', label: 'Input GST ledger (vendor bills)' },
  { key: 'tdsReceivable', label: 'TDS receivable (TDS customers deduct)' },
  { key: 'tds194C', label: 'TDS payable — 194C' },
  { key: 'tds194J', label: 'TDS payable — 194J' },
  { key: 'tds194I', label: 'TDS payable — 194I' },
  { key: 'tds194H', label: 'TDS payable — 194H' },
  { key: 'tds195', label: 'TDS payable — 195' },
];

export const TallyLedgerPanel: React.FC = () => {
  const { firmDetails, updateFirmDetails, currentUser, showToast } = useApp();
  const canEdit = can(currentUser, 'tally.edit');
  const saved = ((firmDetails as any).tallyLedgers || {}) as Partial<TallyLedgerMap>;
  const [draft, setDraft] = useState<Partial<TallyLedgerMap>>(saved);
  useEffect(() => { setDraft(((firmDetails as any).tallyLedgers || {}) as Partial<TallyLedgerMap>); }, [firmDetails]);

  const save = () => {
    const clean: Partial<TallyLedgerMap> = {};
    (Object.keys(draft) as Array<keyof TallyLedgerMap>).forEach(k => { const v = String(draft[k] || '').trim(); if (v) clean[k] = v; });
    updateFirmDetails({ tallyLedgers: clean } as any);
    showToast('success', 'Tally ledgers saved', 'Export for Tally will use these ledger names.');
  };

  return (
    <div data-tally-panel className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-4">
      <div className="pb-2 border-b border-[#1C2D4A]">
        <span className="font-bold text-sm text-[#F4EFE6] block">Tally Ledger Mapping</span>
        <span className="text-[11px] text-[#A8A299]">Match these to the ledger names in your TallyPrime company. "Export for Tally" (Invoicing &amp; Payables) writes vouchers against them.</span>
      </div>

      <div data-tally-draft className="rounded-lg border border-amber-700 bg-amber-950/40 text-amber-200 text-[11px] p-2.5">{TALLY_DRAFT_NOTE}</div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {FIELDS.map(f => (
          <label key={f.key} className="block text-[11px] text-[#A8A299]">
            {f.label}
            <input
              type="text"
              data-tally-field={f.key}
              disabled={!canEdit}
              value={String(draft[f.key] ?? '')}
              placeholder={DEFAULT_TALLY_LEDGERS[f.key]}
              onChange={e => setDraft(d => ({ ...d, [f.key]: e.target.value }))}
              className="mt-1 w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6] disabled:opacity-60"
            />
          </label>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <button
          data-tally-save
          onClick={save}
          disabled={!canEdit}
          title={canEdit ? '' : 'Only Finance or Super Admin can edit the ledger mapping'}
          className="px-3 py-1.5 rounded bg-[#E88B2A] text-[#0A1628] font-bold disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Save Tally ledgers
        </button>
        <span className="text-[10px] text-[#6E6A64]">Empty fields use the shown default name.</span>
      </div>
    </div>
  );
};
