import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSeriesNumber, nextSeriesSeq, validateSeriesNumber, parseSeriesNumber } from './invoiceNumbering.ts';
import { isInvoiceOverdue, summarizeReceivables, isOpenReceivable } from './invoiceOverdue.ts';
import { getToday } from './time.ts';
import { addDays, formatDateStandard } from '../utils/systemClock.ts';

const day = (n: number) => formatDateStandard(addDays(getToday(), n));
const inv = (over: any) => ({ invoiceType: 'Tax Invoice', status: 'Issued', balanceDue: 1000, dueDate: day(-3), billToPartyName: 'A', ...over });

test('D: one series per financial year, credit notes in their own series', () => {
  assert.equal(buildSeriesNumber('MAPS', '26-27', 1, false), 'MAPS/26-27/0001');
  assert.equal(buildSeriesNumber('MAPS/', '26-27', 7, true), 'MAPS/26-27/CN/0007');
  assert.deepEqual(parseSeriesNumber('MAPS/26-27/CN/0007'), { prefix: 'MAPS', fy: '26-27', isCreditNote: true, seq: 7 });
});

test('D: next number never repeats, restarts each financial year, credit notes counted separately', () => {
  const used = ['MAPS/26-27/0001', 'MAPS/26-27/0002', 'MAPS/26-27/CN/0001', 'MAPS/25-26/0099'];
  assert.equal(nextSeriesSeq(used, 'MAPS', '26-27', false, 1, '26-27'), 3);
  assert.equal(nextSeriesSeq(used, 'MAPS', '26-27', true, 1, '26-27'), 2);
  assert.equal(nextSeriesSeq(used, 'MAPS', '27-28', false, 100, '26-27'), 1); // new FY restarts at 0001
  assert.equal(nextSeriesSeq(used, 'MAPS', '26-27', false, 10, '26-27'), 10); // counter ahead of data is respected
});

test('D: bad numbers are refused with a plain reason', () => {
  const used = ['MAPS/26-27/0001'];
  const ok = { prefix: 'MAPS', fy: '26-27', isCreditNote: false };
  assert.equal(validateSeriesNumber('MAPS/26-27/0002', ok, used), null);
  assert.match(validateSeriesNumber('MAPS/26-27/0001', ok, used) || '', /already been used/);
  assert.match(validateSeriesNumber('INV-5', ok, used) || '', /series/);
  assert.match(validateSeriesNumber('MAPS/26-27/CN/0001', ok, used) || '', /invoice series/);
  assert.match(validateSeriesNumber('MAPS/26-27/0002', { ...ok, isCreditNote: true }, used) || '', /own series/);
});

test('D: one overdue rule', () => {
  assert.equal(isInvoiceOverdue(inv({}) as any), true);
  assert.equal(isInvoiceOverdue(inv({ dueDate: day(0) }) as any), false);
  assert.equal(isInvoiceOverdue(inv({ dueDate: day(5) }) as any), false);
  assert.equal(isInvoiceOverdue(inv({ status: 'Paid', balanceDue: 0 }) as any), false);
  assert.equal(isInvoiceOverdue(inv({ status: 'Cancelled' }) as any), false);
  assert.equal(isInvoiceOverdue(inv({ invoiceType: 'Credit Note' }) as any), false);
  assert.equal(isInvoiceOverdue(inv({ status: 'Overdue', dueDate: day(4) }) as any), false); // stored word alone is not trusted
  assert.equal(isOpenReceivable(inv({ status: 'Partially Paid', balanceDue: 50 }) as any), true);
  const s = summarizeReceivables([inv({}), inv({ dueDate: day(10), billToPartyName: 'B' }), inv({ status: 'Paid', balanceDue: 0 })] as any);
  assert.deepEqual([s.openCount, s.overdueCount, s.overdueTotal, s.overdueAccountCount], [2, 1, 1000, 1]);
});
