/** Fix 14 T1: how a job is named everywhere (screen, message, print, portal): its job number. The reference (a PO or quote number) is a separate field and never stands in for it. */
export const jobNumberOf = (job: { jobNumber?: unknown; id?: unknown } | null | undefined): string => String(job?.jobNumber || job?.id || '').trim();
