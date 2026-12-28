import { jobNumberOf } from '../../lib/jobNumber';
import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import type { Shipment } from '../../types';
import { AiReadButton, type AcceptedRead } from './AiReadButton';
import { Modal } from './Modal';
import { ShipperMessagesModal } from './ShipperMessagesModal';
import { bookingReadToShipmentPrefill, bookingUpdateDiff, buildReadRecord, filledFromText, latestBookingRead, readFileToVault, sailingCutoffUpdates, type BookingDiffRow, type ShipmentPrefill } from '../../lib/aiRead';
import { buildCutoffChangedMessages } from '../../lib/cutoffBoard';
import { useCutoffBoard } from '../../lib/useCutoffBoard';
import { effectiveTemplates } from '../../lib/waTemplates';
import { findJobSailing } from '../../lib/sailingKey';
import { getAllPorts } from '../../lib/portList';
import { validateCutoffsBeforeEtd } from '../../lib/time';
import { formatSystemTimestamp } from '../../utils/systemClock';

/**
 * Fix 13 A4: "Read the line's booking update" on an existing job. Shows "line says / job has"; only the ticked rows are
 * changed. When the vessel's own cut-offs differ, it offers to update them, then to tell the shippers on that vessel.
 */
export const BookingUpdatePanel: React.FC<{ shipment: Shipment; onBookingConfirmation?: () => void }> = ({ shipment, onBookingConfirmation }) => {
  const { parties, customPorts, sailings, updateShipment, updateSailing, addAiRead, addDocument, aiReads, addAuditLog, showToast, currentUser, waTemplates, firmDetails } = useApp();
  const { board } = useCutoffBoard();
  const [open, setOpen] = useState<null | { read: AcceptedRead; prefill: ShipmentPrefill; rows: BookingDiffRow[] }>(null);
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [after, setAfter] = useState<null | { prefill: ShipmentPrefill; source: string }>(null);
  const [sailingDone, setSailingDone] = useState('');
  const [tell, setTell] = useState(false);
  const ports = getAllPorts(customPorts);
  const last = latestBookingRead(aiReads, shipment.id);

  const accepted = (read: AcceptedRead) => {
    const prefill = bookingReadToShipmentPrefill(read.fields, { parties, ports });
    const rows = bookingUpdateDiff(shipment, prefill, { parties, ports });
    setTicked(Object.fromEntries(rows.filter(r => r.updates).map(r => [r.key, true])));
    setSailingDone('');
    setOpen({ read, prefill, rows });
  };

  const apply = () => {
    if (!open) return;
    const rows = open.rows.filter(r => r.updates && ticked[r.key]);
    const updates = Object.assign({}, ...rows.map(r => r.updates)) as Partial<Shipment>;
    if (rows.length) {
      const wrong = validateCutoffsBeforeEtd(updates.etd || shipment.etd, { cyCutoff: updates.cyCutoff ?? shipment.cyCutoff, siCutoff: updates.siCutoff ?? shipment.siCutoff, vgmCutoff: updates.vgmCutoff ?? shipment.vgmCutoff, docCutoff: updates.docCutoff ?? shipment.docCutoff });
      if (wrong.length) { showToast('error', 'Not changed', `${wrong[0]}. Untick that row, or tick the new ETD too.`); return; }
      if (updateShipment(shipment.id, updates) === false) return;
      addAuditLog("Updated from the line's booking", 'Shipments', shipment.id, `${rows.map(r => r.label).join(', ')} changed from ${open.read.source}, accepted by ${currentUser.name}.`, rows.map(r => `${r.label}: ${r.jobHas}`).join('; '), rows.map(r => `${r.label}: ${r.lineSays}`).join('; '));
    }
    const doc = readFileToVault(open.read, shipment.id, currentUser.name, formatSystemTimestamp());
    if (doc) addDocument(doc);
    addAiRead(buildReadRecord('booking_confirmation', open.read.fields, { method: open.read.method, source: open.read.source, shipmentId: shipment.id, ...(doc ? { documentId: doc.id } : {}) }));
    showToast('success', rows.length ? `${rows.length} field${rows.length === 1 ? '' : 's'} changed from the line's booking` : 'Nothing changed', rows.length ? `Job ${jobNumberOf(shipment)} is up to date.` : 'The reading is kept for the document check.');
    setAfter({ prefill: open.prefill, source: open.read.source });
    setOpen(null);
  };

  const sailing = findJobSailing(shipment as any, sailings);
  const cut = after && sailing ? sailingCutoffUpdates(sailing, after.prefill) : null;
  const updateVessel = () => {
    if (!sailing || !cut || !after) return;
    const ok = updateSailing(sailing.id, cut.updates, { source: `line booking ${after.prefill.bookingNo || shipment.bookingNo || after.source}` });
    if (!ok) return;
    setSailingDone(sailing.id);
    showToast('success', "Vessel's cut-offs updated", `${cut.changes.map(c => c.label).join(', ')} changed on ${sailing.vesselName} ${sailing.voyageNo}.`);
  };
  const vessel = board.find(v => v.sailingId && v.sailingId === sailingDone);
  const messages = tell && vessel ? buildCutoffChangedMessages(vessel, parties, effectiveTemplates(waTemplates), firmDetails.tradeName || firmDetails.legalName || '') : [];
  const link = 'px-3 py-1.5 min-h-9 rounded-lg text-xs font-bold';

  return (
    <div className="space-y-2 text-xs min-w-0" data-booking-update>
      {last && <p className="text-[11px] text-emerald-300" data-filled-from>{filledFromText(last)}</p>}
      <AiReadButton docKind="booking_confirmation" label="Read the line's booking update" module="bookings" recordId={shipment.id} onAccepted={accepted} />
      {after && cut && (
        <div className="p-2.5 rounded-lg border border-amber-700 bg-amber-950/40 space-y-2" data-vessel-cutoffs>
          <p className="text-amber-200">The vessel's cut-offs differ from the line's booking: {cut.changes.map(c => `${c.label} ${c.from} → ${c.to}`).join('; ')}.</p>
          <button type="button" onClick={updateVessel} className={`${link} bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628]`}>Update the vessel's cut-offs</button>
        </div>
      )}
      {sailingDone && vessel && vessel.changes.length > 0 && (
        <button type="button" onClick={() => setTell(true)} className={`${link} bg-emerald-950/60 text-emerald-300 border border-emerald-800`}>Tell the shippers on this vessel ({vessel.total} job{vessel.total === 1 ? '' : 's'})</button>
      )}
      {(after || last) && onBookingConfirmation && (
        <button type="button" onClick={onBookingConfirmation} className={`${link} bg-[#16263F] text-[#F4EFE6] border border-[#26395A]`}>Send booking confirmation to the shipper?</button>
      )}
      {tell && <ShipperMessagesModal title={`New cut-offs: ${vessel?.vesselName || ''} ${vessel?.voyageNo || ''}`} messages={messages} onClose={() => setTell(false)} />}
      {open && (
        <Modal isOpen onClose={() => setOpen(null)} title="Line's booking update" subtitle={`${open.read.source} · tick what to change on ${jobNumberOf(shipment)}`} maxWidth="2xl">
          <div className="space-y-3 text-xs">
            {open.rows.length === 0 ? <p className="p-3 text-emerald-300">Nothing differs: the job already says what the line's booking says.</p> : (
              <div className="overflow-x-auto border border-[#26395A] rounded-lg">
                <table className="w-full text-left min-w-[30rem]" data-booking-diff>
                  <thead className="bg-[#16263F] text-[#A8A299]"><tr><th className="p-2 w-10"></th><th className="p-2">Field</th><th className="p-2">Line says</th><th className="p-2">Job has</th></tr></thead>
                  <tbody>
                    {open.rows.map(r => (
                      <tr key={r.key} className="border-t border-[#1C2D4A] align-top">
                        <td className="p-2">{r.updates && <input type="checkbox" className="w-4 h-4" aria-label={`Change ${r.label}`} checked={Boolean(ticked[r.key])} onChange={e => setTicked(p => ({ ...p, [r.key]: e.target.checked }))} />}</td>
                        <td className="p-2 font-semibold text-[#F4EFE6]">{r.label}</td>
                        <td className="p-2 text-emerald-300 break-words">{r.lineSays}{r.note && <span className="block text-[10px] text-amber-300">{r.note}</span>}</td>
                        <td className="p-2 text-[#A8A299] break-words">{r.jobHas}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {open.prefill.notes.map(n => <p key={n} className="text-[11px] text-amber-300">{n}</p>)}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setOpen(null)} className={`${link} bg-[#16263F] text-[#A8A299]`}>Cancel</button>
              <button type="button" onClick={apply} className={`${link} bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628]`}>{open.rows.some(r => r.updates && ticked[r.key]) ? `Change ${open.rows.filter(r => r.updates && ticked[r.key]).length} ticked` : 'Keep the reading'}</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
