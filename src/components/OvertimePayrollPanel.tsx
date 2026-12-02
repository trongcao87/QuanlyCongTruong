import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  Plus,
  Pencil,
  SlidersHorizontal,
  X,
  Search,
  Save,
  FileSpreadsheet,
  Printer,
  Lock,
  Unlock,
} from 'lucide-react';
import {
  OT_DAY_TYPE_LABELS,
  type AttendanceEvent,
  type Company,
  type ExplanationRequest,
  type HolidayRecord,
  type LeaveRequest,
  type OtDayType,
  type OtOrder,
  type OtOrderStatus,
  type OtRatePolicy,
  type PayrollAdjustment,
  type PayrollAdjustmentType,
  type PayrollPeriodRecord,
  type Permission,
  type ShiftTemplate,
  type Site,
  type Team,
  type TimesheetOverride,
  type UserRole,
  type WageRateHistoryEntry,
  type WorkerProfile,
} from '../shared/types';
import {
  calculateWorkerOvertimeSummary,
  calcRawOvertimeMinutes,
  computeBaseHourlyRate,
  computeOtOrderLine,
  computeOvertimeHourlyRate,
  getMultiplierForDayType,
  roundOvertimeHoursDown,
} from '../shared/overtime';
import {
  AVAILABLE_MONTH_KEYS,
  buildSiteMonthlyTimesheet,
  computeSiteMonthlyPayroll,
  downloadTimesheetAndPayrollExcel,
  formatMonthLabel,
  getPeriodRecord,
} from '../shared/payrollEngine';
import { hasEffectivePermission } from '../shared/rbac';
import {
  MonthlyPayrollLedger,
  PayrollAdjustmentsTab,
  WageRateHistoryTab,
} from './MonthlyPayrollTabs';
import { PayrollPrintModal } from './PayrollPrintModal';

interface OvertimePayrollPanelProps {
  company: Company;
  site: Site;
  teams: Team[];
  workers: WorkerProfile[];
  shift: ShiftTemplate;
  holidays: HolidayRecord[];
  attendanceEvents: AttendanceEvent[];
  explanations: ExplanationRequest[];
  leaveRequests: LeaveRequest[];
  confirmedDayKeys: Set<string>;
  policy: OtRatePolicy;
  orders: OtOrder[];
  wageRateHistory: WageRateHistoryEntry[];
  timesheetOverrides: TimesheetOverride[];
  payrollAdjustments: PayrollAdjustment[];
  payrollPeriods: PayrollPeriodRecord[];
  todayDateStr: string;
  selectedMonthKey: string;
  onChangeMonthKey: (monthKey: string) => void;
  currentUserRole: UserRole;
  currentUserPermissions?: Permission[];
  currentUserName: string;
  onSavePolicy: (policy: OtRatePolicy) => void;
  onCreateOrder: (order: Omit<OtOrder, 'id' | 'createdAtIso'>) => void;
  onDecideOrder: (orderId: string, status: OtOrderStatus) => void;
  onUpdateWorkerRates: (
    workerId: string,
    updates: {
      dailyRate: number;
      dailyAllowance: number;
      customOtHourlyRate: number | null;
    }
  ) => void;
  onAddWageRateHistory: (draft: {
    siteId: string;
    workerId: string;
    effectiveFrom: string;
    dailyRate: number;
    dailyAllowance: number;
    customOtHourlyRate: number | null;
    note: string;
  }) => void;
  onAddPayrollAdjustment: (draft: {
    siteId: string;
    workerId: string;
    monthKey: string;
    type: PayrollAdjustmentType;
    title: string;
    amount: number;
    date: string;
    note?: string;
  }) => void;
  onDeletePayrollAdjustment: (id: string) => void;
}

type PanelTab = 'payroll' | 'history' | 'adjustments' | 'rates' | 'orders' | 'policy';

function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString('vi-VN')}đ`;
}

function formatHours(hours: number): string {
  return `${hours.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h`;
}

export const OvertimePayrollPanel: React.FC<OvertimePayrollPanelProps> = ({
  company,
  site,
  teams,
  workers,
  shift,
  holidays,
  attendanceEvents,
  explanations,
  leaveRequests,
  confirmedDayKeys,
  policy,
  orders,
  wageRateHistory,
  timesheetOverrides,
  payrollAdjustments,
  payrollPeriods,
  todayDateStr,
  selectedMonthKey,
  onChangeMonthKey,
  currentUserRole,
  currentUserPermissions,
  currentUserName,
  onSavePolicy,
  onCreateOrder,
  onDecideOrder,
  onUpdateWorkerRates,
  onAddWageRateHistory,
  onAddPayrollAdjustment,
  onDeletePayrollAdjustment,
}) => {
  const [activeTab, setActiveTab] = useState<PanelTab>('payroll');
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [teamFilter, setTeamFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | OtOrderStatus>('ALL');
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  // Edit worker rate modal state
  const [editingWorker, setEditingWorker] = useState<WorkerProfile | null>(null);
  const [editDailyRate, setEditDailyRate] = useState('');
  const [editDailyAllowance, setEditDailyAllowance] = useState('');
  const [editCustomOtRate, setEditCustomOtRate] = useState('');

  // Create OT order modal state
  const [showCreateOrder, setShowCreateOrder] = useState(false);
  const [newOrderWorkerId, setNewOrderWorkerId] = useState<string>(
    workers.find((w) => w.role === 'WORKER')?.id || workers[0]?.id || ''
  );
  const [newOrderDate, setNewOrderDate] = useState('2026-12-07');
  const [newOrderFrom, setNewOrderFrom] = useState('17:30');
  const [newOrderTo, setNewOrderTo] = useState('20:00');
  const [newOrderDayType, setNewOrderDayType] = useState<OtDayType>('WEEKDAY');
  const [newOrderReason, setNewOrderReason] = useState('');
  const [newOrderImmediateApprove, setNewOrderImmediateApprove] = useState(false);

  // Policy draft state (kept in sync when switching between sites)
  const [draftHoursPerDay, setDraftHoursPerDay] = useState(String(policy.hoursPerWorkday));
  const [draftRoundUnit, setDraftRoundUnit] = useState(String(policy.roundUnitMinutes));
  const [draftWeekdayMul, setDraftWeekdayMul] = useState(String(Math.round(policy.weekdayMultiplier * 100)));
  const [draftWeekendMul, setDraftWeekendMul] = useState(String(Math.round(policy.weekendMultiplier * 100)));
  const [draftHolidayMul, setDraftHolidayMul] = useState(String(Math.round(policy.holidayMultiplier * 100)));

  useEffect(() => {
    setDraftHoursPerDay(String(policy.hoursPerWorkday));
    setDraftRoundUnit(String(policy.roundUnitMinutes));
    setDraftWeekdayMul(String(Math.round(policy.weekdayMultiplier * 100)));
    setDraftWeekendMul(String(Math.round(policy.weekendMultiplier * 100)));
    setDraftHolidayMul(String(Math.round(policy.holidayMultiplier * 100)));
  }, [policy.id, policy.hoursPerWorkday, policy.roundUnitMinutes, policy.weekdayMultiplier, policy.weekendMultiplier, policy.holidayMultiplier]);

  useEffect(() => {
    setNewOrderWorkerId(workers.find((w) => w.role === 'WORKER')?.id || workers[0]?.id || '');
    setTeamFilter('ALL');
  }, [site.id, workers]);

  const actor = { role: currentUserRole, permissions: currentUserPermissions };
  const canManageRates =
    hasEffectivePermission(actor, 'payroll:manage') ||
    hasEffectivePermission(actor, 'sites:configure');
  const canApproveOt =
    hasEffectivePermission(actor, 'approval:final') ||
    hasEffectivePermission(actor, 'payroll:manage');

  const period = useMemo(
    () => getPeriodRecord(payrollPeriods, site.id, selectedMonthKey),
    [payrollPeriods, site.id, selectedMonthKey]
  );

  const siteMatrix = useMemo(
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
        otOrders: orders,
        otPolicy: policy,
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
      orders,
      policy,
      confirmedDayKeys,
      timesheetOverrides,
      period.status,
    ]
  );

  const monthlyPayroll = useMemo(
    () =>
      computeSiteMonthlyPayroll({
        timesheetRows: siteMatrix.rows,
        monthKey: selectedMonthKey,
        periodStatus: period.status,
        rateHistory: wageRateHistory,
        otOrders: orders,
        otPolicy: policy,
        adjustments: payrollAdjustments,
      }),
    [
      siteMatrix.rows,
      selectedMonthKey,
      period.status,
      wageRateHistory,
      orders,
      policy,
      payrollAdjustments,
    ]
  );

  const siteOrders = useMemo(
    () => orders.filter((o) => o.siteId === site.id && o.date.startsWith(selectedMonthKey)),
    [orders, site.id, selectedMonthKey]
  );

  const workerSummaries = useMemo(() => {
    return workers.map((worker) => ({
      worker,
      summary: calculateWorkerOvertimeSummary(worker, siteOrders, policy),
    }));
  }, [workers, siteOrders, policy]);

  const kpiStats = useMemo(() => {
    let totalApprovedHours = 0;
    let totalPendingHours = 0;
    let totalApprovedOtPay = 0;
    let workersWithOt = 0;

    for (const item of workerSummaries) {
      totalApprovedHours += item.summary.totalApprovedHours;
      totalPendingHours += item.summary.pendingHours;
      totalApprovedOtPay += item.summary.totalApprovedOtPay;
      if (item.summary.totalApprovedHours > 0) workersWithOt += 1;
    }

    const pendingOrderCount = siteOrders.filter((o) => o.status === 'PENDING').length;

    return {
      totalApprovedHours,
      totalPendingHours,
      totalApprovedOtPay,
      workersWithOt,
      pendingOrderCount,
    };
  }, [workerSummaries, siteOrders]);

  const handleExportExcel = () => {
    const fileName = downloadTimesheetAndPayrollExcel({
      company,
      site,
      monthKey: selectedMonthKey,
      periodStatus: period.status,
      dates: siteMatrix.dates,
      timesheetRows: siteMatrix.rows,
      payrollLines: monthlyPayroll.lines,
    });
    setFeedbackMsg(`Đã tải xuống tệp Excel 3 sheet: ${fileName}`);
  };

  const filteredWorkerSummaries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return workerSummaries.filter(({ worker }) => {
      if (teamFilter !== 'ALL' && (worker.teamId || 'NONE') !== teamFilter) return false;
      if (!q) return true;
      return (
        worker.fullName.toLowerCase().includes(q) ||
        worker.employeeCode.toLowerCase().includes(q) ||
        worker.trade.toLowerCase().includes(q)
      );
    });
  }, [workerSummaries, teamFilter, searchQuery]);

  const computedOrderRows = useMemo(() => {
    const workerMap = new Map(workers.map((w) => [w.id, w]));
    return siteOrders
      .filter((o) => statusFilter === 'ALL' || o.status === statusFilter)
      .map((order) => {
        const worker = workerMap.get(order.workerId);
        const line = computeOtOrderLine(
          order,
          worker || { dailyRate: 480000, customOtHourlyRate: null },
          policy
        );
        return { order, worker, line };
      })
      .sort((a, b) => b.order.date.localeCompare(a.order.date) || b.order.createdAtIso.localeCompare(a.order.createdAtIso));
  }, [siteOrders, statusFilter, workers, policy]);

  const openEditWorkerModal = (worker: WorkerProfile) => {
    setEditingWorker(worker);
    setEditDailyRate(String(worker.dailyRate));
    setEditDailyAllowance(String(worker.dailyAllowance));
    setEditCustomOtRate(worker.customOtHourlyRate ? String(worker.customOtHourlyRate) : '');
  };

  const handleSaveWorkerRates = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWorker) return;
    const dailyRate = Math.max(0, Number(editDailyRate) || 0);
    const dailyAllowance = Math.max(0, Number(editDailyAllowance) || 0);
    const parsedCustom = Number(editCustomOtRate);
    const customOtHourlyRate =
      editCustomOtRate.trim() !== '' && parsedCustom > 0 ? Math.round(parsedCustom) : null;

    onUpdateWorkerRates(editingWorker.id, {
      dailyRate: Math.round(dailyRate),
      dailyAllowance: Math.round(dailyAllowance),
      customOtHourlyRate,
    });
    setFeedbackMsg(
      `Đã cập nhật đơn giá công & tăng ca cho ${editingWorker.fullName} (${editingWorker.employeeCode}).`
    );
    setEditingWorker(null);
  };

  const handleCreateOrderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetWorker = workers.find((w) => w.id === newOrderWorkerId);
    if (!targetWorker) return;
    const reason = newOrderReason.trim();
    if (reason.length < 2) return;

    const status: OtOrderStatus =
      canApproveOt && newOrderImmediateApprove ? 'APPROVED' : 'PENDING';

    onCreateOrder({
      siteId: site.id,
      teamId: targetWorker.teamId,
      workerId: targetWorker.id,
      date: newOrderDate,
      fromTime: newOrderFrom,
      toTime: newOrderTo,
      dayType: newOrderDayType,
      reason,
      status,
      ...(status === 'APPROVED' ? { approvedByName: currentUserName } : {}),
    });

    setFeedbackMsg(
      `Đã tạo lệnh tăng ca cho ${targetWorker.fullName} ngày ${newOrderDate} (${newOrderFrom}–${newOrderTo}).`
    );
    setNewOrderReason('');
    setNewOrderImmediateApprove(false);
    setShowCreateOrder(false);
    setActiveTab('orders');
  };

  const handleSavePolicySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const hoursPerWorkday = Math.min(12, Math.max(4, Number(draftHoursPerDay) || 8));
    const roundUnitMinutes = Math.min(60, Math.max(5, Number(draftRoundUnit) || 30));
    const weekdayMultiplier = Math.min(5, Math.max(1, (Number(draftWeekdayMul) || 150) / 100));
    const weekendMultiplier = Math.min(5, Math.max(1, (Number(draftWeekendMul) || 200) / 100));
    const holidayMultiplier = Math.min(5, Math.max(1, (Number(draftHolidayMul) || 300) / 100));

    onSavePolicy({
      ...policy,
      hoursPerWorkday,
      roundUnitMinutes,
      weekdayMultiplier,
      weekendMultiplier,
      holidayMultiplier,
    });

    setFeedbackMsg(
      `Đã cập nhật chính sách tăng ca: ${Math.round(weekdayMultiplier * 100)}% / ${Math.round(
        weekendMultiplier * 100
      )}% / ${Math.round(holidayMultiplier * 100)}%, làm tròn xuống ${roundUnitMinutes} phút.`
    );
  };

  // Live preview inside Create Order modal
  const selectedNewOrderWorker = workers.find((w) => w.id === newOrderWorkerId) || workers[0];
  const previewRawMinutes = calcRawOvertimeMinutes(newOrderFrom, newOrderTo);
  const previewRoundedHours = roundOvertimeHoursDown(previewRawMinutes, policy.roundUnitMinutes);
  const previewHourlyOtRate = selectedNewOrderWorker
    ? computeOvertimeHourlyRate(
        selectedNewOrderWorker.dailyRate,
        newOrderDayType,
        policy,
        selectedNewOrderWorker.customOtHourlyRate
      )
    : 0;
  const previewAmount = Math.round(previewRoundedHours * previewHourlyOtRate);

  // Live preview inside Edit Worker Rate modal
  const editPreviewDaily = Math.max(0, Number(editDailyRate) || 0);
  const editPreviewCustom =
    editCustomOtRate.trim() !== '' && Number(editCustomOtRate) > 0
      ? Number(editCustomOtRate)
      : null;
  const editPreviewBase = computeBaseHourlyRate(editPreviewDaily, policy, editPreviewCustom);
  const editPreviewWeekday = computeOvertimeHourlyRate(editPreviewDaily, 'WEEKDAY', policy, editPreviewCustom);
  const editPreviewWeekend = computeOvertimeHourlyRate(editPreviewDaily, 'WEEKEND', policy, editPreviewCustom);
  const editPreviewHoliday = computeOvertimeHourlyRate(editPreviewDaily, 'HOLIDAY', policy, editPreviewCustom);

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              Bảng lương kỳ, Lịch sử đơn giá &amp; Tăng ca
            </h1>
            <span
              data-testid="payroll-period-status-badge"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold ${
                period.status === 'LOCKED'
                  ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                  : 'bg-[#EBF4FB] dark:bg-[#0B4A7D]/30 text-[#0B4A7D] dark:text-sky-300 border border-[#0B4A7D]/25'
              }`}
            >
              {period.status === 'LOCKED' ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              <span>{period.status === 'LOCKED' ? 'Đã chốt kỳ' : 'Đang mở'}</span>
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Tính lương tự động tách đoạn theo ngày hiệu lực đơn giá, tổng hợp tăng ca đã duyệt ({policy.hoursPerWorkday}h/công, làm tròn xuống {policy.roundUnitMinutes}p), phụ cấp &amp; tạm ứng.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label htmlFor="payroll-month-select" className="sr-only">
            Chọn kỳ lương tháng
          </label>
          <select
            id="payroll-month-select"
            data-testid="payroll-month-select"
            value={selectedMonthKey}
            onChange={(e) => onChangeMonthKey(e.target.value)}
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
            data-testid="payroll-export-excel-btn"
            onClick={handleExportExcel}
            className="min-h-[40px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <span>Xuất Excel (.xlsx)</span>
          </button>

          <button
            type="button"
            data-testid="payroll-open-print-btn"
            onClick={() => setShowPrintModal(true)}
            className="min-h-[40px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Printer className="w-4 h-4 text-[#0B4A7D] dark:text-sky-400" />
            <span>Bản in / PDF</span>
          </button>

          {canApproveOt && (
            <button
              type="button"
              onClick={() => setShowCreateOrder(true)}
              className="min-h-[40px] px-4 rounded-lg bg-[#0B4A7D] text-white text-xs sm:text-sm font-semibold hover:bg-[#083861] transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Tạo lệnh tăng ca</span>
            </button>
          )}
        </div>
      </div>

      {feedbackMsg && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-300"
        >
          <span>{feedbackMsg}</span>
          <button
            type="button"
            onClick={() => setFeedbackMsg(null)}
            aria-label="Đóng thông báo"
            className="text-emerald-700 dark:text-emerald-300 hover:opacity-75 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 4 Flat Single-Elevation KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Tổng quỹ thực lĩnh ({formatMonthLabel(selectedMonthKey)})
          </p>
          <p
            data-testid="payroll-kpi-net-pay"
            className="mt-2 font-mono tabular-nums text-2xl font-bold text-[#0B4A7D] dark:text-sky-300"
          >
            {formatVnd(monthlyPayroll.totals.totalNetPay)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {monthlyPayroll.totals.workerCount} nhân sự ·{' '}
            <span className="font-mono tabular-nums font-medium">
              {monthlyPayroll.totals.totalWorkUnits.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}
            </span>{' '}
            ngày công
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Lương ngày công &amp; Phụ cấp công</p>
          <p className="mt-2 font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
            {formatVnd(monthlyPayroll.totals.totalBaseWagePay + monthlyPayroll.totals.totalDailyAllowancePay)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            Tách đoạn đơn giá:{' '}
            <span className="font-mono tabular-nums font-semibold text-[#0B4A7D] dark:text-sky-400">
              {monthlyPayroll.totals.rateSplitWorkerCount} công nhân
            </span>
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Tiền tăng ca duyệt ({formatMonthLabel(selectedMonthKey)})
          </p>
          <p className="mt-2 font-mono tabular-nums text-2xl font-bold text-emerald-700 dark:text-emerald-400">
            {formatVnd(monthlyPayroll.totals.totalApprovedOtPay)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {formatHours(monthlyPayroll.totals.totalApprovedOtHours)} duyệt · {kpiStats.pendingOrderCount} lệnh chờ
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Thưởng / Phụ cấp &amp; Tạm ứng</p>
          <p className="mt-2 font-mono tabular-nums text-lg font-bold text-slate-900 dark:text-white whitespace-nowrap">
            <span className="text-emerald-700 dark:text-emerald-400">
              +{formatVnd(monthlyPayroll.totals.totalExtraAllowancesAndBonuses)}
            </span>
          </p>
          <p className="mt-1.5 text-xs font-mono tabular-nums text-red-600 dark:text-red-400">
            Tạm ứng &amp; trừ: -{formatVnd(monthlyPayroll.totals.totalAdvancesAndDeductions)}
          </p>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-5">
        <button
          type="button"
          data-testid="tab-payroll-ledger"
          onClick={() => setActiveTab('payroll')}
          className={`pb-3 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'payroll'
              ? 'border-[#0B4A7D] text-[#0B4A7D] dark:border-sky-400 dark:text-sky-300'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          Bảng lương kỳ ({monthlyPayroll.lines.length})
        </button>

        <button
          type="button"
          data-testid="tab-rate-history"
          onClick={() => setActiveTab('history')}
          className={`pb-3 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'history'
              ? 'border-[#0B4A7D] text-[#0B4A7D] dark:border-sky-400 dark:text-sky-300'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          Lịch sử đơn giá
        </button>

        <button
          type="button"
          data-testid="tab-adjustments"
          onClick={() => setActiveTab('adjustments')}
          className={`pb-3 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'adjustments'
              ? 'border-[#0B4A7D] text-[#0B4A7D] dark:border-sky-400 dark:text-sky-300'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          Phụ cấp &amp; Tạm ứng (
          {payrollAdjustments.filter((a) => a.siteId === site.id && a.monthKey === selectedMonthKey).length}
          )
        </button>

        <button
          type="button"
          data-testid="tab-ot-rates"
          onClick={() => setActiveTab('rates')}
          className={`pb-3 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'rates'
              ? 'border-[#0B4A7D] text-[#0B4A7D] dark:border-sky-400 dark:text-sky-300'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          Đơn giá tăng ca ({workers.length})
        </button>

        <button
          type="button"
          data-testid="tab-ot-orders"
          onClick={() => setActiveTab('orders')}
          className={`pb-3 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'orders'
              ? 'border-[#0B4A7D] text-[#0B4A7D] dark:border-sky-400 dark:text-sky-300'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          Lệnh tăng ca ({siteOrders.length})
          {kpiStats.pendingOrderCount > 0 && (
            <span className="ml-1.5 font-mono tabular-nums text-amber-700 dark:text-amber-400">
              · {kpiStats.pendingOrderCount} chờ
            </span>
          )}
        </button>

        <button
          type="button"
          data-testid="tab-ot-policy"
          onClick={() => setActiveTab('policy')}
          className={`pb-3 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
            activeTab === 'policy'
              ? 'border-[#0B4A7D] text-[#0B4A7D] dark:border-sky-400 dark:text-sky-300'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
          <span>Hệ số tăng ca</span>
        </button>
      </div>

      {/* TAB: MONTHLY SEGMENTED PAYROLL LEDGER (W-09) */}
      {activeTab === 'payroll' && (
        <MonthlyPayrollLedger
          monthKey={selectedMonthKey}
          teams={teams}
          lines={monthlyPayroll.lines}
          totals={monthlyPayroll.totals}
        />
      )}

      {/* TAB: EFFECTIVE-DATED WAGE RATE HISTORY (W-09) */}
      {activeTab === 'history' && (
        <WageRateHistoryTab
          site={site}
          workers={workers}
          rateHistory={wageRateHistory}
          canManageRates={canManageRates}
          onAddRateHistory={onAddWageRateHistory}
          onFeedback={setFeedbackMsg}
        />
      )}

      {/* TAB: ALLOWANCES, BONUSES & ADVANCES (W-09) */}
      {activeTab === 'adjustments' && (
        <PayrollAdjustmentsTab
          site={site}
          monthKey={selectedMonthKey}
          period={period}
          workers={workers}
          adjustments={payrollAdjustments}
          canManageRates={canManageRates}
          onAddAdjustment={onAddPayrollAdjustment}
          onDeleteAdjustment={onDeletePayrollAdjustment}
          onFeedback={setFeedbackMsg}
        />
      )}

      {/* TAB: WORKER OT RATES & EARNINGS TABLE */}
      {activeTab === 'rates' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <label htmlFor="ot-worker-search" className="sr-only">
                Tìm công nhân theo tên hoặc mã
              </label>
              <input
                id="ot-worker-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm công nhân theo mã NV, họ tên hoặc bậc thợ..."
                className="w-full min-h-[42px] pl-10 pr-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>

            <select
              aria-label="Lọc bảng đơn giá theo tổ đội"
              value={teamFilter}
              onChange={(e) => setTeamFilter(e.target.value)}
              className="min-h-[42px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            >
              <option value="ALL">Tất cả tổ đội</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
              <option value="NONE">Ban chỉ huy / Văn phòng</option>
            </select>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Mã NV</th>
                    <th className="py-3 px-4 font-semibold">Công nhân / Bậc thợ</th>
                    <th className="py-3 px-3 font-semibold text-right">Đơn giá ngày</th>
                    <th className="py-3 px-3 font-semibold text-right">Giờ gốc TC</th>
                    <th className="py-3 px-3 font-semibold text-right">
                      TC {Math.round(policy.weekdayMultiplier * 100)}%
                    </th>
                    <th className="py-3 px-3 font-semibold text-right">
                      TC {Math.round(policy.weekendMultiplier * 100)}%
                    </th>
                    <th className="py-3 px-3 font-semibold text-right">
                      TC {Math.round(policy.holidayMultiplier * 100)}%
                    </th>
                    <th className="py-3 px-3 font-semibold text-right">Giờ TC duyệt</th>
                    <th className="py-3 px-4 font-semibold text-right">Tiền tăng ca</th>
                    {canManageRates && <th className="py-3 px-4 font-semibold text-right">Thao tác</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredWorkerSummaries.map(({ worker, summary }) => {
                    const teamName = teams.find((t) => t.id === worker.teamId)?.name || 'Ban chỉ huy';
                    return (
                      <tr key={worker.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {worker.employeeCode}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900 dark:text-white whitespace-nowrap">
                            {worker.fullName}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {teamName} · {worker.trade}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {formatVnd(worker.dailyRate)}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right whitespace-nowrap">
                          <div className="font-medium text-slate-900 dark:text-white">
                            {formatVnd(summary.baseHourlyRate)}/h
                          </div>
                          {worker.customOtHourlyRate && worker.customOtHourlyRate > 0 ? (
                            <div className="text-[11px] font-sans text-[#0B4A7D] dark:text-sky-400">
                              Đơn giá riêng
                            </div>
                          ) : (
                            <div className="text-[11px] font-sans text-slate-400 dark:text-slate-500">
                              Ngày ÷ {policy.hoursPerWorkday}h
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {formatVnd(summary.weekdayHourlyRate)}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {formatVnd(summary.weekendHourlyRate)}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {formatVnd(summary.holidayHourlyRate)}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right whitespace-nowrap">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {formatHours(summary.totalApprovedHours)}
                          </span>
                          {summary.pendingHours > 0 && (
                            <div className="text-[11px] text-amber-700 dark:text-amber-400">
                              +{formatHours(summary.pendingHours)} chờ
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-right font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                          {formatVnd(summary.totalApprovedOtPay)}
                        </td>
                        {canManageRates && (
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openEditWorkerModal(worker)}
                              className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>Sửa giá</span>
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: OVERTIME ORDERS & APPROVALS */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'ALL', label: 'Tất cả lệnh' },
                  { id: 'PENDING', label: 'Chờ duyệt' },
                  { id: 'APPROVED', label: 'Đã duyệt' },
                  { id: 'REJECTED', label: 'Từ chối' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStatusFilter(item.id)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-medium border transition-colors ${
                    statusFilter === item.id
                      ? 'border-[#0B4A7D] bg-[#EBF4FB] dark:bg-[#0B4A7D]/30 text-[#0B4A7D] dark:text-sky-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-3 px-3 font-semibold whitespace-nowrap">Ngày / Giờ</th>
                    <th className="py-3 px-3 font-semibold">Công nhân &amp; Nội dung</th>
                    <th className="py-3 px-3 font-semibold whitespace-nowrap">Hệ số</th>
                    <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Giờ TC</th>
                    <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Đơn giá</th>
                    <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Thành tiền</th>
                    <th className="py-3 px-3 font-semibold whitespace-nowrap">Trạng thái</th>
                    {canApproveOt && <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Phê duyệt</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {computedOrderRows.map(({ order, worker, line }) => (
                    <tr key={order.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-3 font-mono tabular-nums text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-white">{order.date}</div>
                        <div className="text-slate-500 dark:text-slate-400">
                          {order.fromTime}–{order.toTime}
                        </div>
                      </td>
                      <td className="py-3 px-3 max-w-[230px]">
                        <div className="font-medium text-slate-900 dark:text-white truncate">
                          {worker?.fullName || order.workerId}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {order.reason}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        <div>{OT_DAY_TYPE_LABELS[order.dayType]}</div>
                        <div className="font-mono tabular-nums font-semibold text-[#0B4A7D] dark:text-sky-400">
                          {Math.round(line.multiplier * 100)}%
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-right font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        {formatHours(line.roundedHours)}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-right text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {formatVnd(line.hourlyOtRate)}/h
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-right font-bold text-slate-900 dark:text-white whitespace-nowrap">
                        {formatVnd(line.amount)}
                      </td>
                      <td className="py-3 px-3 text-xs font-semibold whitespace-nowrap">
                        {order.status === 'APPROVED' && (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Đã duyệt
                          </span>
                        )}
                        {order.status === 'PENDING' && (
                          <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                            <Clock className="w-3.5 h-3.5" />
                            Chờ duyệt
                          </span>
                        )}
                        {order.status === 'REJECTED' && (
                          <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                            <XCircle className="w-3.5 h-3.5" />
                            Từ chối
                          </span>
                        )}
                      </td>
                      {canApproveOt && (
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          {order.status === 'PENDING' ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  onDecideOrder(order.id, 'APPROVED');
                                  setFeedbackMsg(
                                    `Đã duyệt lệnh tăng ca của ${worker?.fullName || order.workerId} (${formatHours(line.roundedHours)} · ${formatVnd(line.amount)}).`
                                  );
                                }}
                                className="min-h-[32px] px-2.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-colors"
                              >
                                Duyệt
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onDecideOrder(order.id, 'REJECTED');
                                  setFeedbackMsg(
                                    `Đã từ chối lệnh tăng ca của ${worker?.fullName || order.workerId}.`
                                  );
                                }}
                                className="min-h-[32px] px-2.5 rounded-lg border border-red-300 dark:border-red-900 text-red-700 dark:text-red-400 text-xs font-semibold hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                              >
                                Từ chối
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              {order.approvedByName || '—'}
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                  {computedOrderRows.length === 0 && (
                    <tr>
                      <td colSpan={canApproveOt ? 8 : 7} className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                        Không có lệnh tăng ca nào trong bộ lọc hiện tại.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: CONFIGURABLE POLICY FORM */}
      {activeTab === 'policy' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSavePolicySubmit}
            className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
          >
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Quy tắc tính đơn giá &amp; hệ số tăng ca ({site.code})
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Áp dụng theo Điều 98 Bộ luật Lao động 2019 (tối thiểu 150% ngày thường, 200% ngày nghỉ tuần, 300% ngày lễ/Tết). Thay đổi có hiệu lực tính lại ngay trên toàn bảng.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="ot-hours-per-day" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Số giờ chuẩn / 1 ngày công
                </label>
                <input
                  id="ot-hours-per-day"
                  type="number"
                  min={4}
                  max={12}
                  step={1}
                  disabled={!canManageRates}
                  value={draftHoursPerDay}
                  onChange={(e) => setDraftHoursPerDay(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm disabled:opacity-60"
                />
              </div>

              <div>
                <label htmlFor="ot-round-unit" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Đơn vị làm tròn xuống (phút)
                </label>
                <select
                  id="ot-round-unit"
                  disabled={!canManageRates}
                  value={draftRoundUnit}
                  onChange={(e) => setDraftRoundUnit(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm disabled:opacity-60"
                >
                  <option value="15">15 phút (0,25 giờ)</option>
                  <option value="30">30 phút (0,5 giờ — chuẩn)</option>
                  <option value="60">60 phút (1,0 giờ)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div>
                <label htmlFor="ot-mul-weekday" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Ngày thường (%)
                </label>
                <input
                  id="ot-mul-weekday"
                  type="number"
                  min={100}
                  max={500}
                  step={5}
                  disabled={!canManageRates}
                  value={draftWeekdayMul}
                  onChange={(e) => setDraftWeekdayMul(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm disabled:opacity-60"
                />
              </div>

              <div>
                <label htmlFor="ot-mul-weekend" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Ngày nghỉ tuần (%)
                </label>
                <input
                  id="ot-mul-weekend"
                  type="number"
                  min={100}
                  max={500}
                  step={5}
                  disabled={!canManageRates}
                  value={draftWeekendMul}
                  onChange={(e) => setDraftWeekendMul(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm disabled:opacity-60"
                />
              </div>

              <div>
                <label htmlFor="ot-mul-holiday" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Ngày lễ, Tết (%)
                </label>
                <input
                  id="ot-mul-holiday"
                  type="number"
                  min={100}
                  max={500}
                  step={5}
                  disabled={!canManageRates}
                  value={draftHolidayMul}
                  onChange={(e) => setDraftHolidayMul(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm disabled:opacity-60"
                />
              </div>
            </div>

            {canManageRates && (
              <div className="pt-2">
                <button
                  type="submit"
                  className="min-h-[42px] px-5 rounded-lg bg-[#0B4A7D] text-white text-sm font-semibold hover:bg-[#083861] transition-colors inline-flex items-center gap-2"
                >
                  <Save className="w-4 h-4" />
                  <span>Lưu cấu hình hệ số tăng ca</span>
                </button>
              </div>
            )}
          </form>

          {/* Live Formula Explanation Card */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Ví dụ minh họa công thức tính
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Với công nhân có đơn giá ngày{' '}
              <strong className="font-mono tabular-nums">480.000đ/ngày</strong> và không đặt đơn giá giờ riêng:
            </p>
            <dl className="space-y-2.5 text-sm border-t border-slate-200 dark:border-slate-800 pt-3">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Đơn giá giờ chuẩn</dt>
                <dd className="font-mono tabular-nums font-semibold">
                  {formatVnd(Math.round(480000 / Math.max(4, Number(draftHoursPerDay) || 8)))}/giờ
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">
                  Tăng ca ngày thường ({draftWeekdayMul}%)
                </dt>
                <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {formatVnd(
                    Math.round(
                      (480000 / Math.max(4, Number(draftHoursPerDay) || 8)) *
                        ((Number(draftWeekdayMul) || 150) / 100)
                    )
                  )}
                  /giờ
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">
                  Tăng ca cuối tuần ({draftWeekendMul}%)
                </dt>
                <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {formatVnd(
                    Math.round(
                      (480000 / Math.max(4, Number(draftHoursPerDay) || 8)) *
                        ((Number(draftWeekendMul) || 200) / 100)
                    )
                  )}
                  /giờ
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">
                  Tăng ca lễ, Tết ({draftHolidayMul}%)
                </dt>
                <dd className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                  {formatVnd(
                    Math.round(
                      (480000 / Math.max(4, Number(draftHoursPerDay) || 8)) *
                        ((Number(draftHolidayMul) || 300) / 100)
                    )
                  )}
                  /giờ
                </dd>
              </div>
            </dl>
            <p className="text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200 dark:border-slate-800">
              Lưu ý: Nếu làm từ <span className="font-mono tabular-nums">17:30</span> đến{' '}
              <span className="font-mono tabular-nums">20:15</span> (165 phút), hệ thống làm tròn xuống theo khối{' '}
              <span className="font-mono tabular-nums">{draftRoundUnit} phút</span> thành{' '}
              <strong className="font-mono tabular-nums">
                {formatHours(roundOvertimeHoursDown(165, Number(draftRoundUnit) || 30))}
              </strong>
              .
            </p>
          </div>
        </div>
      )}

      {/* MODAL: EDIT WORKER DAILY & OT RATE */}
      {editingWorker && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-worker-rate-title"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 id="edit-worker-rate-title" className="text-lg font-bold text-slate-900 dark:text-white">
                  Cập nhật đơn giá tăng ca
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {editingWorker.employeeCode} · {editingWorker.fullName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingWorker(null)}
                aria-label="Đóng hộp thoại sửa đơn giá"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveWorkerRates} className="mt-4 space-y-4">
              <div>
                <label htmlFor="edit-daily-rate" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Đơn giá ngày công (VNĐ/ngày)
                </label>
                <input
                  id="edit-daily-rate"
                  type="number"
                  min={0}
                  step={10000}
                  required
                  value={editDailyRate}
                  onChange={(e) => setEditDailyRate(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                />
              </div>

              <div>
                <label htmlFor="edit-daily-allowance" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Phụ cấp ngày (VNĐ/ngày)
                </label>
                <input
                  id="edit-daily-allowance"
                  type="number"
                  min={0}
                  step={5000}
                  required
                  value={editDailyAllowance}
                  onChange={(e) => setEditDailyAllowance(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                />
              </div>

              <div>
                <label htmlFor="edit-custom-ot" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Đơn giá giờ gốc tăng ca riêng (VNĐ/giờ — tùy chọn)
                </label>
                <input
                  id="edit-custom-ot"
                  type="number"
                  min={0}
                  step={5000}
                  placeholder={`Để trống = tự tính (${formatVnd(Math.round(editPreviewDaily / policy.hoursPerWorkday))}/h)`}
                  value={editCustomOtRate}
                  onChange={(e) => setEditCustomOtRate(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                />
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Giờ gốc tăng ca:</span>
                  <strong className="font-mono tabular-nums">{formatVnd(editPreviewBase)}/giờ</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    Ngày thường ({Math.round(policy.weekdayMultiplier * 100)}%):
                  </span>
                  <strong className="font-mono tabular-nums">{formatVnd(editPreviewWeekday)}/giờ</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    Ngày nghỉ tuần ({Math.round(policy.weekendMultiplier * 100)}%):
                  </span>
                  <strong className="font-mono tabular-nums">{formatVnd(editPreviewWeekend)}/giờ</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    Ngày lễ, Tết ({Math.round(policy.holidayMultiplier * 100)}%):
                  </span>
                  <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatVnd(editPreviewHoliday)}/giờ
                  </strong>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingWorker(null)}
                  className="min-h-[40px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] px-4 rounded-lg bg-[#0B4A7D] text-white text-sm font-semibold hover:bg-[#083861]"
                >
                  Lưu đơn giá
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CREATE NEW OVERTIME ORDER */}
      {showCreateOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-ot-order-title"
        >
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 id="create-ot-order-title" className="text-lg font-bold text-slate-900 dark:text-white">
                Tạo lệnh tăng ca mới
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateOrder(false)}
                aria-label="Đóng hộp thoại tạo lệnh tăng ca"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateOrderSubmit} className="mt-4 space-y-4">
              <div>
                <label htmlFor="new-ot-worker" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Công nhân tăng ca
                </label>
                <select
                  id="new-ot-worker"
                  value={newOrderWorkerId}
                  onChange={(e) => setNewOrderWorkerId(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {workers.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.employeeCode} · {w.fullName} ({formatVnd(w.dailyRate)}/ngày)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="new-ot-date" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Ngày tăng ca
                  </label>
                  <input
                    id="new-ot-date"
                    type="date"
                    required
                    value={newOrderDate}
                    onChange={(e) => setNewOrderDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="new-ot-from" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Từ giờ
                  </label>
                  <input
                    id="new-ot-from"
                    type="time"
                    required
                    value={newOrderFrom}
                    onChange={(e) => setNewOrderFrom(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="new-ot-to" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Đến giờ
                  </label>
                  <input
                    id="new-ot-to"
                    type="time"
                    required
                    value={newOrderTo}
                    onChange={(e) => setNewOrderTo(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="new-ot-daytype" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Loại ngày áp dụng hệ số
                </label>
                <select
                  id="new-ot-daytype"
                  value={newOrderDayType}
                  onChange={(e) => setNewOrderDayType(e.target.value as OtDayType)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="WEEKDAY">
                    Ngày thường ({Math.round(policy.weekdayMultiplier * 100)}%)
                  </option>
                  <option value="WEEKEND">
                    Ngày nghỉ tuần ({Math.round(policy.weekendMultiplier * 100)}%)
                  </option>
                  <option value="HOLIDAY">
                    Ngày lễ, Tết ({Math.round(policy.holidayMultiplier * 100)}%)
                  </option>
                </select>
              </div>

              <div>
                <label htmlFor="new-ot-reason" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nội dung / Hạng mục thi công tăng ca
                </label>
                <input
                  id="new-ot-reason"
                  type="text"
                  required
                  minLength={2}
                  maxLength={250}
                  value={newOrderReason}
                  onChange={(e) => setNewOrderReason(e.target.value)}
                  placeholder="Ví dụ: Đổ bê tông sàn tầng 9, hoàn thiện cốp pha cột..."
                  className="w-full min-h-[42px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newOrderImmediateApprove}
                  onChange={(e) => setNewOrderImmediateApprove(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 accent-[#0B4A7D]"
                />
                <span>Duyệt ngay lệnh tăng ca này để cộng vào bảng tiền tăng ca</span>
              </label>

              {/* Live Calculation Preview */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Thời gian làm thực tế / Làm tròn xuống:</span>
                  <strong className="font-mono tabular-nums">
                    {previewRawMinutes} phút → {formatHours(previewRoundedHours)}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    Đơn giá tăng ca ({Math.round(getMultiplierForDayType(newOrderDayType, policy) * 100)}%):
                  </span>
                  <strong className="font-mono tabular-nums">{formatVnd(previewHourlyOtRate)}/giờ</strong>
                </div>
                <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-slate-700 text-sm">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Thành tiền dự kiến:</span>
                  <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatVnd(previewAmount)}
                  </strong>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCreateOrder(false)}
                  className="min-h-[40px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={previewRoundedHours <= 0 || newOrderReason.trim().length < 2}
                  className="min-h-[40px] px-4 rounded-lg bg-[#0B4A7D] text-white text-sm font-semibold hover:bg-[#083861] disabled:opacity-50"
                >
                  Lưu lệnh tăng ca
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* A4 LANDSCAPE PRINT / PDF MODAL (W-10) */}
      {showPrintModal && (
        <PayrollPrintModal
          initialMode="payroll"
          company={company}
          site={site}
          monthKey={selectedMonthKey}
          period={period}
          dates={siteMatrix.dates}
          timesheetRows={siteMatrix.rows}
          payrollLines={monthlyPayroll.lines}
          preparedByName={currentUserName}
          onExportExcelSuccess={(fileName) =>
            setFeedbackMsg(`Đã tải xuống tệp Excel 3 sheet: ${fileName}`)
          }
          onClose={() => setShowPrintModal(false)}
        />
      )}
    </div>
  );
};
