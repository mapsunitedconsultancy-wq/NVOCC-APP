import React from 'react';
import type { LrPrintModel } from '../../../lib/truckingTrips';
import type { HeaderBandModel } from '../../../lib/manifestPrintModels';
import { DocCard, DocFooter, DocHeaderBand, DocStrip } from './ManifestParts';

/** Fix 9 C8: Lorry Receipt (LR / bilty) for a trucking trip. Only what the trip and its job hold; "—" for the rest. */
export const LrPrint: React.FC<{ m: LrPrintModel; header: HeaderBandModel; firm: { registeredAddress?: string; gstin?: string } }> = ({ m, header, firm }) => (
  <div data-doc="lr" className="relative font-sans text-[10px] bg-white text-zinc-950">
    <DocHeaderBand header={header} kicker="TRANSPORT DOCUMENT" title="LORRY RECEIPT (LR / BILTY)" regLine={[firm.registeredAddress, firm.gstin ? `GSTIN ${firm.gstin}` : ''].filter(Boolean).join(' · ')} />
    <DocStrip
      items={[
        { label: 'LR NO', value: m.lrNumber, mono: true },
        { label: 'LR DATE', value: m.lrDate },
        { label: 'TRIP NO', value: m.tripNumber, mono: true },
        { label: 'JOB', value: m.jobRef, mono: true },
      ]}
    />
    <div className="px-6 py-3 space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <DocCard caption="Consignor"><p className="font-bold" data-lr-consignor>{m.consignor}</p></DocCard>
        <DocCard caption="Consignee"><p className="font-bold" data-lr-consignee>{m.consignee}</p></DocCard>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <DocCard caption="From"><p>{m.from}</p></DocCard>
        <DocCard caption="To"><p>{m.to}</p></DocCard>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <DocCard caption="Transporter"><p>{m.transporter}</p></DocCard>
        <DocCard caption="Truck number"><p className="font-mono font-bold">{m.truckNumber}</p></DocCard>
        <DocCard caption="Driver"><p>{m.driver}</p></DocCard>
      </div>
      <table className="w-full border border-zinc-300 text-[10px]" data-lr-cargo>
        <thead className="bg-zinc-100 text-zinc-700">
          <tr>
            <th className="p-1.5 text-left border-r border-zinc-300">Container</th>
            <th className="p-1.5 text-left border-r border-zinc-300">Size / type</th>
            <th className="p-1.5 text-left border-r border-zinc-300">Seal</th>
            <th className="p-1.5 text-left border-r border-zinc-300">Said to contain</th>
            <th className="p-1.5 text-right border-r border-zinc-300">Packages</th>
            <th className="p-1.5 text-right">Weight</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="p-1.5 font-mono font-bold border-r border-zinc-300">{m.containerNumber}</td>
            <td className="p-1.5 font-mono border-r border-zinc-300">{m.sizeType}</td>
            <td className="p-1.5 font-mono border-r border-zinc-300">{m.sealNumber}</td>
            <td className="p-1.5 border-r border-zinc-300">{m.cargo}</td>
            <td className="p-1.5 text-right font-mono border-r border-zinc-300">{m.packages}</td>
            <td className="p-1.5 text-right font-mono">{m.weight}</td>
          </tr>
        </tbody>
      </table>
      <DocCard caption="Freight"><p className="font-bold" data-lr-freight>{m.freight}</p></DocCard>
      <div className="grid grid-cols-3 gap-2 pt-2">
        {['Consignor / shipper', 'Driver', 'Receiver (name, date, stamp)'].map(label => (
          <div key={label} className="border border-zinc-300 rounded h-16 p-1.5 flex items-end">
            <span className="text-[8.5px] text-zinc-500 uppercase tracking-wider">{label}</span>
          </div>
        ))}
      </div>
    </div>
    <DocFooter docId={m.lrNumber} middle="Lorry Receipt" />
  </div>
);

export default LrPrint;
