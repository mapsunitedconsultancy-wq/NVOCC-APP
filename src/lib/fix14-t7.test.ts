/** Fix 14 T7: a colour made for the dark theme must have a light version, or its text is unreadable in light mode. */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'); const css = fs.readFileSync(path.join(src, 'index.css'), 'utf8');
const covered = new Set([...css.matchAll(/html\.light \.((?:bg|text)-[A-Za-z0-9\\/-]+)/g)].map(m => m[1]!.replace(/\\/g, '')));
const files = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? (/prints|landing/i.test(e.name) ? [] : files(path.join(d, e.name))) : /\.tsx?$/.test(e.name) && !/test|PrintModal|LandingPage/.test(e.name) ? [path.join(d, e.name)] : []));
const FAMILY = 'amber|emerald|rose|purple|sky|red|teal|cyan|blue|indigo|violet|orange|yellow|green|pink|fuchsia|lime'; const missing = new Map<string, string>(); let used = 0;
for (const f of files(src)) for (const m of fs.readFileSync(f, 'utf8').matchAll(new RegExp(`(?<![\\w:-])((?:bg-(?:${FAMILY})-9\\d\\d|text-(?:${FAMILY})-[1-4]00)(?:/\\d+)?)(?![\\w/])`, 'g'))) { used++; if (!covered.has(m[1]!)) missing.set(m[1]!, path.relative(src, f)); }
const checks: Array<[string, boolean, unknown?]> = [['colours were found at all', used > 500, used], ['each has a light version in index.css', missing.size === 0, [...missing]]];
const bad = checks.filter(c => !c[1]); bad.forEach(c => console.error('FAIL', c[0], JSON.stringify(c[2]))); console.log(`${checks.length - bad.length} passed, ${bad.length} failed`); if (bad.length) process.exit(1);
