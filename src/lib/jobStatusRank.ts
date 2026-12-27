/**
 * Fix 11 C1 / C3: the order of job statuses, in one place. Every "is this job before sailing?", "has it arrived?"
 * and "may the status move to X?" question uses this rank, on the status the screens SHOW (effectiveJobStatus).
 *
 * The values are the stored job statuses (types/index.ts). cancelled and delayed are not steps, so they have no rank.
 */
export const STATUS_RANK: Record<string, number> = {
  draft: 0, booked: 1, pickup_scheduled: 2, at_cfs: 3, customs_cleared: 4, at_port: 5, loaded: 6,
  on_vessel: 7, sailed: 8, transhipment: 9, discharged: 10, destination_cfs: 11, delivered: 12,
};

/** The rank of a status; -1 when it is not a step (cancelled, delayed, unknown). */
export function statusRank(status: unknown): number {
  const r = STATUS_RANK[String(status ?? '').trim().toLowerCase()];
  return r === undefined ? -1 : r;
}

/** Fix 11 C1: the ONE "before sailing" rule: a step ranked below sailed (draft, booked, pickup ... on vessel). */
export function isPreSailStatus(status: unknown): boolean {
  const r = statusRank(status);
  return r >= 0 && r < STATUS_RANK.sailed;
}

/** Has arrived at the port of discharge (discharged, DO issued, delivered). */
export function isArrivedStatus(status: unknown): boolean {
  return statusRank(status) >= STATUS_RANK.discharged;
}
