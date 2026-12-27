import test from 'node:test';
import assert from 'node:assert/strict';
import { getVoyageDateFlags, getToday, validateCutoffsBeforeEtd, getNow, setTestNow } from './time.ts';
// Fix 11 J2: a fixed clock, so results never depend on when the tests run
setTestNow(new Date('2026-12-16T11:00:00+05:30'));
import { addDays, formatDateStandard } from '../utils/systemClock.ts';
import { calculateDeadlineInfo } from '../egm-filing/utils/icegateExport.ts';

const day = (offset: number) => formatDateStandard(addDays(getToday(), offset));

test('C: ETD passed => status behind voyage; ETD today or future => no flag', () => {
  assert.equal(getVoyageDateFlags({ status: 'booked', etd: day(-2), eta: day(10) }).behindVoyage, true);
  assert.equal(getVoyageDateFlags({ status: 'booked', etd: day(0), eta: day(10) }).behindVoyage, false);
  assert.equal(getVoyageDateFlags({ status: 'booked', etd: day(3), eta: day(20) }).behindVoyage, false);
  assert.equal(getVoyageDateFlags({ status: 'sailed', etd: day(-5), eta: day(10) }).behindVoyage, false);
});

test('C: the voyage (sailing) dates win over the job copy', () => {
  const sailings = [{ vesselName: 'MSC JADE', voyageNo: '437W', etd: day(-1), eta: day(9) }];
  const job = { status: 'booked', etd: day(5), eta: day(15), vesselName: 'MSC JADE', voyageNumber: '437W' };
  assert.equal(getVoyageDateFlags(job, sailings).behindVoyage, true);
});

test('C: ETA passed and no arrival => arrival not updated', () => {
  assert.equal(getVoyageDateFlags({ status: 'sailed', etd: day(-20), eta: day(-2) }).arrivalNotUpdated, true);
  assert.equal(getVoyageDateFlags({ status: 'sailed', etd: day(-20), eta: day(-2), actualArrival: day(-2) }).arrivalNotUpdated, false);
  assert.equal(getVoyageDateFlags({ status: 'discharged', etd: day(-20), eta: day(-2) }).arrivalNotUpdated, false);
  assert.equal(getVoyageDateFlags({ status: 'sailed', etd: day(-3), eta: day(4) }).arrivalNotUpdated, false);
});

test('C: cutoff later than ETD is refused', () => {
  assert.equal(validateCutoffsBeforeEtd(day(5), { siCutoff: day(6), vgmCutoff: day(4), docCutoff: day(5) }).length, 1);
  assert.equal(validateCutoffsBeforeEtd(day(5), { siCutoff: day(4) }).length, 0);
});

test('C: urgent (next 48h) and overdue never overlap', () => {
  const now = getNow().getTime();
  const sailed = (hoursAgo: number) => new Date(now - hoursAgo * 3600000).toISOString().slice(0, 10);
  // sailed 6 days ago => ~24h left => urgent, not overdue
  const urgent = calculateDeadlineInfo(sailed(6 * 24));
  assert.equal(urgent.isOverdue && urgent.isUrgent, false);
  // sailed 10 days ago => overdue, never urgent
  const overdue = calculateDeadlineInfo(sailed(10 * 24));
  assert.equal(overdue.isOverdue, true);
  assert.equal(overdue.isUrgent, false);
  assert.ok(overdue.hoursRemaining <= 0);
});
