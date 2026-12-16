import { containerNeededMessage } from './containerRequired';
/**
 * Round 10: required-field checks for the HBL form, shared by "Continue", the step tabs and the Issue buttons.
 * (Same idea as the booking wizard: a step can only be passed when its required fields are filled and valid.)
 */
export interface HblFormFacts {
  shipperName: string;
  consigneeText: string;
  polCode: string;
  podCode: string;
  fpodCode: string;
  vesselName: string;
  voyageNumber: string;
  containerCount: number;
  /** container numbers (or '(blank)') that fail the ISO 6346 check */
  invalidContainerNumbers: string[];
  /** H1: container rows with no number yet. A draft may have them; issuing the HBL (final) may not. */
  blankContainerCount?: number;
  totalCbm: number;
  cargoDescription: string;
  hasDestinationAgent: boolean;
  placeOfDelivery: string;
}

export function hblStepProblem(n: number, f: HblFormFacts): string | null {
  if (n === 1) {
    if (!f.shipperName.trim()) return 'Enter the Shipper in step 1.';
    if (!f.consigneeText.trim()) return 'Enter the Consignee in step 1.';
    if (!f.polCode.trim() || !f.podCode.trim() || !f.fpodCode.trim()) return 'Select the Port of Loading, Port of Discharge and Final Destination in step 1.';
    if (!f.vesselName.trim() || !f.voyageNumber.trim()) return 'Enter the vessel name and voyage number in step 1.';
  }
  if (n === 2) {
    if (f.containerCount === 0) return 'Add at least one container in step 2.';
    if (f.invalidContainerNumbers.length > 0) return `Fix the container number(s) in step 2: ${f.invalidContainerNumbers.join(', ')}.`;
    if (!(f.totalCbm > 0)) return 'Enter the measurement (CBM) for the containers in step 2.';
    if (!f.cargoDescription.trim()) return 'Enter the cargo description in step 2.';
  }
  return null;
}

/** First problem that stops the HBL being issued (steps 1 and 2, destination agent, place of delivery), or null. */
export function hblIssueProblem(f: HblFormFacts): string | null {
  return (
    hblStepProblem(1, f) ||
    hblStepProblem(2, f) ||
    ((f.blankContainerCount || 0) > 0 ? containerNeededMessage('HBL issue', f.blankContainerCount) : null) ||
    (!f.hasDestinationAgent ? 'Select a Delivery / Destination Agent in step 1 before issuing.' : null) ||
    (!f.placeOfDelivery.trim() ? 'Specify the Place of Delivery before issuing.' : null)
  );
}

/**
 * Which step the user may land on when clicking a step tab. Going back is always allowed;
 * going forward stops at the first step (from the current one) that has a problem.
 */
export function resolveHblStepJump(
  current: number,
  target: number,
  problemFor: (n: number) => string | null
): { step: number; problem: string | null } {
  if (target <= current) return { step: target, problem: null };
  for (let n = current; n < target; n++) {
    const problem = problemFor(n);
    if (problem) return { step: n, problem };
  }
  return { step: target, problem: null };
}
