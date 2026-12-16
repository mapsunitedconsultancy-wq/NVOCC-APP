/**
 * Round 11c (F4): the Shipments register "Timeline" view.
 *
 *   - Every job that is still open gets a bar from its ETD to its ETA (a job with no usable dates is listed
 *     with "Dates not set" instead of a made-up bar).
 *   - The title range comes from the real earliest ETD and latest ETA of the jobs shown.
 *   - The bars share one date axis, so a longer voyage is a longer bar.
 *   - A thin "today" marker shows where the day falls on the axis.
 */
import { formatDocDate, parseManifestDate, wholeDaysBetween } from './manifestDocs';

type Rec = Record<string, any>;

export interface TimelineBar {
  jobId: string;
  /** null when the job has no readable ETD and ETA */
  startPct: number | null;
  widthPct: number | null;
  etd: string;
  eta: string;
  days: number | null;
}

export interface Timeline {
  title: string;
  rangeLabel: string;
  todayPct: number | null;
  bars: TimelineBar[];
}

const isClosedJob = (s: Rec) => s.status === 'delivered' || s.status === 'cancelled' || Boolean(s.deleted_at);

export function activeTimelineJobs<T extends Rec>(jobs: T[]): T[] {
  return (jobs || []).filter(s => !isClosedJob(s));
}

export function buildTimeline(jobs: Rec[], today: Date): Timeline {
  const live = activeTimelineJobs(jobs);
  const parsed = live.map(s => {
    const etd = parseManifestDate(s.etd);
    const eta = parseManifestDate(s.eta);
    return { s, etd, eta };
  });
  const starts = parsed.map(p => p.etd || p.eta).filter((d): d is Date => Boolean(d));
  const ends = parsed.map(p => p.eta || p.etd).filter((d): d is Date => Boolean(d));
  if (starts.length === 0) {
    return {
      title: 'Voyage Timeline',
      rangeLabel: '',
      todayPct: null,
      bars: parsed.map(p => ({ jobId: p.s.id, startPct: null, widthPct: null, etd: '', eta: '', days: null })),
    };
  }
  const min = new Date(Math.min(...starts.map(d => d.getTime()), today.getTime()));
  const max = new Date(Math.max(...ends.map(d => d.getTime()), today.getTime()));
  const span = Math.max(1, wholeDaysBetween(min, max));
  const pct = (d: Date) => Math.min(100, Math.max(0, (wholeDaysBetween(min, d) / span) * 100));
  const first = new Date(Math.min(...starts.map(d => d.getTime())));
  const last = new Date(Math.max(...ends.map(d => d.getTime())));

  const bars: TimelineBar[] = parsed
    .map(p => {
      const a = p.etd || p.eta;
      const b = p.eta || p.etd;
      if (!a || !b) {
        return { jobId: p.s.id, startPct: null, widthPct: null, etd: '', eta: '', days: null, sort: Number.MAX_SAFE_INTEGER };
      }
      const start = pct(a);
      const end = pct(b);
      return {
        jobId: p.s.id,
        startPct: Math.round(start * 10) / 10,
        // a same-day voyage still gets a visible bar
        widthPct: Math.round(Math.max(1.5, end - start) * 10) / 10,
        etd: p.etd ? formatDocDate(p.etd) : '',
        eta: p.eta ? formatDocDate(p.eta) : '',
        days: wholeDaysBetween(a, b),
        sort: a.getTime(),
      };
    })
    .sort((x, y) => x.sort - y.sort)
    .map(({ sort: _sort, ...rest }) => rest);

  return {
    title: 'Voyage Timeline',
    rangeLabel: `${formatDocDate(first)} to ${formatDocDate(last)}`,
    todayPct: Math.round(pct(today) * 10) / 10,
    bars,
  };
}
