import React, { useMemo } from 'react';
import { useApp } from '../../../context/AppContext';
import { bookingConfirmationView, type BookingConfirmationModel } from '../../../lib/bookingConfirmation';
import type { HeaderBandModel } from '../../../lib/manifestPrintModels';
import { DocCard, DocFooter, DocHeaderBand, DocStrip } from './ManifestParts';

interface FirmBits { registeredAddress?: string; gstin?: string; mtoRegistrationNumber?: string; companyName: string; letterheadUrl?: string; signatureUrl?: string; sealUrl?: string }

/** Fix 13 D1: the company's own Booking Confirmation. The view decides every value; this only lays it out on A4. */
export const BookingConfirmationSheet: React.FC<{ m: BookingConfirmationModel; header: HeaderBandModel; firm: FirmBits }> = ({ m, header, firm }) => (
  <div data-doc="booking-confirmation" className="relative font-sans text-[10px] bg-white text-zinc-950">
    {firm.letterheadUrl && <div className="px-6 pt-3 pb-2 flex justify-center bg-white"><img src={firm.letterheadUrl} alt="Letterhead" className="max-h-16 w-full object-contain" crossOrigin="anonymous" /></div>}
    <DocHeaderBand header={header} kicker="Export · Import" title="BOOKING CONFIRMATION" regLine={[firm.gstin ? `GSTIN ${firm.gstin}` : '', firm.mtoRegistrationNumber ? `MTO Reg. No. ${firm.mtoRegistrationNumber}` : ''].filter(Boolean).join(' · ')} />
    <DocStrip items={[{ label: 'LINE BOOKING NO', value: m.bookingNo, mono: true }, { label: 'OUR JOB NO', value: m.jobNo, mono: true }, { label: 'BOOKING DATE', value: m.bookingDate }]} />
    <div className="px-6 py-3 space-y-2">
      {firm.registeredAddress && <p className="text-[8.5px] text-zinc-600">{firm.registeredAddress}</p>}
      <div className="grid grid-cols-2 gap-2">
        <DocCard caption="Shipper"><p className="font-bold" data-bc-shipper>{m.shipperName}</p><p className="whitespace-pre-line text-zinc-700">{m.shipperAddress || '—'}</p></DocCard>
        <DocCard caption="Vessel / voyage"><p className="font-bold text-[12px]" data-bc-vessel>{m.vesselVoyage}</p><p className="text-zinc-700">{m.carrier}{m.service !== '—' ? ` · ${m.service}` : ''}</p>
          <p className="mt-1">ETD <strong>{m.etd}</strong> · ETA <strong>{m.eta}</strong> · Transit <strong>{m.transit}</strong></p></DocCard>
      </div>
      <div className="grid grid-cols-4 gap-2">
        <DocCard caption="Place of receipt"><p>{m.placeOfReceipt}</p></DocCard>
        <DocCard caption="Port of loading"><p className="font-bold">{m.pol}</p></DocCard>
        <DocCard caption="Port of discharge"><p className="font-bold">{m.pod}</p></DocCard>
        <DocCard caption="Final destination"><p>{m.fpod}</p></DocCard>
      </div>
      <table data-doc-block className="w-full border border-zinc-300 text-[10px]" data-bc-equipment>
        <thead className="bg-zinc-100 text-zinc-700"><tr><th className="p-1.5 text-left border-r border-zinc-300">Container size / type</th><th className="p-1.5 text-right border-r border-zinc-300 w-16">Count</th><th className="p-1.5 text-left">Container numbers</th></tr></thead>
        <tbody>
          {m.equipment.map(e => <tr key={e.type} className="border-t border-zinc-300"><td className="p-1.5 border-r border-zinc-300 font-bold">{e.type}</td><td className="p-1.5 border-r border-zinc-300 text-right font-bold">{e.count}</td><td className="p-1.5 font-mono break-words">{e.boxes || '—'}</td></tr>)}
          {!m.equipment.length && <tr className="border-t border-zinc-300"><td className="p-1.5" colSpan={3}>—</td></tr>}
        </tbody>
      </table>
      <div className="grid grid-cols-3 gap-2">
        <DocCard caption="Commodity" className="col-span-2"><p className="whitespace-pre-line">{m.commodity}</p>{m.hazardous && <p className="font-bold text-rose-700">{m.hazardous}</p>}</DocCard>
        <DocCard caption="HS code"><p className="font-mono">{m.hsCode}</p></DocCard>
      </div>
      <div data-doc-block className="border-2 border-zinc-800 rounded" data-bc-cutoffs>
        <div className="doc-navy px-2.5 py-1 text-[8.5px] font-bold uppercase tracking-[0.16em]"><span className="doc-amber">Cut-offs (India time)</span></div>
        <div className="grid grid-cols-4 divide-x divide-zinc-300">
          {m.cutoffs.map(c => <div key={c.field} className="p-2"><p className="text-[8.5px] font-bold uppercase text-zinc-600">{c.label}</p><p className="font-bold text-[10.5px]" data-bc-cutoff={c.field}>{c.text}</p></div>)}
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <DocCard caption="Empty pick-up depot"><p>{m.emptyDepot}</p><p className="text-zinc-600">Valid till {m.emptyValidTill}</p></DocCard>
        <DocCard caption="Gate-in terminal"><p>{m.gateInTerminal}</p></DocCard>
        <DocCard caption="Free days"><p>At loading port: <strong data-bc-free-pol>{m.freeDaysPol}</strong></p><p>At discharge port: <strong data-bc-free-pod>{m.freeDaysPod}</strong></p></DocCard>
      </div>
      <DocCard caption="Remarks"><p className="whitespace-pre-line">{m.remarks}</p></DocCard>
      <DocCard caption="Notes"><p className="whitespace-pre-line" data-bc-notes>{m.notes}</p></DocCard>
      <div data-doc-block className="flex justify-between items-end pt-2">
        <p className="text-[8.5px] text-zinc-600">{m.generatedLine}</p>
        <div className="text-right" data-bc-signature>
          <p className="font-bold">For {firm.companyName || '—'}</p>
          <div className="h-12 flex items-end justify-end gap-2">
            {firm.sealUrl && <img src={firm.sealUrl} alt="Company seal" className="h-11 object-contain" crossOrigin="anonymous" />}
            {firm.signatureUrl && <img src={firm.signatureUrl} alt="Signature" className="h-9 object-contain" crossOrigin="anonymous" />}
          </div>
          <p className="border-t border-zinc-400 text-[8.5px] text-zinc-600 pt-0.5">Authorised signatory</p>
        </div>
      </div>
    </div>
    <DocFooter docId={m.docId} middle="Booking Confirmation" />
  </div>
);

/** The live job, so the sheet always shows what the job and its vessel say now. */
export const BookingConfirmationPrint: React.FC<{ jobId: string; header: HeaderBandModel; firm: FirmBits }> = ({ jobId, header, firm }) => {
  const { shipments, sailings, managedContainers, ddTariffs, parties, firmDetails, currentUser } = useApp();
  const job = shipments.find(x => x.id === jobId);
  const m = useMemo(() => (job ? bookingConfirmationView(job, { sailings, managedContainers, ddTariffs, parties, firm: firmDetails as any, userName: currentUser.name }) : null), [job, sailings, managedContainers, ddTariffs, parties, firmDetails, currentUser.name]);
  return m ? <BookingConfirmationSheet m={m} header={header} firm={firm} /> : <p className="p-6">This job was not found.</p>;
};
export default BookingConfirmationPrint;
