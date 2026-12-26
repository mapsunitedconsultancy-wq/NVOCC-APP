/**
 * Fix 10 D13: match a bank statement to open invoices.
 * Parse the bank's CSV/XLSX rows with a column map the user sets once (date, narration, credit, UTR), then suggest a
 * matching open invoice for each credit line by UTR (exact), then amount + party name, then amount alone. The user
 * confirms each match, which records a receipt through the normal payment flow. Nothing is invented (R-c): an
 * unmatched row stays unmatched and listed.
 */

export interface BankColumnMap {
  date: number;        // column index
  narration: number;
  credit: number;
  utr: number;         // -1 when the bank file has no UTR column
}

export interface BankTxn {
  rowNumber: number;
  date: string;
  /** Fix 11 F4: the statement's value date as yyyy-mm-dd ('' when it cannot be read); the receipt is dated on it */
  dateIso: string;
  narration: string;
  amount: number;      // credit amount (money received), INR
  utr: string;
}

export interface OpenInvoiceLite {
  id: string;
  invoiceNumber: string;
  billToPartyName: string;
  balanceDue: number;
  invoiceDate?: string;
  /** Fix 11 F4: taxable value, so a receipt net of the customer's TDS (1%, 2% or 10%) still matches */
  taxable?: number;
}

export type MatchConfidence = 'utr' | 'amount_party' | 'amount' | 'none';

export interface BankMatch {
  txn: BankTxn;
  invoiceId: string | null;
  invoiceNumber: string | null;
  confidence: MatchConfidence;
  reason: string;
  /** Fix 11 F4: the TDS the customer kept when the credit equals the balance minus TDS (0 otherwise) */
  tdsINR: number;
}

/** Fix 11 F4: the statement date as yyyy-mm-dd: DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, YYYY-MM-DD, "10 Dec 2026", or a date cell. */
export function bankDateIso(v: unknown): string {
  if (v instanceof Date && !isNaN(v.getTime())) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  const s = String(v ?? '').trim();
  if (!s) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  const ok = (y: number, m: number, d: number) => {
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? `${y}-${pad(m)}-${pad(d)}` : '';
  };
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return ok(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) return ok(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  m = s.match(/^(\d{1,2})[\s/-]([A-Za-z]{3})[A-Za-z]*[\s/,-]+(\d{2,4})$/);
  if (m) {
    const mi = MONTHS.indexOf(m[2].toLowerCase());
    if (mi >= 0) return ok(m[3].length === 2 ? 2000 + +m[3] : +m[3], mi + 1, +m[1]);
  }
  return '';
}

/** Fix 11 F4: the payment mode named in the narration (one of PAYMENT_MODES), NEFT when none is named. */
export function paymentModeFromNarration(narration: string): 'NEFT' | 'RTGS' | 'IMPS' | 'UPI' | 'Cheque' | 'SWIFT / Wire' {
  const n = String(narration || '').toUpperCase();
  if (/\bRTGS\b/.test(n)) return 'RTGS';
  if (/\bIMPS\b/.test(n)) return 'IMPS';
  if (/\bUPI\b/.test(n)) return 'UPI';
  if (/\b(CHQ|CHEQUE|CLG|CLEARING)\b/.test(n)) return 'Cheque';
  if (/\b(SWIFT|INWARD REMIT|FIRC)\b/.test(n)) return 'SWIFT / Wire';
  return 'NEFT';
}

const num = (v: any) => {
  const s = String(v ?? '').replace(/[,₹\s]/g, '').replace(/[()]/g, '');
  const n = Number(s);
  return isNaN(n) ? 0 : n;
};
const norm = (s: any) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/** Guess the column map from the header row, so the user usually only confirms it. -1 = not found. */
export function guessColumnMap(header: any[]): BankColumnMap {
  const find = (...needles: string[]) => {
    for (let i = 0; i < header.length; i++) {
      const h = norm(header[i]);
      if (needles.some(n => h.includes(n))) return i;
    }
    return -1;
  };
  const credit = find('credit', 'deposit', 'cr amount', 'amount (cr)', 'cr');
  return {
    date: find('date', 'txn date', 'value date'),
    narration: find('narration', 'description', 'particular', 'remark', 'details'),
    credit: credit === -1 ? find('amount') : credit,
    utr: find('utr', 'ref no', 'reference', 'cheque', 'chq', 'rrn'),
  };
}

/** Turn the bank rows (array-of-arrays, first row = header) into credit transactions using the column map. */
export function parseBankTxns(aoa: any[][], map: BankColumnMap): BankTxn[] {
  const out: BankTxn[] = [];
  for (let r = 1; r < aoa.length; r++) {
    const row = aoa[r] || [];
    if (row.every(c => String(c ?? '').trim() === '')) continue;
    const amount = map.credit >= 0 ? num(row[map.credit]) : 0;
    if (amount <= 0) continue; // only money received (credits)
    out.push({
      rowNumber: r,
      date: map.date >= 0 ? (row[map.date] instanceof Date ? bankDateIso(row[map.date]) : String(row[map.date] ?? '').trim()) : '',
      dateIso: map.date >= 0 ? bankDateIso(row[map.date]) : '',
      narration: map.narration >= 0 ? String(row[map.narration] ?? '').trim() : '',
      amount,
      utr: map.utr >= 0 ? String(row[map.utr] ?? '').trim() : '',
    });
  }
  return out;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** A party name mentioned in the narration? (loose contains, both ways) */
function narrationMentions(narration: string, party: string): boolean {
  const n = norm(narration), p = norm(party);
  if (!p || p.length < 4) return false;
  if (n.includes(p)) return true;
  // try the first significant word of the party name
  const word = p.split(' ').find(w => w.length >= 4);
  return Boolean(word && n.includes(word));
}

/**
 * Suggest a match for each transaction. UTR exact match wins; then amount equal AND party named in the narration;
 * then a unique invoice with the same open balance. Ambiguous amount-only (more than one invoice) stays unmatched.
 */
/** Fix 11 F4: the TDS the customer kept if `amount` = balance, or balance minus 1%, 2% or 10% of the taxable value; null = no match. */
export function tdsForMatch(amount: number, inv: OpenInvoiceLite): number | null {
  const amt = round2(amount);
  const bal = round2(inv.balanceDue);
  if (amt === bal) return 0;
  const taxable = Number(inv.taxable) || 0;
  if (!(taxable > 0)) return null;
  for (const pct of [1, 2, 10]) {
    const tds = round2((taxable * pct) / 100);
    // a bank credit is often rounded to the rupee
    if (Math.abs(round2(bal - tds) - amt) <= 1) return round2(bal - amt);
  }
  return null;
}

export function suggestMatches(txns: BankTxn[], open: OpenInvoiceLite[]): BankMatch[] {
  const openList = open.filter(i => round2(i.balanceDue) > 0);
  return txns.map(txn => {
    const amt = round2(txn.amount);
    const exact = openList.filter(i => round2(i.balanceDue) === amt);
    // Fix 11 F4: a receipt net of the customer's TDS still matches (exact balance first)
    const netOfTds = openList.filter(i => round2(i.balanceDue) !== amt && tdsForMatch(amt, i) !== null);
    const tdsOf = (i: OpenInvoiceLite) => tdsForMatch(amt, i) || 0;
    const tdsNote = (i: OpenInvoiceLite) => (tdsOf(i) > 0 ? ` after TDS of ₹${tdsOf(i).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '');
    const pick = (i: OpenInvoiceLite, confidence: MatchConfidence, reason: string): BankMatch => ({ txn, invoiceId: i.id, invoiceNumber: i.invoiceNumber, confidence, reason, tdsINR: tdsOf(i) });

    for (const sameAmount of [exact, netOfTds]) {
      // 1) invoice number quoted in the narration (strongest signal; banks often carry it)
      const byRef = sameAmount.find(i => i.invoiceNumber && norm(txn.narration).includes(norm(i.invoiceNumber)));
      if (byRef) return pick(byRef, 'utr', `Invoice ${byRef.invoiceNumber} is quoted in the narration and the amount matches${tdsNote(byRef)}`);

      // 2) amount + party in narration (reliable without a stored UTR)
      const amountAndParty = sameAmount.filter(i => narrationMentions(txn.narration, i.billToPartyName));
      if (amountAndParty.length === 1) return pick(amountAndParty[0], 'amount_party', `Amount ₹${amt} matches ${amountAndParty[0].invoiceNumber}${tdsNote(amountAndParty[0])} and the party is named in the narration`);

      // 3) unique amount match
      if (sameAmount.length === 1) return pick(sameAmount[0], 'amount', `Amount ₹${amt} matches one open invoice (${sameAmount[0].invoiceNumber})${tdsNote(sameAmount[0])} — check the party`);
      if (sameAmount.length > 1) return { txn, invoiceId: null, invoiceNumber: null, confidence: 'none', reason: `${sameAmount.length} open invoices have this amount — pick one`, tdsINR: 0 };
    }

    // nothing confident
    return { txn, invoiceId: null, invoiceNumber: null, confidence: 'none', reason: 'No open invoice matches this amount', tdsINR: 0 };
  });
}

export const BANK_FIELDS: Array<{ key: keyof BankColumnMap; label: string; optional?: boolean }> = [
  { key: 'date', label: 'Date' },
  { key: 'narration', label: 'Narration / Description' },
  { key: 'credit', label: 'Credit (money in)' },
  { key: 'utr', label: 'UTR / Reference', optional: true },
];
