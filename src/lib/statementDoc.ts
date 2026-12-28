/** The customer statement as the print window takes it: one builder, so the PDF is the same wherever it is opened from. */
import { buildStatement, fyIsoRange, type OpeningEntry, type StatementParty } from './customerStatement';
import { formatDateStandard } from '../utils/systemClock';

export function customerStatementDoc(invoices: Array<Record<string, any>>, party: StatementParty, bank: any, today: Date, openingEntries?: OpeningEntry[], range: { from: string; to: string } = fyIsoRange(today)) {
  return {
    type: 'STATEMENT' as const,
    data: {
      kind: 'customer' as const,
      statement: buildStatement(invoices, party, { from: range.from || '0000-01-01', to: range.to || '9999-12-31' }, today, openingEntries),
      periodLabel: `${range.from ? formatDateStandard(range.from) : 'Start'} to ${range.to ? formatDateStandard(range.to) : 'today'}`,
      bank: bank ? { bankName: bank.bankName, accountName: bank.accountName, accountNumber: bank.accountNumber, ifsc: bank.ifsc, upiId: bank.upiId } : null,
    },
  };
}
