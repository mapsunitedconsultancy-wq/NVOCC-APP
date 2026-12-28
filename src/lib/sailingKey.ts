/**
 * Fix 11 C4: ONE way to tell which sailing a job (or an IGM / EGM / HBL) is on.
 *
 * `sailingKey(vessel, voyage)` is the vessel name and the voyage, upper case, with spaces, dots, dashes and a leading
 * "V." / "VOY" removed from the voyage: "MSC ANNA" + "V.012E" and "msc  anna" + "012 E" give the same key.
 * `findJobSailing(job, sailings)` uses the job's saved `sailingId` first (set at booking, at a roll and when a job is put
 * on a sailing), and only then the key. A job whose voyage is blank matches a sailing of that vessel only when exactly
 * one live sailing of that vessel exists (never a guess between two).
 */
import { candidates, rememberText } from './listIndex';

type Rec = Record<string, any>;

const normText = rememberText(s => s.toUpperCase().replace(/[\s.\-_/]+/g, ''));
const norm = (s: unknown) => normText(String(s ?? ''));

/** "V.012E", "V 012E", "VOY 012E", "012 E" -> "012E". */
export function normalizeVoyage(voyage: unknown): string {
  let v = String(voyage ?? '').trim().toUpperCase();
  v = v.replace(/^(VOYAGE|VOY)\b[\s.:#-]*/i, '').replace(/^V(?=[\s.:#-]*\d)[\s.:#-]*/i, '');
  return norm(v);
}

export function normalizeVessel(vessel: unknown): string {
  return norm(String(vessel ?? '').replace(/^(M\.?V\.?|MV)\s+/i, ''));
}

/** The key of one sailing: vessel + voyage, normalized. '' when there is no vessel. */
export function sailingKey(vessel: unknown, voyage: unknown): string {
  const v = normalizeVessel(vessel);
  if (!v) return '';
  return `${v}|${normalizeVoyage(voyage)}`;
}

const isLive = (r: Rec | null | undefined) => Boolean(r) && !r!.deletedAt && !r!.deleted_at;

/** The key of a job (its own vessel and voyage fields). */
export function jobSailingKey(job: Rec | null | undefined): string {
  return sailingKey(job?.vesselName, job?.voyageNumber ?? job?.voyageNo);
}

/** The key of a sailing record. */
export function sailingRecordKey(s: Rec | null | undefined): string {
  return sailingKey(s?.vesselName, s?.voyageNo ?? s?.voyageNumber);
}

/** The sailing a job is on: its saved sailingId first, else the same vessel + voyage. */
export function findJobSailing<S extends Rec>(job: Rec | null | undefined, sailings: S[] = []): S | undefined {
  if (!job) return undefined;
  const sid = String(job.sailingId || '').trim();
  const jobVessel = normalizeVessel(job.vesselName);
  const list = candidates(sailings, 'sailing', s => [`i${s.id}`, `v${normalizeVessel(s.vesselName)}`], [sid && `i${sid}`, jobVessel && `v${jobVessel}`]).filter(isLive);
  if (sid) {
    const byId = list.find(s => String(s.id) === sid);
    if (byId) return byId;
  }
  const vessel = jobVessel;
  if (!vessel) return undefined;
  const voyage = normalizeVoyage(job.voyageNumber ?? job.voyageNo);
  if (voyage) return list.find(s => sailingRecordKey(s) === `${vessel}|${voyage}`);
  const sameVessel = list.filter(s => normalizeVessel(s.vesselName) === vessel);
  return sameVessel.length === 1 ? sameVessel[0] : undefined;
}

/** Same sailing? (vessel + voyage after normalizing; a blank voyage on either side matches the vessel alone). */
export function sameSailing(a: { vessel?: unknown; voyage?: unknown }, b: { vessel?: unknown; voyage?: unknown }): boolean {
  const va = normalizeVessel(a.vessel);
  const vb = normalizeVessel(b.vessel);
  if (!va || va !== vb) return false;
  const ya = normalizeVoyage(a.voyage);
  const yb = normalizeVoyage(b.voyage);
  return !ya || !yb || ya === yb;
}

/**
 * Is this job on this sailing? Its saved sailingId decides when it has one; otherwise the vessel + voyage key (a job
 * with no voyage is never put on a sailing by guess here).
 */
export function jobOnSailing(job: Rec | null | undefined, sailing: Rec | null | undefined): boolean {
  if (!job || !sailing) return false;
  const sid = String(job.sailingId || '').trim();
  if (sid) return sid === String(sailing.id || '');
  const k = jobSailingKey(job);
  return Boolean(k) && Boolean(normalizeVoyage(job.voyageNumber ?? job.voyageNo)) && k === sailingRecordKey(sailing);
}

/** The key of a "VESSEL / VOYAGE" text (an MBL's vesselVoyage), '' when it has no "/". */
export function vesselVoyageTextKey(text: unknown): string {
  const t = String(text ?? '');
  const i = t.lastIndexOf('/');
  if (i < 0) return '';
  return sailingKey(t.slice(0, i), t.slice(i + 1));
}

/** Is an MBL ("VESSEL / VOYAGE" text) on the sailing with this key? Without a "/" both parts must appear in the text. */
export function vesselVoyageTextOnKey(text: unknown, key: string): boolean {
  if (!key) return false;
  const k = vesselVoyageTextKey(text);
  if (k) return k === key;
  const flat = String(text ?? '').toUpperCase().replace(/[\s.\-_/]+/g, '');
  const [v, voy] = key.split('|');
  return Boolean(v) && Boolean(voy) && flat.includes(v) && flat.includes(voy);
}
