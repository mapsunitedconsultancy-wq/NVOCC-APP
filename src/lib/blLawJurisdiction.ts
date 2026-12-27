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

/**
 * Fix 11 H2: the short jurisdiction line for an invoice, from the company's own city / state (the B/L clause above
 * talks about "this Bill of Lading", so it is not printed on an invoice). No city or state: the seller's registered office.
 */
export function invoiceJurisdictionText(firm?: { city?: string; state?: string } | null): string {
  const seat = [String(firm?.city || '').trim(), String(firm?.state || '').trim()].filter(Boolean).join(', ');
  return seat ? `Subject to the jurisdiction of the courts at ${seat}.` : "All disputes subject to the jurisdiction of the seller's registered office.";
}
