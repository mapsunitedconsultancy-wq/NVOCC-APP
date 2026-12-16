/**
 * Round 11c fix 4 (H1): a booking is made before the container is known, so the container number is optional there.
 * It is required only where it is really needed: gate-in / loading, VGM and issuing the HBL (final). A number that IS
 * typed is still checked (ISO 6346) everywhere.
 */
import { validateContainerNo } from './iso6346';

export type ContainerStage = 'gate-in' | 'VGM' | 'HBL issue';

export const isBlankContainer = (n?: string | null): boolean => !String(n ?? '').trim();

/** Check for the booking wizard: a blank row is fine (not known yet); a typed number must pass ISO 6346. */
export function bookingContainerCheck(n?: string | null): { isValid: boolean; blank: boolean; message: string } {
  if (isBlankContainer(n)) return { isValid: true, blank: true, message: 'Not known yet. Add it before gate-in, VGM or issuing the HBL.' };
  const r = validateContainerNo(String(n));
  return { isValid: r.valid, blank: false, message: r.message };
}

/** How many of these container rows still have no number. */
export function blankContainerCount(containers: Array<{ containerNumber?: string | null }> | undefined | null): number {
  return (containers || []).filter(c => isBlankContainer(c?.containerNumber)).length;
}

/** The clear message shown where a container number is really needed. */
export function containerNeededMessage(stage: ContainerStage, count = 1): string {
  const what = count > 1 ? `${count} containers have no number yet` : 'The container has no number yet';
  if (stage === 'gate-in') return `${what}. Enter the container number(s) on the job before gate-in or loading.`;
  if (stage === 'VGM') return 'Enter the container number first. A VGM is filed for one container at a time.';
  return `${what}. Enter the container number(s) before issuing the HBL (final).`;
}
