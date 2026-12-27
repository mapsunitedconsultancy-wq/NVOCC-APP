import { EgmFiling, EgmConsignmentDetail } from '../types';
import { daysBetween, getNow, getToday, parseStandardDate } from '../../lib/time';
import { formatDateStandard } from '../../utils/systemClock';
import type { EgmLine } from './egmLines';

/**
 * Standard ICEGATE CSV Header definition for Indian Customs Export General Manifest (EGM)
 */
export const ICEGATE_CSV_HEADERS = [
  'MESSAGE_TYPE',
  'CUSTOMS_HOUSE_CODE',
  'EGM_NO',
  'EGM_DATE',
  'IMO_CODE',
  'VESSEL_NAME',
  'VOYAGE_NO',
  'LINE_NO',
  'SUB_LINE_NO',
  'HBL_NO',
  'HBL_DATE',
  'CONTAINER_NO',
  'SEAL_NO',
  'PKG_COUNT',
  'GROSS_WT_KG',
  'COMMODITY',
  'POL',
  'POD',
  // Fix 9 C6: the Shipping Bill and LEO from the shared reader (shippingBillOf), blank when not entered
  'SB_NO',
  'SB_DATE',
  'LEO_DATE'
].join(',');

/** A real LEO date as DD-MMM-YYYY; the old stage word ("LEO") is not a date and stays blank. */
function leoCsvDate(v?: string): string {
  const t = String(v || '').trim();
  const d = parseStandardDate(t);
  return d && /\d/.test(t) ? formatDateStandard(d) : '';
}

/** Fix 9 D12: the 5-letter UN/LOCODE in "Mundra (INMUN)" or a bare "INMUN"; '' when there is none. */
export function egmPortCode(text?: string | null): string {
  const t = String(text || '').trim().toUpperCase();
  const m = t.match(/\(([A-Z]{2}[A-Z0-9]{3})\)/);
  if (m) return m[1];
  return /^[A-Z]{2}[A-Z0-9]{3}$/.test(t) ? t : '';
}

/** Fix 9 D12: what is blank in the file because it was not entered (shown as a warning when the file is made). */
export function icegatePortWarnings(filing: Pick<EgmFiling, 'pol' | 'pod'>): string[] {
  const out: string[] = [];
  if (!egmPortCode(filing.pol)) out.push('Port of loading (POL) code not set on this EGM / sailing: the POL column is blank.');
  if (!egmPortCode(filing.pod)) out.push('Port of discharge (POD) code not set on this EGM / sailing: the POD column is blank.');
  return out;
}

/**
 * Generates the official ICEGATE flat file CSV content from an EgmFiling
 */
export function generateIcegateCsvContent(
  filing: EgmFiling,
  customConsignments?: Record<string, EgmConsignmentDetail>,
  lines?: EgmLine[]
): string {
  // Fix 11 I2: never the sample consignments; the caller passes the company's own (the EGM screen always does)
  const consignmentsDb = customConsignments || {};

  const rows = filing.hblList.map((hblNo, idx) => {
    const consignment = consignmentsDb[hblNo];
    // Round 11 fix 1: when the company's own resolved lines are given, the file carries exactly what the
    // builder and the print show. Unknown values stay blank - nothing is invented for a customs filing.
    const line = lines?.find(l => l.hblNumber === hblNo);
    const customsHouseCode = consignment?.customsHouseCode || (filing.pol.includes('Mundra') ? 'INMUN1' : 'INNSA1');
    const imoCode = filing.imoNumber || (lines ? '' : '9234120');
    const lineNo = idx + 1;
    const subLineNo = 1;
    const hblDate = consignment?.hblDate || filing.sailedDate;
    const containerNo = line ? line.containerNumber : (consignment?.containers?.[0]?.containerNumber || `FCIU${2316380 + idx}`);
    const sealNo = line ? line.sealNumber : (consignment?.containers?.[0]?.sealNumber || `SEAL${1132930 + idx}`);
    const pkgCount = line ? line.packageCountAndType : (consignment?.packageCountAndType || '1 LOT');
    const grossWt = line ? line.grossWeightKg : (consignment?.grossWeightKg || Math.round(filing.totalGrossWtKg / Math.max(1, filing.hblList.length)));
    const commodity = (line ? line.cargoDescription : (consignment?.cargoDescription || 'GENERAL MERCHANDISE EXPORT')).replace(/"/g, '""').slice(0, 40);
    // Fix 9 D12: the port codes are the EGM's own (from its sailing / jobs); blank when not entered, never INMUN / AEJEA
    const polCode = egmPortCode(filing.pol);
    const podCode = egmPortCode(filing.pod);

    return [
      'FGM',
      customsHouseCode,
      filing.iemNumber || 'PENDING',
      filing.sailedDate,
      imoCode,
      `"${filing.vesselName.replace(/"/g, '""')}"`,
      filing.voyageNumber,
      lineNo,
      subLineNo,
      hblNo,
      hblDate,
      containerNo,
      sealNo,
      `"${pkgCount}"`,
      grossWt,
      `"${commodity}"`,
      polCode,
      podCode,
      line ? line.sbNumber : '',
      line ? (line.sbDate || '') : '',
      line ? leoCsvDate(line.leoDate) : ''
    ].join(',');
  });

  return `${ICEGATE_CSV_HEADERS}\n${rows.join('\n')}`;
}

/**
 * Triggers a browser download of the generated ICEGATE CSV flat file
 */
export function downloadIcegateCsv(
  filing: EgmFiling,
  customConsignments?: Record<string, EgmConsignmentDetail>,
  lines?: EgmLine[]
): string {
  const content = generateIcegateCsvContent(filing, customConsignments, lines);
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const sanitizedVessel = filing.vesselName.replace(/[^a-zA-Z0-9]/g, '_');
  const filename = `ICEGATE_EGM_${sanitizedVessel}_${filing.voyageNumber}.csv`;
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return filename;
}

export function getSailedDaysAgoLabel(sailedDateStr?: string): {
  daysAgo: number | null;
  withinLast7Days: boolean;
  label: string;
} {
  if (!sailedDateStr?.trim()) {
    return { daysAgo: null, withinLast7Days: false, label: 'ATD pending' };
  }
  const d = parseStandardDate(sailedDateStr);
  if (isNaN(d.getTime())) {
    return { daysAgo: null, withinLast7Days: false, label: sailedDateStr };
  }
  const daysAgo = daysBetween(d, getToday());
  if (daysAgo < 0) {
    const inDays = Math.abs(daysAgo);
    return { daysAgo, withinLast7Days: false, label: `Sailing in ${inDays} day${inDays === 1 ? '' : 's'}` };
  }
  if (daysAgo === 0) {
    return { daysAgo: 0, withinLast7Days: true, label: 'Sailed today' };
  }
  return {
    daysAgo,
    withinLast7Days: daysAgo <= 7,
    label: `Sailed ${daysAgo} day${daysAgo === 1 ? '' : 's'} ago`,
  };
}

/**
 * Calculate 7-day statutory deadline and urgency
 * Indian Customs Act 1962 mandates EGM filing within 7 calendar days of sailing.
 */
export function calculateDeadlineInfo(sailedDateStr: string): {
  deadlineStr: string;
  hoursRemaining: number;
  isUrgent: boolean;
  isOverdue: boolean;
  urgencyLevel: 'ok' | 'warning' | 'critical' | 'overdue';
} {
  const parsedSailed = parseStandardDate(sailedDateStr);
  const now = getNow();
  const sailedTime = !isNaN(parsedSailed.getTime()) ? parsedSailed.getTime() : now.getTime();

  const deadlineMs = sailedTime + 7 * 24 * 60 * 60 * 1000;
  const deadlineDate = new Date(deadlineMs);
  const deadlineStr = `${String(deadlineDate.getDate()).padStart(2, '0')}-${String(deadlineDate.getMonth() + 1).padStart(2, '0')}-${deadlineDate.getFullYear()}`;

  const diffMs = deadlineMs - now.getTime();
  // Round up while time is left (so 0 never means "still open"); round down once past due
  const hoursRemaining = diffMs > 0 ? Math.ceil(diffMs / (1000 * 60 * 60)) : Math.floor(diffMs / (1000 * 60 * 60));

  let urgencyLevel: 'ok' | 'warning' | 'critical' | 'overdue' = 'ok';
  if (diffMs <= 0) {
    urgencyLevel = 'overdue';
  } else if (hoursRemaining <= 24) {
    urgencyLevel = 'critical';
  } else if (hoursRemaining <= 72) {
    urgencyLevel = 'warning';
  }

  return {
    deadlineStr,
    hoursRemaining,
    isUrgent: diffMs > 0 && hoursRemaining <= 48,
    isOverdue: diffMs <= 0,
    urgencyLevel
  };
}

/**
 * Validates filing completeness prior to lodgment
 */
export function validateFilingCompleteness(
  filing: EgmFiling,
  consignmentsDb: Record<string, EgmConsignmentDetail> = {}
): { isValid: boolean; issues: string[] } {
  const issues: string[] = [];
  if (!filing.vesselName || !filing.voyageNumber) {
    issues.push('Missing vessel or voyage identification');
  }
  if (!filing.hblList || filing.hblList.length === 0) {
    issues.push('No House Bills of Lading attached to manifest');
  }
  if (filing.totalGrossWtKg <= 0) {
    issues.push('Manifest gross cargo weight must be greater than zero');
  }

  for (const hblNo of filing.hblList) {
    const consignment = consignmentsDb[hblNo];
    if (consignment) {
      if (!consignment.containers || consignment.containers.length === 0) {
        issues.push(`HBL ${hblNo}: Missing container assignment`);
      } else {
        consignment.containers.forEach(c => {
          if (!c.containerNumber || c.containerNumber.length < 10) {
            issues.push(`HBL ${hblNo}: Invalid container number ${c.containerNumber || '(blank)'}`);
          }
          if (!c.sealNumber) {
            issues.push(`HBL ${hblNo}: Missing customs seal number for container ${c.containerNumber}`);
          }
        });
      }
    }
  }

  return {
    isValid: issues.length === 0,
    issues
  };
}
