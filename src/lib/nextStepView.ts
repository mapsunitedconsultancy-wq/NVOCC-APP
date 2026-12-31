/**
 * Fix 15b S1: what a next step looks like on screen (its type, the dot and the one line). Kept apart from nextStep.ts so
 * the screens can show a step without loading the rules (those load the first time a screen needs them).
 */
import { timeLeftText } from './cutoffBoard';
import type { JobTab } from './jobTab';

const HOUR = 3600000;

export type NextStepKey =
  | 'booking' | 'sailing' | 'si' | 'vgm' | 'dg' | 'sb' | 'gate' | 'doc_check' | 'hbl_draft' | 'hbl_issue' | 'mark_sailed'
  | 'mbl' | 'invoice' | 'payment' | 'arrival_notice' | 'csn' | 'mark_arrived' | 'do' | 'gate_out' | 'empty_return';

export interface NextStep {
  key: NextStepKey;
  /** plain words: "Get the SI", "Issue the HBL MFHBL001" */
  label: string;
  /** when it is due (ms), null when nothing gives a time */
  dueAt: number | null;
  /** how the due time is written: "03-Jan-2027 17:00 IST", "05-Jan-2027"; '' when unknown */
  dueText: string;
  late: boolean;
  /** the screen the button opens (an AppContext view) and its param / job tab */
  openView: string;
  openParam?: string;
  openTab?: JobTab;
  /** the record the step is about (job, HBL, invoice, DO ...) */
  recordId: string;
  /** a step the job page does itself with one tap (the existing dialogs) */
  action?: 'mark_sailed' | 'mark_arrived' | 'invoice_draft';
}

export type StatusDot = 'green' | 'amber' | 'red';
/** Green: nothing due in 48 h. Amber: due within 48 h (or due now). Red: late. */
export function jobStatusDot(step: NextStep | null | undefined, now: Date): StatusDot {
  if (!step) return 'green';
  if (step.late) return 'red';
  if (step.dueAt !== null && step.dueAt - now.getTime() <= 48 * HOUR) return 'amber';
  return 'green';
}

/** "Get the SI — due 03-Jan-2027 17:00 IST (in 1 d 5 h)"; "… (late by 3 h)"; just the label when nothing gives a time. */
export function nextStepLine(step: NextStep, now: Date): string {
  if (step.dueAt === null || !step.dueText) return step.label;
  const left = step.dueAt - now.getTime();
  return `${step.label} — due ${step.dueText} (${left > 0 ? `in ${timeLeftText(left)}` : `late by ${timeLeftText(-left) === 'late' ? '0 m' : timeLeftText(-left)}`})`;
}

/** Sailing Hub: how many of these jobs are late. */
export const lateCount = (steps: Array<NextStep | null | undefined>): number => steps.filter(x => x?.late).length;
