import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  FileCheck2,
  CalendarOff,
  Timer,
  Sparkles,
  Mic,
  Image as ImageIcon,
  CheckSquare,
  Square,
  ShieldCheck,
} from 'lucide-react';
import {
  APPROVAL_STATUS_LABELS,
  ATTENDANCE_SLOT_LABELS,
  LEAVE_TYPE_LABELS,
  OT_DAY_TYPE_LABELS,
  type ApprovalWorkflowStatus,
  type AttendanceEvent,
  type ExplanationRequest,
  type HolidayRecord,
  type LeaveBalance,
  type LeaveRequest,
  type OtOrder,
  type OtOrderStatus,
  type OtRatePolicy,
  type ShiftTemplate,
  type Site,
  type WorkerProfile,
} from '../shared/types';
import {
  evaluateAttendanceDayWithWorkflow,
  getRemainingAnnualLeave,
} from '../shared/workflowEngine';
import { computeOtOrderLine } from '../shared/overtime';

interface ApprovalsCenterPanelProps {
  activeSite: Site;
  workers: WorkerProfile[];
  shift: ShiftTemplate;
  holidays: HolidayRecord[];
  attendanceEvents: AttendanceEvent[];
  explanations: ExplanationRequest[];
  leaveRequests: LeaveRequest[];
  leaveBalances: LeaveBalance[];
  otOrders: OtOrder[];
  otPolicy: OtRatePolicy;
  confirmedDayKeys: Set<string>;
  todayDateStr: string;
  canApproveL1: boolean;
  canApproveFinal: boolean;
  onDecideExplanation: (
    id: string,
    level: 'L1' | 'FINAL',
    decision: 'APPROVE' | 'REJECT',
    note: string
  ) => void;
  onBatchApproveExplanations: (ids: string[]) => void;
  onDecideLeave: (
    id: string,
    level: 'L1' | 'FINAL',
    decision: 'APPROVE' | 'REJECT',
    note: string
  ) => void;
  onBatchApproveLeaves: (ids: string[]) => void;
  onDecideOtOrder: (orderId: string, status: OtOrderStatus) => void;
  onRunAutoConfirm: (dayKeys: string[]) => void;
}

type ApprovalTab = 'explanations' | 'leaves' | 'overtime' | 'autoconfirm';

function statusTextColor(status: ApprovalWorkflowStatus): string {
  if (status === 'APPROVED_FINAL') return 'text-emerald-700 dark:text-emerald-400';
  if (status === 'APPROVED_L1') return 'text-[#0B4A7D] dark:text-sky-400';
  if (status === 'REJECTED') return 'text-red-700 dark:text-red-400';
  return 'text-amber-700 dark:text-amber-400';
}

export const ApprovalsCenterPanel: React.FC<ApprovalsCenterPanelProps> = ({
  activeSite,
  workers,
  shift,
  holidays,
  attendanceEvents,
  explanations,
  leaveRequests,
  leaveBalances,
  otOrders,
  otPolicy,
  confirmedDayKeys,
  todayDateStr,
  canApproveL1,
  canApproveFinal,
  onDecideExplanation,
  onBatchApproveExplanations,
  onDecideLeave,
  onBatchApproveLeaves,
  onDecideOtOrder,
  onRunAutoConfirm,
}) => {
  const [tab, setTab] = useState<ApprovalTab>('explanations');
  const [statusFilter, setStatusFilter] = useState<'PENDING' | 'ALL'>('PENDING');
  const [selectedExpIds, setSelectedExpIds] = useState<Set<string>>(new Set());
  const [selectedLeaveIds, setSelectedLeaveIds] = useState<Set<string>>(new Set());
  const [rejectModal, setRejectModal] = useState<{
    kind: 'explanation' | 'leave';
    id: string;
    level: 'L1' | 'FINAL';
    title: string;
  } | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);

  const siteExplanations = useMemo(
    () =>
      explanations
        .filter((e) => e.siteId === activeSite.id)
        .filter((e) =>
          statusFilter === 'PENDING'
            ? e.status === 'PENDING_L1' || e.status === 'APPROVED_L1'
            : true
        ),
    [explanations, activeSite.id, statusFilter]
  );

  const siteLeaves = useMemo(
    () =>
      leaveRequests
        .filter((l) => l.siteId === activeSite.id)
        .filter((l) =>
          statusFilter === 'PENDING'
            ? l.status === 'PENDING_L1' || l.status === 'APPROVED_L1'
            : true
        ),
    [leaveRequests, activeSite.id, statusFilter]
  );

  const siteOtOrders = useMemo(
    () =>
      otOrders
        .filter((o) => o.siteId === activeSite.id)
        .filter((o) => (statusFilter === 'PENDING' ? o.status === 'PENDING' : true)),
    [otOrders, activeSite.id, statusFilter]
  );

  // Evaluate AUTO_OK vs CONFIRMED worker-days across active site for recent dates
  const autoConfirmCandidates = useMemo(() => {
    const siteWorkers = workers.filter((w) => w.siteId === activeSite.id && w.status === 'ACTIVE');
    const candidateDates = Array.from(new Set(['2026-12-01', todayDateStr])).sort().reverse();
    const rows: Array<{
      key: string;
      worker: WorkerProfile;
      date: string;
      summary: ReturnType<typeof evaluateAttendanceDayWithWorkflow>;
    }> = [];

    for (const date of candidateDates) {
      for (const worker of siteWorkers) {
        const hasAnyEvent = attendanceEvents.some(
          (e) => e.workerId === worker.id && e.date === date
        );
        if (!hasAnyEvent) continue;
        const summary = evaluateAttendanceDayWithWorkflow({
          date,
          workerId: worker.id,
          events: attendanceEvents,
          shift,
          holidays,
          approvedExplanations: explanations,
          approvedLeaves: leaveRequests,
          approvedOtOrders: otOrders,
          confirmedDayKeys,
        });
        rows.push({ key: `${worker.id}:${date}`, worker, date, summary });
      }
    }
    return rows;
  }, [
    workers,
    activeSite.id,
    todayDateStr,
    attendanceEvents,
    shift,
    holidays,
    explanations,
    leaveRequests,
    otOrders,
    confirmedDayKeys,
  ]);

  const autoOkKeys = useMemo(
    () =>
      autoConfirmCandidates
        .filter((r) => r.summary.status === 'AUTO_OK')
        .map((r) => r.key),
    [autoConfirmCandidates]
  );

  const pendingExpCount = explanations.filter(
    (e) => e.siteId === activeSite.id && (e.status === 'PENDING_L1' || e.status === 'APPROVED_L1')
  ).length;
  const pendingLeaveCount = leaveRequests.filter(
    (l) => l.siteId === activeSite.id && (l.status === 'PENDING_L1' || l.status === 'APPROVED_L1')
  ).length;
  const pendingOtCount = otOrders.filter(
    (o) => o.siteId === activeSite.id && o.status === 'PENDING'
  ).length;

  const toggleExpSelect = (id: string) => {
    setSelectedExpIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleLeaveSelect = (id: string) => {
    setSelectedLeaveIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBatchApproveExp = () => {
    const ids = Array.from(selectedExpIds);
    if (ids.length === 0) return;
    onBatchApproveExplanations(ids);
    setSelectedExpIds(new Set());
    setFeedbackBanner(
      `Đã duyệt hàng loạt ${ids.length} đơn giải trình công — hệ thống đã tự động tính lại công ngày tương ứng.`
    );
  };

  const handleBatchApproveLv = () => {
    const ids = Array.from(selectedLeaveIds);
    if (ids.length === 0) return;
    onBatchApproveLeaves(ids);
    setSelectedLeaveIds(new Set());
    setFeedbackBanner(
      `Đã duyệt hàng loạt ${ids.length} đơn xin nghỉ — quỹ phép năm và bảng công đã được cập nhật.`
    );
  };

  const handleConfirmReject = () => {
    if (!rejectModal || rejectReason.trim().length < 3) return;
    if (rejectModal.kind === 'explanation') {
      onDecideExplanation(rejectModal.id, rejectModal.level, 'REJECT', rejectReason.trim());
    } else {
      onDecideLeave(rejectModal.id, rejectModal.level, 'REJECT', rejectReason.trim());
    }
    setFeedbackBanner(`Đã từ chối đơn với lý do: "${rejectReason.trim()}".`);
    setRejectModal(null);
    setRejectReason('');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Hàng chờ duyệt 2 cấp · {activeSite.code}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Tổ trưởng xác nhận cấp 1 → Chỉ huy trưởng duyệt cuối hoặc duyệt hàng loạt. Sau khi duyệt cuối, công ngày tự động tính lại.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 self-start">
          <button
            type="button"
            onClick={() => setStatusFilter('PENDING')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
              statusFilter === 'PENDING'
                ? 'bg-[#0B4A7D] text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            Đang chờ duyệt
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('ALL')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
              statusFilter === 'ALL'
                ? 'bg-[#0B4A7D] text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            Tất cả lịch sử
          </button>
        </div>
      </div>

      {feedbackBanner && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {feedbackBanner}
          </span>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="text-xs font-semibold hover:underline"
          >
            Đóng
          </button>
        </div>
      )}

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setTab('explanations')}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors ${
            tab === 'explanations'
              ? 'bg-[#0B4A7D] text-white'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50'
          }`}
        >
          <FileCheck2 className="w-4 h-4" />
          Giải trình công
          <span className="font-mono tabular-nums opacity-90">({pendingExpCount})</span>
        </button>

        <button
          type="button"
          onClick={() => setTab('leaves')}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors ${
            tab === 'leaves'
              ? 'bg-[#0B4A7D] text-white'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50'
          }`}
        >
          <CalendarOff className="w-4 h-4" />
          Đơn xin nghỉ
          <span className="font-mono tabular-nums opacity-90">({pendingLeaveCount})</span>
        </button>

        <button
          type="button"
          onClick={() => setTab('overtime')}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors ${
            tab === 'overtime'
              ? 'bg-[#0B4A7D] text-white'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50'
          }`}
        >
          <Timer className="w-4 h-4" />
          Lệnh tăng ca
          <span className="font-mono tabular-nums opacity-90">({pendingOtCount})</span>
        </button>

        <button
          type="button"
          onClick={() => setTab('autoconfirm')}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors ${
            tab === 'autoconfirm'
              ? 'bg-[#0B4A7D] text-white'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          Tự động xác nhận (AUTO_OK)
          <span className="font-mono tabular-nums opacity-90">({autoOkKeys.length})</span>
        </button>
      </div>

      {/* TAB 1: EXPLANATIONS */}
      {tab === 'explanations' && (
        <div className="space-y-3">
          {canApproveFinal && selectedExpIds.size > 0 && (
            <div className="rounded-xl border border-[#0B4A7D]/30 bg-[#0B4A7D]/5 dark:bg-sky-950/30 px-4 py-2.5 flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-[#0B4A7D] dark:text-sky-300">
                Đã chọn {selectedExpIds.size} đơn giải trình
              </span>
              <button
                type="button"
                onClick={handleBatchApproveExp}
                className="px-3.5 py-1.5 rounded-lg bg-[#0B4A7D] hover:bg-[#08385f] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Duyệt hàng loạt ({selectedExpIds.size})
              </button>
            </div>
          )}

          {siteExplanations.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
              Không có đơn giải trình công nào trong bộ lọc này.
            </div>
          ) : (
            <div className="space-y-3">
              {siteExplanations.map((exp) => {
                const isActionable = exp.status === 'PENDING_L1' || exp.status === 'APPROVED_L1';
                const checked = selectedExpIds.has(exp.id);
                return (
                  <div
                    key={exp.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
                      <div className="flex items-start gap-3">
                        {canApproveFinal && isActionable && (
                          <button
                            type="button"
                            onClick={() => toggleExpSelect(exp.id)}
                            aria-label={`Chọn đơn giải trình ${exp.workerName}`}
                            className="mt-0.5 text-slate-400 hover:text-[#0B4A7D]"
                          >
                            {checked ? (
                              <CheckSquare className="w-5 h-5 text-[#0B4A7D]" />
                            ) : (
                              <Square className="w-5 h-5" />
                            )}
                          </button>
                        )}
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-[#0B4A7D] dark:text-sky-400">
                              {exp.employeeCode}
                            </span>
                            <span className="font-semibold text-sm text-slate-900 dark:text-white">
                              {exp.workerName}
                            </span>
                            <span className="text-xs font-mono tabular-nums text-slate-500">
                              Ngày {exp.date}
                              {exp.missingSlot
                                ? ` · Thiếu ${ATTENDANCE_SLOT_LABELS[exp.missingSlot]} (${exp.requestedTimeStr || '—'})`
                                : ' · Bất thường vùng / vắng mặt'}
                            </span>
                          </div>
                          <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
                            {exp.reasonTemplate}
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400">{exp.detail}</p>

                          <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-500">
                            {exp.photoDataUrl && (
                              <span className="inline-flex items-center gap-1 text-[#0B4A7D] dark:text-sky-400 font-medium">
                                <ImageIcon className="w-3.5 h-3.5" />
                                Đính kèm ảnh hiện trường
                              </span>
                            )}
                            {exp.voiceNoteLabel && (
                              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                                <Mic className="w-3.5 h-3.5" />
                                {exp.voiceNoteLabel}
                              </span>
                            )}
                            <span className={`font-semibold ${statusTextColor(exp.status)}`}>
                              ● {APPROVAL_STATUS_LABELS[exp.status]}
                            </span>
                          </div>

                          {exp.level1ByName && (
                            <div className="text-[11px] text-slate-600 dark:text-slate-400 pt-1">
                              <span className="font-semibold">Cấp 1 ({exp.level1ByName}):</span>{' '}
                              {exp.level1Note || 'Đã xác nhận'}
                            </div>
                          )}
                          {exp.finalByName && exp.status === 'APPROVED_FINAL' && (
                            <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                              <span className="font-semibold">Duyệt cuối ({exp.finalByName}):</span>{' '}
                              {exp.finalNote || 'Đã phê duyệt — công ngày đã tính lại'}
                            </div>
                          )}
                          {exp.rejectReason && (
                            <div className="text-[11px] text-red-600 dark:text-red-400">
                              <span className="font-semibold">Lý do từ chối:</span> {exp.rejectReason}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Row actions */}
                      {isActionable && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {exp.status === 'PENDING_L1' && canApproveL1 && (
                            <button
                              type="button"
                              onClick={() => {
                                onDecideExplanation(
                                  exp.id,
                                  'L1',
                                  'APPROVE',
                                  'Xác nhận hiện trường (Cấp 1)'
                                );
                                setFeedbackBanner(
                                  `Đã xác nhận cấp 1 cho giải trình của ${exp.workerName}. Chuyển Chỉ huy trưởng duyệt cuối.`
                                );
                              }}
                              className="px-3 py-1.5 rounded-lg border border-[#0B4A7D] text-[#0B4A7D] dark:text-sky-400 dark:border-sky-500 text-xs font-semibold hover:bg-[#0B4A7D]/5"
                            >
                              Xác nhận cấp 1
                            </button>
                          )}
                          {canApproveFinal && (
                            <button
                              type="button"
                              onClick={() => {
                                onDecideExplanation(
                                  exp.id,
                                  'FINAL',
                                  'APPROVE',
                                  'Chỉ huy đã duyệt — tự động bổ sung mốc và tính lại công'
                                );
                                setFeedbackBanner(
                                  `Đã duyệt cuối giải trình ngày ${exp.date} của ${exp.workerName} — công ngày tự động cập nhật sang X (CONFIRMED).`
                                );
                              }}
                              className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Duyệt cuối
                            </button>
                          )}
                          {(canApproveL1 || canApproveFinal) && (
                            <button
                              type="button"
                              onClick={() =>
                                setRejectModal({
                                  kind: 'explanation',
                                  id: exp.id,
                                  level: canApproveFinal ? 'FINAL' : 'L1',
                                  title: `Giải trình ngày ${exp.date} — ${exp.workerName}`,
                                })
                              }
                              className="px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 text-xs font-semibold hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center gap-1"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Từ chối
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: LEAVE REQUESTS */}
      {tab === 'leaves' && (
        <div className="space-y-3">
          {canApproveFinal && selectedLeaveIds.size > 0 && (
            <div className="rounded-xl border border-[#0B4A7D]/30 bg-[#0B4A7D]/5 dark:bg-sky-950/30 px-4 py-2.5 flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-[#0B4A7D] dark:text-sky-300">
                Đã chọn {selectedLeaveIds.size} đơn xin nghỉ
              </span>
              <button
                type="button"
                onClick={handleBatchApproveLv}
                className="px-3.5 py-1.5 rounded-lg bg-[#0B4A7D] hover:bg-[#08385f] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Duyệt hàng loạt ({selectedLeaveIds.size})
              </button>
            </div>
          )}

          {siteLeaves.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
              Không có đơn xin nghỉ nào trong bộ lọc này.
            </div>
          ) : (
            <div className="space-y-3">
              {siteLeaves.map((lv) => {
                const isActionable = lv.status === 'PENDING_L1' || lv.status === 'APPROVED_L1';
                const checked = selectedLeaveIds.has(lv.id);
                const bal = leaveBalances.find((b) => b.workerId === lv.workerId);
                const remaining = bal ? getRemainingAnnualLeave(bal) : 12;

                return (
                  <div
                    key={lv.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
                      <div className="flex items-start gap-3">
                        {canApproveFinal && isActionable && (
                          <button
                            type="button"
                            onClick={() => toggleLeaveSelect(lv.id)}
                            aria-label={`Chọn đơn xin nghỉ ${lv.workerName}`}
                            className="mt-0.5 text-slate-400 hover:text-[#0B4A7D]"
                          >
                            {checked ? (
                              <CheckSquare className="w-5 h-5 text-[#0B4A7D]" />
                            ) : (
                              <Square className="w-5 h-5" />
                            )}
                          </button>
                        )}
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-[#0B4A7D] dark:text-sky-400">
                              {lv.employeeCode}
                            </span>
                            <span className="font-semibold text-sm text-slate-900 dark:text-white">
                              {lv.workerName}
                            </span>
                            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                              {LEAVE_TYPE_LABELS[lv.leaveType]}
                            </span>
                          </div>
                          <div className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            Từ {lv.fromDate} đến {lv.toDate} ·{' '}
                            <span className="font-bold">{lv.totalDays} ngày</span>
                            {lv.halfDay && lv.halfDay !== 'FULL'
                              ? ` (Buổi ${lv.halfDay === 'AM' ? 'sáng' : 'chiều'})`
                              : ''}{' '}
                            · Quỹ phép còn: <span className="font-semibold">{remaining} ngày</span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400">
                            Lý do: {lv.reason}
                          </p>
                          <div className={`text-[11px] font-semibold ${statusTextColor(lv.status)}`}>
                            ● {APPROVAL_STATUS_LABELS[lv.status]}
                          </div>
                          {lv.level1ByName && (
                            <div className="text-[11px] text-slate-500">
                              Cấp 1 ({lv.level1ByName}): {lv.level1Note || 'Đã xác nhận'}
                            </div>
                          )}
                          {lv.rejectReason && (
                            <div className="text-[11px] text-red-600 dark:text-red-400">
                              Từ chối: {lv.rejectReason}
                            </div>
                          )}
                        </div>
                      </div>

                      {isActionable && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {lv.status === 'PENDING_L1' && canApproveL1 && (
                            <button
                              type="button"
                              onClick={() => {
                                onDecideLeave(lv.id, 'L1', 'APPROVE', 'Tổ trưởng đã sắp xếp nhân sự thay thế');
                                setFeedbackBanner(`Đã xác nhận cấp 1 đơn nghỉ của ${lv.workerName}.`);
                              }}
                              className="px-3 py-1.5 rounded-lg border border-[#0B4A7D] text-[#0B4A7D] dark:text-sky-400 dark:border-sky-500 text-xs font-semibold hover:bg-[#0B4A7D]/5"
                            >
                              Xác nhận cấp 1
                            </button>
                          )}
                          {canApproveFinal && (
                            <button
                              type="button"
                              onClick={() => {
                                onDecideLeave(lv.id, 'FINAL', 'APPROVE', 'Chỉ huy trưởng đã duyệt đơn nghỉ');
                                setFeedbackBanner(
                                  `Đã duyệt cuối đơn xin nghỉ của ${lv.workerName} (${lv.totalDays} ngày).`
                                );
                              }}
                              className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Duyệt cuối
                            </button>
                          )}
                          {(canApproveL1 || canApproveFinal) && (
                            <button
                              type="button"
                              onClick={() =>
                                setRejectModal({
                                  kind: 'leave',
                                  id: lv.id,
                                  level: canApproveFinal ? 'FINAL' : 'L1',
                                  title: `Đơn xin nghỉ ${lv.fromDate} — ${lv.workerName}`,
                                })
                              }
                              className="px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 text-xs font-semibold hover:bg-red-50 dark:hover:bg-red-950/40"
                            >
                              Từ chối
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: OVERTIME ORDERS */}
      {tab === 'overtime' && (
        <div className="space-y-3">
          {siteOtOrders.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
              Không có lệnh tăng ca nào trong bộ lọc hiện tại.
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">Nhân sự</th>
                    <th className="py-2.5 px-3 font-semibold">Ngày & Khung giờ</th>
                    <th className="py-2.5 px-3 font-semibold">Hệ số & Thành tiền</th>
                    <th className="py-2.5 px-3 font-semibold">Lý do</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {siteOtOrders.map((ord) => {
                    const w = workers.find((x) => x.id === ord.workerId);
                    const metrics = w ? computeOtOrderLine(ord, w, otPolicy) : null;
                    return (
                      <tr key={ord.id}>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {w?.fullName || ord.workerId}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {w?.employeeCode}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums">
                          <div>{ord.date}</div>
                          <div className="text-slate-500">
                            {ord.fromTime} – {ord.toTime} ({metrics?.roundedHours || 0}h)
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums">
                          <div className="text-slate-700 dark:text-slate-300">
                            {OT_DAY_TYPE_LABELS[ord.dayType]} ({Math.round((metrics?.multiplier || 1.5) * 100)}%)
                          </div>
                          <div className="font-bold text-[#0B4A7D] dark:text-sky-400">
                            {(metrics?.amount || 0).toLocaleString('vi-VN')} đ
                          </div>
                        </td>
                        <td className="py-3 px-3 text-slate-600 dark:text-slate-400 max-w-xs">
                          {ord.reason}
                        </td>
                        <td className="py-3 px-3 text-right">
                          {ord.status === 'PENDING' && canApproveFinal ? (
                            <div className="inline-flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  onDecideOtOrder(ord.id, 'APPROVED');
                                  setFeedbackBanner(`Đã duyệt lệnh tăng ca của ${w?.fullName || ord.workerId}.`);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                              >
                                Duyệt
                              </button>
                              <button
                                type="button"
                                onClick={() => onDecideOtOrder(ord.id, 'REJECTED')}
                                className="px-2.5 py-1 rounded-lg border border-red-200 text-red-600 font-semibold hover:bg-red-50"
                              >
                                Từ chối
                              </button>
                            </div>
                          ) : (
                            <span
                              className={`font-semibold ${
                                ord.status === 'APPROVED'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : ord.status === 'REJECTED'
                                  ? 'text-red-600'
                                  : 'text-amber-700'
                              }`}
                            >
                              {ord.status === 'APPROVED'
                                ? 'Đã duyệt'
                                : ord.status === 'REJECTED'
                                ? 'Từ chối'
                                : 'Chờ duyệt'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: AUTO-CONFIRM ENGINE (AUTO_OK -> CONFIRMED) */}
      {tab === 'autoconfirm' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                Tự động xác nhận công đủ điều kiện (AUTO_OK → CONFIRMED)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Các ngày đã đủ 4 mốc chấm trong vùng ranh giới, không thiếu mốc, không có đơn giải trình chờ sẽ được chuyển sang CONFIRMED để sẵn sàng chốt lương.
              </p>
            </div>
            <button
              type="button"
              disabled={!canApproveFinal || autoOkKeys.length === 0}
              onClick={() => {
                onRunAutoConfirm(autoOkKeys);
                setFeedbackBanner(
                  `Đã tự động xác nhận ${autoOkKeys.length} ngày công từ AUTO_OK sang CONFIRMED.`
                );
              }}
              className="px-4 py-2 rounded-lg bg-[#0B4A7D] hover:bg-[#08385f] disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-2 shrink-0"
            >
              <Sparkles className="w-4 h-4" />
              Chạy xác nhận tự động ({autoOkKeys.length} ngày)
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-3 font-semibold">Ngày</th>
                  <th className="py-2.5 px-3 font-semibold">Nhân sự</th>
                  <th className="py-2.5 px-3 font-semibold">4 mốc thực tế</th>
                  <th className="py-2.5 px-3 font-semibold">Ký hiệu & Công</th>
                  <th className="py-2.5 px-3 font-semibold">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {autoConfirmCandidates.map((row) => (
                  <tr key={row.key}>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {row.date}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {row.worker.fullName}
                      </span>{' '}
                      <span className="font-mono text-[11px] text-slate-400">
                        {row.worker.employeeCode}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
                      {row.summary.slots.AM_IN?.timeStr || '—'} ·{' '}
                      {row.summary.slots.AM_OUT?.timeStr || '—'} |{' '}
                      {row.summary.slots.PM_IN?.timeStr || '—'} ·{' '}
                      {row.summary.slots.PM_OUT?.timeStr || '—'}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                      {row.summary.symbol} ({row.summary.workUnits} công)
                    </td>
                    <td className="py-2.5 px-3">
                      {row.summary.status === 'CONFIRMED' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          CONFIRMED
                        </span>
                      ) : row.summary.status === 'AUTO_OK' ? (
                        <span className="inline-flex items-center gap-1 text-[#0B4A7D] dark:text-sky-400 font-semibold">
                          <Clock className="w-3.5 h-3.5" />
                          AUTO_OK (Đủ điều kiện)
                        </span>
                      ) : (
                        <span className="text-amber-700 dark:text-amber-400 font-semibold">
                          NEED_EXPLAIN
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Từ chối đơn · {rejectModal.title}
            </h3>
            <p className="text-xs text-slate-500">
              Bắt buộc nhập lý do từ chối để thông báo rõ ràng tới công nhân và lưu nhật ký kiểm toán.
            </p>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Ví dụ: Không có mặt tại hiện trường trong khung giờ khai báo..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setRejectModal(null);
                  setRejectReason('');
                }}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={rejectReason.trim().length < 3}
                onClick={handleConfirmReject}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-45 text-white text-xs font-semibold"
              >
                Xác nhận từ chối
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
