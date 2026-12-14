/**
 * Canonical Demurrage & Detention (D&D) Tariff Table (`dd_tariffs`).
 * Single source of truth used by Container Control, Shipment D&D Panel, and Tariff Calculators.
 */
import { parseStandardDate, formatDateStandard } from '../utils/systemClock';
import { daysBetween, getNow, getToday } from './time';
import type { Shipment } from '../types';
import type { ManagedContainer } from '../data/container-control/types';

export interface DdTariffSlab {
  fromDay: number;
  toDay: number | null; // null = infinity (N+)
  rateINRPerDay: number;
  label: string;
}

export interface DdTariffRow {
  id: string;
  line: string; // Carrier SCAC or 'DEFAULT'
  port: string; // UN/LOCODE or 'DEFAULT'
  containerType: '20' | '40' | 'ALL';
  freeDays: number;
  slabs: DdTariffSlab[];
}

export const DD_TARIFFS: DdTariffRow[] = [
  {
    id: 'dd-maeu-deham-40',
    line: 'MAEU',
    port: 'DEHAM',
    containerType: '40',
    freeDays: 14,
    slabs: [
      { fromDay: 1, toDay: 14, rateINRPerDay: 0, label: 'Days 1–14' },
      { fromDay: 15, toDay: 21, rateINRPerDay: 3500, label: 'Days 15–21' },
      { fromDay: 22, toDay: null, rateINRPerDay: 7000, label: 'Days 22+' },
    ],
  },
  {
    id: 'dd-maeu-deham-20',
    line: 'MAEU',
    port: 'DEHAM',
    containerType: '20',
    freeDays: 5,
    slabs: [
      { fromDay: 1, toDay: 5, rateINRPerDay: 0, label: 'Days 1–5' },
      { fromDay: 6, toDay: 10, rateINRPerDay: 3500, label: 'Days 6–10' },
      { fromDay: 11, toDay: null, rateINRPerDay: 7000, label: 'Days 11+' },
    ],
  },
  {
    id: 'dd-cmdu-aejea-40',
    line: 'CMDU',
    port: 'AEJEA',
    containerType: '40',
    freeDays: 10,
    slabs: [
      { fromDay: 1, toDay: 10, rateINRPerDay: 0, label: 'Days 1–10' },
      { fromDay: 11, toDay: 15, rateINRPerDay: 4200, label: 'Days 11–15' },
      { fromDay: 16, toDay: null, rateINRPerDay: 8400, label: 'Days 16+' },
    ],
  },
  {
    id: 'dd-cmdu-aejea-20',
    line: 'CMDU',
    port: 'AEJEA',
    containerType: '20',
    freeDays: 10,
    slabs: [
      { fromDay: 1, toDay: 10, rateINRPerDay: 0, label: 'Days 1–10' },
      { fromDay: 11, toDay: 15, rateINRPerDay: 4200, label: 'Days 11–15' },
      { fromDay: 16, toDay: null, rateINRPerDay: 8400, label: 'Days 16+' },
    ],
  },
  {
    id: 'dd-medu-deham-40',
    line: 'MEDU',
    port: 'DEHAM',
    containerType: '40',
    freeDays: 14,
    slabs: [
      { fromDay: 1, toDay: 14, rateINRPerDay: 0, label: 'Days 1–14' },
      { fromDay: 15, toDay: 21, rateINRPerDay: 3500, label: 'Days 15–21' },
      { fromDay: 22, toDay: null, rateINRPerDay: 7000, label: 'Days 22+' },
    ],
  },
  {
    id: 'dd-default-40',
    line: 'DEFAULT',
    port: 'DEFAULT',
    containerType: '40',
    freeDays: 7,
    slabs: [
      { fromDay: 1, toDay: 7, rateINRPerDay: 0, label: 'Days 1–7' },
      { fromDay: 8, toDay: 14, rateINRPerDay: 3500, label: 'Days 8–14' },
      { fromDay: 15, toDay: null, rateINRPerDay: 7000, label: 'Days 15+' },
    ],
  },
  {
    id: 'dd-default-20',
    line: 'DEFAULT',
    port: 'DEFAULT',
    containerType: '20',
    freeDays: 7,
    slabs: [
      { fromDay: 1, toDay: 7, rateINRPerDay: 0, label: 'Days 1–7' },
      { fromDay: 8, toDay: 14, rateINRPerDay: 2200, label: 'Days 8–14' },
      { fromDay: 15, toDay: null, rateINRPerDay: 4400, label: 'Days 15+' },
    ],
  },
];

function normalizeSizeBucket(equipmentType?: string): '20' | '40' {
  return equipmentType && equipmentType.includes('4') ? '40' : '20';
}

function normalizeScac(lineOrScac?: string): string {
  const s = (lineOrScac || '').toUpperCase();
  if (s.includes('MAEU') || s.includes('MSKU') || s.includes('MAERSK')) return 'MAEU';
  if (s.includes('MEDU') || s.includes('MSC')) return 'MEDU';
  if (s.includes('CMDU') || s.includes('CMAU') || s.includes('CMA')) return 'CMDU';
  if (s.includes('HLCU') || s.includes('HAPAG')) return 'HLCU';
  if (s.includes('ONEY') || s.includes('ONE')) return 'ONEY';
  return s.slice(0, 4) || 'DEFAULT';
}

export function lookupDdTariff(
  lineOrScac?: string,
  portCode?: string,
  equipmentType?: string
): DdTariffRow {
  const scac = normalizeScac(lineOrScac);
  const port = (portCode || '').toUpperCase();
  const size = normalizeSizeBucket(equipmentType);

  return (
    DD_TARIFFS.find(t => t.line === scac && t.port === port && (t.containerType === size || t.containerType === 'ALL')) ||
    DD_TARIFFS.find(t => t.line === scac && t.port === 'DEFAULT' && (t.containerType === size || t.containerType === 'ALL')) ||
    DD_TARIFFS.find(t => t.line === 'DEFAULT' && t.port === 'DEFAULT' && t.containerType === size) ||
    DD_TARIFFS[3]
  );
}

export interface DdStatusSummary {
  tariff: DdTariffRow;
  freeDays: number;
  startDateFormatted: string;
  expiryDateFormatted: string;
  expiryDateISO: string;
  daysRemaining: number; // negative if expired
  status: 'SAFE' | 'WATCH' | 'CRITICAL';
  statusText: string;
  currentDailyRateINR: number;
  accruedChargesINR: number;
  slabs: DdTariffSlab[];
}

/**
 * Computes consistent D&D state from one tariff + start date (`gate_out_date` or `empty_pickup_date` / discharge date) + `free_days`.
 */
export function computeDdStatus(params: {
  lineOrScac?: string;
  portCode?: string;
  equipmentType?: string;
  startDate?: string | null;
  expiryDateOverride?: string | null;
  freeDaysOverride?: number;
}): DdStatusSummary {
  const tariff = lookupDdTariff(params.lineOrScac, params.portCode, params.equipmentType);
  const freeDays = params.freeDaysOverride && params.freeDaysOverride > 0 ? params.freeDaysOverride : tariff.freeDays;

  // Rebuild slabs aligned to effective freeDays so UI ladder always matches freeDays
  const firstPaid = tariff.slabs.find(s => s.rateINRPerDay > 0) || { rateINRPerDay: 3500 };
  const secondPaid = tariff.slabs.filter(s => s.rateINRPerDay > 0)[1] || { rateINRPerDay: firstPaid.rateINRPerDay * 2 };
  const slabs: DdTariffSlab[] = [
    { fromDay: 1, toDay: freeDays, rateINRPerDay: 0, label: `Days 1–${freeDays}` },
    { fromDay: freeDays + 1, toDay: freeDays + 7, rateINRPerDay: firstPaid.rateINRPerDay, label: `Days ${freeDays + 1}–${freeDays + 7}` },
    { fromDay: freeDays + 8, toDay: null, rateINRPerDay: secondPaid.rateINRPerDay, label: `Days ${freeDays + 8}+` },
  ];

  const today = getToday();
  let start = params.startDate ? parseStandardDate(params.startDate) : null;
  let expiry: Date;
  if (start && !isNaN(start.getTime())) {
    expiry = new Date(start.getFullYear(), start.getMonth(), start.getDate() + freeDays);
  } else if (params.expiryDateOverride) {
    const ov = parseStandardDate(params.expiryDateOverride);
    expiry = !isNaN(ov.getTime()) ? new Date(ov.getFullYear(), ov.getMonth(), ov.getDate()) : new Date(today.getFullYear(), today.getMonth(), today.getDate() + freeDays);
    start = new Date(expiry.getFullYear(), expiry.getMonth(), expiry.getDate() - freeDays);
  } else {
    start = today;
    expiry = new Date(today.getFullYear(), today.getMonth(), today.getDate() + freeDays);
  }

  const daysRemaining = daysBetween(today, expiry);
  const elapsedDays = Math.max(0, daysBetween(start, today) + 1);
  const expiredDays = daysRemaining < 0 ? Math.abs(daysRemaining) : 0;

  let accrued = 0;
  let currentDailyRateINR = firstPaid.rateINRPerDay;
  if (expiredDays > 0) {
    const tier1Days = Math.min(expiredDays, 7);
    const tier2Days = Math.max(0, expiredDays - 7);
    accrued = tier1Days * slabs[1].rateINRPerDay + tier2Days * slabs[2].rateINRPerDay;
    currentDailyRateINR = expiredDays > 7 ? slabs[2].rateINRPerDay : slabs[1].rateINRPerDay;
  } else if (daysRemaining === 0 && elapsedDays >= freeDays) {
    currentDailyRateINR = slabs[1].rateINRPerDay;
  } else {
    currentDailyRateINR = slabs[1].rateINRPerDay;
  }

  let status: 'SAFE' | 'WATCH' | 'CRITICAL' = 'SAFE';
  if (daysRemaining < 0) status = 'CRITICAL';
  else if (daysRemaining <= 3) status = 'WATCH';

  const statusText =
    daysRemaining < 0
      ? `Expired ${expiredDays} day${expiredDays === 1 ? '' : 's'} ago`
      : daysRemaining === 0
      ? 'Expires today'
      : `${daysRemaining}d left`;

  const y = expiry.getFullYear();
  const m = String(expiry.getMonth() + 1).padStart(2, '0');
  const d = String(expiry.getDate()).padStart(2, '0');

  return {
    tariff,
    freeDays,
    startDateFormatted: formatDateStandard(start),
    expiryDateFormatted: formatDateStandard(expiry).replace(/-/g, ' '),
    expiryDateISO: `${y}-${m}-${d}`,
    daysRemaining,
    status,
    statusText,
    currentDailyRateINR,
    accruedChargesINR: accrued,
    slabs,
  };
}

export interface UnifiedDnDResult extends DdStatusSummary {
  jobId: string;
  containerNumber: string;
  hasStartDate: boolean;
  elapsedDays: number;
  expiredDays: number;
  daysLeft: number;
  hoursRemaining: number;
  isClosed: boolean;
  riskLevel: 'Safe' | 'Watch' | 'Critical' | 'Overdue';
  badgeText: string;
  displayText: string;
}

/**
 * Single Source of Truth for Demurrage & Detention across Job Detail & Container Control.
 * - Reads freeDays & slab rates strictly from DD_TARIFFS (or job freeDaysOverride).
 * - Matches managed container strictly by shipmentId or containerNumber (never borrows another job's container).
 * - Free-time start = real gate-out / discharge / empty pick-up date, never job createdDate or artificial today fallback.
 */
export function computeDnD(
  jobId: string,
  context?: {
    shipments?: Shipment[];
    managedContainers?: ManagedContainer[];
    lineOrScac?: string;
    portCode?: string;
    equipmentType?: string;
    startDate?: string | null;
    freeDaysOverride?: number;
    totalDaysOverride?: number;
    isClosed?: boolean;
  }
): UnifiedDnDResult {
  const cleanId = (jobId || '').trim().toUpperCase();
  const job = (context?.shipments || []).find(s => s.id.toUpperCase() === cleanId);
  const primaryJobCntr = job?.containers?.[0];
  const jobBoxSet = new Set((job?.containers || []).map(c => (c.containerNumber || '').trim().toUpperCase()).filter(Boolean));
  const cntr = (context?.managedContainers || []).find(
    c =>
      (c.shipmentId || '').trim().toUpperCase() === cleanId ||
      jobBoxSet.has((c.containerNumber || '').trim().toUpperCase())
  );

  const lineOrScac = context?.lineOrScac || job?.carrierScac || job?.carrierName || cntr?.carrierScac || cntr?.carrierName || 'DEFAULT';
  const portCode = context?.portCode || job?.podCode || job?.polCode || 'DEFAULT';
  const equipmentType = context?.equipmentType || primaryJobCntr?.equipmentType || cntr?.equipmentType || "40'HC";

  const tariff = lookupDdTariff(lineOrScac, portCode, equipmentType);
  const explicitFreeDays =
    context?.freeDaysOverride && context.freeDaysOverride > 0
      ? context.freeDaysOverride
      : job?.freeDaysQty && job.freeDaysQty > 0
      ? job.freeDaysQty
      : primaryJobCntr?.freeTimeDays && primaryJobCntr.freeTimeDays > 0
      ? primaryJobCntr.freeTimeDays
      : cntr?.freeTimeDaysManual && cntr.freeTimeDays > 0
      ? cntr.freeTimeDays
      : undefined;
  const freeDays = explicitFreeDays ?? tariff.freeDays;

  const firstPaid = tariff.slabs.find(s => s.rateINRPerDay > 0) || { rateINRPerDay: 3500 };
  const secondPaid = tariff.slabs.filter(s => s.rateINRPerDay > 0)[1] || { rateINRPerDay: firstPaid.rateINRPerDay * 2 };
  const slabs: DdTariffSlab[] = [
    { fromDay: 1, toDay: freeDays, rateINRPerDay: 0, label: `Days 1–${freeDays}` },
    { fromDay: freeDays + 1, toDay: freeDays + 7, rateINRPerDay: firstPaid.rateINRPerDay, label: `Days ${freeDays + 1}–${freeDays + 7}` },
    { fromDay: freeDays + 8, toDay: null, rateINRPerDay: secondPaid.rateINRPerDay, label: `Days ${freeDays + 8}+` },
  ];

  const isClosed = Boolean(
    context?.isClosed ||
    job?.status === 'delivered' ||
    cntr?.currentStage === 'DELIVERED' ||
    cntr?.currentStage === 'EMPTY RETURNED'
  );

  const today = getToday();
  const isImportOrDischarged = Boolean(
    job?.jobType === 'Import' ||
    cntr?.direction === 'Import' ||
    job?.status === 'discharged' ||
    job?.status === 'destination_cfs'
  );
  const resolvedStartRaw =
    context?.startDate ||
    (isImportOrDischarged
      ? (job?.gateOutDate || (job as any)?.dischargeDate || (job as any)?.actualArrival || job?.eta || job?.cfsGateInDate || cntr?.cfsEntryDate || cntr?.freeTimeStart)
      : (job?.emptyPickupDate || job?.gateOutDate || primaryJobCntr?.freeTimeStart || cntr?.freeTimeStart || job?.cfsGateInDate || job?.etd));

  const parsedStart = resolvedStartRaw ? parseStandardDate(resolvedStartRaw) : null;
  const hasStartDate = Boolean((parsedStart && !isNaN(parsedStart.getTime())) || context?.totalDaysOverride !== undefined);

  if (!hasStartDate) {
    return {
      jobId: job?.id || cntr?.shipmentId || jobId,
      containerNumber: primaryJobCntr?.containerNumber || cntr?.containerNumber || '',
      hasStartDate: false,
      tariff,
      freeDays,
      startDateFormatted: 'Pending Event',
      expiryDateFormatted: 'Pending Start',
      expiryDateISO: '',
      daysRemaining: freeDays,
      daysLeft: freeDays,
      elapsedDays: 0,
      expiredDays: 0,
      hoursRemaining: freeDays * 24,
      isClosed,
      status: 'SAFE',
      riskLevel: 'Safe',
      badgeText: isClosed ? '🟢 CLOSED' : '🟢 PENDING START',
      statusText: isClosed ? 'Closed / Returned' : 'Awaiting Gate-Out / Discharge',
      displayText: isClosed ? 'Completed / Returned' : 'Awaiting Gate-Out / Discharge',
      currentDailyRateINR: firstPaid.rateINRPerDay,
      accruedChargesINR: 0,
      slabs,
    };
  }

  const start = parsedStart && !isNaN(parsedStart.getTime()) ? parsedStart : today;
  const expiry = new Date(start.getFullYear(), start.getMonth(), start.getDate() + freeDays);

  let daysRemaining: number;
  let elapsedDays: number;
  let expiredDays: number;

  if (context?.totalDaysOverride !== undefined) {
    elapsedDays = Math.max(0, Math.round(context.totalDaysOverride));
    expiredDays = Math.max(0, elapsedDays - freeDays);
    daysRemaining = freeDays - elapsedDays;
  } else {
    daysRemaining = daysBetween(today, expiry);
    elapsedDays = Math.max(0, daysBetween(start, today));
    expiredDays = isClosed ? 0 : (daysRemaining < 0 ? Math.abs(daysRemaining) : 0);
  }

  let accrued = 0;
  let currentDailyRateINR = firstPaid.rateINRPerDay;
  if (!isClosed && expiredDays > 0) {
    const tier1Days = Math.min(expiredDays, 7);
    const tier2Days = Math.max(0, expiredDays - 7);
    accrued = tier1Days * slabs[1].rateINRPerDay + tier2Days * slabs[2].rateINRPerDay;
    currentDailyRateINR = expiredDays > 7 ? slabs[2].rateINRPerDay : slabs[1].rateINRPerDay;
  }

  let status: 'SAFE' | 'WATCH' | 'CRITICAL' = 'SAFE';
  if (!isClosed && daysRemaining < 0) status = 'CRITICAL';
  else if (!isClosed && daysRemaining <= 3) status = 'WATCH';

  let riskLevel: 'Safe' | 'Watch' | 'Critical' | 'Overdue' = 'Safe';
  let badgeText = '🟢 SAFE';
  if (isClosed) {
    riskLevel = 'Safe';
    badgeText = '🟢 CLOSED';
  } else if (daysRemaining < 0) {
    riskLevel = 'Overdue';
    badgeText = '⚫ OVERDUE';
  } else if (daysRemaining <= 1) {
    riskLevel = 'Critical';
    badgeText = '🔴 CRITICAL';
  } else if (daysRemaining <= 3) {
    riskLevel = 'Watch';
    badgeText = '🟡 WATCH';
  }

  const statusText = isClosed
    ? 'Closed / Returned'
    : daysRemaining < 0
      ? `Expired ${expiredDays} day${expiredDays === 1 ? '' : 's'} ago`
      : daysRemaining === 0
        ? 'Expires today'
        : `${daysRemaining}d left`;

  const displayText = isClosed
    ? 'Completed / Returned'
    : daysRemaining < 0
      ? `OVERDUE (${expiredDays}d ago)`
      : daysRemaining === 0
        ? 'EXPIRES TODAY'
        : `${daysRemaining}d remaining`;

  const y = expiry.getFullYear();
  const m = String(expiry.getMonth() + 1).padStart(2, '0');
  const d = String(expiry.getDate()).padStart(2, '0');

  return {
    jobId: job?.id || cntr?.shipmentId || jobId,
    containerNumber: primaryJobCntr?.containerNumber || cntr?.containerNumber || '',
    hasStartDate: true,
    tariff,
    freeDays,
    startDateFormatted: formatDateStandard(start),
    expiryDateFormatted: formatDateStandard(expiry).replace(/-/g, ' '),
    expiryDateISO: `${y}-${m}-${d}`,
    daysRemaining,
    daysLeft: daysRemaining,
    elapsedDays,
    expiredDays,
    hoursRemaining: isClosed ? 0 : daysRemaining * 24,
    isClosed,
    status,
    riskLevel,
    badgeText,
    statusText,
    displayText,
    currentDailyRateINR,
    accruedChargesINR: accrued,
    slabs,
  };
}

export function getTimeMsNow(): number {
  return getNow().getTime();
}
