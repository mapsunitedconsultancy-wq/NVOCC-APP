#!/usr/bin/env node
/**
 * Fix 9, C2: builds src/data/hs6.json (the WCO Harmonized System, 2022 edition, 6-digit subheadings).
 *
 * Source: the HS 2022 classification as published by UN Comtrade, read from the CSV copy kept at
 *   https://raw.githubusercontent.com/datasets/harmonized-system/main/data/harmonized-system.csv
 * (UN Comtrade itself could not be reached from the build machine).
 *
 * Kept: every level-6 row (code, description) and every level-4 heading (so a 6-digit code can show its heading).
 * Left out: chapters 98 and 99 (UN Comtrade's "not specified" codes; the WCO HS ends at chapter 97).
 *
 * Usage:
 *   node scripts/build-hs.mjs <harmonized-system.csv> "<version text>"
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

const [, , csvPath, version = 'HS 2022'] = process.argv;
if (!csvPath) {
  console.error('Usage: node scripts/build-hs.mjs <harmonized-system.csv> "<version text>"');
  process.exit(1);
}

const headings = {};
const codes = [];
for (const r of parseCsv(readFileSync(csvPath, 'utf8'))) {
  const code = String(r.hscode || '').trim();
  const text = String(r.description || '').trim();
  if (Number(code.slice(0, 2)) > 97) continue;
  if (r.level === '4' && /^\d{4}$/.test(code)) headings[code] = text;
  if (r.level === '6' && /^\d{6}$/.test(code)) codes.push([code, text]);
}
codes.sort((a, b) => a[0].localeCompare(b[0]));

const here = dirname(fileURLToPath(import.meta.url));
const target = join(here, '..', 'src', 'data', 'hs6.json');
writeFileSync(target, JSON.stringify({
  source: 'WCO Harmonized System as published by UN Comtrade, CSV copy from github.com/datasets/harmonized-system',
  version,
  headings,
  codes,
}));
console.log(`Wrote ${codes.length} six-digit codes and ${Object.keys(headings).length} headings to ${target}`);
