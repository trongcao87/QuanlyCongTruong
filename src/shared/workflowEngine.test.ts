import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyApprovedLeaveToBalance,
  calculateLeaveDays,
  classifyWorkerLivePresence,
  evaluateAttendanceDayWithWorkflow,
  runAutoConfirmBatch,
  summarizeLivePresence,
  transitionRequestFinal,
  transitionRequestLevel1,
  validateLeaveAgainstBalance,
} from './workflowEngine';
import { SEED_HOLIDAYS_2026, SEED_SHIFT_TEMPLATES, SEED_SITE_ZONES } from './seedData';
import type {
  AttendanceEvent,
  ExplanationRequest,
  LeaveBalance,
  LeaveRequest,
  WorkerLocationPin,
} from './types';

const SHIFT = SEED_SHIFT_TEMPLATES[0];
const CT01_ZONE = SEED_SITE_ZONES[0];

const TEAM_LEADER = {
  uid: 'usr-lead-01',
  fullName: 'Phạm Quốc Bảo',
  role: 'TEAM_LEADER' as const,
};

const COMMANDER = {
  uid: 'usr-cmd-01',
  fullName: 'Trần Văn Hùng',
  role: 'COMMANDER' as const,
};

const WORKER_ACTOR = {
  uid: 'usr-wrk-01',
  fullName: 'Nguyễn Văn Tùng',
  role: 'WORKER' as const,
};

function makeSlotEvent(slot: AttendanceEvent['slot'], timeStr: string, date = '2026-12-01'): AttendanceEvent {
  return {
    id: `evt-${date}-${slot}`,
    clientEventId: `cid-${date}-${slot}`,
    siteId: 'site-ct01',
    workerId: 'usr-wrk-01',
    workerName: 'Nguyễn Văn Tùng',
    date,
    slot,
    timeStr,
    source: 'ONE_TAP',
    lat: CT01_ZONE.centerLat,
    lng: CT01_ZONE.centerLng,
    accuracyM: 10,
    distanceToEdgeM: 0,
    insideZone: true,
    insideTolerance: true,
    isMocked: false,
    synced: true,
    recordedAtIso: `${date}T${timeStr}:00+07:00`,
  };
}

test('Sprint 2 E2E: missing-slot ? day -> explanation -> L1 approve -> Final approve -> recalculates to X (1.0 CONFIRMED)', () => {
  // Day with 3 punches (missing PM_OUT) -> '?' NEED_EXPLAIN (0.5 workUnit)
  const rawEvents = [
    makeSlotEvent('AM_IN', '06:58'),
    makeSlotEvent('AM_OUT', '11:02'),
    makeSlotEvent('PM_IN', '12:56'),
  ];

  const before = evaluateAttendanceDayWithWorkflow({
    date: '2026-12-01',
    workerId: 'usr-wrk-01',
    events: rawEvents,
    shift: SHIFT,
    holidays: SEED_HOLIDAYS_2026,
    approvedExplanations: [],
    approvedLeaves: [],
  });
  assert.equal(before.symbol, '?');
  assert.equal(before.status, 'NEED_EXPLAIN');
  assert.equal(before.workUnits, 0.5);

  const explanation: ExplanationRequest = {
    id: 'exp-test-01',
    siteId: 'site-ct01',
    teamId: 'team-coppha-01',
    workerId: 'usr-wrk-01',
    workerName: 'Nguyễn Văn Tùng',
    employeeCode: 'CN-006',
    date: '2026-12-01',
    missingSlot: 'PM_OUT',
    category: 'FORGOT_PUNCH',
    reasonTemplate: 'Quên chấm công khi tăng tốc đổ bê tông / nghiệm thu',
    detail: 'Quên bấm ra ca lúc 17:05 do đang thu dọn máy đầm bê tông.',
    requestedTimeStr: '17:05',
    status: 'PENDING_L1',
    createdAtIso: '2026-12-02T07:30:00+07:00',
    updatedAtIso: '2026-12-02T07:30:00+07:00',
  };

  // Worker cannot approve own request
  const deniedWorker = transitionRequestLevel1(explanation, WORKER_ACTOR, 'APPROVE', 'Tự duyệt');
  assert.equal(deniedWorker.ok, false);

  // Team Leader approves Level 1
  const l1 = transitionRequestLevel1(explanation, TEAM_LEADER, 'APPROVE', 'Xác nhận anh Tùng có làm đủ đến 17:05');
  assert.equal(l1.ok, true);
  assert.equal(l1.updated?.status, 'APPROVED_L1');

  // Team Leader cannot do Final approval
  const deniedL1Final = transitionRequestFinal(l1.updated!, TEAM_LEADER, 'APPROVE', 'Duyệt cuối');
  assert.equal(deniedL1Final.ok, false);

  // Commander approves Final
  const finalRes = transitionRequestFinal(l1.updated!, COMMANDER, 'APPROVE', 'Đồng ý bổ sung mốc Ra chiều');
  assert.equal(finalRes.ok, true);
  assert.equal(finalRes.updated?.status, 'APPROVED_FINAL');

  // Attendance recalculates automatically to X (1.0 workUnit, CONFIRMED)
  const after = evaluateAttendanceDayWithWorkflow({
    date: '2026-12-01',
    workerId: 'usr-wrk-01',
    events: rawEvents,
    shift: SHIFT,
    holidays: SEED_HOLIDAYS_2026,
    approvedExplanations: [finalRes.updated!],
    approvedLeaves: [],
  });
  assert.equal(after.symbol, 'X');
  assert.equal(after.status, 'CONFIRMED');
  assert.equal(after.workUnits, 1.0);
  assert.equal(after.missingSlots.length, 0);
});

test('Rejecting a request requires a non-empty reason', () => {
  const req: LeaveRequest = {
    id: 'lv-test-01',
    siteId: 'site-ct01',
    workerId: 'usr-wrk-01',
    workerName: 'Nguyễn Văn Tùng',
    employeeCode: 'CN-006',
    leaveType: 'ANNUAL_PAID',
    fromDate: '2026-12-10',
    toDate: '2026-12-10',
    halfDay: 'FULL',
    totalDays: 1,
    reason: 'Việc gia đình',
    status: 'PENDING_L1',
    createdAtIso: '2026-12-02T08:00:00+07:00',
    updatedAtIso: '2026-12-02T08:00:00+07:00',
  };

  const emptyReason = transitionRequestLevel1(req, TEAM_LEADER, 'REJECT', '  ');
  assert.equal(emptyReason.ok, false);

  const validReject = transitionRequestLevel1(req, TEAM_LEADER, 'REJECT', 'Ngày 10/12 có lịch đổ bê tông lớn');
  assert.equal(validReject.ok, true);
  assert.equal(validReject.updated?.status, 'REJECTED');
});

test('Leave days calculation, balance check, and paid/unpaid attendance symbol evaluation', () => {
  assert.equal(calculateLeaveDays('2026-12-10', '2026-12-10', 'AM'), 0.5);
  assert.equal(calculateLeaveDays('2026-12-10', '2026-12-12', 'FULL'), 3);

  const balance: LeaveBalance = {
    workerId: 'usr-wrk-01',
    year: 2026,
    annualEntitlementDays: 12,
    usedDays: 10.5,
    pendingDays: 1,
  };

  const over = validateLeaveAgainstBalance('ANNUAL_PAID', 2, balance);
  assert.equal(over.ok, false);

  const okPaid = validateLeaveAgainstBalance('ANNUAL_PAID', 1, balance);
  assert.equal(okPaid.ok, true);

  const approvedLeave: LeaveRequest = {
    id: 'lv-approved-01',
    siteId: 'site-ct01',
    workerId: 'usr-wrk-01',
    workerName: 'Nguyễn Văn Tùng',
    employeeCode: 'CN-006',
    leaveType: 'ANNUAL_PAID',
    fromDate: '2026-12-08',
    toDate: '2026-12-08',
    halfDay: 'FULL',
    totalDays: 1,
    reason: 'Nghỉ phép năm',
    status: 'APPROVED_FINAL',
    createdAtIso: '2026-12-02T08:00:00+07:00',
    updatedAtIso: '2026-12-02T08:30:00+07:00',
  };

  const updatedBalance = applyApprovedLeaveToBalance(balance, approvedLeave);
  assert.equal(updatedBalance.usedDays, 11.5);
  assert.equal(updatedBalance.pendingDays, 0);

  const leaveDayEval = evaluateAttendanceDayWithWorkflow({
    date: '2026-12-08',
    workerId: 'usr-wrk-01',
    events: [],
    shift: SHIFT,
    holidays: SEED_HOLIDAYS_2026,
    approvedExplanations: [],
    approvedLeaves: [approvedLeave],
  });
  assert.equal(leaveDayEval.symbol, 'P');
  assert.equal(leaveDayEval.workUnits, 1.0);
  assert.equal(leaveDayEval.status, 'CONFIRMED');
});

test('Auto-confirm batch upgrades AUTO_OK days to CONFIRMED while leaving NEED_EXPLAIN untouched', () => {
  const fullDayEvents = [
    makeSlotEvent('AM_IN', '06:55', '2026-12-02'),
    makeSlotEvent('AM_OUT', '11:02', '2026-12-02'),
    makeSlotEvent('PM_IN', '12:58', '2026-12-02'),
    makeSlotEvent('PM_OUT', '17:04', '2026-12-02'),
  ];
  const fullDay = evaluateAttendanceDayWithWorkflow({
    date: '2026-12-02',
    workerId: 'usr-wrk-01',
    events: fullDayEvents,
    shift: SHIFT,
    holidays: SEED_HOLIDAYS_2026,
    approvedExplanations: [],
    approvedLeaves: [],
  });
  assert.equal(fullDay.status, 'AUTO_OK');

  const missingDay = evaluateAttendanceDayWithWorkflow({
    date: '2026-12-01',
    workerId: 'usr-wrk-01',
    events: [makeSlotEvent('AM_IN', '06:55', '2026-12-01')],
    shift: SHIFT,
    holidays: SEED_HOLIDAYS_2026,
    approvedExplanations: [],
    approvedLeaves: [],
  });
  assert.equal(missingDay.status, 'NEED_EXPLAIN');

  const batch = runAutoConfirmBatch({
    days: [
      { workerId: 'usr-wrk-01', date: '2026-12-02', summary: fullDay },
      { workerId: 'usr-wrk-01', date: '2026-12-01', summary: missingDay },
    ],
    existingConfirmedKeys: new Set(),
  });
  assert.deepEqual(batch.newlyConfirmedKeys, ['usr-wrk-01:2026-12-02']);

  const afterConfirm = evaluateAttendanceDayWithWorkflow({
    date: '2026-12-02',
    workerId: 'usr-wrk-01',
    events: fullDayEvents,
    shift: SHIFT,
    holidays: SEED_HOLIDAYS_2026,
    approvedExplanations: [],
    approvedLeaves: [],
    confirmedDayKeys: batch.nextConfirmedKeys,
  });
  assert.equal(afterConfirm.status, 'CONFIRMED');
});

test('Live presence classifier distinguishes IN_ZONE, OUT_OF_ZONE, GPS_LOST (>30m), and NOT_ARRIVED', () => {
  const inside = classifyWorkerLivePresence({
    hasLocation: true,
    lat: CT01_ZONE.centerLat,
    lng: CT01_ZONE.centerLng,
    minutesSinceUpdate: 2,
    zone: CT01_ZONE,
    hasCheckedInToday: true,
  });
  assert.equal(inside.presenceState, 'IN_ZONE');

  const gpsLost = classifyWorkerLivePresence({
    hasLocation: true,
    lat: CT01_ZONE.centerLat,
    lng: CT01_ZONE.centerLng,
    minutesSinceUpdate: 42,
    zone: CT01_ZONE,
    hasCheckedInToday: true,
  });
  assert.equal(gpsLost.presenceState, 'GPS_LOST');

  const outside = classifyWorkerLivePresence({
    hasLocation: true,
    lat: CT01_ZONE.centerLat + 0.005,
    lng: CT01_ZONE.centerLng + 0.005,
    minutesSinceUpdate: 4,
    zone: CT01_ZONE,
    hasCheckedInToday: true,
  });
  assert.equal(outside.presenceState, 'OUT_OF_ZONE');
  assert.ok(outside.distanceToEdgeM > 200);

  const summary = summarizeLivePresence([
    { presenceState: 'IN_ZONE' } as WorkerLocationPin,
    { presenceState: 'TOLERANCE' } as WorkerLocationPin,
    { presenceState: 'OUT_OF_ZONE' } as WorkerLocationPin,
    { presenceState: 'GPS_LOST' } as WorkerLocationPin,
    { presenceState: 'NOT_ARRIVED' } as WorkerLocationPin,
  ]);
  assert.equal(summary.total, 5);
  assert.equal(summary.presentTotal, 2);
  assert.equal(summary.outOfZone, 1);
  assert.equal(summary.gpsLost, 1);
  assert.equal(summary.notArrived, 1);
});
