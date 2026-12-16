/**
 * Round 11c: the EGM module creates, files and amends filings on its own, so the
 * page that owns the list compares the old and new lists and writes one audit entry
 * per real change (draft created, filed with IEM, amended). Pure and deterministic,
 * so the same change is never logged twice.
 */
import type { EgmFiling } from '../egm-filing/types';

export interface EgmAuditEntry {
  /** Stable id so a repeated render cannot log the same event twice. */
  eventId: string;
  action: string;
  entityId: string;
  details: string;
}

export function egmAuditEntries(prev: EgmFiling[], next: EgmFiling[]): EgmAuditEntry[] {
  const before = new Map(prev.map(f => [f.id, f]));
  const out: EgmAuditEntry[] = [];
  for (const f of next) {
    const old = before.get(f.id);
    const label = f.vesselVoyage || `${f.vesselName} ${f.voyageNumber}`.trim() || f.id;
    if (!old) {
      out.push({
        eventId: `audit-egm-draft-${f.id}`,
        action: 'Created EGM Draft',
        entityId: label,
        details: `EGM draft created for ${label} (${f.hblCount} HBL, ${f.containerCount} container)`,
      });
      continue;
    }
    if (old.status !== 'Filed' && f.status === 'Filed') {
      out.push({
        eventId: `audit-egm-filed-${f.id}-${f.iemNumber || 'iem'}`,
        action: 'Filed EGM to ICEGATE',
        entityId: label,
        details: `EGM for ${label} filed with IEM ${f.iemNumber || '—'}`,
      });
    }
    if ((f.amendments?.length || 0) > (old.amendments?.length || 0)) {
      const a = f.amendments[0];
      out.push({
        eventId: `audit-egm-amend-${f.id}-${a?.id || f.amendments.length}`,
        action: 'Amended EGM',
        entityId: label,
        details: `Supplementary EGM for ${label}${a ? ` — ${a.reasonCode}` : ''}`,
      });
    }
  }
  return out;
}
