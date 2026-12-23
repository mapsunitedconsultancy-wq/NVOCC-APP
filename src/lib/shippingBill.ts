/**
 * Fix 9 C6: ONE place that says which Shipping Bill a job / B/L has: SB number, SB date and LEO date.
 * Order: the customs-broker (CHA) record first, then the job, then the shipping bills typed on the B/L.
 * The Cargo Manifest block and CSV, the EGM lines and the EGM CSV all read it, so they always agree.
 */
const alnum = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const s = (v: unknown) => String(v ?? '').trim();

export interface ShippingBillFacts {
  sbNo: string;
  sbDate: string;
  /** A real LEO date, or the old stage word ("LEO" / "Loaded") when only the stage was logged. */
  leoDate: string;
  hasSb: boolean;
  hasLeo: boolean;
  source: 'cha' | 'job' | 'hbl' | '';
}

/** The export CHA records linked to this B/L or job. */
export function chaRecordsFor(job: any, chaJobs: any[] = [], hbl?: any): any[] {
  const hblKey = alnum(hbl?.hblNumber || job?.hblNo);
  const jobKeys = new Set([hbl?.shipmentId, job?.id, job?.bookingNo, job?.jobNumber, job?.referenceNo].filter(Boolean).map(alnum));
  return (chaJobs || []).filter(j => {
    if (!j || j.direction === 'Import') return false;
    if (hblKey && alnum(j.hblNumber) === hblKey) return true;
    return Boolean(j.shipmentId) && jobKeys.has(alnum(j.shipmentId));
  });
}

export function shippingBillOf(job: any, chaJobs: any[] = [], hbl?: any): ShippingBillFacts {
  const cha = chaRecordsFor(job, chaJobs, hbl);
  const chaSb = cha.find(j => s(j.shippingBillNumber));
  const chaLeo = cha.find(j => s(j.leoDate)) || cha.find(j => j.currentStage === 'LEO' || j.currentStage === 'Loaded');
  const hblSb = (hbl?.shippingBills || []).find((b: any) => s(b?.sbNo));
  const hblLeo = (hbl?.shippingBills || []).find((b: any) => s(b?.leoDate));

  let sbNo = ''; let sbDate = ''; let source: ShippingBillFacts['source'] = '';
  if (chaSb) { sbNo = s(chaSb.shippingBillNumber); sbDate = s(chaSb.shippingBillDate); source = 'cha'; }
  else if (s(job?.shippingBillNo)) { sbNo = s(job.shippingBillNo); sbDate = s(job?.shippingBillDate); source = 'job'; }
  else if (hblSb) { sbNo = s(hblSb.sbNo); sbDate = s(hblSb.sbDate); source = 'hbl'; }

  const leoDate = s(chaLeo?.leoDate) || s(job?.leoDate) || s(hblLeo?.leoDate) || (chaLeo ? s(chaLeo.currentStage) : '');
  return { sbNo, sbDate, leoDate, hasSb: Boolean(sbNo), hasLeo: Boolean(leoDate), source };
}

/** SB number check: 7 digits. Another length is a warning, not a block (old records are untouched). */
export function sbNumberWarning(sbNo: string): string {
  const v = s(sbNo);
  if (!v) return '';
  return /^\d{7}$/.test(v) ? '' : `Shipping Bill numbers are 7 digits; "${v}" has ${v.replace(/\D/g, '').length} digit(s). Check it.`;
}

const dayOf = (iso: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s(iso));
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};

/** SB date: required, a real date, not in the future. LEO date: optional, not before the SB date and not in the future. */
export function chaDateProblems(sbDateIso: string, leoDateIso: string, todayIso: string): string[] {
  const out: string[] = [];
  const sb = dayOf(sbDateIso); const leo = dayOf(leoDateIso); const today = dayOf(todayIso);
  if (!s(sbDateIso)) out.push('Shipping Bill date: pick the date on the Shipping Bill.');
  else if (sb === null) out.push('Shipping Bill date: not a real date.');
  else if (today !== null && sb > today) out.push('Shipping Bill date cannot be in the future.');
  if (s(leoDateIso)) {
    if (leo === null) out.push('LEO date: not a real date.');
    else {
      if (sb !== null && leo < sb) out.push('LEO date cannot be before the Shipping Bill date.');
      if (today !== null && leo > today) out.push('LEO date cannot be in the future.');
    }
  }
  return out;
}

/** Another CHA record of the company with the same SB number (warn, naming the other job). */
export function duplicateSbOf(sbNo: string, chaJobs: any[], selfId?: string): any | null {
  const k = alnum(sbNo);
  if (!k) return null;
  return (chaJobs || []).find(j => j && j.id !== selfId && alnum(j.shippingBillNumber) === k) || null;
}

/** Fix 9 C6: the CHA record's status history, read from the audit rows (stage, date, who). */
export function chaStatusHistory(audit: Array<{ timestamp: string; user: string; action: string; module: string; entityId: string; details: string; oldValue?: string; newValue?: string }>, cha: { id: string; shippingBillNumber: string }) {
  const keys = new Set([alnum(cha.id), alnum(cha.shippingBillNumber)].filter(Boolean));
  return (audit || [])
    .filter(a => /CHA|Customs/i.test(a.module) && keys.has(alnum(a.entityId)))
    .map(a => ({ at: a.timestamp, by: a.user, action: a.action, details: a.details, from: a.oldValue || '', to: a.newValue || '' }));
}

/** Fix 9 C6: the job's vendor bills whose vendor is this CHA (read-only; no new money logic). */
export function chaRelatedCosts<T extends { shipmentId: string; vendorName: string; vendorId?: string }>(bills: T[], cha: { shipmentId: string; chaName: string; chaId?: string }): T[] {
  const name = alnum(cha.chaName);
  return (bills || []).filter(b => b.shipmentId === cha.shipmentId && ((cha.chaId && b.vendorId === cha.chaId) || (name && alnum(b.vendorName) === name)));
}
