/**
 * Round 11c fix 4 (H8): issuing an HBL (final). What must be there (blocks) and what is only worth a warning (no MBL or VGM yet).
 * A missing MBL or VGM never stops the issue: it is shown in the app's own confirm dialog so the person decides.
 */
import { vgmAcceptedFor, vgmsForBox } from './vgmChecks';
import { containerNeededMessage, isBlankContainer } from './containerRequired';
import { hblContainerRows, parentMblNumber } from './printFacts';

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
export function hblIssueWarnings(hbl: Rec | undefined | null, mbls: Rec[] = [], shipments: Rec[] = [], vgmDeclarations: Rec[] = []): string[] {
  if (!hbl) return [];
  const out: string[] = [];
  if (!parentMblNumber(hbl, mbls, shipments)) out.push('No MBL is linked to this HBL yet.');
  const numbers = hblContainerRows(hbl).map(c => String(c.containerNumber || '').trim().toUpperCase()).filter(Boolean);
  // Fix 11 C7: the one rule: the VGM of THIS job and box, accepted (acknowledged / terminal-accepted). A Draft or
  // another job's VGM does not count.
  const jobId = String(hbl.shipmentId || '').trim();
  const noVgm = numbers.filter(n => !vgmAcceptedFor(jobId, n, vgmDeclarations));
  const draftOnly = noVgm.filter(n => vgmsForBox(jobId, n, vgmDeclarations).length > 0);
  if (noVgm.length > 0) out.push(`No accepted VGM yet for ${noVgm.join(', ')}${draftOnly.length > 0 ? ` (${draftOnly.join(', ')}: VGM recorded but not acknowledged by the line / terminal)` : ''}.`);
  return out;
}
