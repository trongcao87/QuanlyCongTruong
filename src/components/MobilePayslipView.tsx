import React, { useMemo } from 'react';
import {
  CheckCircle2,
  Lock,
  Split,
  Unlock,
  Wallet,
} from 'lucide-react';
import {
  PAYROLL_ADJUSTMENT_LABELS,
  type AttendanceEvent,
  type ExplanationRequest,
  type HolidayRecord,
  type LeaveRequest,
  type OtOrder,
  type OtRatePolicy,
  type PayrollAdjustment,
  type PayrollPeriodRecord,
  type ShiftTemplate,
  type Team,
  type TimesheetOverride,
  type WageRateHistoryEntry,
  type WorkerProfile,
} from '../shared/types';
import {
  buildSiteMonthlyTimesheet,
  computeWorkerMonthlyPayroll,
  formatMonthLabel,
  getPeriodRecord,
} from '../shared/payrollEngine';

interface MobilePayslipViewProps {
  worker: WorkerProfile;
  siteId: string;
  monthKey: string;
  todayDateStr: string;
  teams: Team[];
  shift: ShiftTemplate;
  holidays: HolidayRecord[];
  attendanceEvents: AttendanceEvent[];
  explanations: ExplanationRequest[];
  leaveRequests: LeaveRequest[];
  otOrders: OtOrder[];
  otPolicy: OtRatePolicy;
  confirmedDayKeys: Set<string>;
  wageRateHistory: WageRateHistoryEntry[];
  timesheetOverrides: TimesheetOverride[];
  payrollAdjustments: PayrollAdjustment[];
  payrollPeriods: PayrollPeriodRecord[];
}

function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString('vi-VN')}đ`;
}

export const MobilePayslipView: React.FC<MobilePayslipViewProps> = ({
  worker,
  siteId,
  monthKey,
  todayDateStr,
  teams,
  shift,
  holidays,
  attendanceEvents,
  explanations,
  leaveRequests,
  otOrders,
  otPolicy,
  confirmedDayKeys,
  wageRateHistory,
  timesheetOverrides,
  payrollAdjustments,
  payrollPeriods,
}) => {
  const period = useMemo(
    () => getPeriodRecord(payrollPeriods, siteId, monthKey),
    [payrollPeriods, siteId, monthKey]
  );

  // Uses the exact same pure engine as Web Admin W-08 / W-09 / W-10 so every single đồng matches 100%
  const payrollLine = useMemo(() => {
    const matrix = buildSiteMonthlyTimesheet({
      siteId,
      monthKey,
      todayDateStr,
      workers: [worker],
      teams,
      shift,
      holidays,
      attendanceEvents,
      explanations,
      leaveRequests,
      otOrders,
      otPolicy,
      confirmedDayKeys,
      overrides: timesheetOverrides,
      periodStatus: period.status,
    });
    const row = matrix.rows[0];
    if (!row) return null;
    return computeWorkerMonthlyPayroll({
      row,
      monthKey,
      periodStatus: period.status,
      rateHistory: wageRateHistory,
      otOrders,
      otPolicy,
      adjustments: payrollAdjustments,
    });
  }, [
    siteId,
    monthKey,
    todayDateStr,
    worker,
    teams,
    shift,
    holidays,
    attendanceEvents,
    explanations,
    leaveRequests,
    otOrders,
    otPolicy,
    confirmedDayKeys,
    timesheetOverrides,
    period.status,
    wageRateHistory,
    payrollAdjustments,
  ]);

  if (!payrollLine) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-center text-sm text-slate-500">
        Chưa có dữ liệu phiếu lương cho kỳ {formatMonthLabel(monthKey)}.
      </div>
    );
  }

  const isLocked = period.status === 'LOCKED';
  const positiveAdjustments = payrollLine.adjustments.filter(
    (a) => a.type === 'ALLOWANCE' || a.type === 'BONUS'
  );
  const negativeAdjustments = payrollLine.adjustments.filter(
    (a) => a.type === 'ADVANCE' || a.type === 'DEDUCTION'
  );

  return (
    <section
      aria-label="Phiếu lương cá nhân"
      data-testid="mobile-payslip-view"
      className="space-y-4"
    >
      {/* Hero Net Pay Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Wallet className="w-4 h-4 text-[#0B4A7D] dark:text-sky-400" />
              <span>Phiếu lương · {formatMonthLabel(monthKey)}</span>
            </p>
            <p
              data-testid="mobile-payslip-net-pay"
              className="mt-1.5 font-mono tabular-nums text-3xl font-bold text-[#0B4A7D] dark:text-sky-300"
            >
              {formatVnd(payrollLine.netPay)}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Thực lĩnh sau tạm ứng &amp; khấu trừ
            </p>
          </div>

          <span
            data-testid="mobile-payslip-status"
            data-period-status={period.status}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 ${
              isLocked
                ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800'
            }`}
          >
            {isLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
            <span>{isLocked ? 'Đã chốt kỳ' : 'Tạm tính'}</span>
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-200 dark:border-slate-800 text-center">
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Tổng công</p>
            <p
              data-testid="mobile-payslip-work-units"
              className="mt-0.5 font-mono tabular-nums text-base font-bold text-slate-900 dark:text-white"
            >
              {payrollLine.totalWorkUnits.toLocaleString('vi-VN', {
                minimumFractionDigits: 1,
                maximumFractionDigits: 2,
              })}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Tăng ca duyệt</p>
            <p className="mt-0.5 font-mono tabular-nums text-base font-bold text-emerald-700 dark:text-emerald-400">
              {payrollLine.approvedOtHours.toLocaleString('vi-VN', {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              })}{' '}
              h
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Nghỉ phép (P)</p>
            <p className="mt-0.5 font-mono tabular-nums text-base font-bold text-blue-700 dark:text-blue-400">
              {payrollLine.paidLeaveUnits.toLocaleString('vi-VN', {
                minimumFractionDigits: 0,
                maximumFractionDigits: 1,
              })}
            </p>
          </div>
        </div>
      </div>

      {/* Itemized Base Wage Segments (Shows mid-month wage split clearly!) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            1. Lương ngày công &amp; Phụ cấp công
          </h3>
          {payrollLine.hasRateSplit && (
            <span
              data-testid="mobile-payslip-rate-split-badge"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#EBF4FB] dark:bg-[#0B4A7D]/35 text-[11px] font-semibold text-[#0B4A7D] dark:text-sky-300 whitespace-nowrap"
            >
              <Split className="w-3 h-3" />
              Tách {payrollLine.segments.length} đoạn giá
            </span>
          )}
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
          {payrollLine.segments.map((seg) => (
            <div key={`${seg.effectiveFrom}-${seg.fromDate}`} className="py-2.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono tabular-nums text-xs font-semibold text-[#0B4A7D] dark:text-sky-300">
                  {seg.fromDate.slice(8, 10)}–{seg.toDate.slice(8, 10)}/{monthKey.slice(5)} (Hiệu lực {seg.effectiveFrom})
                </span>
                <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                  {formatVnd(seg.wageAmount)}
                </strong>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {seg.workUnits} công × {formatVnd(seg.dailyRate)}/ngày
                {seg.allowanceAmount > 0 && (
                  <> · PC công: +{formatVnd(seg.allowanceAmount)} ({seg.actualWorkedUnits}c × {formatVnd(seg.dailyAllowance)})</>
                )}
              </p>
            </div>
          ))}
        </div>

        <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-sm">
          <span className="font-medium text-slate-600 dark:text-slate-300">
            Cộng lương ngày công &amp; phụ cấp theo công
          </span>
          <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
            {formatVnd(payrollLine.baseWagePay + payrollLine.dailyAllowancePay)}
          </strong>
        </div>
      </div>

      {/* Overtime & Bonuses / Allowances */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <h3 className="text-base font-bold text-slate-900 dark:text-white">
          2. Tăng ca, Phụ cấp khác &amp; Thưởng (+)
        </h3>

        <dl className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
          <div className="py-2.5 flex items-center justify-between gap-3">
            <div>
              <dt className="font-medium text-slate-800 dark:text-slate-200">Tiền tăng ca đã duyệt</dt>
              <dd className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {payrollLine.approvedOtHours > 0
                  ? `Thường ${payrollLine.otWeekdayHours}h · Tuần ${payrollLine.otWeekendHours}h · Lễ ${payrollLine.otHolidayHours}h`
                  : 'Không phát sinh giờ tăng ca duyệt trong kỳ'}
              </dd>
            </div>
            <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
              +{formatVnd(payrollLine.approvedOtPay)}
            </strong>
          </div>

          {positiveAdjustments.map((adj) => (
            <div key={adj.id} className="py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <dt className="font-medium text-slate-800 dark:text-slate-200 truncate">{adj.title}</dt>
                <dd className="text-xs text-slate-500 dark:text-slate-400">
                  {PAYROLL_ADJUSTMENT_LABELS[adj.type]} · {adj.date}
                </dd>
              </div>
              <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                +{formatVnd(adj.amount)}
              </strong>
            </div>
          ))}
        </dl>

        <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-sm">
          <span className="font-semibold text-slate-700 dark:text-slate-200">Tổng thu nhập (Gross)</span>
          <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
            {formatVnd(payrollLine.grossPay)}
          </strong>
        </div>
      </div>

      {/* Advances & Deductions */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <h3 className="text-base font-bold text-slate-900 dark:text-white">
          3. Tạm ứng &amp; Khấu trừ (-)
        </h3>

        {negativeAdjustments.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Không có khoản tạm ứng hoặc khấu trừ nào trong {formatMonthLabel(monthKey)}.
          </p>
        ) : (
          <dl className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
            {negativeAdjustments.map((adj) => (
              <div key={adj.id} className="py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <dt className="font-medium text-slate-800 dark:text-slate-200 truncate">{adj.title}</dt>
                  <dd className="text-xs text-slate-500 dark:text-slate-400">
                    {PAYROLL_ADJUSTMENT_LABELS[adj.type]} · {adj.date}
                  </dd>
                </div>
                <strong className="font-mono tabular-nums text-red-600 dark:text-red-400 whitespace-nowrap">
                  -{formatVnd(adj.amount)}
                </strong>
              </div>
            ))}
          </dl>
        )}

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-base">
          <span className="font-bold text-slate-900 dark:text-white">THỰC LĨNH CUỐI KỲ</span>
          <strong className="font-mono tabular-nums text-lg font-bold text-[#0B4A7D] dark:text-sky-300">
            {formatVnd(payrollLine.netPay)}
          </strong>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span>Số liệu khớp 100% với Bảng thanh toán lương kế toán của công trình.</span>
        </p>
      </div>
    </section>
  );
};
