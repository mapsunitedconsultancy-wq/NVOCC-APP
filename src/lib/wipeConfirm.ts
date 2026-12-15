/**
 * "Wipe Sample Demo Data" exists only to clear the built-in SAMPLE records of the demo company
 * (demo logins and accounts on the demo company). Every other company has no sample data, only its own
 * real records, so the wipe is hidden for them on screen and refused in the data layer.
 */
export function isWipeAvailable(isNewCompanyWorkspace: boolean): boolean {
  return !isNewCompanyWorkspace;
}

/**
 * Round 10: the word the user must type before "Wipe Sample Demo Data" deletes anything.
 * It is checked on the screen AND again in the data layer, so no other button can skip it.
 * The wipe only ever clears the signed-in company's own workspace.
 */
export const WIPE_CONFIRM_WORD = 'WIPE';

export function isWipeConfirmed(typed: string | null | undefined, companyName?: string | null): boolean {
  const t = String(typed || '').trim();
  if (!t) return false;
  if (t.toUpperCase() === WIPE_CONFIRM_WORD) return true;
  const name = String(companyName || '').trim();
  return name !== '' && t.toLowerCase() === name.toLowerCase();
}
