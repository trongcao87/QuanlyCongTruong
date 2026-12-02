import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  AlertTriangle,
  Clock,
  FileText,
  X,
  ChevronRight,
} from 'lucide-react';
import {
  ATTENDANCE_SLOT_LABELS,
  OT_DAY_TYPE_LABELS,
  type AttendanceDaySummary,
  type AttendanceEvent,
  type AttendanceSlot,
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
import { evaluateAttendanceDayWithWorkflow } from '../shared/workflowEngine';
import { calculateWorkerOvertimeSummary } from '../shared/overtime';
import { AVAILABLE_MONTH_KEYS } from '../shared/payrollEngine';
import { MobilePayslipView } from './MobilePayslipView';

interface MobileCalendarTabProps {
  worker: WorkerProfile;
  siteId: string;
  teams: Team[];
  todayDateStr: string;
  shift: ShiftTemplate;
  holidays: HolidayRecord[];
  attendanceEvents: AttendanceEvent[];
  explanations: ExplanationRequest[];
  leaveRequests: LeaveRequest[];
  confirmedDayKeys: Set<string>;
  otPolicy: OtRatePolicy;
  otOrders: OtOrder[];
  wageRateHistory: WageRateHistoryEntry[];
  timesheetOverrides: TimesheetOverride[];
  payrollAdjustments: PayrollAdjustment[];
  payrollPeriods: PayrollPeriodRecord[];
  onQuickExplainDay: (dateStr: string, missingSlot?: AttendanceSlot) => void;
}

const WEEKDAY_HEADERS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function getDayCellMeta(
  dayNum: number,
  dateStr: string,
  todayDateStr: string,
  summary: AttendanceDaySummary,
  isWeekend: boolean,
  holiday?: HolidayRecord
) {
  const isFuture = dateStr > todayDateStr;
  if (holiday && holiday.type === 'HOLIDAY') {
    return {
      symbol: 'L',
      bg: 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200',
      dot: 'bg-sky-500',
      label: holiday.name,
    };
  }
  if (summary.symbol === 'P') {
    return {
      symbol: 'P',
      bg: 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200',
      dot: 'bg-blue-500',
      label: 'Nghỉ phép hưởng lương',
    };
  }
  if (summary.symbol === 'KL') {
    return {
      symbol: 'KL',
      bg: 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300',
      dot: 'bg-slate-500',
      label: 'Nghỉ không lương',
    };
  }
  if (summary.symbol === '?' || summary.status === 'NEED_EXPLAIN') {
    return {
      symbol: '?',
      bg: 'bg-amber-50 dark:bg-amber-950/45 border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200',
      dot: 'bg-amber-500',
      label: 'Thiếu mốc · Cần giải trình',
    };
  }
  if (summary.symbol === 'X' || summary.symbol === 'TC') {
    return {
      symbol: summary.symbol,
      bg: 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200',
      dot: 'bg-emerald-600',
      label: summary.status === 'CONFIRMED' ? 'Đã xác nhận đủ công' : 'Đủ công (Tự động OK)',
    };
  }
  if (summary.symbol === 'X/2') {
    return {
      symbol: 'X/2',
      bg: 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300',
      dot: 'bg-amber-500',
      label: 'Nửa công (0,5)',
    };
  }
  if (isFuture) {
    return {
      symbol: '',
      bg: isWeekend
        ? 'bg-slate-50/60 dark:bg-slate-900/50 border-slate-200/70 dark:border-slate-800/70 text-slate-400 dark:text-slate-500'
        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400',
      dot: '',
      label: `Ngày ${dayNum} (Sắp tới)`,
    };
  }
  return {
    symbol: isWeekend ? 'CN' : 'V',
    bg: isWeekend
      ? 'bg-slate-100/70 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500'
      : 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300',
    dot: isWeekend ? '' : 'bg-red-500',
    label: isWeekend ? 'Nghỉ cuối tuần' : 'Vắng mặt',
  };
}

export const MobileCalendarTab: React.FC<MobileCalendarTabProps> = ({
  worker,
  siteId,
  teams,
  todayDateStr,
  shift,
  holidays,
  attendanceEvents,
  explanations,
  leaveRequests,
  confirmedDayKeys,
  otPolicy,
  otOrders,
  wageRateHistory,
  timesheetOverrides,
  payrollAdjustments,
  payrollPeriods,
  onQuickExplainDay,
}) => {
  const [subView, setSubView] = useState<'calendar' | 'payslip'>('calendar');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('2026-12');

  const [yearNum, monthNum] = useMemo(() => {
    const parts = selectedMonthKey.split('-').map(Number);
    return [parts[0] || 2026, parts[1] || 12];
  }, [selectedMonthKey]);

  const [selectedDateStr, setSelectedDateStr] = useState<string | null>(null);

  const daysInMonth = useMemo(() => new Date(yearNum, monthNum, 0).getDate(), [yearNum, monthNum]);
  // Offset so Monday = 0, Sunday = 6
  const leadingEmptySlots = useMemo(() => {
    const jsDay = new Date(yearNum, monthNum - 1, 1).getDay(); // 0=Sun..6=Sat
    return jsDay === 0 ? 6 : jsDay - 1;
  }, [yearNum, monthNum]);

  const monthOtOrders = useMemo(
    () => otOrders.filter((o) => o.date.startsWith(selectedMonthKey)),
    [otOrders, selectedMonthKey]
  );

  const myOtSummary = useMemo(
    () => calculateWorkerOvertimeSummary(worker, monthOtOrders, otPolicy),
    [worker, monthOtOrders, otPolicy]
  );

  const calendarDays = useMemo(() => {
    const list: Array<{
      dayNum: number;
      dateStr: string;
      isWeekend: boolean;
      holiday?: HolidayRecord;
      summary: AttendanceDaySummary;
      pendingExp?: ExplanationRequest;
    }> = [];

    for (let d = 1; d <= daysInMonth; d += 1) {
      const dateStr = `${yearNum}-${String(monthNum).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dow = new Date(`${dateStr}T00:00:00`).getDay();
      const isWeekend = dow === 0;
      const holiday = holidays.find((h) => h.date === dateStr);
      const summary = evaluateAttendanceDayWithWorkflow({
        date: dateStr,
        workerId: worker.id,
        events: attendanceEvents,
        shift,
        holidays,
        approvedExplanations: explanations,
        approvedLeaves: leaveRequests,
        approvedOtOrders: otOrders,
        confirmedDayKeys,
      });
      const pendingExp = explanations.find(
        (e) =>
          e.workerId === worker.id &&
          e.date === dateStr &&
          (e.status === 'PENDING_L1' || e.status === 'APPROVED_L1')
      );
      list.push({ dayNum: d, dateStr, isWeekend, holiday, summary, pendingExp });
    }
    return list;
  }, [
    daysInMonth,
    yearNum,
    monthNum,
    holidays,
    worker.id,
    attendanceEvents,
    shift,
    explanations,
    leaveRequests,
    otOrders,
    confirmedDayKeys,
  ]);

  const monthTotals = useMemo(() => {
    let workUnits = 0;
    let needExplainCount = 0;
    let confirmedDays = 0;
    for (const item of calendarDays) {
      if (item.dateStr <= todayDateStr) {
        workUnits += item.summary.workUnits;
        if (item.summary.symbol === '?' || item.summary.status === 'NEED_EXPLAIN') {
          needExplainCount += 1;
        }
        if (item.summary.status === 'CONFIRMED') {
          confirmedDays += 1;
        }
      }
    }
    const roundedUnits = Math.round(workUnits * 100) / 100;
    const baseWage = Math.round(roundedUnits * worker.dailyRate);
    const totalEstimated = baseWage + myOtSummary.totalApprovedOtPay;
    return {
      workUnits: roundedUnits,
      needExplainCount,
      confirmedDays,
      baseWage,
      totalEstimated,
    };
  }, [calendarDays, todayDateStr, worker.dailyRate, myOtSummary.totalApprovedOtPay]);

  const selectedDay = selectedDateStr
    ? calendarDays.find((d) => d.dateStr === selectedDateStr) || null
    : null;

  return (
    <section aria-label="Công của tôi" className="space-y-4">
      {/* Sub-view Switcher (Lịch công tháng vs Phiếu lương M-11) + Month Selector */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 space-y-2.5">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="mobile-subtab-calendar"
            onClick={() => setSubView('calendar')}
            className={`min-h-[44px] rounded-xl text-sm font-bold transition-colors ${
              subView === 'calendar'
                ? 'bg-[#0B4A7D] text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            Lịch công tháng
          </button>
          <button
            type="button"
            data-testid="mobile-subtab-payslip"
            onClick={() => {
              setSubView('payslip');
              if (selectedMonthKey === '2026-12') {
                setSelectedMonthKey('2026-11');
              }
            }}
            className={`min-h-[44px] rounded-xl text-sm font-bold transition-colors ${
              subView === 'payslip'
                ? 'bg-[#0B4A7D] text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            Phiếu lương (M-11)
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {AVAILABLE_MONTH_KEYS.map((m) => (
            <button
              key={m.key}
              type="button"
              data-testid={`mobile-month-btn-${m.key}`}
              onClick={() => {
                setSelectedDateStr(null);
                setSelectedMonthKey(m.key);
              }}
              className={`min-h-[36px] rounded-lg text-xs font-mono font-semibold border transition-colors ${
                selectedMonthKey === m.key
                  ? 'border-[#0B4A7D] bg-[#EBF4FB] dark:bg-[#0B4A7D]/30 text-[#0B4A7D] dark:text-sky-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
              }`}
            >
              Tháng {m.shortLabel}
            </button>
          ))}
        </div>
      </div>

      {subView === 'payslip' ? (
        <MobilePayslipView
          worker={worker}
          siteId={siteId}
          monthKey={selectedMonthKey}
          todayDateStr={todayDateStr}
          teams={teams}
          shift={shift}
          holidays={holidays}
          attendanceEvents={attendanceEvents}
          explanations={explanations}
          leaveRequests={leaveRequests}
          otOrders={otOrders}
          otPolicy={otPolicy}
          confirmedDayKeys={confirmedDayKeys}
          wageRateHistory={wageRateHistory}
          timesheetOverrides={timesheetOverrides}
          payrollAdjustments={payrollAdjustments}
          payrollPeriods={payrollPeriods}
        />
      ) : (
        <>
          {/* KPI Summary Strip */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Calendar className="w-5 h-5 text-[#0B4A7D] dark:text-sky-400" />
            <span>Bảng công tháng {String(monthNum).padStart(2, '0')}/{yearNum}</span>
          </h2>
          {monthTotals.needExplainCount > 0 && (
            <span className="text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/60 px-2.5 py-1 rounded-md">
              {monthTotals.needExplainCount} ngày cần giải trình
            </span>
          )}
        </div>

        <div className="mt-4 grid grid-cols-3 gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Tổng ngày công</p>
            <p
              data-testid="calendar-total-work-units"
              className="mt-1 font-mono tabular-nums text-xl font-bold text-[#0B4A7D] dark:text-sky-300"
            >
              {monthTotals.workUnits.toLocaleString('vi-VN', {
                minimumFractionDigits: 1,
                maximumFractionDigits: 2,
              })}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {monthTotals.confirmedDays} ngày đã chốt
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Tăng ca duyệt</p>
            <p className="mt-1 font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white">
              {myOtSummary.totalApprovedHours.toLocaleString('vi-VN', {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              })}{' '}
              h
            </p>
            <p className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              +{myOtSummary.totalApprovedOtPay.toLocaleString('vi-VN')}đ
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Tạm tính thu nhập</p>
            <p className="mt-1 font-mono tabular-nums text-lg font-bold text-emerald-700 dark:text-emerald-400">
              {(monthTotals.totalEstimated / 1000).toLocaleString('vi-VN', {
                maximumFractionDigits: 0,
              })}
              k
            </p>
            <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {(worker.dailyRate / 1000).toFixed(0)}k/ngày
            </p>
          </div>
        </div>
      </div>

      {/* Color-Coded Monthly Attendance Calendar (M-08) */}
      <div
        data-testid="mobile-attendance-calendar"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span className="font-semibold text-slate-900 dark:text-white">
            Bấm vào từng ngày để xem 4 mốc &amp; giải trình nhanh
          </span>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> X Đủ công
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" /> ? Thiếu mốc
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-blue-500" /> P Nghỉ phép
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-sky-500" /> L Ngày lễ
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-red-500" /> V Vắng
          </span>
        </div>

        {/* Weekday header */}
        <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold text-slate-500 dark:text-slate-400 pt-1">
          {WEEKDAY_HEADERS.map((h) => (
            <div key={h}>{h}</div>
          ))}
        </div>

        {/* Calendar Grid */}
        <div className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: leadingEmptySlots }).map((_, idx) => (
            <div key={`empty-${idx}`} className="h-14 rounded-xl" />
          ))}
          {calendarDays.map((item) => {
            const meta = getDayCellMeta(
              item.dayNum,
              item.dateStr,
              todayDateStr,
              item.summary,
              item.isWeekend,
              item.holiday
            );
            const isToday = item.dateStr === todayDateStr;
            return (
              <button
                key={item.dateStr}
                type="button"
                data-testid={`cal-day-${item.dateStr}`}
                data-symbol={meta.symbol}
                data-status={item.summary.status}
                onClick={() => setSelectedDateStr(item.dateStr)}
                className={`relative h-14 rounded-xl border p-1.5 flex flex-col items-center justify-between transition-all active:scale-[0.97] ${meta.bg} ${
                  isToday ? 'ring-2 ring-[#0B4A7D] dark:ring-sky-400' : ''
                }`}
              >
                <span className="text-[11px] font-mono tabular-nums font-medium leading-none">
                  {item.dayNum}
                </span>
                <span className="text-sm font-bold leading-none font-mono">
                  {meta.symbol || '·'}
                </span>
                {item.pendingExp ? (
                  <span
                    title="Đang có đơn giải trình chờ duyệt"
                    className="absolute top-1 right-1 w-2 h-2 rounded-full bg-[#0B4A7D] dark:bg-sky-400"
                  />
                ) : item.summary.status === 'CONFIRMED' && item.dateStr <= todayDateStr ? (
                  <span
                    title="Đã xác nhận công"
                    className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400"
                  />
                ) : (
                  <span className="h-1.5" />
                )}
              </button>
            );
          })}
        </div>

        {/* Quick attention list for missing/explain days */}
        {calendarDays.some(
          (d) =>
            d.dateStr <= todayDateStr &&
            (d.summary.symbol === '?' || d.summary.status === 'NEED_EXPLAIN')
        ) && (
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <p className="text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Ngày phát sinh cần giải trình</span>
            </p>
            {calendarDays
              .filter(
                (d) =>
                  d.dateStr <= todayDateStr &&
                  (d.summary.symbol === '?' || d.summary.status === 'NEED_EXPLAIN')
              )
              .map((d) => (
                <button
                  key={d.dateStr}
                  type="button"
                  data-testid={`quick-explain-row-${d.dateStr}`}
                  onClick={() => setSelectedDateStr(d.dateStr)}
                  className="w-full p-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-800 flex items-center justify-between gap-3 text-left"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-amber-950 dark:text-amber-200 font-mono tabular-nums">
                      {d.dateStr} · {d.summary.symbol} ({d.summary.workUnits} công)
                    </p>
                    <p className="text-xs text-amber-800 dark:text-amber-300 truncate">
                      {d.summary.missingSlots.length > 0
                        ? `Thiếu mốc: ${d.summary.missingSlots
                            .map((s) => ATTENDANCE_SLOT_LABELS[s])
                            .join(', ')}`
                        : d.summary.reasons[0] || 'Cần gửi giải trình trong 3 ngày'}
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-amber-700 shrink-0" />
                </button>
              ))}
          </div>
        )}
      </div>

      {/* Worker's Personal OT Hourly Rate Breakdown */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Đơn giá tăng ca áp dụng
          </h3>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            Làm tròn ↓ {otPolicy.roundUnitMinutes}p
          </span>
        </div>

        <dl className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
          <div className="py-2 flex items-center justify-between gap-3">
            <dt className="text-slate-600 dark:text-slate-300">
              Giờ gốc ({worker.customOtHourlyRate ? 'Riêng' : `Ngày ÷ ${otPolicy.hoursPerWorkday}h`})
            </dt>
            <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
              {myOtSummary.baseHourlyRate.toLocaleString('vi-VN')}đ/giờ
            </dd>
          </div>
          <div className="py-2 flex items-center justify-between gap-3">
            <dt className="text-slate-600 dark:text-slate-300">
              Ngày thường ({Math.round(otPolicy.weekdayMultiplier * 100)}%)
            </dt>
            <dd className="font-mono tabular-nums font-bold text-[#0B4A7D] dark:text-sky-300">
              {myOtSummary.weekdayHourlyRate.toLocaleString('vi-VN')}đ/giờ
            </dd>
          </div>
          <div className="py-2 flex items-center justify-between gap-3">
            <dt className="text-slate-600 dark:text-slate-300">
              Cuối tuần ({Math.round(otPolicy.weekendMultiplier * 100)}%)
            </dt>
            <dd className="font-mono tabular-nums font-bold text-[#0B4A7D] dark:text-sky-300">
              {myOtSummary.weekendHourlyRate.toLocaleString('vi-VN')}đ/giờ
            </dd>
          </div>
          <div className="py-2 flex items-center justify-between gap-3">
            <dt className="text-slate-600 dark:text-slate-300">
              Ngày lễ, Tết ({Math.round(otPolicy.holidayMultiplier * 100)}%)
            </dt>
            <dd className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
              {myOtSummary.holidayHourlyRate.toLocaleString('vi-VN')}đ/giờ
            </dd>
          </div>
        </dl>
      </div>

      {/* Personal Itemized OT Orders */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <h3 className="text-base font-bold text-slate-900 dark:text-white">
          Chi tiết tăng ca tháng này ({myOtSummary.lines.length})
        </h3>
        {myOtSummary.lines.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400 py-2">
            Chưa có lệnh tăng ca nào trong tháng này.
          </p>
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {myOtSummary.lines.map((line) => (
              <li key={line.order.id} className="py-3 space-y-1">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-white">
                    {line.order.date} · {line.order.fromTime}–{line.order.toTime}
                  </span>
                  <span
                    className={`text-xs font-semibold ${
                      line.order.status === 'APPROVED'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : line.order.status === 'PENDING'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {line.order.status === 'APPROVED'
                      ? 'Đã duyệt'
                      : line.order.status === 'PENDING'
                      ? 'Chờ duyệt'
                      : 'Từ chối'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">{line.order.reason}</p>
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    {OT_DAY_TYPE_LABELS[line.order.dayType]} ({Math.round(line.multiplier * 100)}%) ·{' '}
                    <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                      {line.roundedHours.toLocaleString('vi-VN', {
                        minimumFractionDigits: 1,
                        maximumFractionDigits: 1,
                      })}{' '}
                      h
                    </span>
                  </span>
                  <strong className="font-mono tabular-nums text-sm text-emerald-700 dark:text-emerald-400">
                    {line.amount.toLocaleString('vi-VN')}đ
                  </strong>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Day Detail Bottom Sheet / Modal (M-08) */}
      {selectedDay && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="day-detail-title"
          data-testid="day-detail-sheet"
        >
          <div className="w-full sm:max-w-md bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl p-5 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="day-detail-title"
                  className="text-lg font-bold text-slate-900 dark:text-white font-mono tabular-nums"
                >
                  Chi tiết công · {selectedDay.dateStr}
                </h3>
                <p
                  data-testid="day-detail-summary-line"
                  className="mt-0.5 text-sm font-semibold text-[#0B4A7D] dark:text-sky-300"
                >
                  Ký hiệu: {selectedDay.summary.symbol} · {selectedDay.summary.workUnits} công ·{' '}
                  {selectedDay.summary.status === 'CONFIRMED'
                    ? 'Đã xác nhận (CONFIRMED)'
                    : selectedDay.summary.status === 'AUTO_OK'
                    ? 'Tự động hợp lệ (AUTO_OK)'
                    : 'Cần giải trình (NEED_EXPLAIN)'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDateStr(null)}
                aria-label="Đóng chi tiết ngày"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* 4-slot breakdown */}
            <div className="grid grid-cols-2 gap-2.5">
              {(['AM_IN', 'AM_OUT', 'PM_IN', 'PM_OUT'] as AttendanceSlot[]).map((slot) => {
                const evt = selectedDay.summary.slots[slot];
                return (
                  <div
                    key={slot}
                    className={`p-3 rounded-xl border ${
                      evt
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      {ATTENDANCE_SLOT_LABELS[slot]}
                    </p>
                    {evt ? (
                      <p className="mt-1 font-mono tabular-nums text-sm font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>{evt.timeStr}</span>
                      </p>
                    ) : (
                      <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400 flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        <span>Thiếu mốc</span>
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {selectedDay.summary.reasons.length > 0 && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 space-y-1">
                {selectedDay.summary.reasons.map((r, i) => (
                  <p key={i}>• {r}</p>
                ))}
              </div>
            )}

            {selectedDay.pendingExp && (
              <div className="p-3 rounded-xl bg-[#EBF4FB] dark:bg-[#0B4A7D]/25 border border-[#0B4A7D]/30 text-xs text-[#0B4A7D] dark:text-sky-200">
                Đã có đơn giải trình đang xử lý:{' '}
                <strong>
                  {selectedDay.pendingExp.status === 'PENDING_L1'
                    ? 'Chờ Tổ trưởng xác nhận Cấp 1'
                    : 'Tổ trưởng đã xác nhận · Chờ Chỉ huy duyệt cuối'}
                </strong>
              </div>
            )}

            {/* Quick Explain CTA */}
            {selectedDay.dateStr <= todayDateStr &&
              selectedDay.summary.status !== 'CONFIRMED' && (
                <button
                  type="button"
                  data-testid="day-detail-explain-cta"
                  onClick={() => {
                    const firstMissing = selectedDay.summary.missingSlots[0];
                    setSelectedDateStr(null);
                    onQuickExplainDay(selectedDay.dateStr, firstMissing);
                  }}
                  className="w-full min-h-[56px] rounded-2xl bg-[#0B4A7D] text-white text-base font-bold hover:bg-[#083861] transition-colors flex items-center justify-center gap-2"
                >
                  <FileText className="w-5 h-5" />
                  <span>Gửi giải trình ngày này</span>
                </button>
              )}
          </div>
        </div>
      )}
        </>
      )}
    </section>
  );
};
