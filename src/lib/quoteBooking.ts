/**
 * A quote "already has a booking" when it carries a booking id, or when a live (not cancelled) job was created
 * from it (the job's reference number is the quote number). "+ Book" is only offered when this is false.
 */
export function quoteHasBooking(
  quote: { quoteNumber: string; bookingCreatedId?: string },
  shipments: Array<{ id?: string; referenceNo?: string; status?: string; deletedAt?: string; deleted_at?: string }>
): boolean {
  const live = (s: { status?: string; deletedAt?: string; deleted_at?: string }) => s.status !== 'cancelled' && !s.deletedAt && !s.deleted_at;
  // Fix 11 D1: a booking id counts only while that job still exists, is live and is not cancelled
  const bid = (quote.bookingCreatedId || '').trim();
  if (bid && shipments.some(s => String(s.id || '') === bid && live(s))) return true;
  const qn = (quote.quoteNumber || '').trim().toUpperCase();
  if (!qn) return false;
  return shipments.some(s => live(s) && (s.referenceNo || '').trim().toUpperCase() === qn);
}

/**
 * Fix 11 D1: the quotes the KPI report counts, from the quote pipeline (salesQuotations): won = stage Won or a live
 * booking made from it.
 */
export function kpiQuoteRows(
  quotes: Array<{ quoteNumber: string; bookingCreatedId?: string; stage?: string; issueDate?: string; createdAt?: string; customerName?: string; deletedAt?: string }>,
  shipments: Array<{ id?: string; referenceNo?: string; status?: string; deletedAt?: string; deleted_at?: string }>
): Array<{ createdDate: string; customerName: string; status: string }> {
  return (quotes || [])
    .filter(q => q && !q.deletedAt)
    .map(q => ({
      createdDate: String(q.issueDate || q.createdAt || ''),
      customerName: String(q.customerName || ''),
      status: q.stage === 'Won' || quoteHasBooking(q, shipments) ? 'Accepted' : String(q.stage || ''),
    }));
}
