/**
 * Fix 11 F5: vendor bills (payables). One place for the rules every screen and the context use:
 *  - VENDOR_COST_HEADS: the cost heads a bill line can be booked to. They are the same heads as the job's planned costs
 *    (VGM included), so a VGM bill replaces the VGM estimate instead of landing under Misc next to it.
 *  - vendorPaymentsOf / vendorBillMoney: each payment is one entry in `bill.payments` (date, amount, mode, UTR, bank);
 *    a reversed payment stays in the list, marked, and no longer counts. An old bill paid before this list existed keeps
 *    its saved paid amount as one "old payment" (it still shows as paid).
 *  - vendorPaymentProblems: amount > 0 and not more than the balance, a date (not in the future), a mode, a UTR.
 *  - vendorApproveProblem: only a user with vendorBill.approve, and not the person who booked the bill, unless the
 *    company has only one such user (then it is allowed, with a note in the audit log).
 *  - vendorDeleteProblem: an approved or paid bill is not deleted (it is cancelled with a reason instead).
 *  - findDuplicateVendorBill: the same vendor + bill number is booked once.
 */
import type { VendorBill } from '../types';
import { can } from '../utils/rbac';

type Rec = Record<string, any>;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export const VENDOR_COST_HEADS = ['Ocean Freight', 'THC', 'CFS', 'VGM', 'Transport', 'CHA', 'Detention', 'Agent FX', 'Co-Load', 'Documentation', 'Misc'] as const;

export interface VendorPayment {
  id: string;
  /** ISO yyyy-mm-dd: the day the money left the bank */
  date: string;
  amount: number;
  mode: string;
  utr: string;
  bankAccountId?: string;
  bankLabel?: string;
  note?: string;
  recordedBy: string;
  recordedAt: string;
  /** an old bill's single saved payment, shown as one payment */
  legacy?: boolean;
  reversed?: { at: string; by: string; reason: string };
}

export function vendorPaymentsOf(bill: Rec | null | undefined): VendorPayment[] {
  if (!bill) return [];
  if (Array.isArray(bill.payments)) return bill.payments as VendorPayment[];
  const paid = num(bill.paidAmountINR);
  if (paid <= 0) return [];
  return [{
    id: `legacy-${bill.id || bill.billNumber}`,
    date: '',
    amount: paid,
    mode: '',
    utr: String(bill.paymentRef || ''),
    recordedBy: '',
    recordedAt: '',
    legacy: true,
  }];
}

export interface VendorBillMoney {
  net: number;
  paid: number;
  balance: number;
  status: VendorBill['status'];
}

/** Paid, balance and status of a vendor bill from its payments (the one rule every screen and Tally use). */
export function vendorBillMoney(bill: Rec): VendorBillMoney {
  const net = r2(num(bill?.netPayableINR));
  const paid = r2(vendorPaymentsOf(bill).filter(p => !p.reversed).reduce((s, p) => s + num(p.amount), 0));
  const balance = r2(Math.max(0, net - paid));
  const stored = String(bill?.status || 'Pending Approval') as VendorBill['status'];
  let status: VendorBill['status'] = stored;
  if (stored === 'Cancelled' || stored === 'Disputed' || stored === 'Draft' || stored === 'Pending Approval') status = stored;
  else if (net > 0 && paid >= net - 0.005) status = 'Paid';
  else if (paid > 0) status = 'Partially Paid';
  else status = 'Approved';
  return { net, paid, balance, status };
}

/** The bill with its payments list and the saved paid / status fields worked out from it. */
export function withVendorPayments(bill: VendorBill, payments: VendorPayment[]): VendorBill {
  const next = { ...bill, payments } as VendorBill & { payments: VendorPayment[] };
  const m = vendorBillMoney(next);
  const last = [...payments].reverse().find(p => !p.reversed);
  return { ...next, paidAmountINR: m.paid, status: m.status, paymentRef: last?.utr || bill.paymentRef } as VendorBill;
}

export function vendorPaymentProblems(input: { bill: Rec; amount: number; date: string; mode: string; utr: string; todayIso: string }): string[] {
  const out: string[] = [];
  const st = String(input.bill?.status || '');
  if (st !== 'Approved' && st !== 'Partially Paid') out.push(`Status: a bill is paid only after it is approved (this one is ${st || 'not approved'}).`);
  const amount = num(input.amount);
  const bal = vendorBillMoney(input.bill).balance;
  if (!(amount > 0)) out.push('Amount: enter the amount paid.');
  else if (amount > bal + 0.005) out.push(`Amount: ₹${amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} is more than the balance of ₹${bal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`);
  if (!input.date) out.push('Payment date: pick the date the money was paid.');
  else if (input.todayIso && input.date > input.todayIso) out.push('Payment date: cannot be in the future.');
  if (!String(input.mode || '').trim()) out.push('Mode: pick how it was paid.');
  if (!String(input.utr || '').trim()) out.push('UTR / ref: type the UTR or cheque number from the bank advice.');
  return out;
}

/** Why this user cannot approve this bill ('' = allowed). `approverCount` = active users who hold vendorBill.approve. */
export function vendorApproveProblem(bill: Rec, user: Rec | null | undefined, approverCount: number): string {
  if (!can(user as any, 'vendorBill.approve')) return 'Only Finance or a Super Admin can approve a vendor bill.';
  const st = String(bill?.status || '');
  if (st !== 'Pending Approval' && st !== 'Draft' && st !== 'Disputed') return `This bill is already ${st}.`;
  const creator = String(bill?.createdById || bill?.createdBy || '').trim().toLowerCase();
  const me = [user?.id, user?.email, user?.name].map(v => String(v || '').trim().toLowerCase()).filter(Boolean);
  if (creator && me.includes(creator) && approverCount > 1) return 'You booked this bill, so another approver must approve it.';
  return '';
}

/** True when the approver is the bill's own creator and allowed only because the company has one approver. */
export function vendorSelfApproval(bill: Rec, user: Rec | null | undefined): boolean {
  const creator = String(bill?.createdById || bill?.createdBy || '').trim().toLowerCase();
  const me = [user?.id, user?.email, user?.name].map(v => String(v || '').trim().toLowerCase()).filter(Boolean);
  return Boolean(creator) && me.includes(creator);
}

/** Why the bill cannot be deleted ('' = it can). */
export function vendorDeleteProblem(bill: Rec): string {
  const st = String(bill?.status || '');
  if (vendorBillMoney(bill).paid > 0 || st === 'Paid' || st === 'Partially Paid') return 'This bill has payments. It cannot be deleted; reverse the payments, then cancel it with a reason.';
  if (st === 'Approved') return 'This bill is approved (it is a cost on the job). Cancel it with a reason instead of deleting it.';
  return '';
}

const key = (s: unknown) => String(s || '').replace(/[\s/-]/g, '').toUpperCase();

/** Another live bill of the same vendor with the same bill number (cancelled and deleted bills do not count). */
export function findDuplicateVendorBill(bills: Rec[], bill: { id?: string; vendorId?: string; vendorName?: string; vendorGstin?: string; billNumber?: string }): Rec | null {
  const no = key(bill.billNumber);
  if (!no) return null;
  const sameVendor = (b: Rec) =>
    (bill.vendorId && b.vendorId && b.vendorId === bill.vendorId) ||
    (bill.vendorGstin && b.vendorGstin && key(b.vendorGstin) === key(bill.vendorGstin)) ||
    key(b.vendorName) === key(bill.vendorName);
  return (bills || []).find(b => b && b.id !== bill.id && !b.deletedAt && b.status !== 'Cancelled' && key(b.billNumber) === no && sameVendor(b)) || null;
}
