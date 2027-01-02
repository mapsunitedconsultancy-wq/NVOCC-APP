import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Handshake } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { RateRequestForm } from './RateRequestForm';
import { PickList } from '../../components/common/PickList';
import { customerOptions } from './RateForm';
import { RATE_REQUEST_TABS, liveRateRequests, rateRequestView, rateRequestCounts, rrLabel, askedLines, rateRequestFromQuote, type RateRequestTab } from '../../lib/rateRequest';
import { dateText, isoDateOf, laneText } from '../../lib/tariff';
import { priceLinesFor, priceContextOfQuote, quoteDirection } from '../../lib/priceFinder';
import { rateApprovalNeeded } from '../../lib/flowSettings';
import { takeOpenHint } from '../../lib/openHint';
import { newRecordId } from '../../lib/recordIds';
import { askYesNo } from '../../lib/questionDialog';
import { getSystemDateISO } from '../../utils/systemClock';
import type { SpecialRateRequest } from '../../types';

/**
 * Fix 16 2.2: Commercial > Rate requests. Tabs Pending (drafts, sent to HQ, countered), Approved, Utilised, Rejected, all
 * from the one reader rateRequestView. A request opens pre-filled from the tariff. With "Rate approval needed" OFF (the
 * default) a complete request is approved when it is saved; ON, it goes to HQ. A Customer login never opens this page.
 */
const cell = 'p-2 whitespace-nowrap';

export const RateRequestsPage: React.FC = () => {
  const { srrs, hbls, parties, salesQuotations, tariffRates, customerRates, chargeMaster, currentUser, deleteRateRequest, flowSettings } = useApp();
  const today = getSystemDateISO();
  const blCount = (jid: string) => hbls.filter(h => h.shipmentId === jid && h.status !== 'Cancelled').length;
  const [tab, setTab] = useState<RateRequestTab>('Pending');
  const [party, setParty] = useState('');
  const [open, setOpen] = useState<Partial<SpecialRateRequest> | null>(() => {
    // one-time hint from another screen: "<id>", "new:<partyId>" or "quote:<quoteId>"
    const hint = takeOpenHint('rate_requests') || '';
    if (hint.startsWith('new:')) return { customerId: hint.slice(4) };
    if (hint.startsWith('quote:')) {
      const q = salesQuotations.find(x => x.id === hint.slice(6));
      if (!q) return null;
      const ctx = priceContextOfQuote(q as any, today);
      const lines = priceLinesFor(ctx, { tariffRates, customerRates, chargeMaster, srrs, today });
      return rateRequestFromQuote(q as any, lines, { direction: quoteDirection(q as any), newId: () => newRecordId('rrl'), today, by: currentUser.name, byId: currentUser.id });
    }
    return hint ? srrs.find(r => r.id === hint) || null : null;
  });
  const partyName = (id?: string) => (id ? parties.find(p => p.id === id)?.name || '—' : '');
  const live = useMemo(() => liveRateRequests(srrs), [srrs]);
  const counts = useMemo(() => rateRequestCounts(live, today, blCount), [live, today, hbls]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => live
    .map(r => ({ r, v: rateRequestView(r, today, blCount) }))
    .filter(({ r, v }) => v.tab === tab && (!party || r.customerId === party || r.shipperId === party))
    .sort((a, b) => String(b.r.requestedDate || '').localeCompare(String(a.r.requestedDate || ''))),
  [live, tab, party, today, hbls]); // eslint-disable-line react-hooks/exhaustive-deps
  const people = useMemo(() => customerOptions(parties as any[]), [parties]);
  const needsHq = rateApprovalNeeded(flowSettings);

  if (open) return <div className="p-3 sm:p-4"><RateRequestForm initial={open} onDone={() => setOpen(null)} /></div>;

  return (
    <div className="p-3 sm:p-4 space-y-3" data-rate-requests-page>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-[#F4EFE6] flex items-center gap-2"><Handshake className="w-5 h-5 text-[#E88B2A]" />Rate requests</h2>
          <p className="text-[11px] text-[#A8A299]" data-rr-approval-mode={needsHq ? 'on' : 'off'}>
            {needsHq ? 'Rate approval is on: requests go to HQ; a person with "Approve a rate request" (not the one who asked) approves.' : 'Rate approval is off: a complete request is approved when it is saved. (Settings > Approvals)'}
          </p>
        </div>
        <button type="button" data-rr-new onClick={() => setOpen({})} className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#E88B2A] text-[#0A1628] text-xs font-bold"><Plus className="w-3.5 h-3.5" />New rate request</button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {RATE_REQUEST_TABS.map(t => (
          <button key={t} type="button" data-rr-tab={t} onClick={() => setTab(t)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${tab === t ? 'bg-[#E88B2A] text-[#0A1628] border-[#E88B2A]' : 'border-[#26395A] text-[#A8A299]'}`}>
            {t} <span className="ml-1 font-mono" data-rr-count={t}>{counts[t]}</span>
          </button>
        ))}
        <div className="w-56 ml-auto"><PickList value={party} options={people} onChange={setParty} emptyLabel="Every customer" ariaLabel="Customer filter" /></div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[#26395A]">
        <table className="w-full text-xs">
          <thead className="bg-[#16263F] text-[#A8A299] text-left">
            <tr><th className={cell}>Number</th><th className={cell}>Customer</th><th className={cell}>Lane</th><th className={cell}>Boxes</th><th className={cell}>Lines</th><th className={cell}>Valid</th><th className={cell}>BLs</th><th className={cell}>Status</th><th className={cell} /></tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr><td colSpan={9} className="p-4 text-center text-[#A8A299]" data-rr-empty>
                {tab === 'Pending' ? 'No request waiting. Tap "New rate request", or "Ask HQ" from a quote or a customer\'s page.' : `No ${tab.toLowerCase()} request.`}
              </td></tr>
            )}
            {shown.map(({ r, v }) => (
              <tr key={r.id} className="border-t border-[#26395A] hover:bg-[#16263F] cursor-pointer" data-rr-row={r.id} onClick={() => setOpen(r)}>
                <td className={`${cell} font-mono text-[#E88B2A]`}>{rrLabel(r)}</td>
                <td className={cell}>{partyName(r.customerId) || r.bookingParty || '—'}</td>
                <td className={cell}>{r.pol || r.pod ? laneText(r) : (r.items?.[0] ? `${r.items[0].pol} → ${r.items[0].pod}` : '—')}</td>
                <td className={cell}>{(r.containers || []).map(g => `${g.count}×${g.type}`).join(', ') || '—'}</td>
                <td className={cell}>{askedLines(r).length || r.items?.length || 0}</td>
                <td className={cell}>{dateText(isoDateOf(r.effectFrom))} – {dateText(isoDateOf(r.effectTo))}</td>
                <td className={cell}>{v.usedText || `${r.noOfBlsAgreed || '—'} agreed`}</td>
                <td className={cell}>
                  <span className="px-1.5 py-0.5 rounded bg-[#0A1628] border border-[#26395A] text-[10px]">{r.status === 'Open' ? 'Draft' : r.status}</span>
                  {v.badge && v.badge !== 'Draft' && v.badge !== 'Sent to HQ' && <span className={`ml-1 px-1.5 py-0.5 rounded text-[10px] ${v.badge === 'Expired' ? 'bg-rose-950 text-rose-300' : 'bg-amber-950 text-amber-300'}`} data-rr-badge>{v.badge}</span>}
                  {r.autoApproved && <span className="ml-1 text-[10px] text-[#6E6A64]" title="Approved when saved (rate approval off)">saved</span>}
                </td>
                <td className={cell} onClick={e => e.stopPropagation()}>
                  {(r.status === 'Open' || r.status === 'Countered' || r.status === 'Rejected') && (
                    <button type="button" aria-label="Delete" className="p-1 rounded border border-[#26395A] text-[#A8A299]"
                      onClick={async () => { if (await askYesNo({ title: `Delete ${rrLabel(r)}?`, message: 'It is kept for the audit and no longer shown.', confirmLabel: 'Delete', tone: 'danger' })) deleteRateRequest(r.id); }}>
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default RateRequestsPage;
