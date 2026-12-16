/**
 * Round 11c fix 4 (G4): one safe way to write a CSV cell, so a download never has "undefined", "null" or "NaN" in it,
 * quotes inside text are doubled, and a "#" or "%" in a value cannot cut the file short.
 */
export const CSV_BOM = '﻿';

export function csvCell(v: unknown): string {
  let text: string;
  if (v === undefined || v === null) text = '';
  else if (typeof v === 'number') text = Number.isFinite(v) ? String(v) : '';
  else text = String(v);
  if (text === 'undefined' || text === 'null' || text === 'NaN') text = '';
  return `"${text.replace(/"/g, '""')}"`;
}

export const csvRow = (cells: unknown[]): string => cells.map(csvCell).join(',');

/** The whole file: a BOM (so Excel reads accents and the rupee sign), the header row, then the data rows. */
export function buildCsv(headers: string[], rows: unknown[][]): string {
  return CSV_BOM + [csvRow(headers), ...rows.map(csvRow)].join('\r\n');
}
