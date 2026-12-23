/**
 * Fix 9 C5: a carrier / agent IGM file (CSV or Excel) becomes IGM lines through the same reader as the paste box
 * (extractIgmDraftFromText). Each table row is turned into "Label: value" text and read on its own. Nothing is invented:
 * a column the file does not have stays blank.
 */
import type { IgmConsignment } from '../types/v4Types';
import { extractIgmDraftFromText } from './siExtractor';
import { blankIgmLine, sizeTypeFromText, type IgmLineInput } from './igmLine';

const norm = (s: unknown) => String(s ?? '').trim();
const key = (s: unknown) => norm(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Header words that tell the table header row apart from the label lines above it. */
const HEADER_HINTS = /\b(hbl|mbl|b l|bl no|container|cntr|consignee|cnee|shipper|seal|weight|packages?)\b/;

/** Column name -> the label the paste reader understands. */
function labelFor(header: string): string {
  const h = key(header);
  if (/^(vessel|vessel name|vessel voyage|vessel voy)$/.test(h)) return 'Vessel';
  if (/^(voyage|voy|voyage no)$/.test(h)) return 'Voyage';
  if (/^eta\b/.test(h)) return 'ETA';
  if (/\bmbl\b|master/.test(h)) return 'MBL';
  if (/\bhbl\b|house|^b l|^bl\b/.test(h)) return 'HBL';
  if (/shipper|shpr/.test(h)) return 'Shipper';
  if (/consignee|cnee/.test(h)) return 'Consignee';
  if (/gstin/.test(h)) return 'GSTIN';
  if (/\biec\b/.test(h)) return 'IEC';
  if (/seal/.test(h)) return 'Seal';
  if (/container|cntr/.test(h) && !/type|size|qty/.test(h)) return 'Container';
  if (/size|type|equipment/.test(h) && !/package|item/.test(h)) return 'Size';
  if (/kind of package|package kind|package type|pkg type|kind/.test(h)) return 'PackageKind';
  if (/no of packages|packages|pkgs|package count|qty/.test(h)) return 'Packages';
  if (/gross|weight|wt/.test(h)) return 'Weight';
  if (/cargo movement|movement/.test(h)) return 'CargoMovement';
  if (/nature/.test(h)) return 'Nature';
  if (/item type/.test(h)) return 'ItemType';
  if (/final destination|fpod|place of delivery/.test(h)) return 'FinalDestination';
  if (/cfs code|icd code|cfs icd code/.test(h)) return 'CfsCode';
  if (/\bcfs\b|\bicd\b/.test(h)) return 'CfsName';
  if (/marks/.test(h)) return 'Marks';
  if (/cargo|description|commodity|goods/.test(h)) return 'Cargo';
  return '';
}

export interface IgmFileLine {
  line: IgmLineInput;
  extra: Partial<Pick<IgmConsignment, 'cargoMovement' | 'natureOfCargo' | 'itemType' | 'finalDestination' | 'cfsCode' | 'packagesNumber' | 'packageKind' | 'marks'>>;
  /** The text the paste reader was given for this row (shown on the preview). */
  text: string;
  problems: string[];
}

/** Rows of a CSV / Excel IGM file -> one IGM line per data row. Label rows above the table (Vessel: ..., ETA: ...) apply to every row. */
export function igmLinesFromRows(rows: string[][]): IgmFileLine[] {
  const clean = (rows || []).map(r => (r || []).map(norm));
  const headerIdx = clean.findIndex(r => r.filter(Boolean).length >= 3 && r.some(c => HEADER_HINTS.test(key(c))));
  if (headerIdx < 0) return [];
  const header = clean[headerIdx].map(labelFor);
  const preamble = clean.slice(0, headerIdx).map(r => r.filter(Boolean)).filter(r => r.length >= 2).map(r => `${r[0].replace(/[:\-]+$/, '')}: ${r.slice(1).join(' ')}`);
  const out: IgmFileLine[] = [];
  for (const row of clean.slice(headerIdx + 1)) {
    if (row.filter(Boolean).length === 0) continue;
    const get = (label: string) => norm(row[header.indexOf(label)] ?? '');
    const pkgsRaw = get('Packages');
    const kind = get('PackageKind');
    const pkgsNum = Number(pkgsRaw.replace(/[^\d.]/g, '')) || 0;
    const weightRaw = get('Weight');
    const weightText = weightRaw && !/[a-z]/i.test(weightRaw) ? `${weightRaw} KG` : weightRaw;
    const vessel = [get('Vessel'), get('Voyage') ? `V.${get('Voyage').replace(/^V\.?\s*/i, '')}` : ''].filter(Boolean).join(' ');
    const parts = [
      ...preamble,
      vessel ? `Vessel: ${vessel}` : '',
      get('ETA') ? `ETA: ${get('ETA')}` : '',
      get('MBL') ? `MBL: ${get('MBL')}` : '',
      get('HBL') ? `HBL: ${get('HBL')}` : '',
      get('Shipper') ? `Shipper: ${get('Shipper')}` : '',
      get('Consignee') ? `Consignee: ${get('Consignee')}` : '',
      get('GSTIN') ? `GSTIN: ${get('GSTIN')}` : '',
      get('IEC') ? `IEC: ${get('IEC')}` : '',
      get('Container') ? `Container ${get('Container')}${get('Size') ? ` ${get('Size')}` : ''}` : '',
      get('Seal') ? `Seal: ${get('Seal')}` : '',
      pkgsRaw ? `${pkgsNum || pkgsRaw}${kind ? ` ${kind}` : /[a-z]/i.test(pkgsRaw) ? '' : ' PKGS'}` : '',
      weightText ? `Gross weight ${weightText}` : '',
      get('Cargo') ? `Cargo: ${get('Cargo')}` : '',
    ].filter(Boolean);
    const text = parts.join('\n');
    const d = extractIgmDraftFromText(text);
    const pasted = /\bV\.?\s*([A-Z0-9]+)/i.exec(d.vesselVoyage.value || '');
    const line: IgmLineInput = {
      ...blankIgmLine(),
      vesselName: d.vesselName || '',
      voyageNumber: d.voyageNumber || (pasted ? pasted[1] : ''),
      eta: d.eta.value || '',
      mblNumber: d.mblNumber.value || '',
      hblNumber: d.hblNumber.value || '',
      shipper: d.shipper.value || '',
      consignee: d.consignee.value || '',
      consigneeGstin: d.gstin.value || '',
      consigneeIec: d.iec.value || '',
      containerNumber: d.containers[0]?.containerNumber || get('Container').toUpperCase(),
      sealNumber: d.sealNumber.value || get('Seal'),
      sizeType: sizeTypeFromText(get('Size') || text),
      cargoDescription: d.cargoDescription.value || get('Cargo'),
      grossWeightKg: Number(d.grossWeightKg.value) || 0,
      packageCount: pkgsRaw ? `${pkgsNum || pkgsRaw}${kind ? ` ${kind}` : ''}`.toUpperCase() : '',
      cfsName: get('CfsName'),
    };
    const movement = get('CargoMovement').toUpperCase();
    const extra: IgmFileLine['extra'] = {
      ...(['LC', 'TI', 'TC'].includes(movement) ? { cargoMovement: movement as 'LC' | 'TI' | 'TC' } : {}),
      ...(get('Nature') ? { natureOfCargo: get('Nature') } : {}),
      ...(get('ItemType') ? { itemType: get('ItemType') } : {}),
      ...(get('FinalDestination') ? { finalDestination: get('FinalDestination') } : {}),
      ...(get('CfsCode') ? { cfsCode: get('CfsCode') } : {}),
      ...(pkgsNum ? { packagesNumber: pkgsNum } : {}),
      ...(kind ? { packageKind: kind.toUpperCase() } : {}),
      ...(get('Marks') ? { marks: get('Marks') } : {}),
    };
    const problems: string[] = [];
    if (!line.vesselName) problems.push('Vessel missing');
    if (!line.hblNumber && !line.mblNumber) problems.push('HBL or MBL number missing');
    if (!line.consignee) problems.push('Consignee missing');
    out.push({ line, extra, text, problems });
  }
  return out;
}

/** Lines of the same vessel and voyage go into one IGM. */
export function groupIgmFileLines(lines: IgmFileLine[]): IgmFileLine[][] {
  const groups = new Map<string, IgmFileLine[]>();
  for (const l of lines) {
    const k = `${l.line.vesselName.toUpperCase()}|${l.line.voyageNumber.toUpperCase()}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(l);
  }
  return [...groups.values()];
}
