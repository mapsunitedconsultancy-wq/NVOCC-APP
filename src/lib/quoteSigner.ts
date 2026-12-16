/**
 * Round 11c fix 4 (E4): who signs a printed quote. The logged-in person's real name and designation, never a role label
 * ("Super Admin"), never the first user in the list, and never a designation the app made up for a role
 * ("Managing Director / Super Admin"). A value that is only such a label counts as "not entered" and is left out.
 */
const LABELS = new Set([
  'super admin', 'superadmin', 'admin', 'operations', 'finance', 'sales', 'customer', 'customer portal', 'staff', 'team member',
  'authorized signatory', 'authorised signatory', 'managing director / super admin', 'head of port operations', 'financial controller',
  'sales manager', 'operations head', 'finance controller', 'general', 'management',
]);

const clean = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();

/** The text, or '' when it is only a role label. */
export function realSignerText(v: unknown): string {
  const t = clean(v);
  return t && !LABELS.has(t.toLowerCase()) ? t : '';
}

/** The signer of a quote: its own saved signer first, else the logged-in person. Either part may be blank. */
export function quoteSigner(
  quote: { signatoryName?: string; signatoryRole?: string } | null | undefined,
  user: { name?: string; title?: string } | null | undefined
): { name: string; designation: string } {
  return {
    name: realSignerText(quote?.signatoryName) || realSignerText(user?.name),
    designation: realSignerText(quote?.signatoryRole) || realSignerText(user?.title),
  };
}
