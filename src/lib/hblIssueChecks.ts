/**
 * Round 11c fix 4 (H8): issuing an HBL (final). What must be there (blocks) and what is only worth a warning (no MBL or VGM yet).
 * A missing MBL or VGM never stops the issue: it is shown in the app's own confirm dialog so the person decides.
 */
import { vgmAcceptedFor, vgmsForBox } from './vgmChecks';
import { containerNeededMessage, isBlankContainer } from './containerRequired';
import { hblContainerRows, parentMblNumber } from './printFacts';
import { hblDiffersFromJob } from './jobVoyageChange';
import { hblDifferenceWarnings } from './docMatchText';
import type { DocumentMatch } from './docMatch';

type Rec = Record<string, any>;

/** Things that stop the HBL being issued. Empty when it can be issued. */
export function hblIssueBlocks(hbl: Rec | undefined | null): string[] {
  if (!hbl) return ['HBL not found.'];
  const out: string[] = [];
  const missing: string[] = [];
  if (!String(hbl.shipperName || '').trim()) missing.push('shipper');
  if (!String(hbl.consigneeText || '').trim()) missing.push('consignee');
  const rows = hblContainerRows(hbl);
  if (!String(hbl.containerAndSeals || '').trim() && rows.length === 0 && !(hbl.containers || []).length) missing.push('containers');
  if (missing.length > 0) out.push(`Fill in the ${missing.join(', ')} on this HBL before issuing it.`);
  const blank = (hbl.containers || []).filter((c: Rec) => isBlankContainer(c?.containerNumber)).length;
  if (blank > 0) out.push(containerNeededMessage('HBL issue', blank));
  return out;
}

/** Warnings shown in the confirm dialog: no MBL linked yet, no VGM filed yet for its containers. */
export function hblIssueWarnings(hbl: Rec | undefined | null, mbls: Rec[] = [], shipments: Rec[] = [], vgmDeclarations: Rec[] = [], docMatch?: DocumentMatch | null): string[] {
  if (!hbl) return [];
  const out: string[] = [];
  if (!parentMblNumber(hbl, mbls, shipments)) out.push('No MBL is linked to this HBL yet.');
  const numbers = hblContainerRows(hbl).map(c => String(c.containerNumber || '').trim().toUpperCase()).filter(Boolean);
  // Fix 11 C7: the one rule: the VGM of THIS job and box, accepted (acknowledged / terminal-accepted). A Draft or
  // another job's VGM does not count.
  const jobId = String(hbl.shipmentId || '').trim();
  // Fix 14 T3: an import box is weighed at the origin: no VGM of ours is missing
  const job = jobId ? (shipments || []).find(j => j.id === jobId) : undefined;
  const isImport = job && (String(job.jobType || '').toLowerCase() === 'import' || String(job.direction || '').toUpperCase() === 'IMPORT');
  const noVgm = isImport ? [] : numbers.filter(n => !vgmAcceptedFor(jobId, n, vgmDeclarations));
  const draftOnly = noVgm.filter(n => vgmsForBox(jobId, n, vgmDeclarations).length > 0);
  if (noVgm.length > 0) out.push(`No accepted VGM yet for ${noVgm.join(', ')}${draftOnly.length > 0 ? ` (${draftOnly.join(', ')}: VGM recorded but not acknowledged by the line / terminal)` : ''}.`);
  // Fix 11 D9: LEO missing (export), the HBL differs from its job, the VGM (minus tare) differs from the HBL cargo weight
  if (job && !isImport && !String(job.leoDate || '').trim()) out.push('No LEO (Let Export Order) recorded for this job yet.');
  for (const d of hblDiffersFromJob(hbl, job)) out.push(`The HBL and the job differ: ${d}.`);
  const w = hblVgmWeightGap(hbl, vgmDeclarations);
  if (w) out.push(w);
  // Fix 13 B3: what the other documents say differently (a warning, never a block)
  out.push(...hblDifferenceWarnings(docMatch, String(hbl.id || '')));
  return out;
}

/**
 * Fix 11 D9: the VGM (cargo + tare) minus the box tare should be close to the HBL cargo gross weight. More than 2%
 * apart: a warning naming both figures (the HBL is cargo only; the VGM is cargo + tare).
 */
export function hblVgmWeightGap(hbl: Rec | undefined | null, vgmDeclarations: Rec[] = []): string {
  if (!hbl) return '';
  const jobId = String(hbl.shipmentId || '').trim();
  const rows = hblContainerRows(hbl);
  let vgmCargo = 0;
  let counted = 0;
  for (const c of rows) {
    const no = String(c.containerNumber || '').trim().toUpperCase();
    if (!no) continue;
    const v = vgmsForBox(jobId, no, vgmDeclarations).filter(x => !x.replacedById && x.status !== 'Rejected').slice(-1)[0];
    const vgmKg = Number(v?.vgmWeightKg) || 0;
    const tare = Number(v?.tareWeightKg) || 0;
    if (vgmKg > 0 && tare > 0) { vgmCargo += vgmKg - tare; counted += 1; }
  }
  const hblKg = Number(hbl.grossWeightKg) || 0;
  if (counted === 0 || hblKg <= 0 || counted < rows.filter(c => String(c.containerNumber || '').trim()).length) return '';
  const gap = Math.abs(vgmCargo - hblKg) / hblKg;
  if (gap <= 0.02) return '';
  const fmt = (n: number) => `${Math.round(n).toLocaleString('en-IN')} kg`;
  return `Cargo gross on the HBL is ${fmt(hblKg)} but the VGM minus tare is ${fmt(vgmCargo)} (${(gap * 100).toFixed(1)}% apart). Check the weights before issue.`;
}
