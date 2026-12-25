/**
 * Fix 10 C9: the Bill of Lading governing-law / jurisdiction clause follows the COMPANY'S OWN state,
 * not a hardcoded "Courts in Gujarat". A company can still type its own clause in Settings > Branding;
 * when it hasn't, this builds the clause from the firm's city/state.
 */
export function lawJurisdictionClause(firm?: { city?: string; state?: string } | null): string {
  const city = String(firm?.city || '').trim();
  const state = String(firm?.state || '').trim();
  const seat = [city, state].filter(Boolean).join(', ') || "the carrier's registered office";
  return `The Contract evidenced by or contained in this Bill of Lading shall be governed by the laws of India and any claim or dispute arising hereunder shall be subject to the exclusive jurisdiction of the Courts at ${seat}, India.`;
}

/** The clause to print: the company's edited text when set, else the state-derived clause. */
export function effectiveLawJurisdiction(firm?: { city?: string; state?: string; lawJurisdiction?: string } | null): string {
  const typed = String((firm as any)?.lawJurisdiction || '').trim();
  return typed || lawJurisdictionClause(firm);
}
