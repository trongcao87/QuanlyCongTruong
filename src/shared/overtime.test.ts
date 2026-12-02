import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_OT_POLICY,
  calcRawOvertimeMinutes,
  roundOvertimeHoursDown,
  computeBaseHourlyRate,
  computeOvertimeHourlyRate,
  computeOtOrderLine,
  calculateWorkerOvertimeSummary,
} from './overtime';
import type { OtOrder } from './types';

test('rounds overtime hours down to 30-minute increments per Section 4.4', () => {
  assert.equal(roundOvertimeHoursDown(0, 30), 0);
  assert.equal(roundOvertimeHoursDown(29, 30), 0);
  assert.equal(roundOvertimeHoursDown(30, 30), 0.5);
  assert.equal(roundOvertimeHoursDown(85, 30), 1.0);
  assert.equal(roundOvertimeHoursDown(90, 30), 1.5);
  assert.equal(roundOvertimeHoursDown(165, 30), 2.5);
});

test('calculates elapsed minutes for same-day and overnight overtime crossing midnight', () => {
  assert.equal(calcRawOvertimeMinutes('17:30', '20:00'), 150);
  assert.equal(calcRawOvertimeMinutes('17:30', '20:20'), 170);
  assert.equal(calcRawOvertimeMinutes('22:00', '01:30'), 210);
  assert.equal(roundOvertimeHoursDown(calcRawOvertimeMinutes('22:00', '01:30'), 30), 3.5);
});

test('computes hourly base rate and 150%/200%/300% OT rates accurately', () => {
  // 480,000 VND / 8h = 60,000 VND/h
  assert.equal(computeBaseHourlyRate(480000, DEFAULT_OT_POLICY), 60000);
  assert.equal(computeOvertimeHourlyRate(480000, 'WEEKDAY', DEFAULT_OT_POLICY), 90000);
  assert.equal(computeOvertimeHourlyRate(480000, 'WEEKEND', DEFAULT_OT_POLICY), 120000);
  assert.equal(computeOvertimeHourlyRate(480000, 'HOLIDAY', DEFAULT_OT_POLICY), 180000);

  // Custom OT hourly base rate override
  assert.equal(computeBaseHourlyRate(480000, DEFAULT_OT_POLICY, 70000), 70000);
  assert.equal(computeOvertimeHourlyRate(480000, 'WEEKDAY', DEFAULT_OT_POLICY, 70000), 105000);
});

test('only counts APPROVED overtime orders in worker OT pay summary', () => {
  const orders: OtOrder[] = [
    {
      id: 'ot-1',
      siteId: 'site-ct01',
      workerId: 'usr-wrk-01',
      date: '2026-12-01',
      fromTime: '17:30',
      toTime: '19:45', // 135m -> 2.0h weekday * 90,000 = 180,000
      dayType: 'WEEKDAY',
      reason: 'Đổ bê tông sàn tầng 5',
      status: 'APPROVED',
      createdAtIso: '2026-12-01T16:00:00+07:00',
    },
    {
      id: 'ot-2',
      siteId: 'site-ct01',
      workerId: 'usr-wrk-01',
      date: '2026-12-06',
      fromTime: '08:00',
      toTime: '11:30', // 210m -> 3.5h weekend * 120,000 = 420,000
      dayType: 'WEEKEND',
      reason: 'Chống thấm tăng cường',
      status: 'APPROVED',
      createdAtIso: '2026-12-05T15:00:00+07:00',
    },
    {
      id: 'ot-3',
      siteId: 'site-ct01',
      workerId: 'usr-wrk-01',
      date: '2026-12-07',
      fromTime: '17:30',
      toTime: '19:30', // 2.0h pending -> must NOT add to approved pay
      dayType: 'WEEKDAY',
      reason: 'Chờ duyệt',
      status: 'PENDING',
      createdAtIso: '2026-12-07T15:00:00+07:00',
    },
    {
      id: 'ot-4',
      siteId: 'site-ct01',
      workerId: 'usr-wrk-01',
      date: '2026-12-08',
      fromTime: '17:30',
      toTime: '20:30', // Rejected -> ignored
      dayType: 'HOLIDAY',
      reason: 'Từ chối',
      status: 'REJECTED',
      createdAtIso: '2026-12-08T15:00:00+07:00',
    },
  ];

  const line1 = computeOtOrderLine(orders[0], { dailyRate: 480000 }, DEFAULT_OT_POLICY);
  assert.equal(line1.roundedHours, 2);
  assert.equal(line1.amount, 180000);

  const summary = calculateWorkerOvertimeSummary(
    { id: 'usr-wrk-01', dailyRate: 480000 },
    orders,
    DEFAULT_OT_POLICY
  );
  assert.equal(summary.approvedWeekdayHours, 2);
  assert.equal(summary.approvedWeekendHours, 3.5);
  assert.equal(summary.approvedHolidayHours, 0);
  assert.equal(summary.totalApprovedHours, 5.5);
  assert.equal(summary.pendingHours, 2);
  assert.equal(summary.totalApprovedOtPay, 600000);
});
