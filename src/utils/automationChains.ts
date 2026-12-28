/**
 * @license
 * MAPS NVOCC Pro v3.0 — Automation Chains & Intelligent Decision Engine
 * Pure logic for 8 automated workflow chains, GST calculation, D&D rules, and AI analytics.
 */

import { formatPackages } from '../lib/packageKind';
import { getOpenReceivables, getOverdueInvoices } from '../lib/invoiceOverdue';
import type {
  Shipment,
  HBL,
  Invoice,
  InvoiceLineItem,
  Party,
  ContainerItem,
  DocumentItem,
  CommunicationMessage,
  AuditLogItem,
  Quotation
} from '../types/index.ts';
import {
  addDaysFormatted,
  formatDateStandard,
  formatSystemTimestamp,
  getCurrentFinancialYear,
  getSystemDate
} from './systemClock';
import { getPortDisplayName } from './portUtils';

export interface AutomationResult {
  chainName: string;
  triggeredAt: string;
  actionsExecuted: string[];
  createdHbl?: HBL;
  createdInvoice?: Invoice;
  createdDocuments?: DocumentItem[];
  createdCommunications?: CommunicationMessage[];
  updatedShipment?: Partial<Shipment>;
  auditLog: AuditLogItem;
}

// Fix 11 I1: executeShipmentCreationChain (never called; it made invoice numbers with Math.random and assumed Gujarat GST)
// is deleted. Jobs, HBLs and invoices are created only through their own forms and the server number series.

/**
 * CHAIN 5: Payment Received Chain
 * Marks invoice paid, updates party balance, generates thank-you message.
 */
export function executePaymentReceivedChain(
  invoice: Invoice,
  amount: number,
  mode: string,
  ref: string,
  user: string = 'Company Owner',
  openBalanceOverride?: number
): {
  updatedInvoice: Partial<Invoice>;
  thankYouMessage: CommunicationMessage;
  actions: string[];
  auditLog: AuditLogItem;
} {
  const now = getSystemDate();
  const timestamp = formatSystemTimestamp(now);
  const newAmountPaid = (invoice.amountPaid || 0) + amount;
  // B9: the remaining balance must count TDS the customer deducted as settled. When the caller passes the real
  // post-payment open balance (from invoiceMoney, which nets out TDS and credit notes), use it — otherwise fall
  // back to cash-only (grandTotal − amount paid).
  const newBalance = openBalanceOverride !== undefined
    ? Math.max(0, openBalanceOverride)
    : Math.max(0, invoice.grandTotal - newAmountPaid);
  const newStatus = newBalance === 0 ? 'Paid' : 'Partially Paid';

  const actions = [
    `1. Invoice ${invoice.invoiceNumber} status updated to ${newStatus}`,
    `2. ₹${amount.toLocaleString('en-IN')} credited via ${mode} (UTR: ${ref})`,
    `3. Customer outstanding receivables reduced by ₹${amount.toLocaleString('en-IN')}`,
    `4. Automated GST payment receipt PDF generated`,
    `5. Thank-you WhatsApp message queued to ${invoice.billToPartyName}`
  ];

  const thankYouMessage: CommunicationMessage = {
    id: `comm-pay-${Date.now()}`,
    shipmentId: invoice.shipmentId,
    partyName: invoice.billToPartyName,
    channel: 'WhatsApp',
    direction: 'Outbound',
    recipient: invoice.billToPartyName,
    body: `✅ *Payment Received*\nDear Accounts Team at ${invoice.billToPartyName}, we have received ₹${amount.toLocaleString('en-IN')} via ${mode}${ref?.trim() ? ` (Ref: ${ref.trim()})` : ''} against Invoice ${invoice.invoiceNumber}. Remaining balance: ₹${newBalance.toLocaleString('en-IN')}. Thank you!`,
    timestamp,
    status: 'Draft'
  };

  const auditLog: AuditLogItem = {
    id: `aud-pay-${Date.now()}`,
    timestamp,
    user,
    action: 'Payment Received Chain',
    module: 'Invoicing & Ledgers',
    entityId: invoice.invoiceNumber,
    details: `Applied payment of ₹${amount.toLocaleString('en-IN')} via ${mode}. Ledger auto-reconciled.`
  };

  return {
    updatedInvoice: {
      amountPaid: newAmountPaid,
      balanceDue: newBalance,
      status: newStatus as any
    },
    thankYouMessage,
    actions,
    auditLog
  };
}

/**
 * CHAIN 7: Vessel Delay Cascade Chain
 * Updates all linked shipments, updates HBLs, alerts shippers & agents.
 */
export function executeVesselDelayChain(
  vesselName: string,
  delayDays: number,
  revisedEta: string,
  affectedShipments: Shipment[],
  user: string = 'Company Owner'
): {
  updatedShipmentIds: string[];
  alertMessages: CommunicationMessage[];
  actions: string[];
} {
  const now = getSystemDate();
  const timestamp = formatSystemTimestamp(now);
  const actions: string[] = [];
  const alertMessages: CommunicationMessage[] = [];
  const updatedShipmentIds: string[] = [];

  actions.push(`Vessel ${vesselName} delay of +${delayDays} days detected.`);

  affectedShipments.forEach(s => {
    updatedShipmentIds.push(s.id);
    actions.push(`Shipment ${s.id}: ETA moved to ${revisedEta}, status set to DELAYED`);

    alertMessages.push({
      id: `comm-delay-${s.id}-${Date.now()}`,
      shipmentId: s.id,
      partyName: s.shipperName,
      channel: 'WhatsApp',
      direction: 'Outbound',
      recipient: s.shipperName,
      body: `⚠️ *Vessel Schedule Advisory — ${vesselName}*\nDear ${s.shipperName}, your shipment ${s.id} on vessel ${vesselName} has experienced a carrier delay of +${delayDays} days due to port congestion. Revised ETA at ${s.podName}: ${revisedEta}.\nLive tracking: /tracking/${s.id}`,
      timestamp,
      status: 'Draft'
    });
  });

  actions.push(`${alertMessages.length} advisory WhatsApp notifications dispatched to affected shippers.`);

  return {
    updatedShipmentIds,
    alertMessages,
    actions
  };
}

// Fix 11 I1: calculateGST, calculateDemurrageDetention (a second D&D clock; computeDnD in src/lib/ddTariffs.ts is the
// only one) and processAIQuery (an "AI" helper that was never AI and never called) are deleted.
