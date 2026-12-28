/**
 * Round 11c (F1): the alerts bell is built from the company's own records, each with a stored time.
 *
 *   - new HBL / new MBL            (audit log rows, last 7 days)
 *   - job status changes            (audit log rows "Updated Shipment" that changed the status, last 7 days)
 *   - export cut-off within 24 h    (job cut-off dates; never for imports)
 *   - invoice overdue               (due date passed, balance open)
 *
 * No canned notice, no sample container number, no sample customer. When nothing qualifies the list is empty
 * and the bell says "No alerts".
 */
import { jobsWithCutoffs, parseAuditTimestamp } from './dashboardView';
import { parseCutoffDateTime } from './time';
import { getInvoiceDaysOverdue, isInvoiceOverdue } from './invoiceOverdue';

import { canAccessModule } from '../utils/rbac';
import { plainAuditDetails } from './auditWording';

type Rec = Record<string, any>;

export type AlertType = 'shipment' | 'invoice' | 'agent' | 'document' | 'payment';

export interface AlertItem {
  id: string;
  type: AlertType;
  title: string;
  description: string;
  /** When it happened (or, for cut-offs, when it is due). */
  at: Date;
  /** "10 mins ago", "in 5 h" ... worked out from `at` and the current time. */
  ago: string;
  priority: 'critical' | 'high' | 'normal';
  route: { view: string; param?: string };
}

const DAY = 86_400_000;

export function relativeTime(at: Date, now: Date): string {
  const diff = at.getTime() - now.getTime();
  const abs = Math.abs(diff);
  const mins = Math.max(1, Math.round(abs / 60_000));
  const text = mins < 60 ? `${mins} min${mins === 1 ? '' : 's'}` : abs < DAY ? `${Math.round(abs / 3_600_000)} h` : `${Math.round(abs / DAY)} d`;
  return diff >= 0 ? `in ${text}` : `${text} ago`;
}

const CUTOFFS: Array<[string, string]> = [['CY gate-in', 'cyCutoff'], ['VGM', 'vgmCutoff'], ['SI', 'siCutoff'], ['Documentation', 'docCutoff']];

export function buildAlerts(input: {
  shipments: Rec[];
  invoices: Rec[];
  auditLogs: Rec[];
  now: Date;
  today: Date;
  /** how far back audit-based alerts go (days) */
  lookbackDays?: number;
}): AlertItem[] {
  const { shipments, invoices, auditLogs, now, today } = input;
  const lookback = (input.lookbackDays ?? 7) * DAY;
  const out: AlertItem[] = [];

  // 1. export cut-offs due within the next 24 hours
  for (const s of jobsWithCutoffs(shipments || [])) {
    for (const [label, key] of CUTOFFS) {
      const dt = parseCutoffDateTime(s[key]);
      if (!dt) continue;
      const diff = dt.getTime() - now.getTime();
      if (diff <= 0 || diff > DAY) continue;
      const box = s.containers?.[0]?.containerNumber;
      out.push({
        id: `cutoff-${s.id}-${key}`,
        type: 'shipment',
        title: `${label} cut-off within 24 hours: ${s.id}`,
        description: `${s.vesselName || 'Vessel not set'}${s.voyageNumber ? ` / ${s.voyageNumber}` : ''}${box ? ` · container ${box}` : ''}. Due ${s[key]}.`,
        at: dt,
        ago: relativeTime(dt, now),
        priority: diff <= 6 * 3_600_000 ? 'critical' : 'high',
        route: { view: 'shipments', param: s.id },
      });
    }
  }

  // 2. overdue invoices
  for (const inv of invoices || []) {
    if (!isInvoiceOverdue(inv as any, today)) continue;
    const days = getInvoiceDaysOverdue(inv as any, today);
    const due = parseAuditTimestamp(String(inv.dueDate || '')) || today;
    out.push({
      id: `invoice-${inv.id || inv.invoiceNumber}`,
      type: 'invoice',
      title: `Invoice overdue: ${inv.billToPartyName || inv.customerName || 'customer'}`,
      description: `${inv.invoiceNumber} is overdue by ${days} day${days === 1 ? '' : 's'}.`,
      at: due,
      ago: relativeTime(due, now),
      priority: days > 30 ? 'critical' : 'high',
      route: { view: 'invoicing', param: inv.invoiceNumber },
    });
  }

  // 3. audit-based alerts: new HBL / MBL and status changes (with their stored time)
  for (const a of auditLogs || []) {
    const at = parseAuditTimestamp(a.timestamp);
    if (!at || now.getTime() - at.getTime() > lookback || at.getTime() > now.getTime() + 60_000) continue;
    const action = String(a.action || '');
    if (/^Created HBL$/.test(action) || /^Created HBL Draft/.test(action)) {
      out.push({
        id: `audit-${a.id}`, type: 'document', title: `New HBL ${a.entityId}`, description: String(a.details || ''),
        at, ago: relativeTime(at, now), priority: 'normal', route: { view: 'hbl' },
      });
    } else if (/^Logged MBL$/.test(action)) {
      out.push({
        id: `audit-${a.id}`, type: 'document', title: `New MBL ${a.entityId}`, description: String(a.details || ''),
        at, ago: relativeTime(at, now), priority: 'normal', route: { view: 'mbl' },
      });
    } else if (/^Updated Shipment$/.test(action) && /\bstatus\b/i.test(String(a.details || ''))) {
      out.push({
        id: `audit-${a.id}`, type: 'shipment', title: `Status changed: ${a.entityId}`, description: plainAuditDetails(action, String(a.details || ''), a),
        at, ago: relativeTime(at, now), priority: 'normal', route: { view: 'shipments', param: a.entityId },
      });
    }
  }

  // nearest cut-offs and newest events first
  const dueSoon = out.filter(o => o.at.getTime() > now.getTime()).sort((x, y) => x.at.getTime() - y.at.getTime());
  const past = out.filter(o => o.at.getTime() <= now.getTime()).sort((x, y) => y.at.getTime() - x.at.getTime());
  return [...dueSoon, ...past];
}

/** Fix 14 S11: only the alerts whose page this login may open (Operations is not told about overdue bills). The bell and its list share it. */
export const alertsForUser = (user: { role?: string }, input: Parameters<typeof buildAlerts>[0]): AlertItem[] =>
  buildAlerts(input).filter(a => canAccessModule(user?.role, a.route.view));
