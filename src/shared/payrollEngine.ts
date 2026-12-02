import * as XLSX from 'xlsx';
import type {
  AttendanceDaySummary,
  AttendanceEvent,
  Company,
  ExplanationRequest,
  HolidayRecord,
  LeaveRequest,
  OtOrder,
  OtRatePolicy,
  PayrollAdjustment,
  PayrollPeriodRecord,
  PayrollPeriodStatus,
  ShiftTemplate,
  Site,
  Team,
  TimesheetCell,
  TimesheetOverride,
  WageRateHistoryEntry,
  WorkerPayrollLine,
  WorkerPayrollSegment,
  WorkerProfile,
  WorkerTimesheetRow,
} from './types';
import { PAYROLL_ADJUSTMENT_LABELS } from './types';
import { evaluateAttendanceDayWithWorkflow } from './workflowEngine';
import { computeOtOrderLine } from './overtime';

export const AVAILABLE_MONTH_KEYS: Array<{ key: string; label: string; shortLabel: string }> = [
  { key: '2026-11', label: 'Tháng 11/2026 (Kỳ chốt đủ 30 ngày)', shortLabel: '11/2026' },
  { key: '2026-12', label: 'Tháng 12/2026 (Kỳ hiện tại)', shortLabel: '12/2026' },
];

export function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  if (!y || !m) return monthKey;
  return `Tháng ${m}/${y}`;
}

/**
 * Returns every calendar date YYYY-MM-DD in the given monthKey (YYYY-MM).
 */
export function getMonthDates(monthKey: string): string[] {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return [];
  }
  const totalDays = new Date(year, month, 0).getDate();
  const dates: string[] = [];
  for (let d = 1; d <= totalDays; d += 1) {
    dates.push(`${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  return dates;
}

/**
 * Resolves the effective wage rate for a worker on a specific dateStr (YYYY-MM-DD).
 * Picks the most recent WageRateHistoryEntry with effectiveFrom <= dateStr;
 * falls back to earliest historical entry or current WorkerProfile rate.
 */
export function resolveEffectiveWageRate(
  worker: Pick<WorkerProfile, 'id' | 'dailyRate' | 'dailyAllowance' | 'customOtHourlyRate'>,
  dateStr: string,
  rateHistory: WageRateHistoryEntry[]
): {
  effectiveFrom: string;
  dailyRate: number;
  dailyAllowance: number;
  customOtHourlyRate: number | null;
} {
  const workerEntries = rateHistory
    .filter((r) => r.workerId === worker.id)
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));

  if (workerEntries.length === 0) {
    return {
      effectiveFrom: '2026-01-01',
      dailyRate: worker.dailyRate,
      dailyAllowance: worker.dailyAllowance,
      customOtHourlyRate: worker.customOtHourlyRate ?? null,
    };
  }

  let matched = workerEntries[0];
  for (const entry of workerEntries) {
    if (entry.effectiveFrom <= dateStr) {
      matched = entry;
    }
  }
  return {
    effectiveFrom: matched.effectiveFrom,
    dailyRate: matched.dailyRate,
    dailyAllowance: matched.dailyAllowance,
    customOtHourlyRate: matched.customOtHourlyRate ?? null,
  };
}

/**
 * Resolves period lock status for a (siteId, monthKey) pair.
 */
export function getPeriodRecord(
  periods: PayrollPeriodRecord[],
  siteId: string,
  monthKey: string
): PayrollPeriodRecord {
  const found = periods.find((p) => p.siteId === siteId && p.monthKey === monthKey);
  if (found) return found;
  return {
    id: `${siteId}_${monthKey}`,
    siteId,
    monthKey,
    status: 'OPEN',
    updatedAtIso: '',
  };
}

/**
 * Evaluates a single worker-day timesheet cell, applying manual override (if any)
 * and period lock state cleanly on top of Sprint 2 workflow evaluation.
 */
export function evaluateTimesheetCell(params: {
  workerId: string;
  date: string;
  todayDateStr: string;
  events: AttendanceEvent[];
  shift: ShiftTemplate;
  holidays: HolidayRecord[];
  explanations: ExplanationRequest[];
  leaveRequests: LeaveRequest[];
  otOrders: OtOrder[];
  otPolicy: OtRatePolicy;
  confirmedDayKeys: Set<string>;
  overrides: TimesheetOverride[];
  periodStatus: PayrollPeriodStatus;
}): TimesheetCell {
  const {
    workerId,
    date,
    todayDateStr,
    events,
    shift,
    holidays,
    explanations,
    leaveRequests,
    otOrders,
    otPolicy,
    confirmedDayKeys,
    overrides,
    periodStatus,
  } = params;

  const dayNum = Number(date.slice(8, 10));
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  const isSunday = dow === 0;
  const isFuture = date > todayDateStr;
  const holiday = holidays.find((h) => h.date === date);

  // Sum approved OT hours for this worker on this date
  let approvedOtHours = 0;
  for (const ord of otOrders) {
    if (ord.workerId === workerId && ord.date === date && ord.status === 'APPROVED') {
      const line = computeOtOrderLine(ord, { dailyRate: 480000, customOtHourlyRate: null }, otPolicy);
      approvedOtHours += line.roundedHours;
    }
  }
  approvedOtHours = Math.round(approvedOtHours * 100) / 100;

  const baseSummary = evaluateAttendanceDayWithWorkflow({
    date,
    workerId,
    events,
    shift,
    holidays,
    approvedExplanations: explanations,
    approvedLeaves: leaveRequests,
    approvedOtOrders: otOrders,
    confirmedDayKeys,
  });

  const override = overrides.find((o) => o.workerId === workerId && o.date === date);

  let effectiveSummary: AttendanceDaySummary = baseSummary;

  if (override) {
    effectiveSummary = {
      ...baseSummary,
      symbol: override.symbol,
      workUnits: override.workUnits,
      status: periodStatus === 'LOCKED' ? 'LOCKED' : 'CONFIRMED',
      reasons: [
        ...baseSummary.reasons,
        `Chỉnh sửa thủ công bởi ${override.editedByName}: ${override.reason}`,
      ],
    };
  } else if (isFuture && baseSummary.symbol === 'V') {
    // Future date without approved leave or holiday is not counted as absent
    effectiveSummary = {
      ...baseSummary,
      status: 'AUTO_OK',
      workUnits: 0,
      reasons: ['Ngày chưa tới.'],
    };
  } else if (isSunday && baseSummary.symbol === 'V' && !holiday) {
    // Regular Sunday off (not absent)
    effectiveSummary = {
      ...baseSummary,
      status: 'AUTO_OK',
      workUnits: 0,
      reasons: ['Ngày nghỉ Chủ nhật.'],
    };
  } else if (periodStatus === 'LOCKED') {
    effectiveSummary = {
      ...baseSummary,
      status: 'LOCKED',
    };
  }

  return {
    date,
    dayNum,
    isSunday,
    isFuture,
    holiday,
    summary: effectiveSummary,
    override,
    approvedOtHours,
  };
}

/**
 * Builds the full monthly Người × Ngày timesheet matrix for a site (W-08).
 */
export function buildSiteMonthlyTimesheet(params: {
  siteId: string;
  monthKey: string;
  todayDateStr: string;
  workers: WorkerProfile[];
  teams: Team[];
  shift: ShiftTemplate;
  holidays: HolidayRecord[];
  attendanceEvents: AttendanceEvent[];
  explanations: ExplanationRequest[];
  leaveRequests: LeaveRequest[];
  otOrders: OtOrder[];
  otPolicy: OtRatePolicy;
  confirmedDayKeys: Set<string>;
  overrides: TimesheetOverride[];
  periodStatus: PayrollPeriodStatus;
}): {
  dates: string[];
  rows: WorkerTimesheetRow[];
  totalUnresolvedCells: number;
  totalWorkUnitsAll: number;
  totalOtHoursAll: number;
} {
  const dates = getMonthDates(params.monthKey);
  const siteWorkers = params.workers.filter((w) => w.siteId === params.siteId);
  const teamMap = new Map(params.teams.map((t) => [t.id, t.name]));

  // Pre-filter site-month data for snappy rendering
  const monthEvents = params.attendanceEvents.filter(
    (e) => e.siteId === params.siteId && e.date.startsWith(params.monthKey)
  );
  const monthOverrides = params.overrides.filter(
    (o) => o.siteId === params.siteId && o.date.startsWith(params.monthKey)
  );
  const monthOt = params.otOrders.filter(
    (o) => o.siteId === params.siteId && o.date.startsWith(params.monthKey)
  );
  const siteHolidays = params.holidays.filter(
    (h) => !h.scopeSiteId || h.scopeSiteId === params.siteId
  );

  let totalUnresolvedCells = 0;
  let totalWorkUnitsAll = 0;
  let totalOtHoursAll = 0;

  const rows: WorkerTimesheetRow[] = siteWorkers.map((worker) => {
    const workerEvents = monthEvents.filter((e) => e.workerId === worker.id);
    const workerOverrides = monthOverrides.filter((o) => o.workerId === worker.id);

    let totalWorkUnits = 0;
    let actualWorkedUnits = 0;
    let paidLeaveUnits = 0;
    let holidayUnits = 0;
    let unpaidLeaveDays = 0;
    let absentDays = 0;
    let unresolvedCount = 0;
    let approvedOtHours = 0;
    let overrideCount = 0;

    const cells: TimesheetCell[] = dates.map((date) => {
      const cell = evaluateTimesheetCell({
        workerId: worker.id,
        date,
        todayDateStr: params.todayDateStr,
        events: workerEvents,
        shift: params.shift,
        holidays: siteHolidays,
        explanations: params.explanations,
        leaveRequests: params.leaveRequests,
        otOrders: monthOt,
        otPolicy: params.otPolicy,
        confirmedDayKeys: params.confirmedDayKeys,
        overrides: workerOverrides,
        periodStatus: params.periodStatus,
      });

      if (cell.override) overrideCount += 1;
      approvedOtHours += cell.approvedOtHours;

      // Count paid/unpaid/unresolved strictly up to todayDateStr (or approved future leave/holiday if completed month)
      const countDay = !cell.isFuture || cell.summary.symbol === 'P' || cell.summary.symbol === 'L';
      if (countDay) {
        const sym = cell.summary.symbol;
        const units = cell.summary.workUnits;
        totalWorkUnits += units;

        if (sym === 'X' || sym === 'X/2' || sym === 'TC') {
          actualWorkedUnits += units;
        } else if (sym === 'P') {
          paidLeaveUnits += units;
        } else if (sym === 'L') {
          holidayUnits += units;
        } else if (sym === 'KL') {
          unpaidLeaveDays += 1;
        } else if (sym === 'V' && !cell.isSunday && !cell.isFuture) {
          absentDays += 1;
        }

        if (sym === '?' && !cell.isFuture && !cell.isSunday) {
          unresolvedCount += 1;
        }
      }

      return cell;
    });

    totalWorkUnits = Math.round(totalWorkUnits * 1000) / 1000;
    actualWorkedUnits = Math.round(actualWorkedUnits * 1000) / 1000;
    paidLeaveUnits = Math.round(paidLeaveUnits * 1000) / 1000;
    holidayUnits = Math.round(holidayUnits * 1000) / 1000;
    approvedOtHours = Math.round(approvedOtHours * 100) / 100;

    totalUnresolvedCells += unresolvedCount;
    totalWorkUnitsAll += totalWorkUnits;
    totalOtHoursAll += approvedOtHours;

    return {
      worker,
      teamName: (worker.teamId && teamMap.get(worker.teamId)) || 'Ban chỉ huy',
      cells,
      totalWorkUnits,
      actualWorkedUnits,
      paidLeaveUnits,
      holidayUnits,
      unpaidLeaveDays,
      absentDays,
      unresolvedCount,
      approvedOtHours,
      overrideCount,
    };
  });

  return {
    dates,
    rows,
    totalUnresolvedCells,
    totalWorkUnitsAll: Math.round(totalWorkUnitsAll * 1000) / 1000,
    totalOtHoursAll: Math.round(totalOtHoursAll * 100) / 100,
  };
}

/**
 * Computes a worker's full segmented monthly payroll from their WorkerTimesheetRow,
 * WageRateHistoryEntry list, approved OtOrders, and PayrollAdjustments.
 * Used identically by Web Admin W-09, Excel/PDF Export W-10, and Mobile Payslip M-11.
 */
export function computeWorkerMonthlyPayroll(params: {
  row: WorkerTimesheetRow;
  monthKey: string;
  periodStatus: PayrollPeriodStatus;
  rateHistory: WageRateHistoryEntry[];
  otOrders: OtOrder[];
  otPolicy: OtRatePolicy;
  adjustments: PayrollAdjustment[];
}): WorkerPayrollLine {
  const { row, monthKey, periodStatus, rateHistory, otOrders, otPolicy, adjustments } = params;
  const { worker } = row;

  // Group paid days into effective-rate segments (preserving date order)
  const segmentMap = new Map<
    string,
    {
      effectiveFrom: string;
      fromDate: string;
      toDate: string;
      dailyRate: number;
      dailyAllowance: number;
      workUnits: number;
      actualWorkedUnits: number;
    }
  >();

  for (const cell of row.cells) {
    const countDay = !cell.isFuture || cell.summary.symbol === 'P' || cell.summary.symbol === 'L';
    if (!countDay || cell.summary.workUnits <= 0) continue;

    const rate = resolveEffectiveWageRate(worker, cell.date, rateHistory);
    const segKey = `${rate.effectiveFrom}|${rate.dailyRate}|${rate.dailyAllowance}`;
    const isPhysicallyWorked =
      cell.summary.symbol === 'X' ||
      cell.summary.symbol === 'X/2' ||
      cell.summary.symbol === 'TC' ||
      cell.summary.symbol === '?';

    const existing = segmentMap.get(segKey);
    if (!existing) {
      segmentMap.set(segKey, {
        effectiveFrom: rate.effectiveFrom,
        fromDate: cell.date,
        toDate: cell.date,
        dailyRate: rate.dailyRate,
        dailyAllowance: rate.dailyAllowance,
        workUnits: cell.summary.workUnits,
        actualWorkedUnits: isPhysicallyWorked ? cell.summary.workUnits : 0,
      });
    } else {
      existing.toDate = cell.date;
      existing.workUnits = Math.round((existing.workUnits + cell.summary.workUnits) * 1000) / 1000;
      if (isPhysicallyWorked) {
        existing.actualWorkedUnits =
          Math.round((existing.actualWorkedUnits + cell.summary.workUnits) * 1000) / 1000;
      }
    }
  }

  const segments: WorkerPayrollSegment[] = Array.from(segmentMap.values())
    .sort((a, b) => a.fromDate.localeCompare(b.fromDate))
    .map((s) => ({
      ...s,
      wageAmount: Math.round(s.workUnits * s.dailyRate),
      allowanceAmount: Math.round(s.actualWorkedUnits * s.dailyAllowance),
    }));

  const baseWagePay = segments.reduce((sum, s) => sum + s.wageAmount, 0);
  const dailyAllowancePay = segments.reduce((sum, s) => sum + s.allowanceAmount, 0);

  // Overtime for this worker in this monthKey using date-effective wage rate
  let approvedOtHours = 0;
  let approvedOtPay = 0;
  let otWeekdayHours = 0;
  let otWeekendHours = 0;
  let otHolidayHours = 0;

  for (const ord of otOrders) {
    if (
      ord.workerId !== worker.id ||
      ord.siteId !== worker.siteId ||
      ord.status !== 'APPROVED' ||
      !ord.date.startsWith(monthKey)
    ) {
      continue;
    }
    const effRate = resolveEffectiveWageRate(worker, ord.date, rateHistory);
    const line = computeOtOrderLine(
      ord,
      { dailyRate: effRate.dailyRate, customOtHourlyRate: effRate.customOtHourlyRate },
      otPolicy
    );
    approvedOtHours += line.roundedHours;
    approvedOtPay += line.amount;
    if (ord.dayType === 'WEEKDAY') otWeekdayHours += line.roundedHours;
    else if (ord.dayType === 'WEEKEND') otWeekendHours += line.roundedHours;
    else otHolidayHours += line.roundedHours;
  }

  approvedOtHours = Math.round(approvedOtHours * 100) / 100;
  otWeekdayHours = Math.round(otWeekdayHours * 100) / 100;
  otWeekendHours = Math.round(otWeekendHours * 100) / 100;
  otHolidayHours = Math.round(otHolidayHours * 100) / 100;

  // Adjustments (extra allowances, bonuses, advances, deductions)
  const workerAdjustments = adjustments.filter(
    (a) => a.workerId === worker.id && a.siteId === worker.siteId && a.monthKey === monthKey
  );

  let extraAllowances = 0;
  let bonuses = 0;
  let advances = 0;
  let deductions = 0;

  for (const adj of workerAdjustments) {
    const amt = Math.max(0, Math.round(adj.amount));
    if (adj.type === 'ALLOWANCE') extraAllowances += amt;
    else if (adj.type === 'BONUS') bonuses += amt;
    else if (adj.type === 'ADVANCE') advances += amt;
    else deductions += amt;
  }

  const grossPay = baseWagePay + dailyAllowancePay + approvedOtPay + extraAllowances + bonuses;
  const totalDeductions = advances + deductions;
  const netPay = Math.max(0, grossPay - totalDeductions);

  return {
    worker,
    teamName: row.teamName,
    monthKey,
    periodStatus,
    totalWorkUnits: row.totalWorkUnits,
    actualWorkedUnits: row.actualWorkedUnits,
    paidLeaveUnits: row.paidLeaveUnits,
    holidayUnits: row.holidayUnits,
    unresolvedCount: row.unresolvedCount,
    segments,
    hasRateSplit: segments.length > 1,
    baseWagePay,
    dailyAllowancePay,
    approvedOtHours,
    approvedOtPay,
    otWeekdayHours,
    otWeekendHours,
    otHolidayHours,
    extraAllowances,
    bonuses,
    advances,
    deductions,
    adjustments: workerAdjustments,
    grossPay,
    totalDeductions,
    netPay,
  };
}

/**
 * Computes full site-level monthly payroll and aggregates.
 */
export function computeSiteMonthlyPayroll(params: {
  timesheetRows: WorkerTimesheetRow[];
  monthKey: string;
  periodStatus: PayrollPeriodStatus;
  rateHistory: WageRateHistoryEntry[];
  otOrders: OtOrder[];
  otPolicy: OtRatePolicy;
  adjustments: PayrollAdjustment[];
}): {
  lines: WorkerPayrollLine[];
  totals: {
    workerCount: number;
    rateSplitWorkerCount: number;
    totalWorkUnits: number;
    totalBaseWagePay: number;
    totalDailyAllowancePay: number;
    totalApprovedOtHours: number;
    totalApprovedOtPay: number;
    totalExtraAllowancesAndBonuses: number;
    totalAdvancesAndDeductions: number;
    totalGrossPay: number;
    totalNetPay: number;
  };
} {
  const lines = params.timesheetRows.map((row) =>
    computeWorkerMonthlyPayroll({
      row,
      monthKey: params.monthKey,
      periodStatus: params.periodStatus,
      rateHistory: params.rateHistory,
      otOrders: params.otOrders,
      otPolicy: params.otPolicy,
      adjustments: params.adjustments,
    })
  );

  const totals = lines.reduce(
    (acc, line) => {
      acc.workerCount += 1;
      if (line.hasRateSplit) acc.rateSplitWorkerCount += 1;
      acc.totalWorkUnits = Math.round((acc.totalWorkUnits + line.totalWorkUnits) * 1000) / 1000;
      acc.totalBaseWagePay += line.baseWagePay;
      acc.totalDailyAllowancePay += line.dailyAllowancePay;
      acc.totalApprovedOtHours =
        Math.round((acc.totalApprovedOtHours + line.approvedOtHours) * 100) / 100;
      acc.totalApprovedOtPay += line.approvedOtPay;
      acc.totalExtraAllowancesAndBonuses += line.extraAllowances + line.bonuses;
      acc.totalAdvancesAndDeductions += line.totalDeductions;
      acc.totalGrossPay += line.grossPay;
      acc.totalNetPay += line.netPay;
      return acc;
    },
    {
      workerCount: 0,
      rateSplitWorkerCount: 0,
      totalWorkUnits: 0,
      totalBaseWagePay: 0,
      totalDailyAllowancePay: 0,
      totalApprovedOtHours: 0,
      totalApprovedOtPay: 0,
      totalExtraAllowancesAndBonuses: 0,
      totalAdvancesAndDeductions: 0,
      totalGrossPay: 0,
      totalNetPay: 0,
    }
  );

  return { lines, totals };
}

/**
 * Generates a real 3-sheet Excel (.xlsx) Workbook matching W-08 & W-09 numbers 100%:
 *   Sheet 1: Bảng công Tháng (Người × Ngày)
 *   Sheet 2: Bảng lương kỳ (Thực lĩnh & Tăng ca)
 *   Sheet 3: Chi tiết tách đoạn đơn giá & Phụ cấp/Tạm ứng
 */
export function buildTimesheetAndPayrollWorkbook(params: {
  company: Company;
  site: Site;
  monthKey: string;
  periodStatus: PayrollPeriodStatus;
  dates: string[];
  timesheetRows: WorkerTimesheetRow[];
  payrollLines: WorkerPayrollLine[];
}): XLSX.WorkBook {
  const { company, site, monthKey, periodStatus, dates, timesheetRows, payrollLines } = params;
  const wb = XLSX.utils.book_new();
  const statusLabel = periodStatus === 'LOCKED' ? 'ĐÃ CHỐT KỲ' : 'ĐANG MỞ (TẠM TÍNH)';

  // ---- SHEET 1: Bảng công tháng ----
  const dayHeaders = dates.map((d) => String(Number(d.slice(8, 10))));
  const tsAoA: Array<Array<string | number>> = [
    [company.name, '', '', '', `CÔNG TRÌNH: ${site.code} - ${site.name}`],
    [`BẢNG CHẤM CÔNG ${formatMonthLabel(monthKey).toUpperCase()}`, '', '', '', `Trạng thái: ${statusLabel}`],
    [],
    ['STT', 'Mã NV', 'Họ và tên', 'Tổ đội', ...dayHeaders, 'Tổng công', 'Phép (P)', 'Lễ (L)', 'Tăng ca (h)', 'Chờ GT (?)'],
  ];

  timesheetRows.forEach((row, idx) => {
    tsAoA.push([
      idx + 1,
      row.worker.employeeCode,
      row.worker.fullName,
      row.teamName,
      ...row.cells.map((c) => (c.isFuture && c.summary.symbol === 'V' ? '' : c.isSunday && c.summary.symbol === 'V' ? 'CN' : c.summary.symbol)),
      row.totalWorkUnits,
      row.paidLeaveUnits,
      row.holidayUnits,
      row.approvedOtHours,
      row.unresolvedCount,
    ]);
  });

  const wsTimesheet = XLSX.utils.aoa_to_sheet(tsAoA);
  XLSX.utils.book_append_sheet(wb, wsTimesheet, `BangCong_${monthKey}`);

  // ---- SHEET 2: Bảng lương kỳ ----
  const payAoA: Array<Array<string | number>> = [
    [company.name, '', '', '', `CÔNG TRÌNH: ${site.code} - ${site.name}`],
    [`BẢNG THANH TOÁN TIỀN CÔNG & TĂNG CA ${formatMonthLabel(monthKey).toUpperCase()}`, '', '', '', `Trạng thái: ${statusLabel}`],
    [],
    [
      'STT',
      'Mã NV',
      'Họ và tên',
      'Tổ đội',
      'Tổng công',
      'Lương ngày công (VNĐ)',
      'Phụ cấp theo công (VNĐ)',
      'Giờ tăng ca duyệt',
      'Tiền tăng ca (VNĐ)',
      'Phụ cấp khác & Thưởng (VNĐ)',
      'Tạm ứng & Khấu trừ (VNĐ)',
      'THỰC LĨNH (VNĐ)',
      'Tách đoạn đơn giá',
    ],
  ];

  let sumUnits = 0;
  let sumBase = 0;
  let sumDailyAll = 0;
  let sumOtH = 0;
  let sumOtPay = 0;
  let sumExtra = 0;
  let sumDed = 0;
  let sumNet = 0;

  payrollLines.forEach((line, idx) => {
    sumUnits += line.totalWorkUnits;
    sumBase += line.baseWagePay;
    sumDailyAll += line.dailyAllowancePay;
    sumOtH += line.approvedOtHours;
    sumOtPay += line.approvedOtPay;
    sumExtra += line.extraAllowances + line.bonuses;
    sumDed += line.totalDeductions;
    sumNet += line.netPay;

    payAoA.push([
      idx + 1,
      line.worker.employeeCode,
      line.worker.fullName,
      line.teamName,
      line.totalWorkUnits,
      line.baseWagePay,
      line.dailyAllowancePay,
      line.approvedOtHours,
      line.approvedOtPay,
      line.extraAllowances + line.bonuses,
      line.totalDeductions,
      line.netPay,
      line.hasRateSplit
        ? line.segments
            .map(
              (s) =>
                `${s.fromDate.slice(8, 10)}-${s.toDate.slice(8, 10)}/${monthKey.slice(5)}: ${s.workUnits}c × ${s.dailyRate.toLocaleString('vi-VN')}đ`
            )
            .join(' + ')
        : '1 mức giá',
    ]);
  });

  payAoA.push([
    '',
    '',
    'TỔNG CỘNG',
    '',
    Math.round(sumUnits * 1000) / 1000,
    sumBase,
    sumDailyAll,
    Math.round(sumOtH * 100) / 100,
    sumOtPay,
    sumExtra,
    sumDed,
    sumNet,
    '',
  ]);

  const wsPayroll = XLSX.utils.aoa_to_sheet(payAoA);
  XLSX.utils.book_append_sheet(wb, wsPayroll, `BangLuong_${monthKey}`);

  // ---- SHEET 3: Chi tiết tách đoạn đơn giá & Phụ cấp/Tạm ứng ----
  const segAoA: Array<Array<string | number>> = [
    [`CHI TIẾT TÁCH ĐOẠN ĐƠN GIÁ THEO NGÀY HIỆU LỰC — ${formatMonthLabel(monthKey).toUpperCase()}`],
    [],
    ['Mã NV', 'Họ và tên', 'Từ ngày', 'Đến ngày', 'Hiệu lực từ', 'Đơn giá ngày (VNĐ)', 'Phụ cấp/ngày (VNĐ)', 'Số công', 'Thành tiền công (VNĐ)', 'Tiền phụ cấp công (VNĐ)'],
  ];

  for (const line of payrollLines) {
    for (const seg of line.segments) {
      segAoA.push([
        line.worker.employeeCode,
        line.worker.fullName,
        seg.fromDate,
        seg.toDate,
        seg.effectiveFrom,
        seg.dailyRate,
        seg.dailyAllowance,
        seg.workUnits,
        seg.wageAmount,
        seg.allowanceAmount,
      ]);
    }
  }

  segAoA.push([]);
  segAoA.push(['CHI TIẾT PHỤ CẤP BỔ SUNG, THƯỞNG, TẠM ỨNG & KHẤU TRỪ']);
  segAoA.push(['Mã NV', 'Họ và tên', 'Loại khoản', 'Nội dung', 'Ngày ghi nhận', 'Số tiền (VNĐ)', 'Ghi chú']);

  for (const line of payrollLines) {
    for (const adj of line.adjustments) {
      segAoA.push([
        line.worker.employeeCode,
        line.worker.fullName,
        PAYROLL_ADJUSTMENT_LABELS[adj.type],
        adj.title,
        adj.date,
        adj.type === 'ADVANCE' || adj.type === 'DEDUCTION' ? -adj.amount : adj.amount,
        adj.note || '',
      ]);
    }
  }

  const wsDetail = XLSX.utils.aoa_to_sheet(segAoA);
  XLSX.utils.book_append_sheet(wb, wsDetail, `TachDoan_${monthKey}`);

  return wb;
}

/**
 * Triggers browser download of the generated .xlsx workbook.
 */
export function downloadTimesheetAndPayrollExcel(params: {
  company: Company;
  site: Site;
  monthKey: string;
  periodStatus: PayrollPeriodStatus;
  dates: string[];
  timesheetRows: WorkerTimesheetRow[];
  payrollLines: WorkerPayrollLine[];
}): string {
  const wb = buildTimesheetAndPayrollWorkbook(params);
  const fileName = `BangCong_BangLuong_${params.site.code}_${params.monthKey}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}
