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
 * Coordinates come only from the list itself ("2302N 07013E"); an entry without them has none (never guessed).
 *
 * Usage:
 *   node scripts/build-ports.mjs <code-list.csv> <country-codes.csv> "<version text>"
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

const [, , codeListPath, countryPath, version = 'UN/LOCODE Pre-Release (Latest)'] = process.argv;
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
  const coords = parseUnCoordinates(r.Coordinates);
  const name = String(r.NameWoDiacritics || r.Name || '').trim();
  out.push(coords ? [code, name, kind, coords[0], coords[1]] : [code, name, kind]);
}
out.sort((a, b) => a[0].localeCompare(b[0]));

const here = dirname(fileURLToPath(import.meta.url));
const target = join(here, '..', 'src', 'data', 'unlocode-ports.json');
const json = {
  source: 'UNECE UN/LOCODE code list (https://unlocode.unece.org), CSV copy from github.com/datasets/un-locode',
  version,
  rule: 'Function 1 (port) worldwide, plus Indian entries with function 1, 4 or 6. Coordinates only where UN/LOCODE has them.',
  fields: ['code', 'name', 'kind (P port, I ICD/multimodal, L other inland)', 'lat', 'lon'],
  countries: Object.fromEntries(Object.entries(countries).filter(([cc]) => out.some(p => p[0].startsWith(cc)))),
  ports: out,
};
writeFileSync(target, JSON.stringify(json));
console.log(`Wrote ${out.length} entries (${out.filter(p => p.length > 3).length} with coordinates) to ${target}`);
