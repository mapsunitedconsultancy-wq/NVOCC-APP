/**
 * Round 11c fix 4 (H1): the container number is optional at booking, so it is entered later on the job.
 * Pure rules for that edit: what is saved on the job, and how the job's HBL(s) pick up the numbers (blank fields only).
 */
import { isBlankContainer } from './containerRequired';

type Box = { id?: string; containerNumber?: string; sealNumber?: string; [k: string]: any };

/** Apply the typed numbers and seals to the job's boxes, by position. Numbers are upper-cased and trimmed. */
export function applyContainerEdits<T extends Box>(boxes: T[], edits: Array<{ containerNumber: string; sealNumber: string }>): T[] {
  return boxes.map((b, i) => ({
    ...b,
    containerNumber: String(edits[i]?.containerNumber ?? b.containerNumber ?? '').trim().toUpperCase(),
    sealNumber: String(edits[i]?.sealNumber ?? b.sealNumber ?? '').trim().toUpperCase(),
  }));
}

/** The HBL's container rows after the job's numbers are entered: only blank number / seal fields are filled, by position. */
export function fillHblContainers<T extends Box>(hblContainers: T[] | undefined | null, jobBoxes: Box[]): T[] | null {
  if (!hblContainers || hblContainers.length === 0) return null;
  let changed = false;
  const next = hblContainers.map((hc, i) => {
    const jb = jobBoxes[i];
    if (!jb) return hc;
    const number = isBlankContainer(hc.containerNumber) ? String(jb.containerNumber || '').trim() : hc.containerNumber;
    const seal = String(hc.sealNumber || '').trim() ? hc.sealNumber : String(jb.sealNumber || '').trim();
    if (number !== hc.containerNumber || seal !== hc.sealNumber) changed = true;
    return { ...hc, containerNumber: number, sealNumber: seal } as T;
  });
  return changed ? next : null;
}

/** The "containerAndSeals" text an HBL carries, from its rows (only rows that have a number). */
export function containerAndSealsText(rows: Box[]): string {
  return rows.filter(r => !isBlankContainer(r.containerNumber)).map(r => `${r.containerNumber}${String(r.sealNumber || '').trim() ? ` / Seal: ${r.sealNumber}` : ''}`).join('\n');
}
