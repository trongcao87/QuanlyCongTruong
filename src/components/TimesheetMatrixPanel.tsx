import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Lock,
  Printer,
  Search,
  Unlock,
  X,
  Pencil,
} from 'lucide-react';
import {
  ATTENDANCE_SLOT_LABELS,
  TIMESHEET_SYMBOL_LABELS,
  type AttendanceDaySymbol,
  type AttendanceEvent,
  type AttendanceSlot,
  type Company,
  type ExplanationRequest,
  type HolidayRecord,
  type LeaveRequest,
  type OtOrder,
  type OtRatePolicy,
  type PayrollAdjustment,
  type PayrollPeriodRecord,
  type Permission,
  type ShiftTemplate,
  type Site,
  type Team,
  type TimesheetCell,
  type TimesheetOverride,
  type UserRole,
  type WageRateHistoryEntry,
  type WorkerProfile,
  type WorkerTimesheetRow,
} from '../shared/types';
import {
  AVAILABLE_MONTH_KEYS,
  buildSiteMonthlyTimesheet,
  computeSiteMonthlyPayroll,
  downloadTimesheetAndPayrollExcel,
  formatMonthLabel,
  getPeriodRecord,
} from '../shared/payrollEngine';
import { hasEffectivePermission } from '../shared/rbac';
import { PayrollPrintModal } from './PayrollPrintModal';

interface TimesheetMatrixPanelProps {
  company: Company;
  site: Site;
  teams: Team[];
  workers: WorkerProfile[];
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
  todayDateStr: string;
  selectedMonthKey: string;
  onChangeMonthKey: (monthKey: string) => void;
  currentUser: {
    uid: string;
    fullName: string;
    role: UserRole;
    permissions?: Permission[];
  };
  onSaveOverride: (payload: {
    siteId: string;
    workerId: string;
    workerName: string;
    date: string;
    symbol: AttendanceDaySymbol;
    workUnits: number;
    reason: string;
  }) => void;
  onLockPeriod: (siteId: string, monthKey: string) => void;
  onUnlockPeriod: (siteId: string, monthKey: string, reason: string) => void;
}

const DEFAULT_UNITS_BY_SYMBOL: Record<AttendanceDaySymbol, number> = {
  X: 1,
  'X/2': 0.5,
  P: 1,
  L: 1,
  KL: 0,
  V: 0,
  '?': 0,
  TC: 1,
};

function getSymbolCellClass(cell: TimesheetCell): string {
  if (cell.isFuture && cell.summary.symbol === 'V') {
    return 'bg-slate-50/70 dark:bg-slate-900/40 text-slate-300 dark:text-slate-700';
  }
  if (cell.isSunday && cell.summary.symbol === 'V' && !cell.override) {
    return 'bg-slate-100/80 dark:bg-slate-800/50 text-slate-400 dark:text-slate-500';
  }
  switch (cell.summary.symbol) {
    case 'X':
      return 'bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300';
    case 'TC':
      return 'bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 font-bold';
    case 'X/2':
      return 'bg-amber-50/80 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300';
    case 'P':
      return 'bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300';
    case 'L':
      return 'bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300';
    case 'KL':
      return 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300';
    case '?':
      return 'bg-amber-100 dark:bg-amber-950/60 text-amber-950 dark:text-amber-200 font-bold ring-1 ring-inset ring-amber-400 dark:ring-amber-600';
    case 'V':
      return 'bg-red-50/80 dark:bg-red-950/35 text-red-700 dark:text-red-300';
    default:
      return 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300';
  }
}

export const TimesheetMatrixPanel: React.FC<TimesheetMatrixPanelProps> = ({
  company,
  site,
  teams,
  workers,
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
  todayDateStr,
  selectedMonthKey,
  onChangeMonthKey,
  currentUser,
  onSaveOverride,
  onLockPeriod,
  onUnlockPeriod,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [teamFilter, setTeamFilter] = useState<string>('ALL');
  const [onlyUnresolved, setOnlyUnresolved] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);

  // Selected cell for right-side drawer
  const [selectedCellRef, setSelectedCellRef] = useState<{
    workerId: string;
    date: string;
  } | null>(null);
  const [overrideSymbol, setOverrideSymbol] = useState<AttendanceDaySymbol>('X');
  const [overrideUnits, setOverrideUnits] = useState<string>('1');
  const [overrideReason, setOverrideReason] = useState('');

  // Lock / Unlock confirmation modals
  const [showLockConfirm, setShowLockConfirm] = useState(false);
  const [showUnlockModal, setShowUnlockModal] = useState(false);
  const [unlockReason, setUnlockReason] = useState('');
  const [showPrintModal, setShowPrintModal] = useState(false);

  const canLockPeriod =
    hasEffectivePermission(currentUser, 'timesheet:edit_lock') ||
    hasEffectivePermission(currentUser, 'payroll:manage');
  const canEditCell =
    hasEffectivePermission(currentUser, 'approval:final') ||
    hasEffectivePermission(currentUser, 'timesheet:edit_lock') ||
    hasEffectivePermission(currentUser, 'payroll:manage');

  const period = useMemo(
    () => getPeriodRecord(payrollPeriods, site.id, selectedMonthKey),
    [payrollPeriods, site.id, selectedMonthKey]
  );
  const isLocked = period.status === 'LOCKED';

  const matrix = useMemo(
    () =>
      buildSiteMonthlyTimesheet({
        siteId: site.id,
        monthKey: selectedMonthKey,
        todayDateStr,
        workers,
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
      }),
    [
      site.id,
      selectedMonthKey,
      todayDateStr,
      workers,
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
    ]
  );

  // Compute matching site payroll for unified Excel/PDF export
  const sitePayroll = useMemo(
    () =>
      computeSiteMonthlyPayroll({
        timesheetRows: matrix.rows,
        monthKey: selectedMonthKey,
        periodStatus: period.status,
        rateHistory: wageRateHistory,
        otOrders,
        otPolicy,
        adjustments: payrollAdjustments,
      }),
    [
      matrix.rows,
      selectedMonthKey,
      period.status,
      wageRateHistory,
      otOrders,
      otPolicy,
      payrollAdjustments,
    ]
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return matrix.rows.filter((row) => {
      if (teamFilter !== 'ALL' && (row.worker.teamId || 'NONE') !== teamFilter) return false;
      if (onlyUnresolved && row.unresolvedCount === 0) return false;
      if (!q) return true;
      return (
        row.worker.fullName.toLowerCase().includes(q) ||
        row.worker.employeeCode.toLowerCase().includes(q) ||
        row.teamName.toLowerCase().includes(q)
      );
    });
  }, [matrix.rows, teamFilter, onlyUnresolved, searchQuery]);

  const totalOverridesCount = useMemo(
    () => matrix.rows.reduce((sum, r) => sum + r.overrideCount, 0),
    [matrix.rows]
  );

  const selectedContext: { row: WorkerTimesheetRow; cell: TimesheetCell } | null = useMemo(() => {
    if (!selectedCellRef) return null;
    const row = matrix.rows.find((r) => r.worker.id === selectedCellRef.workerId);
    if (!row) return null;
    const cell = row.cells.find((c) => c.date === selectedCellRef.date);
    if (!cell) return null;
    return { row, cell };
  }, [selectedCellRef, matrix.rows]);

  const openCellDrawer = (workerId: string, cell: TimesheetCell) => {
    setSelectedCellRef({ workerId, date: cell.date });
    setOverrideSymbol(cell.summary.symbol);
    setOverrideUnits(String(cell.summary.workUnits));
    setOverrideReason(cell.override?.reason || '');
  };

  const handleOverrideSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContext || isLocked || !canEditCell) return;
    const trimmed = overrideReason.trim();
    if (trimmed.length < 3) return;
    const parsedUnits = Math.max(0, Math.min(2, Number(overrideUnits) || 0));
    onSaveOverride({
      siteId: site.id,
      workerId: selectedContext.row.worker.id,
      workerName: selectedContext.row.worker.fullName,
      date: selectedContext.cell.date,
      symbol: overrideSymbol,
      workUnits: parsedUnits,
      reason: trimmed,
    });
    setFeedback({
      tone: 'ok',
      text: `Đã cập nhật ô công ngày ${selectedContext.cell.date} của ${selectedContext.row.worker.fullName} thành ${overrideSymbol} (${parsedUnits} công).`,
    });
    setSelectedCellRef(null);
  };

  const handleConfirmLock = () => {
    onLockPeriod(site.id, selectedMonthKey);
    setShowLockConfirm(false);
    setFeedback({
      tone: 'ok',
      text: `Đã chốt kỳ công ${formatMonthLabel(selectedMonthKey)} cho công trình ${site.code}. Mọi chỉnh sửa đã bị khóa.`,
    });
  };

  const handleUnlockSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = unlockReason.trim();
    if (trimmed.length < 3) return;
    onUnlockPeriod(site.id, selectedMonthKey, trimmed);
    setUnlockReason('');
    setShowUnlockModal(false);
    setFeedback({
      tone: 'warn',
      text: `Đã mở chốt kỳ công ${formatMonthLabel(selectedMonthKey)} (Lý do: ${trimmed}).`,
    });
  };

  const handleExportExcel = () => {
    const fileName = downloadTimesheetAndPayrollExcel({
      company,
      site,
      monthKey: selectedMonthKey,
      periodStatus: period.status,
      dates: matrix.dates,
      timesheetRows: matrix.rows,
      payrollLines: sitePayroll.lines,
    });
    setFeedback({
      tone: 'ok',
      text: `Đã xuất thành công bảng công & bảng lương Excel (.xlsx): ${fileName}`,
    });
  };

  return (
    <div className="space-y-5" data-testid="timesheet-matrix-panel">
      {/* Header & Action Bar */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              Bảng công tháng · {site.code}
            </h1>
            <span
              data-testid="timesheet-period-status-badge"
              data-period-status={period.status}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold ${
                isLocked
                  ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                  : 'bg-[#EBF4FB] dark:bg-[#0B4A7D]/30 text-[#0B4A7D] dark:text-sky-300 border border-[#0B4A7D]/25'
              }`}
            >
              {isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              <span>{isLocked ? 'Đã chốt kỳ (LOCKED)' : 'Đang mở (OPEN)'}</span>
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Lưới Người × Ngày cố định cột tên — bấm trực tiếp vào bất kỳ ô nào để xem 4 mốc GPS hoặc chỉnh sửa công có lý do.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label htmlFor="timesheet-month-select" className="sr-only">
            Chọn kỳ công tháng
          </label>
          <select
            id="timesheet-month-select"
            data-testid="timesheet-month-select"
            value={selectedMonthKey}
            onChange={(e) => {
              setSelectedCellRef(null);
              onChangeMonthKey(e.target.value);
            }}
            className="min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-900 dark:text-white"
          >
            {AVAILABLE_MONTH_KEYS.map((m) => (
              <option key={m.key} value={m.key}>
                {m.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            data-testid="timesheet-export-excel-btn"
            onClick={handleExportExcel}
            className="min-h-[40px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <span>Xuất Excel (.xlsx)</span>
          </button>

          <button
            type="button"
            data-testid="timesheet-open-print-btn"
            onClick={() => setShowPrintModal(true)}
            className="min-h-[40px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Printer className="w-4 h-4 text-[#0B4A7D] dark:text-sky-400" />
            <span>Bản in / PDF</span>
          </button>

          {canLockPeriod &&
            (isLocked ? (
              <button
                type="button"
                data-testid="timesheet-unlock-period-btn"
                onClick={() => setShowUnlockModal(true)}
                className="min-h-[40px] px-4 rounded-lg border border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 text-xs sm:text-sm font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/40 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Unlock className="w-4 h-4" />
                <span>Mở chốt kỳ</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="timesheet-lock-period-btn"
                onClick={() => setShowLockConfirm(true)}
                className="min-h-[40px] px-4 rounded-lg bg-[#0B4A7D] text-white text-xs sm:text-sm font-semibold hover:bg-[#083861] inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Lock className="w-4 h-4" />
                <span>Chốt kỳ công</span>
              </button>
            ))}
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role="status"
          data-testid="timesheet-feedback-banner"
          className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border text-sm ${
            feedback.tone === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
              : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Đóng thông báo"
            className="shrink-0 opacity-75 hover:opacity-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Lock info strip */}
      {isLocked && period.lockedByName && (
        <div className="px-4 py-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
          <span>
            Kỳ công <strong>{formatMonthLabel(selectedMonthKey)}</strong> đã được chốt bởi{' '}
            <strong>{period.lockedByName}</strong>. Toàn bộ dữ liệu công và điều chỉnh lương được khóa cứng để đối chiếu kế toán.
          </span>
          {period.lockedAtIso && (
            <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {period.lockedAtIso.slice(0, 16).replace('T', ' ')}
            </span>
          )}
        </div>
      )}

      {/* 4 Compact Operational KPI Cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Tổng ngày công kỳ</p>
          <p className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
            {matrix.totalWorkUnitsAll.toLocaleString('vi-VN', {
              minimumFractionDigits: 1,
              maximumFractionDigits: 2,
            })}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Trên {matrix.rows.length} nhân sự · {matrix.dates.length} ngày lịch
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Tăng ca đã duyệt</p>
          <p className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-[#0B4A7D] dark:text-sky-400">
            {matrix.totalOtHoursAll.toLocaleString('vi-VN', {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            })}{' '}
            h
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Đưa thẳng vào bảng lương kỳ
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Ô thiếu mốc (?) chờ xử lý</p>
          <p
            data-testid="timesheet-unresolved-kpi"
            className={`mt-1.5 font-mono tabular-nums text-2xl font-bold ${
              matrix.totalUnresolvedCells > 0
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {matrix.totalUnresolvedCells}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {matrix.totalUnresolvedCells > 0
              ? 'Cần giải trình hoặc chỉnh sửa trước khi chốt'
              : 'Sẵn sàng chốt kỳ công'}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Ô đã chỉnh sửa thủ công</p>
          <p className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
            {totalOverridesCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Đều lưu lý do &amp; nhật ký bất biến
          </p>
        </div>
      </div>

      {/* Filters & Legend */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[210px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <label htmlFor="timesheet-worker-search" className="sr-only">
              Tìm công nhân trên bảng công
            </label>
            <input
              id="timesheet-worker-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm mã NV, họ tên hoặc tổ..."
              className="w-full min-h-[38px] pl-9 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            />
          </div>

          <select
            aria-label="Lọc bảng công theo tổ đội"
            value={teamFilter}
            onChange={(e) => setTeamFilter(e.target.value)}
            className="min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          >
            <option value="ALL">Tất cả tổ đội</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
            <option value="NONE">Ban chỉ huy</option>
          </select>

          <label className="inline-flex items-center gap-2 min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={onlyUnresolved}
              onChange={(e) => setOnlyUnresolved(e.target.checked)}
              className="w-4 h-4 accent-[#0B4A7D]"
            />
            <span>Chỉ hiện người có ? ({matrix.rows.filter((r) => r.unresolvedCount > 0).length})</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400">
          <span className="font-mono"><strong className="text-emerald-700 dark:text-emerald-400">X</strong> Đủ</span>
          <span className="font-mono"><strong className="text-teal-700 dark:text-teal-400">TC</strong> Tăng ca</span>
          <span className="font-mono"><strong className="text-amber-700 dark:text-amber-400">X/2</strong> Nửa</span>
          <span className="font-mono"><strong className="text-blue-700 dark:text-blue-400">P</strong> Phép</span>
          <span className="font-mono"><strong className="text-sky-700 dark:text-sky-400">L</strong> Lễ</span>
          <span className="font-mono"><strong className="text-amber-800 dark:text-amber-300">?</strong> Chờ GT</span>
          <span className="font-mono"><strong className="text-red-700 dark:text-red-400">V</strong> Vắng</span>
        </div>
      </div>

      {/* Main Sticky-Column Matrix Table (Người × Ngày) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <th className="sticky left-0 z-20 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-left font-semibold min-w-[205px] border-r border-slate-200 dark:border-slate-700">
                  Nhân sự ({filteredRows.length})
                </th>
                {matrix.dates.map((d) => {
                  const dayNum = Number(d.slice(8, 10));
                  const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
                  const isSun = dow === 0;
                  const isHol = holidays.some((h) => h.date === d);
                  return (
                    <th
                      key={d}
                      className={`px-1 py-2 text-center font-mono tabular-nums min-w-[34px] border-r border-slate-200/70 dark:border-slate-800 ${
                        isHol
                          ? 'bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300'
                          : isSun
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                          : ''
                      }`}
                    >
                      <div>{dayNum}</div>
                      <div className="text-[9px] font-sans font-normal opacity-75">
                        {['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][dow]}
                      </div>
                    </th>
                  );
                })}
                <th className="px-2.5 py-2 text-right font-semibold whitespace-nowrap bg-slate-50 dark:bg-slate-800/80 border-l border-slate-200 dark:border-slate-700">
                  Tổng công
                </th>
                <th className="px-2 py-2 text-right font-semibold whitespace-nowrap bg-slate-50 dark:bg-slate-800/80">
                  Phép P
                </th>
                <th className="px-2 py-2 text-right font-semibold whitespace-nowrap bg-slate-50 dark:bg-slate-800/80">
                  TC (h)
                </th>
                <th className="px-2 py-2 text-right font-semibold whitespace-nowrap bg-slate-50 dark:bg-slate-800/80">
                  Chờ ?
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredRows.map((row) => (
                <tr key={row.worker.id} className="group hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                  <td className="sticky left-0 z-10 bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800/60 px-3 py-2 border-r border-slate-200 dark:border-slate-700">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white truncate">
                        {row.worker.fullName}
                      </span>
                      <span className="font-mono tabular-nums text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
                        {row.worker.employeeCode}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {row.teamName}
                    </div>
                  </td>

                  {row.cells.map((cell) => {
                    const displaySym =
                      cell.isFuture && cell.summary.symbol === 'V'
                        ? '·'
                        : cell.isSunday && cell.summary.symbol === 'V' && !cell.override
                        ? 'CN'
                        : cell.summary.symbol;
                    const slotHint = (['AM_IN', 'AM_OUT', 'PM_IN', 'PM_OUT'] as AttendanceSlot[])
                      .map((s) => `${ATTENDANCE_SLOT_LABELS[s]}: ${cell.summary.slots[s]?.timeStr || '—'}`)
                      .join(' | ');
                    const isSelected =
                      selectedCellRef?.workerId === row.worker.id &&
                      selectedCellRef?.date === cell.date;

                    return (
                      <td
                        key={cell.date}
                        className="p-0.5 border-r border-slate-200/60 dark:border-slate-800/80 text-center"
                      >
                        <button
                          type="button"
                          data-testid={`ts-cell-${row.worker.id}-${cell.date}`}
                          data-symbol={cell.summary.symbol}
                          title={`${row.worker.fullName} · ${cell.date} (${cell.summary.symbol} = ${cell.summary.workUnits} công)\n${slotHint}`}
                          onClick={() => openCellDrawer(row.worker.id, cell)}
                          className={`relative w-full h-8 rounded text-[11px] font-mono tabular-nums transition-colors flex items-center justify-center ${getSymbolCellClass(
                            cell
                          )} ${
                            isSelected
                              ? 'ring-2 ring-[#0B4A7D] dark:ring-sky-400'
                              : 'hover:ring-1 hover:ring-[#0B4A7D]/60'
                          }`}
                        >
                          <span>{displaySym}</span>
                          {cell.override && (
                            <span
                              title={`Đã sửa thủ công: ${cell.override.reason}`}
                              className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-[#0B4A7D] dark:bg-sky-400"
                            />
                          )}
                        </button>
                      </td>
                    );
                  })}

                  <td className="px-2.5 py-2 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white border-l border-slate-200 dark:border-slate-700 whitespace-nowrap">
                    {row.totalWorkUnits.toLocaleString('vi-VN', {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 2,
                    })}
                  </td>
                  <td className="px-2 py-2 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400 whitespace-nowrap">
                    {row.paidLeaveUnits > 0 ? row.paidLeaveUnits : '—'}
                  </td>
                  <td className="px-2 py-2 text-right font-mono tabular-nums text-[#0B4A7D] dark:text-sky-400 whitespace-nowrap">
                    {row.approvedOtHours > 0
                      ? row.approvedOtHours.toLocaleString('vi-VN', {
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 1,
                        })
                      : '—'}
                  </td>
                  <td className="px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                    {row.unresolvedCount > 0 ? (
                      <span className="font-bold text-amber-700 dark:text-amber-400">
                        {row.unresolvedCount}
                      </span>
                    ) : (
                      <span className="text-slate-400">0</span>
                    )}
                  </td>
                </tr>
              ))}
              {filteredRows.length === 0 && (
                <tr>
                  <td
                    colSpan={matrix.dates.length + 5}
                    className="py-10 text-center text-sm text-slate-500 dark:text-slate-400"
                  >
                    Không có nhân sự nào khớp với bộ lọc hiện tại.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* RIGHT-SIDE CELL DETAIL & MANUAL OVERRIDE DRAWER */}
      {selectedContext && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cell-drawer-title"
          data-testid="timesheet-cell-drawer"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-mono tabular-nums text-[#0B4A7D] dark:text-sky-400 font-semibold">
                  {selectedContext.row.worker.employeeCode} · {selectedContext.cell.date}
                </p>
                <h2 id="cell-drawer-title" className="text-lg font-bold text-slate-900 dark:text-white">
                  {selectedContext.row.worker.fullName}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {selectedContext.row.teamName} · Hiện tại:{' '}
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {selectedContext.cell.summary.symbol} ({selectedContext.cell.summary.workUnits} công)
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCellRef(null)}
                aria-label="Đóng ngăn chi tiết ô công"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 4-Slot GPS Timestamps */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                4 mốc chấm công GPS trong ngày
              </h3>
              <div className="grid grid-cols-2 gap-2.5">
                {(['AM_IN', 'AM_OUT', 'PM_IN', 'PM_OUT'] as AttendanceSlot[]).map((slot) => {
                  const evt = selectedContext.cell.summary.slots[slot];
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
                        <div className="mt-1 space-y-0.5">
                          <p className="font-mono tabular-nums text-sm font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{evt.timeStr}</span>
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400">
                            {evt.source} · ±{evt.accuracyM}m
                          </p>
                        </div>
                      ) : (
                        <p className="mt-1 text-xs text-slate-400 flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>Chưa có dữ liệu</span>
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Calculation Reasons & Existing Override */}
            {selectedContext.cell.summary.reasons.length > 0 && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1 text-xs text-slate-700 dark:text-slate-300">
                <p className="font-semibold text-slate-900 dark:text-white">Ghi nhận hệ thống:</p>
                {selectedContext.cell.summary.reasons.map((r, i) => (
                  <p key={i}>• {r}</p>
                ))}
              </div>
            )}

            {selectedContext.cell.override && (
              <div className="p-3.5 rounded-xl bg-[#EBF4FB] dark:bg-[#0B4A7D]/25 border border-[#0B4A7D]/30 text-xs text-slate-800 dark:text-slate-200 space-y-1">
                <p className="font-semibold text-[#0B4A7D] dark:text-sky-300 flex items-center gap-1.5">
                  <Pencil className="w-3.5 h-3.5" />
                  Đã chỉnh sửa thủ công bởi {selectedContext.cell.override.editedByName}
                </p>
                <p>Lý do: {selectedContext.cell.override.reason}</p>
              </div>
            )}

            {/* Manual Override Form */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
                Chỉnh sửa ô công thủ công (có lý do bắt buộc)
              </h3>

              {isLocked ? (
                <div
                  data-testid="timesheet-drawer-locked-notice"
                  className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5"
                >
                  <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Kỳ công {formatMonthLabel(selectedMonthKey)} đã bị <strong>chốt (LOCKED)</strong>. Để chỉnh sửa ô này, quản trị viên cần thực hiện thao tác <strong>Mở chốt kỳ</strong> và ghi rõ lý do.
                  </span>
                </div>
              ) : !canEditCell ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Vai trò hiện tại chỉ có quyền xem chi tiết, không có quyền ghi đè ô công.
                </p>
              ) : (
                <form onSubmit={handleOverrideSubmit} className="space-y-3.5">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="override-symbol-select"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Ký hiệu mới
                      </label>
                      <select
                        id="override-symbol-select"
                        data-testid="override-symbol-select"
                        value={overrideSymbol}
                        onChange={(e) => {
                          const sym = e.target.value as AttendanceDaySymbol;
                          setOverrideSymbol(sym);
                          setOverrideUnits(String(DEFAULT_UNITS_BY_SYMBOL[sym]));
                        }}
                        className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      >
                        {(Object.keys(TIMESHEET_SYMBOL_LABELS) as AttendanceDaySymbol[]).map((sym) => (
                          <option key={sym} value={sym}>
                            {sym} — {TIMESHEET_SYMBOL_LABELS[sym]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="override-units-input"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Số công quy đổi
                      </label>
                      <input
                        id="override-units-input"
                        data-testid="override-units-input"
                        type="number"
                        min={0}
                        max={2}
                        step={0.125}
                        required
                        value={overrideUnits}
                        onChange={(e) => setOverrideUnits(e.target.value)}
                        className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="override-reason-input"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Lý do chỉnh sửa (bắt buộc ≥ 3 ký tự)
                    </label>
                    <textarea
                      id="override-reason-input"
                      data-testid="override-reason-input"
                      rows={3}
                      required
                      minLength={3}
                      maxLength={300}
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      placeholder="Ví dụ: Chỉ huy trưởng xác nhận có mặt đầy đủ, điện thoại hết pin buổi chiều."
                      className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>

                  <button
                    type="submit"
                    data-testid="save-override-btn"
                    disabled={overrideReason.trim().length < 3}
                    className="w-full min-h-[42px] px-4 rounded-lg bg-[#0B4A7D] text-white text-sm font-semibold hover:bg-[#083861] disabled:opacity-50"
                  >
                    Lưu chỉnh sửa &amp; Ghi nhật ký
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* LOCK PERIOD CONFIRMATION MODAL */}
      {showLockConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="lock-period-title"
          data-testid="lock-period-modal"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <h2 id="lock-period-title" className="text-lg font-bold text-slate-900 dark:text-white">
              Xác nhận chốt kỳ công {formatMonthLabel(selectedMonthKey)}
            </h2>

            {matrix.totalUnresolvedCells > 0 ? (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <span>
                  Cảnh báo: Hiện vẫn còn{' '}
                  <strong className="font-mono tabular-nums">{matrix.totalUnresolvedCells} ô thiếu mốc (?)</strong>{' '}
                  chưa giải trình trong tháng {selectedMonthKey}. Bạn vẫn có thể chốt kỳ ngay (các ô `?` giữ nguyên số công hiện tại) hoặc quay lại xử lý trước.
                </span>
              </div>
            ) : (
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Toàn bộ dữ liệu công tháng {selectedMonthKey} của công trình <strong>{site.code}</strong> đã sạch không còn ô `?`. Sau khi chốt kỳ, toàn bộ ô công và khoản phụ cấp/tạm ứng sẽ chuyển sang trạng thái khóa để đối chiếu thanh toán lương.
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowLockConfirm(false)}
                className="min-h-[40px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Quay lại
              </button>
              <button
                type="button"
                data-testid="confirm-lock-period-btn"
                onClick={handleConfirmLock}
                className="min-h-[40px] px-4 rounded-lg bg-[#0B4A7D] text-white text-sm font-semibold hover:bg-[#083861] inline-flex items-center gap-1.5"
              >
                <Lock className="w-4 h-4" />
                <span>Chốt kỳ ngay</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* UNLOCK PERIOD MODAL (MANDATORY REASON) */}
      {showUnlockModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="unlock-period-title"
          data-testid="unlock-period-modal"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <h2 id="unlock-period-title" className="text-lg font-bold text-slate-900 dark:text-white">
              Mở chốt kỳ công {formatMonthLabel(selectedMonthKey)}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Thao tác mở chốt kỳ sẽ cho phép chỉnh sửa lại bảng công và các khoản điều chỉnh lương, đồng thời ghi nhật ký bất biến.
            </p>
            <form onSubmit={handleUnlockSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="unlock-reason-input"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Lý do mở chốt (bắt buộc ≥ 3 ký tự)
                </label>
                <textarea
                  id="unlock-reason-input"
                  data-testid="unlock-reason-input"
                  rows={3}
                  required
                  minLength={3}
                  maxLength={300}
                  value={unlockReason}
                  onChange={(e) => setUnlockReason(e.target.value)}
                  placeholder="Ví dụ: Bổ sung khoản thưởng tiến độ theo phê duyệt của Giám đốc."
                  className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowUnlockModal(false)}
                  className="min-h-[40px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  data-testid="confirm-unlock-period-btn"
                  disabled={unlockReason.trim().length < 3}
                  className="min-h-[40px] px-4 rounded-lg bg-amber-600 text-white text-sm font-semibold hover:bg-amber-700 disabled:opacity-50"
                >
                  Xác nhận mở chốt
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* A4 LANDSCAPE PRINT / PDF MODAL (W-10) */}
      {showPrintModal && (
        <PayrollPrintModal
          initialMode="timesheet"
          company={company}
          site={site}
          monthKey={selectedMonthKey}
          period={period}
          dates={matrix.dates}
          timesheetRows={matrix.rows}
          payrollLines={sitePayroll.lines}
          preparedByName={currentUser.fullName}
          onExportExcelSuccess={(fileName) =>
            setFeedback({ tone: 'ok', text: `Đã tải xuống tệp Excel: ${fileName}` })
          }
          onClose={() => setShowPrintModal(false)}
        />
      )}
    </div>
  );
};
