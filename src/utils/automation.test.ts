import test from 'node:test';
import assert from 'node:assert/strict';
// Fix 11 I1: calculateGST, calculateDemurrageDetention, executeShipmentCreationChain and processAIQuery were never
// called by the app and are deleted, with their tests. The payment chain (used by recordPayment) keeps its test.
import { executePaymentReceivedChain } from './automationChains.ts';
import type { Shipment, Party, Invoice } from '../types/index.ts';
import { addDaysFormatted, getSystemDate } from './systemClock.ts';
// Fix 11 F1: the app has no fixed rate any more; this test keeps its own fixture rate
const DEFAULT_SYSTEM_ROE = 84.25;

test('Payment Received Chain marks invoice as Paid when full amount received', () => {
  const sampleInvoice: Invoice = {
    id: 'INV-100',
    invoiceNumber: 'MAPS/24-25/INV/100',
    invoiceType: 'Tax Invoice',
    invoiceDate: addDaysFormatted(getSystemDate(), -8),
    dueDate: addDaysFormatted(getSystemDate(), 7),
    billToPartyId: 'p-1',
    billToPartyName: 'Krishna Ceramics',
    billToAddress: 'Morbi',
    billToGstin: '24AAACK1234F1Z9',
    billToState: 'Gujarat',
    billToStateCode: '24',
    placeOfSupply: 'Mundra',
    isExport: false,
    isReverseCharge: false,
    lineItems: [],
    subtotal: 100000,
    cgstAmount: 9000,
    sgstAmount: 9000,
    igstAmount: 0,
    totalTax: 18000,
    roundOff: 0,
    grandTotal: 118000,
    amountInWords: '',
    amountPaid: 0,
    balanceDue: 118000,
    status: 'Issued',
    paymentTerms: '15 Days'
  };

  const result = executePaymentReceivedChain(sampleInvoice, 118000, 'HDFC RTGS', 'UTR887123');
  assert.equal(result.updatedInvoice.status, 'Paid');
  assert.equal(result.updatedInvoice.balanceDue, 0);
  assert.equal(result.updatedInvoice.amountPaid, 118000);
  assert.ok(result.thankYouMessage.body.includes('Payment Received'));
});

