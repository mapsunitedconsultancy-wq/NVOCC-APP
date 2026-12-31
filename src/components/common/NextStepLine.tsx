/**
 * Fix 15b S1: the one "Next step" line of a job (job page), and the green / amber / red dot (Shipments list, Sailing Hub).
 * Only shows what nextStep.ts worked out; the button opens exactly that screen and record.
 */
import React from 'react';
import { jobStatusDot, nextStepLine, type NextStep, type StatusDot as Dot } from '../../lib/nextStepView';

const DOT: Record<Dot, string> = { green: 'bg-emerald-500', amber: 'bg-amber-400', red: 'bg-rose-500' };
const DOT_WORD: Record<Dot, string> = { green: 'Nothing due in 48 hours', amber: 'Due within 48 hours', red: 'Late' };

export const StatusDot: React.FC<{ step: NextStep | null | undefined; now: Date }> = ({ step, now }) => {
  const d = jobStatusDot(step, now);
  return <span data-status-dot={d} role="img" aria-label={DOT_WORD[d]} title={DOT_WORD[d]} className={`inline-block w-2.5 h-2.5 rounded-full shrink-0 ${DOT[d]}`} />;
};

/** The button word of a step: the one-tap ones say what they do, the rest open the screen. */
export const stepButtonLabel = (step: NextStep): string =>
  step.action === 'mark_sailed' ? 'Mark sailed' : step.action === 'mark_arrived' ? 'Mark arrived' : step.action === 'invoice_draft' ? 'Make invoice' : 'Open';

export const NextStepLine: React.FC<{
  step: NextStep | null;
  now: Date;
  loading?: boolean;
  failed?: boolean;
  onOpen: (step: NextStep) => void;
  /** F1: "Not yet" on a Mark sailed / Mark arrived step (hides the one-tap button until tomorrow) */
  onNotYet?: () => void;
  /** F1: the person said "Not yet" today: the line stays, the one-tap button does not */
  snoozed?: boolean;
}> = ({ step, now, loading, failed, onOpen, onNotYet, snoozed }) => {
  if (failed) return <p data-next-step-error className="text-[10px] text-[#A8A299]">Couldn't load next step.</p>;
  if (loading) return null;
  const box = 'flex flex-wrap items-center gap-2 rounded-lg border border-[#26395A] bg-[#0F1D33] px-3 py-2 text-xs';
  if (!step) {
    return (
      <div data-next-step="none" className={box}>
        <StatusDot step={null} now={now} />
        <span className="text-[#A8A299]">Next step: nothing left to do on this job.</span>
      </div>
    );
  }
  const oneTap = step.action === 'mark_sailed' || step.action === 'mark_arrived';
  const showButton = !(oneTap && snoozed);
  return (
    <div data-next-step={step.key} className={box}>
      <StatusDot step={step} now={now} />
      <span className="min-w-0 flex-1 text-[#F4EFE6]">
        <span className="font-bold text-[#A8A299]">Next step: </span>
        <span className={step.late ? 'text-rose-300 font-semibold' : ''}>{nextStepLine(step, now)}</span>
      </span>
      {showButton && (
        <button type="button" data-next-step-open onClick={() => onOpen(step)}
          className="min-h-[32px] px-3 py-1 rounded-md bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold">
          {stepButtonLabel(step)}
        </button>
      )}
      {oneTap && !snoozed && onNotYet && (
        <button type="button" data-next-step-not-yet onClick={onNotYet}
          className="min-h-[32px] px-3 py-1 rounded-md border border-[#26395A] bg-[#16263F] text-[#A8A299] hover:text-[#F4EFE6]">
          Not yet
        </button>
      )}
    </div>
  );
};
