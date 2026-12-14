/**
 * A quote "already has a booking" when it carries a booking id, or when a live (not cancelled) job was created
 * from it (the job's reference number is the quote number). "+ Book" is only offered when this is false.
 */
export function quoteHasBooking(
  quote: { quoteNumber: string; bookingCreatedId?: string },
  shipments: Array<{ referenceNo?: string; status?: string }>
): boolean {
  if ((quote.bookingCreatedId || '').trim()) return true;
  const qn = (quote.quoteNumber || '').trim().toUpperCase();
  if (!qn) return false;
  return shipments.some(s => s.status !== 'cancelled' && (s.referenceNo || '').trim().toUpperCase() === qn);
}
