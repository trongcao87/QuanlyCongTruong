import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateAttendanceDay,
  calculateAbsenceDeductionUnits,
  validateGpsFixIntegrity,
  mergeAttendanceEventsIdempotent,
  resolveActiveSlotForTime,
  calculateSegmentedWagePay,
} from './attendanceEngine';
import { SEED_HOLIDAYS_2026, SEED_SHIFT_TEMPLATES } from './seedData';
import type { AttendanceEvent, AttendanceSlot } from './types';

const SHIFT = SEED_SHIFT_TEMPLATES[0];

function makeEvent(slot: AttendanceSlot, timeStr: string, overrides: Partial<AttendanceEvent> = {}): AttendanceEvent {
  return {
    id: `evt-${slot}-${timeStr}`,
    clientEventId: `cli-${slot}-${timeStr}`,
    siteId: 'site-ct01',
    workerId: 'usr-wrk-01',
    workerName: 'Nguyễn Văn Tùng',
    date: '2026-12-02',
    slot,
    timeStr,
    source: 'ONE_TAP',
    lat: 10.8411,
    lng: 106.8358,
    accuracyM: 12,
    distanceToEdgeM: 0,
    insideZone: true,
    insideTolerance: true,
    isMocked: false,
    synced: true,
    recordedAtIso: '2026-12-02T07:00:00+07:00',
    ...overrides,
  };
}

test('full 4-slot on-time day evaluates to X (1.0 workUnit, AUTO_OK)', () => {
  const res = evaluateAttendanceDay({
    date: '2026-12-02',
    shift: SHIFT,
    events: [
      makeEvent('AM_IN', '07:05'), // within 10m late tolerance
      makeEvent('AM_OUT', '11:00'),
      makeEvent('PM_IN', '13:04'),
      makeEvent('PM_OUT', '17:02'),
    ],
  });
  assert.equal(res.symbol, 'X');
  assert.equal(res.status, 'AUTO_OK');
  assert.equal(res.workUnits, 1);
  assert.equal(res.lateMinutes, 0);
  assert.equal(res.earlyMinutes, 0);
});

test('late arrival (>10m) and early leave (>5m) are recorded accurately', () => {
  const res = evaluateAttendanceDay({
    date: '2026-12-02',
    shift: SHIFT,
    events: [
      makeEvent('AM_IN', '07:22'), // 22 min late
      makeEvent('AM_OUT', '10:48'), // 12 min early
      makeEvent('PM_IN', '13:00'),
      makeEvent('PM_OUT', '17:00'),
    ],
  });
  assert.equal(res.symbol, 'X');
  assert.equal(res.lateMinutes, 22);
  assert.equal(res.earlyMinutes, 12);
});

test('missing 1 slot marks day as ? (NEED_EXPLAIN) with only completed half-day credited', () => {
  const res = evaluateAttendanceDay({
    date: '2026-12-02',
    shift: SHIFT,
    events: [
      makeEvent('AM_IN', '07:00'),
      makeEvent('AM_OUT', '11:00'),
      makeEvent('PM_IN', '13:00'),
      // Missing PM_OUT
    ],
  });
  assert.equal(res.symbol, '?');
  assert.equal(res.status, 'NEED_EXPLAIN');
  assert.equal(res.workUnits, 0.5);
  assert.deepEqual(res.missingSlots, ['PM_OUT']);
});

test('morning-only attendance evaluates to X/2 (0.5 workUnit)', () => {
  const res = evaluateAttendanceDay({
    date: '2026-12-02',
    shift: SHIFT,
    events: [makeEvent('AM_IN', '07:00'), makeEvent('AM_OUT', '11:00')],
  });
  assert.equal(res.symbol, 'X/2');
  assert.equal(res.workUnits, 0.5);
});

test('absence gap 15m warns only, 45m deducts 0.125, 75m deducts 0.25 and requires explanation', () => {
  const w15 = calculateAbsenceDeductionUnits(15, SHIFT);
  assert.equal(w15.severity, 'WARN_WORKER');
  assert.equal(w15.deductionUnits, 0);

  const g45 = calculateAbsenceDeductionUnits(45, SHIFT);
  assert.equal(g45.severity, 'ALERT_COMMANDER');
  assert.equal(g45.deductionUnits, 0.125);

  const g75 = calculateAbsenceDeductionUnits(75, SHIFT);
  assert.equal(g75.severity, 'EXPLAIN_REQUIRED');
  assert.equal(g75.deductionUnits, 0.25);

  const dayWith75mGap = evaluateAttendanceDay({
    date: '2026-12-02',
    shift: SHIFT,
    absenceGapMinutes: 75,
    events: [
      makeEvent('AM_IN', '07:00'),
      makeEvent('AM_OUT', '11:00'),
      makeEvent('PM_IN', '13:00'),
      makeEvent('PM_OUT', '17:00'),
    ],
  });
  assert.equal(dayWith75mGap.workUnits, 0.75);
  assert.equal(dayWith75mGap.status, 'NEED_EXPLAIN');
});

test('outside-zone check-in forces NEED_EXPLAIN status', () => {
  const res = evaluateAttendanceDay({
    date: '2026-12-02',
    shift: SHIFT,
    events: [
      makeEvent('AM_IN', '07:00', { insideZone: false, insideTolerance: false, distanceToEdgeM: 240 }),
      makeEvent('AM_OUT', '11:00'),
      makeEvent('PM_IN', '13:00'),
      makeEvent('PM_OUT', '17:00'),
    ],
  });
  assert.equal(res.outsideZoneEvents, 1);
  assert.equal(res.status, 'NEED_EXPLAIN');
});

test('statutory holiday without punches evaluates to L (1.0 paid holiday)', () => {
  const res = evaluateAttendanceDay({
    date: '2026-04-30',
    shift: SHIFT,
    events: [],
    holidays: SEED_HOLIDAYS_2026,
  });
  assert.equal(res.symbol, 'L');
  assert.equal(res.workUnits, 1);
  assert.equal(res.status, 'CONFIRMED');
});

test('approved overtime marks full day symbol as TC', () => {
  const res = evaluateAttendanceDay({
    date: '2026-12-02',
    shift: SHIFT,
    hasApprovedOvertime: true,
    events: [
      makeEvent('AM_IN', '07:00'),
      makeEvent('AM_OUT', '11:00'),
      makeEvent('PM_IN', '13:00'),
      makeEvent('PM_OUT', '19:30'),
    ],
  });
  assert.equal(res.symbol, 'TC');
  assert.equal(res.workUnits, 1);
});

test('validateGpsFixIntegrity blocks mock GPS, poor accuracy (>50m), and >150 km/h teleport', () => {
  const mockCheck = validateGpsFixIntegrity({
    lat: 10.8411,
    lng: 106.8358,
    accuracyM: 10,
    isMocked: true,
    capturedAtMs: 1_700_000_000_000,
  });
  assert.equal(mockCheck.valid, false);
  assert.equal(mockCheck.code, 'MOCK_LOCATION');

  const lowAcc = validateGpsFixIntegrity({
    lat: 10.8411,
    lng: 106.8358,
    accuracyM: 85,
    isMocked: false,
    capturedAtMs: 1_700_000_000_000,
  });
  assert.equal(lowAcc.valid, false);
  assert.equal(lowAcc.code, 'LOW_ACCURACY');

  const prev = { lat: 10.8411, lng: 106.8358, accuracyM: 12, isMocked: false, capturedAtMs: 1_700_000_000_000 };
  const jump = { lat: 10.9000, lng: 106.8358, accuracyM: 12, isMocked: false, capturedAtMs: 1_700_000_030_000 };
  const speedCheck = validateGpsFixIntegrity(jump, prev);
  assert.equal(speedCheck.valid, false);
  assert.equal(speedCheck.code, 'IMPOSSIBLE_SPEED');
});

test('mergeAttendanceEventsIdempotent prevents duplicate offline events by clientEventId', () => {
  const e1 = makeEvent('AM_IN', '07:00', { clientEventId: 'evt-uuid-1', synced: false });
  const e2 = makeEvent('AM_OUT', '11:00', { clientEventId: 'evt-uuid-2', synced: false });

  const firstSync = mergeAttendanceEventsIdempotent([], [e1, e2]);
  assert.equal(firstSync.addedCount, 2);
  assert.equal(firstSync.duplicateCount, 0);

  // Replaying same offline events yields 0 duplicates added
  const replay = mergeAttendanceEventsIdempotent(firstSync.merged, [e1, e2]);
  assert.equal(replay.addedCount, 0);
  assert.equal(replay.duplicateCount, 2);
  assert.equal(replay.merged.length, 2);
});

test('resolveActiveSlotForTime maps all 4 shift windows cleanly', () => {
  assert.equal(resolveActiveSlotForTime('07:05', SHIFT), 'AM_IN');
  assert.equal(resolveActiveSlotForTime('11:02', SHIFT), 'AM_OUT');
  assert.equal(resolveActiveSlotForTime('13:15', SHIFT), 'PM_IN');
  assert.equal(resolveActiveSlotForTime('17:10', SHIFT), 'PM_OUT');
});

test('calculateSegmentedWagePay splits pay accurately when daily rate changes mid-month', () => {
  const result = calculateSegmentedWagePay(
    [
      { date: '2026-12-01', workUnits: 1 },
      { date: '2026-12-10', workUnits: 1 },
      { date: '2026-12-16', workUnits: 1 },
      { date: '2026-12-20', workUnits: 0.5 },
    ],
    [
      { effectiveFrom: '2026-12-01', dailyRate: 450000, dailyAllowance: 30000 },
      { effectiveFrom: '2026-12-15', dailyRate: 500000, dailyAllowance: 40000 },
    ]
  );

  // First segment: 2 days * (450k + 30k) = 900k wage + 60k allow
  // Second segment: 1.5 days * (500k + 40k) = 750k wage + 60k allow
  assert.equal(result.breakdown.length, 2);
  assert.equal(result.totalWage, 1650000);
  assert.equal(result.totalAllowance, 120000);
  assert.equal(result.grandTotal, 1770000);
});
