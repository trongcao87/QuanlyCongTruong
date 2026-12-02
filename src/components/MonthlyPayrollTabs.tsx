import React, { useMemo, useState } from 'react';
import {
  History,
  Lock,
  Plus,
  Search,
  Split,
  Trash2,
  X,
} from 'lucide-react';
import {
  PAYROLL_ADJUSTMENT_LABELS,
  type PayrollAdjustment,
  type PayrollAdjustmentType,
  type PayrollPeriodRecord,
  type Site,
  type Team,
  type WageRateHistoryEntry,
  type WorkerPayrollLine,
  type WorkerProfile,
} from '../shared/types';
import { formatMonthLabel } from '../shared/payrollEngine';

function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString('vi-VN')}đ`;
}

// ---------------------------------------------------------------------------
// TAB 1: BẢNG LƯƠNG KỲ (SEGMENTED PAYROLL TABLE — W-09)
// ---------------------------------------------------------------------------
interface MonthlyPayrollLedgerProps {
  monthKey: string;
  teams: Team[];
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
}

export const MonthlyPayrollLedger: React.FC<MonthlyPayrollLedgerProps> = ({
  monthKey,
  teams,
  lines,
  totals,
}) => {
  const [search, setSearch] = useState('');
  const [teamFilter, setTeamFilter] = useState('ALL');
  const [onlyRateSplit, setOnlyRateSplit] = useState(false);

  const filteredLines = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lines.filter((line) => {
      if (teamFilter !== 'ALL' && (line.worker.teamId || 'NONE') !== teamFilter) return false;
      if (onlyRateSplit && !line.hasRateSplit) return false;
      if (!q) return true;
      return (
        line.worker.fullName.toLowerCase().includes(q) ||
        line.worker.employeeCode.toLowerCase().includes(q) ||
        line.teamName.toLowerCase().includes(q)
      );
    });
  }, [lines, teamFilter, onlyRateSplit, search]);

  return (
    <div className="space-y-4" data-testid="payroll-ledger-tab">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <label htmlFor="payroll-ledger-search" className="sr-only">
            Tìm nhân sự trong bảng lương
          </label>
          <input
            id="payroll-ledger-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm mã NV, họ tên hoặc tổ..."
            className="w-full min-h-[40px] pl-9 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          />
        </div>

        <select
          aria-label="Lọc bảng lương theo tổ đội"
          value={teamFilter}
          onChange={(e) => setTeamFilter(e.target.value)}
          className="min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
        >
          <option value="ALL">Tất cả tổ đội</option>
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
          <option value="NONE">Ban chỉ huy</option>
        </select>

        <label className="inline-flex items-center gap-2 min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer whitespace-nowrap">
          <input
            type="checkbox"
            checked={onlyRateSplit}
            onChange={(e) => setOnlyRateSplit(e.target.checked)}
            className="w-4 h-4 accent-[#0B4A7D]"
          />
          <span>Chỉ hiện người tách đoạn đơn giá ({totals.rateSplitWorkerCount})</span>
        </label>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-3 px-3 font-semibold whitespace-nowrap">Mã NV</th>
                <th className="py-3 px-3 font-semibold">Công nhân &amp; Đoạn đơn giá ({formatMonthLabel(monthKey)})</th>
                <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Tổng công</th>
                <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Lương ngày công</th>
                <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">PC theo công</th>
                <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Tăng ca</th>
                <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">PC khác / Thưởng</th>
                <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Tạm ứng / Trừ</th>
                <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">THỰC LĨNH</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredLines.map((line) => (
                <tr
                  key={line.worker.id}
                  data-testid={`payroll-row-${line.worker.id}`}
                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top"
                >
                  <td className="py-3 px-3 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {line.worker.employeeCode}
                  </td>
                  <td className="py-3 px-3 min-w-[240px]">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {line.worker.fullName}
                      </span>
                      {line.hasRateSplit && (
                        <span
                          data-testid={`rate-split-tag-${line.worker.id}`}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#EBF4FB] dark:bg-[#0B4A7D]/35 text-[10px] font-semibold text-[#0B4A7D] dark:text-sky-300 whitespace-nowrap"
                        >
                          <Split className="w-3 h-3" />
                          Tách {line.segments.length} đoạn
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {line.teamName} · {line.worker.trade}
                    </div>
                    {line.segments.length > 0 && (
                      <div className="mt-1.5 space-y-0.5 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {line.segments.map((seg) => (
                          <div key={`${seg.effectiveFrom}-${seg.fromDate}`}>
                            {seg.fromDate.slice(8, 10)}–{seg.toDate.slice(8, 10)}/{monthKey.slice(5)}:{' '}
                            <strong>{seg.workUnits}c</strong> × {formatVnd(seg.dailyRate)} ={' '}
                            <span className="text-slate-900 dark:text-white">{formatVnd(seg.wageAmount)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-right whitespace-nowrap">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {line.totalWorkUnits.toLocaleString('vi-VN', {
                        minimumFractionDigits: 1,
                        maximumFractionDigits: 2,
                      })}
                    </div>
                    {line.paidLeaveUnits > 0 && (
                      <div className="text-[11px] text-blue-700 dark:text-blue-400">
                        (gồm {line.paidLeaveUnits}P)
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    {formatVnd(line.baseWagePay)}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {formatVnd(line.dailyAllowancePay)}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-right whitespace-nowrap">
                    <div className="font-medium text-slate-900 dark:text-white">
                      {formatVnd(line.approvedOtPay)}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {line.approvedOtHours > 0
                        ? `${line.approvedOtHours.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h`
                        : '—'}
                    </div>
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-right text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                    {line.extraAllowances + line.bonuses > 0
                      ? `+${formatVnd(line.extraAllowances + line.bonuses)}`
                      : '0đ'}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-right text-red-600 dark:text-red-400 whitespace-nowrap">
                    {line.totalDeductions > 0 ? `-${formatVnd(line.totalDeductions)}` : '0đ'}
                  </td>
                  <td
                    data-testid={`payroll-net-${line.worker.id}`}
                    className="py-3 px-4 font-mono tabular-nums text-right font-bold text-[#0B4A7D] dark:text-sky-300 whitespace-nowrap"
                  >
                    {formatVnd(line.netPay)}
                  </td>
                </tr>
              ))}
              {filteredLines.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    Không có nhân sự nào khớp bộ lọc.
                  </td>
                </tr>
              )}
            </tbody>
            {filteredLines.length > 0 && (
              <tfoot className="bg-slate-50 dark:bg-slate-800/70 border-t-2 border-slate-300 dark:border-slate-700 font-bold text-xs">
                <tr>
                  <td colSpan={2} className="py-3 px-3 text-right uppercase text-slate-700 dark:text-slate-200">
                    Tổng cộng toàn công trình ({totals.workerCount} nhân sự)
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-900 dark:text-white">
                    {totals.totalWorkUnits.toLocaleString('vi-VN', {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 2,
                    })}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-900 dark:text-white">
                    {formatVnd(totals.totalBaseWagePay)}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-900 dark:text-white">
                    {formatVnd(totals.totalDailyAllowancePay)}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-900 dark:text-white">
                    {formatVnd(totals.totalApprovedOtPay)}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-right text-emerald-700 dark:text-emerald-400">
                    +{formatVnd(totals.totalExtraAllowancesAndBonuses)}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-right text-red-600 dark:text-red-400">
                    -{formatVnd(totals.totalAdvancesAndDeductions)}
                  </td>
                  <td
                    data-testid="payroll-total-net"
                    className="py-3 px-4 font-mono tabular-nums text-right text-sm text-[#0B4A7D] dark:text-sky-300"
                  >
                    {formatVnd(totals.totalNetPay)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// TAB 2: LỊCH SỬ ĐƠN GIÁ THEO NGÀY HIỆU LỰC (EFFECTIVE-DATED RATE HISTORY — W-09)
// ---------------------------------------------------------------------------
interface WageRateHistoryTabProps {
  site: Site;
  workers: WorkerProfile[];
  rateHistory: WageRateHistoryEntry[];
  canManageRates: boolean;
  onAddRateHistory: (draft: {
    siteId: string;
    workerId: string;
    effectiveFrom: string;
    dailyRate: number;
    dailyAllowance: number;
    customOtHourlyRate: number | null;
    note: string;
  }) => void;
  onFeedback: (msg: string) => void;
}

export const WageRateHistoryTab: React.FC<WageRateHistoryTabProps> = ({
  site,
  workers,
  rateHistory,
  canManageRates,
  onAddRateHistory,
  onFeedback,
}) => {
  const [showAddModal, setShowAddModal] = useState(false);
  const [workerId, setWorkerId] = useState(workers[0]?.id || '');
  const [effectiveFrom, setEffectiveFrom] = useState('2026-11-16');
  const [dailyRate, setDailyRate] = useState('520000');
  const [dailyAllowance, setDailyAllowance] = useState('60000');
  const [customOtHourlyRate, setCustomOtHourlyRate] = useState('');
  const [note, setNote] = useState('');

  const siteWorkerIds = useMemo(() => new Set(workers.map((w) => w.id)), [workers]);
  const siteHistory = useMemo(
    () =>
      rateHistory
        .filter((r) => r.siteId === site.id || siteWorkerIds.has(r.workerId))
        .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || a.workerId.localeCompare(b.workerId)),
    [rateHistory, site.id, siteWorkerIds]
  );

  const workerMap = useMemo(() => new Map(workers.map((w) => [w.id, w])), [workers]);

  const handleOpenAdd = () => {
    const first = workers.find((w) => w.role === 'WORKER') || workers[0];
    if (first) {
      setWorkerId(first.id);
      setDailyRate(String(first.dailyRate + 40000));
      setDailyAllowance(String(first.dailyAllowance));
      setCustomOtHourlyRate(first.customOtHourlyRate ? String(first.customOtHourlyRate) : '');
    }
    setNote('');
    setShowAddModal(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const target = workerMap.get(workerId);
    if (!target || !effectiveFrom) return;
    const rateNum = Math.max(0, Math.round(Number(dailyRate) || 0));
    const allowNum = Math.max(0, Math.round(Number(dailyAllowance) || 0));
    const customNum =
      customOtHourlyRate.trim() !== '' && Number(customOtHourlyRate) > 0
        ? Math.round(Number(customOtHourlyRate))
        : null;

    onAddRateHistory({
      siteId: site.id,
      workerId: target.id,
      effectiveFrom,
      dailyRate: rateNum,
      dailyAllowance: allowNum,
      customOtHourlyRate: customNum,
      note: note.trim() || `Điều chỉnh đơn giá từ ngày ${effectiveFrom}`,
    });
    onFeedback(
      `Đã thêm mức đơn giá mới ${formatVnd(rateNum)}/ngày cho ${target.fullName} có hiệu lực từ ${effectiveFrom}. Các ngày trước mốc này giữ nguyên đơn giá cũ.`
    );
    setShowAddModal(false);
  };

  return (
    <div className="space-y-4" data-testid="rate-history-tab">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-[#EBF4FB]/60 dark:bg-[#0B4A7D]/20 border border-[#0B4A7D]/20">
        <div className="space-y-0.5">
          <p className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <History className="w-4 h-4 text-[#0B4A7D] dark:text-sky-400" />
            <span>Nguyên tắc lịch sử đơn giá (Không ghi đè quá khứ)</span>
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Mỗi lần điều chỉnh lương giữa tháng sẽ tạo một bản ghi theo <strong>Ngày hiệu lực (effectiveFrom)</strong>. Bảng lương tự động tách đoạn để giữ đúng đơn giá cũ cho những ngày trước đó.
          </p>
        </div>

        {canManageRates && (
          <button
            type="button"
            data-testid="open-add-rate-history-btn"
            onClick={handleOpenAdd}
            className="min-h-[40px] px-4 rounded-lg bg-[#0B4A7D] text-white text-xs sm:text-sm font-semibold hover:bg-[#083861] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Thêm mức đơn giá hiệu lực mới</span>
          </button>
        )}
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">Ngày hiệu lực</th>
                <th className="py-3 px-4 font-semibold">Nhân sự</th>
                <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Đơn giá ngày</th>
                <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Phụ cấp ngày</th>
                <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Giờ gốc TC riêng</th>
                <th className="py-3 px-4 font-semibold">Ghi chú quyết định</th>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">Người lập</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {siteHistory.map((entry) => {
                const w = workerMap.get(entry.workerId);
                return (
                  <tr key={entry.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono tabular-nums font-semibold text-[#0B4A7D] dark:text-sky-400 whitespace-nowrap">
                      {entry.effectiveFrom}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="font-medium text-slate-900 dark:text-white">
                        {w?.fullName || entry.workerId}
                      </span>
                      {w && (
                        <span className="ml-2 font-mono text-xs text-slate-500 dark:text-slate-400">
                          {w.employeeCode}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      {formatVnd(entry.dailyRate)}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {formatVnd(entry.dailyAllowance)}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {entry.customOtHourlyRate ? `${formatVnd(entry.customOtHourlyRate)}/h` : 'Tự tính'}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                      {entry.note || '—'}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {entry.createdByName}
                    </td>
                  </tr>
                );
              })}
              {siteHistory.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    Chưa có lịch sử điều chỉnh đơn giá nào cho công trình này.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ADD EFFECTIVE-DATED RATE MODAL */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-rate-history-title"
          data-testid="add-rate-history-modal"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 id="add-rate-history-title" className="text-lg font-bold text-slate-900 dark:text-white">
                Thêm mức đơn giá hiệu lực mới
              </h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Đóng hộp thoại thêm đơn giá"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="rate-hist-worker" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nhân sự áp dụng
                </label>
                <select
                  id="rate-hist-worker"
                  value={workerId}
                  onChange={(e) => {
                    setWorkerId(e.target.value);
                    const picked = workerMap.get(e.target.value);
                    if (picked) {
                      setDailyRate(String(picked.dailyRate + 40000));
                      setDailyAllowance(String(picked.dailyAllowance));
                    }
                  }}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {workers.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.employeeCode} · {w.fullName} (hiện tại {formatVnd(w.dailyRate)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="rate-hist-date" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Ngày bắt đầu hiệu lực
                </label>
                <input
                  id="rate-hist-date"
                  type="date"
                  required
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="rate-hist-daily" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Đơn giá ngày mới (VNĐ)
                  </label>
                  <input
                    id="rate-hist-daily"
                    type="number"
                    min={0}
                    step={10000}
                    required
                    value={dailyRate}
                    onChange={(e) => setDailyRate(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="rate-hist-allow" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Phụ cấp/ngày (VNĐ)
                  </label>
                  <input
                    id="rate-hist-allow"
                    type="number"
                    min={0}
                    step={5000}
                    required
                    value={dailyAllowance}
                    onChange={(e) => setDailyAllowance(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="rate-hist-ot" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Giờ gốc tăng ca riêng (VNĐ/giờ — bỏ trống nếu tự tính)
                </label>
                <input
                  id="rate-hist-ot"
                  type="number"
                  min={0}
                  step={5000}
                  value={customOtHourlyRate}
                  onChange={(e) => setCustomOtHourlyRate(e.target.value)}
                  placeholder="Để trống = Đơn giá ngày ÷ 8h"
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                />
              </div>

              <div>
                <label htmlFor="rate-hist-note" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Ghi chú quyết định
                </label>
                <input
                  id="rate-hist-note"
                  type="text"
                  maxLength={250}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Ví dụ: Nâng bậc thợ 4/7 theo đề xuất Chỉ huy trưởng"
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="min-h-[40px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  data-testid="submit-rate-history-btn"
                  className="min-h-[40px] px-4 rounded-lg bg-[#0B4A7D] text-white text-sm font-semibold hover:bg-[#083861]"
                >
                  Lưu mức đơn giá
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// TAB 3: PHỤ CẤP, THƯỞNG & TẠM ỨNG (ADJUSTMENTS LEDGER — W-09)
// ---------------------------------------------------------------------------
interface PayrollAdjustmentsTabProps {
  site: Site;
  monthKey: string;
  period: PayrollPeriodRecord;
  workers: WorkerProfile[];
  adjustments: PayrollAdjustment[];
  canManageRates: boolean;
  onAddAdjustment: (draft: {
    siteId: string;
    workerId: string;
    monthKey: string;
    type: PayrollAdjustmentType;
    title: string;
    amount: number;
    date: string;
    note?: string;
  }) => void;
  onDeleteAdjustment: (id: string) => void;
  onFeedback: (msg: string) => void;
}

export const PayrollAdjustmentsTab: React.FC<PayrollAdjustmentsTabProps> = ({
  site,
  monthKey,
  period,
  workers,
  adjustments,
  canManageRates,
  onAddAdjustment,
  onDeleteAdjustment,
  onFeedback,
}) => {
  const isLocked = period.status === 'LOCKED';
  const [workerId, setWorkerId] = useState(workers[0]?.id || '');
  const [type, setType] = useState<PayrollAdjustmentType>('ALLOWANCE');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('300000');
  const [date, setDate] = useState(`${monthKey}-20`);
  const [note, setNote] = useState('');

  const monthAdjustments = useMemo(
    () =>
      adjustments
        .filter((a) => a.siteId === site.id && a.monthKey === monthKey)
        .sort((a, b) => b.date.localeCompare(a.date)),
    [adjustments, site.id, monthKey]
  );

  const workerMap = useMemo(() => new Map(workers.map((w) => [w.id, w])), [workers]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked || !canManageRates) return;
    const trimmedTitle = title.trim();
    const parsedAmt = Math.round(Number(amount) || 0);
    if (trimmedTitle.length < 2 || parsedAmt <= 0 || !workerId) return;

    onAddAdjustment({
      siteId: site.id,
      workerId,
      monthKey,
      type,
      title: trimmedTitle,
      amount: parsedAmt,
      date: date.startsWith(monthKey) ? date : `${monthKey}-15`,
      note: note.trim() || undefined,
    });
    const w = workerMap.get(workerId);
    onFeedback(
      `Đã ghi nhận ${PAYROLL_ADJUSTMENT_LABELS[type]} (${formatVnd(parsedAmt)}) cho ${w?.fullName || workerId}.`
    );
    setTitle('');
    setNote('');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start" data-testid="payroll-adjustments-tab">
      {/* Left: Add Adjustment Form */}
      <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Thêm khoản Phụ cấp / Thưởng / Tạm ứng
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Áp dụng cho kỳ {formatMonthLabel(monthKey)} · Công trình {site.code}.
          </p>
        </div>

        {isLocked ? (
          <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
            <Lock className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Kỳ lương {formatMonthLabel(monthKey)} đã chốt (LOCKED). Mở chốt kỳ tại mục Bảng công để thêm hoặc xóa khoản điều chỉnh.
            </span>
          </div>
        ) : !canManageRates ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Bạn chỉ có quyền xem danh sách khoản điều chỉnh.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label htmlFor="adj-worker" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Công nhân
              </label>
              <select
                id="adj-worker"
                value={workerId}
                onChange={(e) => setWorkerId(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {workers.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.employeeCode} · {w.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="adj-type" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Loại khoản
                </label>
                <select
                  id="adj-type"
                  value={type}
                  onChange={(e) => setType(e.target.value as PayrollAdjustmentType)}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="ALLOWANCE">Phụ cấp khác (+)</option>
                  <option value="BONUS">Thưởng tiến độ (+)</option>
                  <option value="ADVANCE">Tạm ứng lương (-)</option>
                  <option value="DEDUCTION">Khấu trừ (-)</option>
                </select>
              </div>
              <div>
                <label htmlFor="adj-amount" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Số tiền (VNĐ)
                </label>
                <input
                  id="adj-amount"
                  type="number"
                  min={1000}
                  step={10000}
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                />
              </div>
            </div>

            <div>
              <label htmlFor="adj-title" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Nội dung khoản
              </label>
              <input
                id="adj-title"
                type="text"
                required
                minLength={2}
                maxLength={160}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ví dụ: Tạm ứng tiền ăn giữa tháng, Thưởng đổ sàn..."
                className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="adj-date" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Ngày ghi nhận
                </label>
                <input
                  id="adj-date"
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                />
              </div>
              <div>
                <label htmlFor="adj-note" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Ghi chú (tùy chọn)
                </label>
                <input
                  id="adj-note"
                  type="text"
                  maxLength={250}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Số phiếu chi..."
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
            </div>

            <button
              type="submit"
              data-testid="submit-adjustment-btn"
              disabled={title.trim().length < 2}
              className="w-full min-h-[42px] px-4 rounded-lg bg-[#0B4A7D] text-white text-sm font-semibold hover:bg-[#083861] disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Ghi nhận vào kỳ lương</span>
            </button>
          </form>
        )}
      </div>

      {/* Right: Adjustments Ledger Table */}
      <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Sổ phụ cấp, thưởng &amp; tạm ứng ({monthAdjustments.length})
          </h3>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {formatMonthLabel(monthKey)}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Ngày</th>
                <th className="py-2.5 px-3 font-semibold">Nhân sự / Nội dung</th>
                <th className="py-2.5 px-3 font-semibold">Loại</th>
                <th className="py-2.5 px-4 font-semibold text-right">Số tiền</th>
                {canManageRates && !isLocked && (
                  <th className="py-2.5 px-3 font-semibold text-right">Xóa</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {monthAdjustments.map((adj) => {
                const w = workerMap.get(adj.workerId);
                const isMinus = adj.type === 'ADVANCE' || adj.type === 'DEDUCTION';
                return (
                  <tr key={adj.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {adj.date}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-900 dark:text-white">
                        {w?.fullName || adj.workerId}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {adj.title}
                        {adj.note ? ` · ${adj.note}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-xs whitespace-nowrap">
                      <span
                        className={
                          isMinus
                            ? 'text-red-600 dark:text-red-400 font-medium'
                            : 'text-emerald-700 dark:text-emerald-400 font-medium'
                        }
                      >
                        {PAYROLL_ADJUSTMENT_LABELS[adj.type]}
                      </span>
                    </td>
                    <td
                      className={`py-2.5 px-4 font-mono tabular-nums text-right font-bold whitespace-nowrap ${
                        isMinus
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {isMinus ? `-${formatVnd(adj.amount)}` : `+${formatVnd(adj.amount)}`}
                    </td>
                    {canManageRates && !isLocked && (
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteAdjustment(adj.id);
                            onFeedback(`Đã xóa khoản "${adj.title}".`);
                          }}
                          aria-label={`Xóa khoản ${adj.title}`}
                          className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
              {monthAdjustments.length === 0 && (
                <tr>
                  <td
                    colSpan={canManageRates && !isLocked ? 5 : 4}
                    className="py-8 text-center text-sm text-slate-500 dark:text-slate-400"
                  >
                    Chưa có khoản phụ cấp, thưởng hoặc tạm ứng nào trong {formatMonthLabel(monthKey)}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
