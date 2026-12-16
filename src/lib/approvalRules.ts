/**
 * Round 11c (F7): Settings > Approval chains. A rule may say "Enforced" only when its module really checks it.
 *
 *   - Credit limit exception     : the New Booking step 7 holds a booking whose value breaks the shipper credit limit
 *   - DO release waiver          : the Delivery Order issue gates need a logged Finance / Super Admin waiver
 *   - Dangerous goods authorise  : DG authorise needs a carrier approval ref or an approved DG_RELEASE request, and only
 *                                  Super Admin / Operations may authorise
 *   - D&D tariff discount        : no module checks this yet -> "Not enforced yet"
 */
export interface ApprovalRule {
  key: 'credit_limit' | 'do_waiver' | 'dd_discount' | 'dg_authorise';
  title: string;
  desc: string;
  approver: string;
  /** Where the rule is checked; null = not checked anywhere yet */
  enforcedIn: string | null;
}

export const APPROVAL_RULES: ApprovalRule[] = [
  {
    key: 'credit_limit',
    title: 'Credit Limit Exception Approval',
    desc: "Required when a booking would take the shipper over the credit limit set in the Party Master",
    approver: 'Super Admin or Finance',
    enforcedIn: 'New Booking',
  },
  {
    key: 'do_waiver',
    title: 'Delivery Order (DO) Release Waiver',
    desc: 'Allows issuing a DO without a surrendered / telex-released HBL or paid job invoices; the waiver and its reason are logged',
    approver: 'Finance or Super Admin',
    enforcedIn: 'Delivery Order',
  },
  {
    key: 'dd_discount',
    title: 'Carrier Demurrage & Detention Tariff Discount',
    desc: 'Discounts on accrued container detention above the standard carrier daily slab',
    approver: 'Operations Head',
    enforcedIn: null,
  },
  {
    key: 'dg_authorise',
    title: 'Dangerous Goods (IMDG) Authorise for Loading',
    desc: 'A dangerous-goods container is authorised only with a carrier approval reference or an approved release request',
    approver: 'Super Admin or Operations',
    enforcedIn: 'Dangerous Goods',
  },
];

export function approvalRuleLabel(rule: ApprovalRule): string {
  return rule.enforcedIn ? `Enforced in ${rule.enforcedIn}` : 'Not enforced yet';
}
