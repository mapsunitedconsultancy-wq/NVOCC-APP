import React from 'react';
import type { ShippingInstruction, SiContainerLine } from '../../types/v4Types';

/**
 * Fix 9 C3 (SI4): every SI field as an input on the review screen (the 9 earlier inputs stay above this block),
 * and the container lines (count, size/type, container no., seal, packages, kind, gross kg, CBM).
 * Empty stays empty: nothing is filled in for the person.
 */
type Parsed = NonNullable<ShippingInstruction['parsedData']>;

const box = 'bg-[#16263F] p-2.5 rounded-lg border border-[#26395A]';
const lbl = 'text-[10px] text-[#A8A299] block uppercase font-bold mb-1';
const inp = 'w-full bg-[#0A1628] border border-[#26395A] rounded px-2 py-1 text-[#F4EFE6]';

const blankLine = (): SiContainerLine => ({ count: 1, sizeType: '', containerNumber: '', sealNumber: '', packages: 0, packageKind: '', grossKg: 0, cbm: 0 });

export const SiMoreFields: React.FC<{
  parsed: Parsed;
  onChange: (field: keyof Parsed, value: any) => void;
  disabled?: boolean;
}> = ({ parsed, onChange, disabled }) => {
  const text = (field: keyof Parsed, label: string, placeholder = 'Not found in SI') => (
    <div className={box}>
      <label className={lbl}>{label}</label>
      <input
        type="text"
        disabled={disabled}
        value={String((parsed as any)[field] ?? '')}
        onChange={e => onChange(field, e.target.value || undefined)}
        placeholder={placeholder}
        className={inp}
        data-si-field={String(field)}
      />
    </div>
  );
  const lines = parsed.containerLines || [];
  const setLine = (i: number, patch: Partial<SiContainerLine>) => {
    const next = lines.map((l, idx) => (idx === i ? { ...l, ...patch } : l));
    onChange('containerLines', next);
  };
  const totalKg = lines.reduce((a, l) => a + (Number(l.grossKg) || 0), 0);
  const totalPk = lines.reduce((a, l) => a + (Number(l.packages) || 0), 0);

  return (
    <div className="space-y-2" data-si-more-fields>
      <div className="grid grid-cols-2 gap-2">
        {text('shipperAddress', 'Shipper address')}
        {text('consigneeAddress', 'Consignee address')}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {text('notifyParty', 'Notify party')}
        {text('bookingNo', 'Booking no.')}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {text('vesselVoyage', 'Vessel / voyage')}
        {text('equipmentSummary', 'Equipment (e.g. 2 x 40HC)')}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {text('placeOfReceipt', 'Place of receipt')}
        {text('placeOfDelivery', 'Place of delivery')}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div className={box}>
          <label className={lbl}>Freight terms</label>
          <select
            disabled={disabled}
            value={parsed.freightTerms || ''}
            onChange={e => onChange('freightTerms', (e.target.value || undefined) as any)}
            className={inp}
            data-si-field="freightTerms"
          >
            <option value="">Not set</option>
            <option value="Prepaid">Prepaid</option>
            <option value="Collect">Collect</option>
          </select>
        </div>
        <div className={box}>
          <label className={lbl}>No. of original B/Ls</label>
          <input
            type="number"
            min={0}
            max={9}
            disabled={disabled}
            value={parsed.originalBls || ''}
            onChange={e => onChange('originalBls', Number(e.target.value) > 0 ? Number(e.target.value) : undefined)}
            placeholder="Not set"
            className={inp}
            data-si-field="originalBls"
          />
        </div>
        <div className={box}>
          <label className={lbl}>Volume (CBM)</label>
          <input
            type="number"
            min={0}
            step="0.001"
            disabled={disabled}
            value={parsed.volumeCbm || ''}
            onChange={e => onChange('volumeCbm', Number(e.target.value) > 0 ? Number(e.target.value) : undefined)}
            placeholder="Not set"
            className={inp}
            data-si-field="volumeCbm"
          />
        </div>
      </div>
      <div className={box}>
        <label className={lbl}>Marks and numbers</label>
        <textarea
          rows={2}
          disabled={disabled}
          value={parsed.marksAndNumbers || ''}
          onChange={e => onChange('marksAndNumbers', e.target.value || undefined)}
          placeholder="Not found in SI"
          className={inp}
          data-si-field="marksAndNumbers"
        />
      </div>
      {text('specialInstructions', 'Special instructions')}

      <div className={box} data-si-container-lines>
        <div className="flex items-center justify-between mb-1">
          <span className={lbl}>Container lines</span>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange('containerLines', [...lines, blankLine()])}
            className="text-[10px] font-bold text-[#E88B2A] hover:underline disabled:opacity-40"
          >
            + Add line
          </button>
        </div>
        {lines.length === 0 ? (
          <p className="text-[11px] text-[#6E6A64]">No container lines in this SI yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[10px]">
              <thead className="text-[#A8A299]">
                <tr>
                  <th className="text-left font-semibold pr-1">Count</th>
                  <th className="text-left font-semibold pr-1">Size/type</th>
                  <th className="text-left font-semibold pr-1">Container no.</th>
                  <th className="text-left font-semibold pr-1">Seal</th>
                  <th className="text-left font-semibold pr-1">Packages</th>
                  <th className="text-left font-semibold pr-1">Kind</th>
                  <th className="text-left font-semibold pr-1">Gross kg</th>
                  <th className="text-left font-semibold pr-1">CBM</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={i}>
                    <td className="pr-1"><input disabled={disabled} type="number" min={1} value={l.count || ''} onChange={e => setLine(i, { count: Number(e.target.value) || 0 })} className={`${inp} w-12`} /></td>
                    <td className="pr-1"><input disabled={disabled} value={l.sizeType} onChange={e => setLine(i, { sizeType: e.target.value })} className={`${inp} w-16`} /></td>
                    <td className="pr-1"><input disabled={disabled} value={l.containerNumber} onChange={e => setLine(i, { containerNumber: e.target.value.toUpperCase() })} className={`${inp} w-28 font-mono`} /></td>
                    <td className="pr-1"><input disabled={disabled} value={l.sealNumber} onChange={e => setLine(i, { sealNumber: e.target.value.toUpperCase() })} className={`${inp} w-20 font-mono`} /></td>
                    <td className="pr-1"><input disabled={disabled} type="number" min={0} value={l.packages || ''} onChange={e => setLine(i, { packages: Number(e.target.value) || 0 })} className={`${inp} w-16`} /></td>
                    <td className="pr-1"><input disabled={disabled} value={l.packageKind} onChange={e => setLine(i, { packageKind: e.target.value.toUpperCase() })} className={`${inp} w-16`} /></td>
                    <td className="pr-1"><input disabled={disabled} type="number" min={0} value={l.grossKg || ''} onChange={e => setLine(i, { grossKg: Number(e.target.value) || 0 })} className={`${inp} w-20`} /></td>
                    <td className="pr-1"><input disabled={disabled} type="number" min={0} step="0.001" value={l.cbm || ''} onChange={e => setLine(i, { cbm: Number(e.target.value) || 0 })} className={`${inp} w-16`} /></td>
                    <td>
                      <button type="button" disabled={disabled} onClick={() => onChange('containerLines', lines.filter((_, idx) => idx !== i))} className="text-rose-300 hover:underline disabled:opacity-40">Remove</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-[10px] text-[#A8A299]" data-si-line-totals>
              Lines total: {totalPk.toLocaleString('en-US')} packages · {totalKg.toLocaleString('en-US')} kg
              {parsed.grossWeightKg && totalKg > 0 && totalKg !== parsed.grossWeightKg ? ` (the SI gross weight above says ${parsed.grossWeightKg.toLocaleString('en-US')} kg: check)` : ''}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default SiMoreFields;
