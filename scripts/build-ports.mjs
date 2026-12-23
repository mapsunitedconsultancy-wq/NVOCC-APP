#!/usr/bin/env node
/**
 * Fix 9, C2: builds src/data/unlocode-ports.json from the official UNECE UN/LOCODE code list.
 *
 * Source: UNECE UN/LOCODE (https://unlocode.unece.org), read from the CSV copy kept at
 *   https://raw.githubusercontent.com/datasets/un-locode/main/data/code-list.csv
 *   https://raw.githubusercontent.com/datasets/un-locode/main/data/country-codes.csv
 * (the UNECE site itself could not be reached from the build machine).
 *
 * Kept: every entry whose function has "1" (port), plus every Indian entry with function 1, 4 or 6
 * (so ICDs and CFS locations are there). Entries marked "X" (to be removed) are left out.
 * Coordinates come from the list itself ("2302N 07013E"). Where UN/LOCODE has none, an optional second source fills
 * them for drawing the Shipments map only: the sea-ports list (MIT licence, keyed by UN/LOCODE)
 *   https://raw.githubusercontent.com/marchah/sea-ports/master/lib/ports.json
 * used only when its country matches the UN/LOCODE country. An entry found in neither has no coordinates (never guessed).
 *
 * Usage:
 *   node scripts/build-ports.mjs <code-list.csv> <country-codes.csv> "<version text>" [sea-ports.json]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter(r => r.length > 1);
  return body.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

/** "2302N 07013E" -> [23.0333, 70.2167]; anything else -> null. */
export function parseUnCoordinates(raw) {
  const m = /^(\d{2})(\d{2})([NS])\s+(\d{3})(\d{2})([EW])$/.exec(String(raw || '').trim());
  if (!m) return null;
  const lat = (Number(m[1]) + Number(m[2]) / 60) * (m[3] === 'S' ? -1 : 1);
  const lon = (Number(m[4]) + Number(m[5]) / 60) * (m[6] === 'W' ? -1 : 1);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return [Math.round(lat * 10000) / 10000, Math.round(lon * 10000) / 10000];
}

const [, , codeListPath, countryPath, version = 'UN/LOCODE Pre-Release (Latest)', seaPortsPath] = process.argv;
const seaPorts = seaPortsPath ? JSON.parse(readFileSync(seaPortsPath, 'utf8')) : {};
const normCountry = s => String(s || '').toLowerCase().replace(/\(the\)/g, '').replace(/[^a-z]+/g, ' ').trim();
let filled = 0;
if (!codeListPath || !countryPath) {
  console.error('Usage: node scripts/build-ports.mjs <code-list.csv> <country-codes.csv> "<version text>"');
  process.exit(1);
}

const countries = {};
for (const r of parseCsv(readFileSync(countryPath, 'utf8'))) {
  countries[r.CountryCode] = String(r.CountryName || '').replace(/\s*\(the\)\s*$/i, '').trim();
}

const out = [];
const seen = new Set();
for (const r of parseCsv(readFileSync(codeListPath, 'utf8'))) {
  if (r.Change === 'X') continue;
  const fn = String(r.Function || '');
  const isPort = fn[0] === '1';
  const isIndian = r.Country === 'IN' && /[146]/.test(fn);
  if (!isPort && !isIndian) continue;
  const code = `${r.Country}${r.Location}`.toUpperCase();
  if (!/^[A-Z]{2}[A-Z0-9]{3}$/.test(code) || seen.has(code)) continue;
  seen.add(code);
  // Kind: P = port, I = inland container depot / multimodal (function 6), L = other inland place.
  const kind = isPort ? 'P' : fn.includes('6') ? 'I' : 'L';
  let coords = parseUnCoordinates(r.Coordinates);
  if (!coords && seaPorts[code]) {
    const sp = seaPorts[code];
    const c = Array.isArray(sp.coordinates) ? sp.coordinates : null; // [lon, lat]
    const sameCountry = normCountry(sp.country) && normCountry(sp.country) === normCountry(countries[r.Country]);
    if (c && sameCountry && Math.abs(c[1]) <= 90 && Math.abs(c[0]) <= 180) {
      coords = [Math.round(c[1] * 10000) / 10000, Math.round(c[0] * 10000) / 10000];
      filled++;
    }
  }
  const name = String(r.NameWoDiacritics || r.Name || '').trim();
  out.push(coords ? [code, name, kind, coords[0], coords[1]] : [code, name, kind]);
}
out.sort((a, b) => a[0].localeCompare(b[0]));

const here = dirname(fileURLToPath(import.meta.url));
const target = join(here, '..', 'src', 'data', 'unlocode-ports.json');
const json = {
  source: 'UNECE UN/LOCODE code list (https://unlocode.unece.org), CSV copy from github.com/datasets/un-locode',
  version,
  rule: 'Function 1 (port) worldwide, plus Indian entries with function 1, 4 or 6.',
  coordinates: seaPortsPath
    ? 'UN/LOCODE; where UN/LOCODE has none, github.com/marchah/sea-ports (MIT, approximate, used only to draw the map) when the country matches'
    : 'UN/LOCODE only',
  fields: ['code', 'name', 'kind (P port, I ICD/multimodal, L other inland)', 'lat', 'lon'],
  countries: Object.fromEntries(Object.entries(countries).filter(([cc]) => out.some(p => p[0].startsWith(cc)))),
  ports: out,
};
writeFileSync(target, JSON.stringify(json));
console.log(`Wrote ${out.length} entries (${out.filter(p => p.length > 3).length} with coordinates, ${filled} from sea-ports) to ${target}`);
