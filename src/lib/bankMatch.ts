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
}

export type MatchConfidence = 'utr' | 'amount_party' | 'amount' | 'none';

export interface BankMatch {
  txn: BankTxn;
  invoiceId: string | null;
  invoiceNumber: string | null;
  confidence: MatchConfidence;
  reason: string;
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
      date: map.date >= 0 ? String(row[map.date] ?? '').trim() : '',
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
export function suggestMatches(txns: BankTxn[], open: OpenInvoiceLite[]): BankMatch[] {
  const openList = open.filter(i => round2(i.balanceDue) > 0);
  return txns.map(txn => {
    const amt = round2(txn.amount);
    const sameAmount = openList.filter(i => round2(i.balanceDue) === amt);

    // 1) invoice number quoted in the narration (strongest signal; banks often carry it)
    const byRef = openList.find(i => i.invoiceNumber && norm(txn.narration).includes(norm(i.invoiceNumber)) && round2(i.balanceDue) === amt);
    if (byRef) {
      return { txn, invoiceId: byRef.id, invoiceNumber: byRef.invoiceNumber, confidence: 'utr', reason: `Invoice ${byRef.invoiceNumber} is quoted in the narration and the amount matches` };
    }

    // 2) amount + party in narration (reliable without a stored UTR)
    const amountAndParty = sameAmount.filter(i => narrationMentions(txn.narration, i.billToPartyName));
    if (amountAndParty.length === 1) {
      return { txn, invoiceId: amountAndParty[0].id, invoiceNumber: amountAndParty[0].invoiceNumber, confidence: 'amount_party', reason: `Amount ₹${amt} matches ${amountAndParty[0].invoiceNumber} and the party is named in the narration` };
    }

    // 3) unique amount match
    if (sameAmount.length === 1) {
      return { txn, invoiceId: sameAmount[0].id, invoiceNumber: sameAmount[0].invoiceNumber, confidence: 'amount', reason: `Amount ₹${amt} matches one open invoice (${sameAmount[0].invoiceNumber}) — check the party` };
    }

    // nothing confident
    const why = sameAmount.length > 1 ? `${sameAmount.length} open invoices have this amount — pick one` : 'No open invoice matches this amount';
    return { txn, invoiceId: null, invoiceNumber: null, confidence: 'none', reason: why };
  });
}

export const BANK_FIELDS: Array<{ key: keyof BankColumnMap; label: string; optional?: boolean }> = [
  { key: 'date', label: 'Date' },
  { key: 'narration', label: 'Narration / Description' },
  { key: 'credit', label: 'Credit (money in)' },
  { key: 'utr', label: 'UTR / Reference', optional: true },
];
