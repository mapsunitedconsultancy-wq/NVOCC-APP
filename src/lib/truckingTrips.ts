/**
 * Fix 9 C8: trucking trips. One place for the trip steps, the cards' counts, the duplicate-leg check and the
 * LR (bilty) print model, so the trip list, the trip card and the print agree.
 */
import { jobNumberOf } from './jobNumber';
import type { TruckingTrip } from '../types/v4Types';
import { formatDateStandard, formatSystemTimestamp } from '../utils/systemClock';

export type TripStatus = TruckingTrip['status'];

/** The steps in order, each with the time it records. Delayed can be set at any step (with a reason). */
export const TRIP_STEPS: Array<{ status: Exclude<TripStatus, 'Delayed'>; label: string; timeField: keyof TruckingTrip | ''; timeLabel: string }> = [
  { status: 'Assigned', label: 'Assigned', timeField: '', timeLabel: 'Scheduled pickup' },
  { status: 'En Route', label: 'En route', timeField: 'actualPickup', timeLabel: 'Actual pickup' },
  { status: 'At Terminal/CFS', label: 'At terminal / CFS', timeField: 'gateInTime', timeLabel: 'Gate-in' },
  { status: 'Gate Out', label: 'Gate out', timeField: 'gateOutTime', timeLabel: 'Gate-out' },
  { status: 'Completed', label: 'Completed', timeField: 'deliveredTime', timeLabel: 'Delivered' },
];

/** The step a trip is on (a delayed trip is on the step it was on when it was delayed). */
export function tripStepOf(trip: Pick<TruckingTrip, 'status' | 'statusBeforeDelay'>): Exclude<TripStatus, 'Delayed'> {
  if (trip.status === 'Delayed') return (trip.statusBeforeDelay as any) || 'Assigned';
  return trip.status as Exclude<TripStatus, 'Delayed'>;
}

/** The next step, or null when the trip is completed. */
export function nextTripStep(trip: Pick<TruckingTrip, 'status' | 'statusBeforeDelay'>) {
  const i = TRIP_STEPS.findIndex(s => s.status === tripStepOf(trip));
  return i >= 0 && i < TRIP_STEPS.length - 1 ? TRIP_STEPS[i + 1] : null;
}

export const isOpenTrip = (t: Pick<TruckingTrip, 'status'>) => t.status !== 'Completed';

/** Cards: Active = not completed; En route = status En route only; Completed separate. */
export function tripCounts(trips: TruckingTrip[]) {
  return {
    active: trips.filter(isOpenTrip).length,
    enRoute: trips.filter(t => t.status === 'En Route').length,
    completed: trips.filter(t => t.status === 'Completed').length,
    delayed: trips.filter(t => t.status === 'Delayed').length,
    withPod: trips.filter(t => t.status === 'Completed' && hasPod(t)).length,
  };
}

/** "POD & EIR signed off" is only claimed when a POD file is attached. */
export const hasPod = (t: Pick<TruckingTrip, 'podFile' | 'podPhotoUrl'>) => Boolean(t.podFile || t.podPhotoUrl);

const norm = (v?: string) => String(v || '').trim().toUpperCase();

/** TRK3: another open trip for the same container and the same leg. */
export function duplicateTripOf(trips: TruckingTrip[], containerNumber: string, tripType: string, selfId?: string): TruckingTrip | undefined {
  const box = norm(containerNumber);
  if (!box) return undefined;
  return trips.find(t => t.id !== selfId && isOpenTrip(t) && norm(t.containerNumber) === box && t.tripType === tripType);
}

/** The form's problems, one line per field. */
export function tripFormProblems(f: { shipmentId: string; containerNumber: string; transporterName: string; truckNumber: string; origin: string; destination: string; scheduledPickup: string }): string[] {
  const out: string[] = [];
  if (!f.shipmentId) out.push('Job: pick the job.');
  if (!f.containerNumber.trim()) out.push('Container: pick the container of the job.');
  if (!f.transporterName.trim()) out.push('Transporter: pick or type the transporter.');
  if (!f.truckNumber.trim()) out.push('Truck number is required.');
  if (!f.origin.trim()) out.push('Pickup origin is required.');
  if (!f.destination.trim()) out.push('Delivery destination is required.');
  if (!f.scheduledPickup) out.push('Scheduled pickup: pick the date and time.');
  return out;
}

/** The places of a job, offered in the origin / destination pickers (only what the job has). */
export function jobPlacesOf(job: any): string[] {
  if (!job) return [];
  const list = [
    job.shipperName && job.shipperAddress ? `${job.shipperName}, ${String(job.shipperAddress).split('\n')[0]}` : job.shipperAddress,
    job.placeOfReceipt,
    job.cfsName,
    job.polName,
    job.podName,
    job.placeOfDelivery,
    job.consigneeName && job.consigneeAddress ? `${job.consigneeName}, ${String(job.consigneeAddress).split('\n')[0]}` : job.consigneeAddress,
  ].map(v => String(v || '').trim()).filter(Boolean);
  return Array.from(new Set(list));
}

/** A time shown on the trip card / print: DD-MMM-YYYY HH:mm, '—' when not entered. */
export function tripTime(v?: string): string {
  if (!v) return '—';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) {
    const [d, t] = v.split('T');
    return `${formatDateStandard(d)} ${t.slice(0, 5)}`;
  }
  return v;
}

export interface LrPrintModel {
  lrNumber: string;
  lrDate: string;
  tripNumber: string;
  consignor: string;
  consignee: string;
  from: string;
  to: string;
  truckNumber: string;
  driver: string;
  containerNumber: string;
  sealNumber: string;
  sizeType: string;
  packages: string;
  weight: string;
  cargo: string;
  jobRef: string;
  freight: string;
  transporter: string;
}

const dash = (v?: string | number | null) => {
  const s = String(v ?? '').trim();
  return s ? s : '—';
};

/** The LR (bilty): only facts from the trip and its job. Freight prints "As agreed" unless Finance chose to print it. */
export function buildLrPrintModel(trip: TruckingTrip, job?: any): LrPrintModel {
  const box = (job?.containers || []).find((c: any) => norm(c.containerNumber) === norm(trip.containerNumber));
  const boxPkgs = Number(box?.packages || box?.packageCount || 0);
  const pkgCount = boxPkgs || ((job?.containers || []).length <= 1 ? Number(job?.packagesCount || 0) : 0);
  const pkgKind = String(box?.packageType || job?.packageType || '').trim();
  const boxKg = Number(box?.cargoWeight || box?.grossWeight || 0);
  const kg = boxKg || ((job?.containers || []).length <= 1 ? Number(job?.grossWeight || 0) : 0);
  const isImport = job?.jobType === 'Import';
  const freightAmount = Number(trip.agreedRateINR || 0) + Number(trip.fuelSurchargeINR || 0);
  return {
    lrNumber: dash(trip.lrNumber),
    lrDate: trip.lrDate ? formatDateStandard(trip.lrDate) : trip.scheduledPickup && /^\d{4}-\d{2}-\d{2}/.test(trip.scheduledPickup) ? formatDateStandard(trip.scheduledPickup.slice(0, 10)) : '—',
    tripNumber: dash(trip.tripNumber),
    consignor: dash(trip.consignor || (isImport ? '' : job?.shipperName)),
    consignee: dash(trip.consignee || (isImport ? job?.consigneeName : '')),
    from: dash(trip.origin),
    to: dash(trip.destination),
    truckNumber: dash(trip.truckNumber),
    driver: [trip.driverName, trip.driverPhone].map(v => String(v || '').trim()).filter(Boolean).join(' · ') || '—',
    containerNumber: dash(trip.containerNumber),
    sealNumber: dash(trip.sealNumber || box?.sealNumber),
    sizeType: dash(box?.equipmentType || box?.containerType),
    packages: pkgCount > 0 ? `${pkgCount.toLocaleString('en-IN')}${pkgKind ? ` ${pkgKind}` : ''}` : '—',
    weight: kg > 0 ? `${kg.toLocaleString('en-IN')} KG` : '—',
    cargo: dash(String(job?.cargoDescription || '').split('\n')[0]),
    jobRef: dash(jobNumberOf(job) || trip.shipmentId),
    freight: trip.printFreightAmount && freightAmount > 0 ? `Rs ${freightAmount.toLocaleString('en-IN')}` : 'As agreed',
    transporter: dash(trip.transporterName),
  };
}

/** The audit text of a step change. */
export function tripStepAuditText(trip: TruckingTrip, status: TripStatus, at?: string, extra?: string) {
  return `Trip ${trip.tripNumber} (${trip.containerNumber}) ${status}${at ? ` at ${tripTime(at)}` : ''}${extra ? ` · ${extra}` : ''} · logged ${formatSystemTimestamp()}`;
}
