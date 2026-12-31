/** Fix 15b F4: morning summary. Run: npx tsx src/lib/fix15b-f4.test.ts */
import { morningSummary, arrivingSoon, MORNING_MAX } from './morningSummary';
import type { TodayCard } from './todayView';

let pass = 0, fail = 0; const ok = (n: string, c: boolean, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };
const now = new Date('2027-01-01T03:30:00Z'); // 09:00 IST, Friday 01-Jan-2027

const card = (key: TodayCard['key'], count: number, mains: string[], note = '', tags: string[] = []): TodayCard => ({
  key, title: key, count, note, empty: '', all: { view: '' },
  lines: mains.map((m, i) => ({ key: m, main: m, detail: '', tag: tags[i] || '', tone: 'plain', view: '', param: '' })),
});

// empty day
const empty = morningSummary({ company: 'Made-up Freight', now, cards: [], arrivals: [], lateJobs: [], unbilled: null, withMoney: true });
ok('empty day: a greeting and one plain line', /^Good morning — Made-up Freight · Fri, 01-Jan-2027/.test(empty) && /Nothing due today/.test(empty), empty);
ok('empty day: no NaN, undefined or ₹0 lines', !/NaN|undefined|null|₹0/.test(empty));

// full day
const cards = [
  card('cutoffs', 3, ['MF-0007', 'MF-0008', 'MF-0009', 'MF-0010'], '', ['5h left', 'Cut-off passed', '1d left']),
  card('sailing', 2, ['MSC ANNA 451W', 'MAERSK EDO 102E'], '6 jobs to load', ['Today', 'Tomorrow']),
  card('overdue', 4, ['A', 'B'], '₹1,23,456 overdue'),
  card('free_time', 2, ['MSCU7712343', 'TGHU1234567']),
  card('documents', 5, ['MF-0001']),
];
const arrivals = arrivingSoon([
  { id: 'MF-0012', jobType: 'Import', status: 'sailed', eta: '01-Jan-2027', vesselName: 'MSC ANNA', voyageNumber: '451W' },
  { id: 'MF-0013', jobType: 'Import', status: 'sailed', eta: '02-Jan-2027' },
  { id: 'MF-0014', jobType: 'Import', status: 'sailed', eta: '05-Jan-2027' },              // later this week: not "today/tomorrow"
  { id: 'MF-0015', jobType: 'Import', status: 'discharged', eta: '01-Jan-2027' },          // already arrived
  { id: 'MF-0016', jobType: 'Import', status: 'sailed', eta: '01-Jan-2027', deleted_at: 'x' },
  { id: 'MF-0017', jobType: 'Export', status: 'booked', eta: '01-Jan-2027' },
], now);
ok('arrivals: import jobs due today or tomorrow, not arrived, not deleted', arrivals.map(a => a.jobId).join() === 'MF-0012,MF-0013', arrivals);
const full = morningSummary({ company: 'Made-up Freight', now, cards, arrivals, lateJobs: ['MF-0003', 'MF-0004'], unbilled: { count: 5, toBillINR: 45000 }, withMoney: true });
ok('full day: cut-offs with the first jobs', /Cut-offs today\/tomorrow: 3 jobs \(MF-0007 5h left, MF-0008 Cut-off passed, MF-0009 1d left\)/.test(full), full);
ok('full day: sailings this week', /Sailing this week: 2 vessels, 6 jobs to load \(MSC ANNA 451W Today, MAERSK EDO 102E Tomorrow\)/.test(full), full);
ok('full day: arrivals', /Arriving today\/tomorrow: 2 jobs \(MF-0012 MSC ANNA 451W, MF-0013\)/.test(full), full);
ok('full day: overdue count and rupees', /Overdue invoices: 4 · ₹1,23,456 overdue/.test(full), full);
ok('full day: free time ending', /Free time ending: 2 boxes \(MSCU7712343, TGHU1234567\)/.test(full), full);
ok('full day: money not billed', /Money not billed: 5 items · ₹45,000 to bill/.test(full), full);
ok('full day: late jobs', /Late jobs: 2 \(MF-0003, MF-0004\)/.test(full), full);
ok('full day: no "Nothing due" line', !/Nothing due/.test(full));
ok('full day: within about 1,000 characters', full.length <= MORNING_MAX, full.length);

const noMoney = morningSummary({ company: 'Made-up Freight', now, cards, arrivals, lateJobs: [], unbilled: { count: 5, toBillINR: 45000 }, withMoney: false });
ok('no finance.view: no overdue and no money-not-billed lines, no ₹', !/Overdue|Money not billed|₹/.test(noMoney), noMoney);

const many = morningSummary({ company: 'X', now, cards: [card('cutoffs', 400, Array.from({ length: 400 }, (_, i) => `MF-${String(i).padStart(6, '0')}-LONG-JOB-NUMBER`))], arrivals: [], lateJobs: Array.from({ length: 400 }, (_, i) => `MF-${i}-LATE-LONG-JOB-NUMBER-TEXT`), unbilled: null, withMoney: true });
ok('a huge day is cut to the limit with "…"', many.length <= MORNING_MAX && /…/.test(many), many.length);
ok('no company name: no blank dash', !/— ·/.test(morningSummary({ company: '', now, cards: [], arrivals: [], lateJobs: [], unbilled: null, withMoney: true })));

console.log(`\nFix 15b F4: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
