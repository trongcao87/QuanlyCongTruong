import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  buildSiteMonthlyTimesheet,
  buildTimesheetAndPayrollWorkbook,
  computeSiteMonthlyPayroll,
  computeWorkerMonthlyPayroll,
  getMonthDates,
  resolveEffectiveWageRate,
} from './payrollEngine';
import type {
  AttendanceEvent,
  Company,
  HolidayRecord,
  LeaveRequest,
  OtOrder,
  OtRatePolicy,
  PayrollAdjustment,
  ShiftTemplate,
  Site,
  Team,
  TimesheetOverride,
  WageRateHistoryEntry,
  WorkerProfile,
} from './types';

const TEST_COMPANY: Company = {
  id: 'comp-1',
  name: 'Công ty Cổ phần Xây dựng Việt Hưng',
  taxCode: '0314928175',
  timezone: 'Asia/Ho_Chi_Minh',
};

const TEST_SITE: Site = {
  id: 'site-1',
  companyId: 'comp-1',
  code: 'CT-01',
  name: 'Tháp B2',
  investor: 'Nam Việt',
  address: 'Thủ Đức',
  status: 'ACTIVE',
  startDate: '2026-01-01',
  endDate: '2027-01-01',
  commanderUserId: 'cmd-1',
  shiftTemplateId: 'shift-1',
  centerLat: 10.84,
  centerLng: 106.83,
  radiusM: 150,
  toleranceM: 30,
};

const TEST_SHIFT: ShiftTemplate = {
  id: 'shift-1',
  name: 'Ca chuẩn',
  amIn: '07:00',
  amOut: '11:00',
  pmIn: '13:00',
  pmOut: '17:00',
  lateToleranceMin: 10,
  earlyToleranceMin: 5,
  otStart: '17:30',
  absenceWarnWorkerMin: 15,
  absenceAlertCommanderMin: 30,
  absenceExplainThresholdMin: 60,
};

const TEST_TEAMS: Team[] = [
  { id: 'team-1', siteId: 'site-1', name: 'Tổ Cốp pha 1', leaderUserId: 'lead-1', tradeFocus: 'Cốp pha' },
];

const TEST_POLICY: OtRatePolicy = {
  id: 'pol-1',
  siteId: 'site-1',
  hoursPerWorkday: 8,
  roundUnitMinutes: 30,
  weekdayMultiplier: 1.5,
  weekendMultiplier: 2.0,
  holidayMultiplier: 3.0,
};

const WORKER_A: WorkerProfile = {
  id: 'wrk-a',
  employeeCode: 'CN-006',
  fullName: 'Nguyễn Văn Tùng',
  role: 'WORKER',
  siteId: 'site-1',
  teamId: 'team-1',
  trade: 'Thợ cốp pha bậc 4',
  status: 'ACTIVE',
  dailyRate: 520000, // latest rate
  dailyAllowance: 40000,
  mustChangePin: false,
  deviceBound: true,
};

function makeFullDayEvents(worker: WorkerProfile, date: string): AttendanceEvent[] {
  const slots: Array<{ slot: AttendanceEvent['slot']; timeStr: string }> = [
    { slot: 'AM_IN', timeStr: '06:55' },
    { slot: 'AM_OUT', timeStr: '11:02' },
    { slot: 'PM_IN', timeStr: '12:56' },
    { slot: 'PM_OUT', timeStr: '17:03' },
  ];
  return slots.map((s) => ({
    id: `e-${worker.id}-${date}-${s.slot}`,
    clientEventId: `ce-${worker.id}-${date}-${s.slot}`,
    siteId: worker.siteId,
    workerId: worker.id,
    workerName: worker.fullName,
    date,
    slot: s.slot,
    timeStr: s.timeStr,
    source: 'AUTO_GPS',
    lat: 10.84,
    lng: 106.83,
    accuracyM: 10,
    distanceToEdgeM: 0,
    insideZone: true,
    insideTolerance: true,
    isMocked: false,
    synced: true,
    recordedAtIso: `${date}T${s.timeStr}:00+07:00`,
  }));
}

describe('Sprint 3 Payroll & Timesheet Engine', () => {
  it('generates exact calendar dates for November (30) and December (31)', () => {
    const nov = getMonthDates('2026-11');
    const dec = getMonthDates('2026-12');
    assert.equal(nov.length, 30);
    assert.equal(nov[0], '2026-11-01');
    assert.equal(nov[29], '2026-11-30');
    assert.equal(dec.length, 31);
    assert.equal(dec[30], '2026-12-31');
  });

  it('resolves historical wage rates by effectiveFrom date without altering past days', () => {
    const history: WageRateHistoryEntry[] = [
      {
        id: 'wr-1',
        workerId: 'wrk-a',
        siteId: 'site-1',
        effectiveFrom: '2026-11-01',
        dailyRate: 480000,
        dailyAllowance: 35000,
        createdByName: 'Admin',
        createdAtIso: '2026-11-01T00:00:00Z',
      },
      {
        id: 'wr-2',
        workerId: 'wrk-a',
        siteId: 'site-1',
        effectiveFrom: '2026-11-16',
        dailyRate: 520000,
        dailyAllowance: 40000,
        createdByName: 'Admin',
        createdAtIso: '2026-11-16T00:00:00Z',
      },
    ];

    assert.equal(resolveEffectiveWageRate(WORKER_A, '2026-11-05', history).dailyRate, 480000);
    assert.equal(resolveEffectiveWageRate(WORKER_A, '2026-11-15', history).dailyRate, 480000);
    assert.equal(resolveEffectiveWageRate(WORKER_A, '2026-11-16', history).dailyRate, 520000);
    assert.equal(resolveEffectiveWageRate(WORKER_A, '2026-11-30', history).dailyRate, 520000);
  });

  it('splits monthly payroll accurately across mid-month wage rate raise + OT + adjustments', () => {
    // 3 full days before raise (Nov 2, 3, 4 -> 3 * 480k) + 2 full days after raise (Nov 16, 17 -> 2 * 520k)
    const events: AttendanceEvent[] = [
      ...makeFullDayEvents(WORKER_A, '2026-11-02'),
      ...makeFullDayEvents(WORKER_A, '2026-11-03'),
      ...makeFullDayEvents(WORKER_A, '2026-11-04'),
      ...makeFullDayEvents(WORKER_A, '2026-11-16'),
      ...makeFullDayEvents(WORKER_A, '2026-11-17'),
    ];

    // 1 paid leave on Nov 18 (after raise -> 1.0 * 520k base, 0 dailyAllowance since not physically worked)
    const leaves: LeaveRequest[] = [
      {
        id: 'lv-1',
        siteId: 'site-1',
        workerId: 'wrk-a',
        workerName: WORKER_A.fullName,
        employeeCode: WORKER_A.employeeCode,
        leaveType: 'ANNUAL_PAID',
        fromDate: '2026-11-18',
        toDate: '2026-11-18',
        halfDay: 'FULL',
        totalDays: 1,
        reason: 'Việc nhà',
        status: 'APPROVED_FINAL',
        createdAtIso: '2026-11-10T00:00:00Z',
        updatedAtIso: '2026-11-11T00:00:00Z',
      },
    ];

    const rateHistory: WageRateHistoryEntry[] = [
      {
        id: 'wr-1',
        workerId: 'wrk-a',
        siteId: 'site-1',
        effectiveFrom: '2026-11-01',
        dailyRate: 480000,
        dailyAllowance: 35000,
        createdByName: 'Admin',
        createdAtIso: '2026-11-01T00:00:00Z',
      },
      {
        id: 'wr-2',
        workerId: 'wrk-a',
        siteId: 'site-1',
        effectiveFrom: '2026-11-16',
        dailyRate: 520000,
        dailyAllowance: 40000,
        createdByName: 'Admin',
        createdAtIso: '2026-11-16T00:00:00Z',
      },
    ];

    // 2h weekday OT on Nov 04 (at 480k/8 * 1.5 = 90k/h -> 180k)
    // 2h weekday OT on Nov 17 (at 520k/8 * 1.5 = 97.5k/h -> 195k)
    const otOrders: OtOrder[] = [
      {
        id: 'ot-1',
        siteId: 'site-1',
        workerId: 'wrk-a',
        date: '2026-11-04',
        fromTime: '17:30',
        toTime: '19:30',
        dayType: 'WEEKDAY',
        reason: 'Đổ bê tông',
        status: 'APPROVED',
        createdAtIso: '2026-11-04T10:00:00Z',
      },
      {
        id: 'ot-2',
        siteId: 'site-1',
        workerId: 'wrk-a',
        date: '2026-11-17',
        fromTime: '17:30',
        toTime: '19:30',
        dayType: 'WEEKDAY',
        reason: 'Hoàn thiện sàn',
        status: 'APPROVED',
        createdAtIso: '2026-11-17T10:00:00Z',
      },
    ];

    const adjustments: PayrollAdjustment[] = [
      {
        id: 'adj-1',
        siteId: 'site-1',
        workerId: 'wrk-a',
        monthKey: '2026-11',
        type: 'BONUS',
        title: 'Thưởng tiến độ',
        amount: 500000,
        date: '2026-11-28',
        createdByName: 'Kế toán',
        createdAtIso: '2026-11-28T00:00:00Z',
      },
      {
        id: 'adj-2',
        siteId: 'site-1',
        workerId: 'wrk-a',
        monthKey: '2026-11',
        type: 'ADVANCE',
        title: 'Tạm ứng đợt 1',
        amount: 1000000,
        date: '2026-11-15',
        createdByName: 'Kế toán',
        createdAtIso: '2026-11-15T00:00:00Z',
      },
    ];

    const ts = buildSiteMonthlyTimesheet({
      siteId: 'site-1',
      monthKey: '2026-11',
      todayDateStr: '2026-12-02',
      workers: [WORKER_A],
      teams: TEST_TEAMS,
      shift: TEST_SHIFT,
      holidays: [] as HolidayRecord[],
      attendanceEvents: events,
      explanations: [],
      leaveRequests: leaves,
      otOrders,
      otPolicy: TEST_POLICY,
      confirmedDayKeys: new Set(),
      overrides: [],
      periodStatus: 'OPEN',
    });

    assert.equal(ts.rows.length, 1);
    const row = ts.rows[0];
    assert.equal(row.totalWorkUnits, 6);
    assert.equal(row.actualWorkedUnits, 5);
    assert.equal(row.paidLeaveUnits, 1);

    const payroll = computeWorkerMonthlyPayroll({
      row,
      monthKey: '2026-11',
      periodStatus: 'OPEN',
      rateHistory,
      otOrders,
      otPolicy: TEST_POLICY,
      adjustments,
    });

    assert.equal(payroll.hasRateSplit, true);
    assert.equal(payroll.segments.length, 2);
    // Segment 1: 3 workUnits * 480,000 = 1,440,000; allowance = 3 * 35,000 = 105,000
    assert.equal(payroll.segments[0].workUnits, 3);
    assert.equal(payroll.segments[0].wageAmount, 1440000);
    assert.equal(payroll.segments[0].allowanceAmount, 105000);
    // Segment 2: 3 workUnits (2 worked + 1 paid leave) * 520,000 = 1,560,000; allowance = 2 worked * 40,000 = 80,000
    assert.equal(payroll.segments[1].workUnits, 3);
    assert.equal(payroll.segments[1].actualWorkedUnits, 2);
    assert.equal(payroll.segments[1].wageAmount, 1560000);
    assert.equal(payroll.segments[1].allowanceAmount, 80000);

    assert.equal(payroll.baseWagePay, 3000000);
    assert.equal(payroll.dailyAllowancePay, 185000);
    assert.equal(payroll.approvedOtHours, 4);
    assert.equal(payroll.approvedOtPay, 375000); // 180k + 195k
    assert.equal(payroll.bonuses, 500000);
    assert.equal(payroll.advances, 1000000);
    // Gross = 3,000,000 + 185,000 + 375,000 + 500,000 = 4,060,000
    // Net = 4,060,000 - 1,000,000 = 3,060,000
    assert.equal(payroll.grossPay, 4060000);
    assert.equal(payroll.netPay, 3060000);
  });

  it('applies manual timesheet override and marks cells LOCKED when period is locked', () => {
    const overrides: TimesheetOverride[] = [
      {
        id: 'ov-1',
        siteId: 'site-1',
        workerId: 'wrk-a',
        date: '2026-11-05',
        symbol: 'X/2',
        workUnits: 0.5,
        reason: 'Xác nhận làm ca sáng, chiều nghỉ đột xuất do mưa bão',
        editedByName: 'Trần Văn Hùng',
        editedAtIso: '2026-11-06T08:00:00Z',
      },
    ];

    const ts = buildSiteMonthlyTimesheet({
      siteId: 'site-1',
      monthKey: '2026-11',
      todayDateStr: '2026-12-02',
      workers: [WORKER_A],
      teams: TEST_TEAMS,
      shift: TEST_SHIFT,
      holidays: [],
      attendanceEvents: makeFullDayEvents(WORKER_A, '2026-11-02'),
      explanations: [],
      leaveRequests: [],
      otOrders: [],
      otPolicy: TEST_POLICY,
      confirmedDayKeys: new Set(),
      overrides,
      periodStatus: 'LOCKED',
    });

    const row = ts.rows[0];
    assert.equal(row.totalWorkUnits, 1.5);
    assert.equal(row.overrideCount, 1);
    const cellNov5 = row.cells.find((c) => c.date === '2026-11-05')!;
    assert.equal(cellNov5.summary.symbol, 'X/2');
    assert.equal(cellNov5.summary.workUnits, 0.5);
    assert.equal(cellNov5.summary.status, 'LOCKED');
  });

  it('generates a 3-sheet Excel (.xlsx) workbook whose payroll totals match computeSiteMonthlyPayroll 100%', () => {
    const events = [
      ...makeFullDayEvents(WORKER_A, '2026-11-02'),
      ...makeFullDayEvents(WORKER_A, '2026-11-16'),
    ];
    const rateHistory: WageRateHistoryEntry[] = [
      {
        id: 'wr-1',
        workerId: 'wrk-a',
        siteId: 'site-1',
        effectiveFrom: '2026-11-01',
        dailyRate: 480000,
        dailyAllowance: 35000,
        createdByName: 'Admin',
        createdAtIso: '2026-11-01T00:00:00Z',
      },
      {
        id: 'wr-2',
        workerId: 'wrk-a',
        siteId: 'site-1',
        effectiveFrom: '2026-11-16',
        dailyRate: 520000,
        dailyAllowance: 40000,
        createdByName: 'Admin',
        createdAtIso: '2026-11-16T00:00:00Z',
      },
    ];

    const ts = buildSiteMonthlyTimesheet({
      siteId: 'site-1',
      monthKey: '2026-11',
      todayDateStr: '2026-12-02',
      workers: [WORKER_A],
      teams: TEST_TEAMS,
      shift: TEST_SHIFT,
      holidays: [],
      attendanceEvents: events,
      explanations: [],
      leaveRequests: [],
      otOrders: [],
      otPolicy: TEST_POLICY,
      confirmedDayKeys: new Set(),
      overrides: [],
      periodStatus: 'LOCKED',
    });

    const sitePay = computeSiteMonthlyPayroll({
      timesheetRows: ts.rows,
      monthKey: '2026-11',
      periodStatus: 'LOCKED',
      rateHistory,
      otOrders: [],
      otPolicy: TEST_POLICY,
      adjustments: [],
    });

    const wb = buildTimesheetAndPayrollWorkbook({
      company: TEST_COMPANY,
      site: TEST_SITE,
      monthKey: '2026-11',
      periodStatus: 'LOCKED',
      dates: ts.dates,
      timesheetRows: ts.rows,
      payrollLines: sitePay.lines,
    });

    assert.deepEqual(wb.SheetNames, ['BangCong_2026-11', 'BangLuong_2026-11', 'TachDoan_2026-11']);
    const payrollSheet = XLSX.utils.sheet_to_json<Array<string | number>>(wb.Sheets['BangLuong_2026-11'], {
      header: 1,
    });
    // Row index 4 is first worker row, col 11 is THỰC LĨNH (VNĐ)
    const workerRow = payrollSheet[4];
    const totalRow = payrollSheet[5];
    assert.equal(workerRow[1], 'CN-006');
    assert.equal(workerRow[11], sitePay.lines[0].netPay);
    assert.equal(totalRow[11], sitePay.totals.totalNetPay);
    assert.equal(sitePay.totals.totalNetPay, 480000 + 35000 + 520000 + 40000);
  });
});
