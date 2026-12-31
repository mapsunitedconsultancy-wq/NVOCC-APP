/**
 * Fix 15b F4: built only when "Copy morning summary" is tapped: the text is copied and the existing WhatsApp draft
 * window opens with it (Save draft / Open WhatsApp log it in the Communication Hub, as every draft). Nothing sends.
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { WhatsAppPreviewModal } from '../../components/common/WhatsAppPreviewModal';
import { arrivingSoon, morningSummary } from '../../lib/morningSummary';
import type { TodayCard } from '../../lib/todayView';
import { useNextSteps } from '../../lib/useNextSteps';
import { useUnbilled } from '../../lib/useUnbilled';
import { useJobTracking } from '../../lib/useJobTracking';
import { usePermission } from '../../utils/usePermission';
import { copyText, COPY_REFUSED } from '../../lib/copyText';

const MorningSummaryDraft: React.FC<{ cards: TodayCard[]; now: Date; onClose: () => void }> = ({ cards, now, onClose }) => {
  const { firmDetails, shipments, showToast } = useApp();
  const perm = usePermission();
  const withMoney = perm.can('finance.view');
  const { steps } = useNextSteps();
  const { data: unbilled } = useUnbilled(withMoney, { toBillOnly: true });
  const { trackingOf } = useJobTracking();
  const ready = Boolean(steps) && (!withMoney || Boolean(unbilled));
  const text = useMemo(() => {
    if (!ready) return '';
    const late = (shipments || []).filter(j => !(j as any).deleted_at && steps!.get(j.id)?.late).map(j => j.id);
    return morningSummary({
      company: String(firmDetails?.tradeName || firmDetails?.legalName || ''), now, cards,
      arrivals: arrivingSoon(shipments as any[], now, j => trackingOf(j as any).status), lateJobs: late,
      unbilled: withMoney && unbilled ? { count: unbilled.lines.length, toBillINR: unbilled.toBillINR } : null, withMoney,
    });
  }, [ready, shipments, steps, firmDetails, now, cards, trackingOf, withMoney, unbilled]);
  const copied = useRef(false);
  useEffect(() => {
    if (!text || copied.current) return;
    copied.current = true;
    copyText(text).then(ok => showToast(ok ? 'success' : 'info', ok ? 'Morning summary copied' : 'Not copied', ok ? 'Paste it in your team group, or check it below. Nothing was sent.' : COPY_REFUSED));
  }, [text, showToast]);
  if (!text) return <span className="text-[11px] text-[#A8A299]">Reading today's work…</span>;
  return <WhatsAppPreviewModal isOpen onClose={onClose} recipientName="Morning summary" defaultMessage={text} />;
};

export default MorningSummaryDraft;
