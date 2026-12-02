import React, { useMemo, useState } from 'react';
import {
  Bell,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  FileText,
  MapPin,
  Mic,
  Send,
  ShieldCheck,
  Users,
  X,
  XCircle,
  AlertCircle,
} from 'lucide-react';
import {
  APPROVAL_STATUS_LABELS,
  ATTENDANCE_SLOT_LABELS,
  EXPLANATION_REASON_TEMPLATES,
  LEAVE_TYPE_LABELS,
  LIVE_PRESENCE_LABELS,
  type AppNotification,
  type AttendanceEvent,
  type AttendanceSlot,
  type ExplanationCategory,
  type ExplanationRequest,
  type LeaveBalance,
  type LeaveRequest,
  type LeaveType,
  type Site,
  type SiteZone,
  type Team,
  type UserRole,
  type WorkerLocationPin,
  type WorkerProfile,
} from '../shared/types';
import {
  buildEffectiveSiteLivePins,
  calculateLeaveDays,
  getRemainingAnnualLeave,
  summarizeLivePresence,
  validateLeaveAgainstBalance,
} from '../shared/workflowEngine';
import { SiteMapView, type MapMarkerPoint } from './SiteMapView';

// ---------------------------------------------------------------------------
// 1. Mobile Requests Tab (M-09 Explanation + M-10 Leave Request & Balance)
// ---------------------------------------------------------------------------
interface MobileRequestsTabProps {
  worker: WorkerProfile;
  site: Site;
  todayDateStr: string;
  explanations: ExplanationRequest[];
  leaveRequests: LeaveRequest[];
  leaveBalance: LeaveBalance;
  prefillExplain?: { date: string; slot?: AttendanceSlot } | null;
  onClearPrefillExplain: () => void;
  onSubmitExplanation: (draft: {
    date: string;
    category: ExplanationCategory;
    missingSlot?: AttendanceSlot;
    requestedTimeStr?: string;
    reasonTemplate: string;
    detail: string;
    photoAttached: boolean;
    voiceNoteLabel?: string;
  }) => void;
  onSubmitLeaveRequest: (draft: {
    leaveType: LeaveType;
    fromDate: string;
    toDate: string;
    halfDay: 'FULL' | 'AM' | 'PM';
    reason: string;
  }) => { ok: boolean; error?: string };
}

export const MobileRequestsTab: React.FC<MobileRequestsTabProps> = ({
  worker,
  site,
  todayDateStr,
  explanations,
  leaveRequests,
  leaveBalance,
  prefillExplain,
  onClearPrefillExplain,
  onSubmitExplanation,
  onSubmitLeaveRequest,
}) => {
  const [openForm, setOpenForm] = useState<'NONE' | 'EXPLAIN' | 'LEAVE'>(
    prefillExplain ? 'EXPLAIN' : 'NONE'
  );

  // Sync if parent prefilled a day from the Calendar tab
  React.useEffect(() => {
    if (prefillExplain) {
      setExpDate(prefillExplain.date);
      setExpSlot(prefillExplain.slot || 'PM_OUT');
      setOpenForm('EXPLAIN');
    }
  }, [prefillExplain]);

  // Explanation form state (M-09)
  const [expDate, setExpDate] = useState(prefillExplain?.date || '2026-12-01');
  const [expCategory, setExpCategory] = useState<ExplanationCategory>(
    EXPLANATION_REASON_TEMPLATES[0].category
  );
  const [expSlot, setExpSlot] = useState<AttendanceSlot>(prefillExplain?.slot || 'PM_OUT');
  const [expTime, setExpTime] = useState('17:00');
  const [expTemplate, setExpTemplate] = useState<string>(EXPLANATION_REASON_TEMPLATES[0].label);
  const [expDetail, setExpDetail] = useState('');
  const [expPhotoAttached, setExpPhotoAttached] = useState(false);
  const [expVoiceAttached, setExpVoiceAttached] = useState(false);
  const [formMsg, setFormMsg] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null);

  // Leave request form state (M-10)
  const [leaveType, setLeaveType] = useState<LeaveType>('ANNUAL_PAID');
  const [leaveFrom, setLeaveFrom] = useState('2026-12-08');
  const [leaveTo, setLeaveTo] = useState('2026-12-08');
  const [leaveHalf, setLeaveHalf] = useState<'FULL' | 'AM' | 'PM'>('FULL');
  const [leaveReason, setLeaveReason] = useState('');

  const remainingLeave = getRemainingAnnualLeave(leaveBalance);
  const requestedLeaveDays = calculateLeaveDays(leaveFrom, leaveTo, leaveHalf);
  const leaveValidation = validateLeaveAgainstBalance(leaveType, requestedLeaveDays, leaveBalance);

  const myExplanations = useMemo(
    () =>
      explanations
        .filter((e) => e.workerId === worker.id)
        .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso)),
    [explanations, worker.id]
  );

  const myLeaves = useMemo(
    () =>
      leaveRequests
        .filter((l) => l.workerId === worker.id)
        .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso)),
    [leaveRequests, worker.id]
  );

  const handleExplainSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormMsg(null);
    const detailText = expDetail.trim() || `${expTemplate} tại ${site.code} ngày ${expDate}.`;
    onSubmitExplanation({
      date: expDate,
      category: expCategory,
      missingSlot: expSlot,
      requestedTimeStr: expTime,
      reasonTemplate: expTemplate,
      detail: detailText,
      photoAttached: expPhotoAttached,
      voiceNoteLabel: expVoiceAttached ? 'Ghi âm hiện trường (00:12)' : undefined,
    });
    setFormMsg({
      tone: 'ok',
      text: `Đã gửi đơn giải trình ngày ${expDate}. Đang chờ Tổ trưởng xác nhận Cấp 1.`,
    });
    setExpDetail('');
    setExpPhotoAttached(false);
    setExpVoiceAttached(false);
    onClearPrefillExplain();
    setOpenForm('NONE');
  };

  const handleLeaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormMsg(null);
    if (!leaveValidation.ok) {
      setFormMsg({ tone: 'error', text: leaveValidation.error || 'Đơn xin nghỉ không hợp lệ.' });
      return;
    }
    if (leaveReason.trim().length < 4) {
      setFormMsg({ tone: 'error', text: 'Vui lòng nhập lý do xin nghỉ ngắn gọn.' });
      return;
    }
    const res = onSubmitLeaveRequest({
      leaveType,
      fromDate: leaveFrom,
      toDate: leaveTo,
      halfDay: leaveFrom === leaveTo ? leaveHalf : 'FULL',
      reason: leaveReason.trim(),
    });
    if (!res.ok) {
      setFormMsg({ tone: 'error', text: res.error || 'Không thể tạo đơn xin nghỉ.' });
      return;
    }
    setFormMsg({
      tone: 'ok',
      text: `Đã gửi đơn ${LEAVE_TYPE_LABELS[leaveType]} (${requestedLeaveDays} ngày). Đang chờ Tổ trưởng xác nhận Cấp 1.`,
    });
    setLeaveReason('');
    setOpenForm('NONE');
  };

  return (
    <section aria-label="Đơn từ" className="space-y-4">
      {/* Annual Leave Balance Tracker (M-10) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Quỹ phép năm {leaveBalance.year} của tôi
          </p>
          <p
            data-testid="mobile-leave-balance"
            className="mt-1 font-mono tabular-nums text-xl font-bold text-[#0B4A7D] dark:text-sky-300"
          >
            Còn {remainingLeave} / {leaveBalance.annualEntitlementDays} ngày
          </p>
        </div>
        <div className="text-right text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
          <p>Đã dùng: {leaveBalance.usedDays} ngày</p>
          {leaveBalance.pendingDays > 0 && (
            <p className="text-amber-700 dark:text-amber-400 font-semibold">
              Chờ duyệt: {leaveBalance.pendingDays} ngày
            </p>
          )}
        </div>
      </div>

      {/* Primary 60px Glove-Friendly CTAs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          data-testid="open-explain-form-btn"
          onClick={() => {
            setFormMsg(null);
            setOpenForm(openForm === 'EXPLAIN' ? 'NONE' : 'EXPLAIN');
          }}
          className="min-h-[60px] px-5 rounded-2xl bg-[#0B4A7D] text-white text-base font-bold hover:bg-[#083861] transition-colors flex items-center justify-center gap-2"
        >
          <FileText className="w-5 h-5" />
          <span>Giải trình công</span>
        </button>
        <button
          type="button"
          data-testid="open-leave-form-btn"
          onClick={() => {
            setFormMsg(null);
            setOpenForm(openForm === 'LEAVE' ? 'NONE' : 'LEAVE');
          }}
          className="min-h-[60px] px-5 rounded-2xl border-2 border-[#0B4A7D] text-[#0B4A7D] dark:text-sky-300 dark:border-sky-400 text-base font-bold hover:bg-[#EBF4FB] dark:hover:bg-[#0B4A7D]/20 transition-colors flex items-center justify-center gap-2"
        >
          <Calendar className="w-5 h-5" />
          <span>Tạo đơn xin nghỉ</span>
        </button>
      </div>

      {formMsg && (
        <div
          role="status"
          data-testid="requests-form-msg"
          className={`p-3.5 rounded-xl border text-sm flex items-start gap-2 ${
            formMsg.tone === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/35 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
          }`}
        >
          {formMsg.tone === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{formMsg.text}</span>
        </div>
      )}

      {/* M-09 EXPLANATION FORM */}
      {openForm === 'EXPLAIN' && (
        <form
          onSubmit={handleExplainSubmit}
          data-testid="explanation-request-form"
          className="bg-white dark:bg-slate-900 border-2 border-[#0B4A7D]/40 dark:border-sky-500/40 rounded-2xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Đơn giải trình công thiếu mốc (M-09)
            </h3>
            <button
              type="button"
              onClick={() => {
                setOpenForm('NONE');
                onClearPrefillExplain();
              }}
              aria-label="Đóng biểu mẫu giải trình"
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="exp-date" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Ngày cần giải trình
              </label>
              <input
                id="exp-date"
                type="date"
                max={todayDateStr}
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                required
                className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="exp-cat" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Loại phát sinh
              </label>
              <select
                id="exp-cat"
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value as ExplanationCategory)}
                className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="FORGOT_PUNCH">Quên / Thiếu mốc chấm công</option>
                <option value="GPS_SIGNAL_LOSS">Khu vực hầm / mất sóng GPS</option>
                <option value="OUTSIDE_ERRAND">Ra ngoài công tác / mua vật tư</option>
                <option value="DEVICE_ISSUE">Hết pin / lỗi thiết bị</option>
                <option value="WEATHER_SAFETY">Mưa lớn / sơ tán an toàn</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="exp-slot" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Mốc cần bổ sung / giải trình
              </label>
              <select
                id="exp-slot"
                value={expSlot}
                onChange={(e) => setExpSlot(e.target.value as AttendanceSlot)}
                className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {(['AM_IN', 'AM_OUT', 'PM_IN', 'PM_OUT'] as AttendanceSlot[]).map((s) => (
                  <option key={s} value={s}>
                    {ATTENDANCE_SLOT_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="exp-time" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Giờ thực tế đề nghị
              </label>
              <input
                id="exp-time"
                type="time"
                value={expTime}
                onChange={(e) => setExpTime(e.target.value)}
                className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
              />
            </div>
          </div>

          {/* 1-tap preset reason buttons */}
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Chọn nhanh lý do có sẵn (1 chạm)
            </p>
            <div className="flex flex-wrap gap-2">
              {EXPLANATION_REASON_TEMPLATES.map((tpl) => {
                const active = expTemplate === tpl.label;
                return (
                  <button
                    key={tpl.category}
                    type="button"
                    onClick={() => {
                      setExpCategory(tpl.category);
                      setExpTemplate(tpl.label);
                    }}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium border text-left transition-colors ${
                      active
                        ? 'bg-[#0B4A7D] text-white border-[#0B4A7D]'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {tpl.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="exp-detail" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Mô tả chi tiết hiện trường (không bắt buộc)
            </label>
            <textarea
              id="exp-detail"
              rows={2}
              value={expDetail}
              onChange={(e) => setExpDetail(e.target.value)}
              placeholder="Ví dụ: Đang đổ bê tông dầm sàn tầng 5 cùng tổ thép đến 17:15..."
              className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          {/* 1-tap photo & voice attachments */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setExpPhotoAttached((v) => !v)}
              className={`min-h-[46px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                expPhotoAttached
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Camera className="w-4 h-4 shrink-0" />
              <span>{expPhotoAttached ? 'Đã chụp ảnh hiện trường' : 'Đính kèm ảnh'}</span>
            </button>
            <button
              type="button"
              onClick={() => setExpVoiceAttached((v) => !v)}
              className={`min-h-[46px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                expVoiceAttached
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Mic className="w-4 h-4 shrink-0" />
              <span>{expVoiceAttached ? 'Đã ghi âm 00:12' : 'Ghi âm giọng nói'}</span>
            </button>
          </div>

          <button
            type="submit"
            data-testid="submit-explanation-btn"
            className="w-full min-h-[54px] rounded-xl bg-[#0B4A7D] text-white text-base font-bold hover:bg-[#083861] inline-flex items-center justify-center gap-2"
          >
            <Send className="w-4 h-4" />
            <span>Gửi đơn giải trình (Cấp 1 → Duyệt cuối)</span>
          </button>
        </form>
      )}

      {/* M-10 LEAVE REQUEST FORM */}
      {openForm === 'LEAVE' && (
        <form
          onSubmit={handleLeaveSubmit}
          data-testid="leave-request-form"
          className="bg-white dark:bg-slate-900 border-2 border-[#0B4A7D]/40 dark:border-sky-500/40 rounded-2xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Đơn xin nghỉ phép (M-10)
            </h3>
            <button
              type="button"
              onClick={() => setOpenForm('NONE')}
              aria-label="Đóng biểu mẫu xin nghỉ"
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div>
            <label htmlFor="leave-type" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Loại nghỉ
            </label>
            <select
              id="leave-type"
              value={leaveType}
              onChange={(e) => setLeaveType(e.target.value as LeaveType)}
              className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              {(Object.keys(LEAVE_TYPE_LABELS) as LeaveType[]).map((t) => (
                <option key={t} value={t}>
                  {LEAVE_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="leave-from" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Từ ngày
              </label>
              <input
                id="leave-from"
                type="date"
                value={leaveFrom}
                onChange={(e) => {
                  setLeaveFrom(e.target.value);
                  if (e.target.value > leaveTo) setLeaveTo(e.target.value);
                }}
                required
                className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="leave-to" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Đến ngày
              </label>
              <input
                id="leave-to"
                type="date"
                min={leaveFrom}
                value={leaveTo}
                onChange={(e) => setLeaveTo(e.target.value)}
                required
                className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
              />
            </div>
          </div>

          {leaveFrom === leaveTo && (
            <div className="grid grid-cols-3 gap-2">
              {([
                { id: 'FULL', label: 'Cả ngày (1,0)' },
                { id: 'AM', label: 'Ca sáng (0,5)' },
                { id: 'PM', label: 'Ca chiều (0,5)' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLeaveHalf(opt.id)}
                  className={`min-h-[42px] px-2 rounded-xl border text-xs font-semibold ${
                    leaveHalf === opt.id
                      ? 'bg-[#0B4A7D] text-white border-[#0B4A7D]'
                      : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs flex items-center justify-between gap-2">
            <span>Số ngày nghỉ đăng ký:</span>
            <strong className="font-mono tabular-nums text-sm text-[#0B4A7D] dark:text-sky-300">
              {requestedLeaveDays} ngày
            </strong>
          </div>

          {!leaveValidation.ok && (
            <p className="text-xs text-red-600 dark:text-red-400 font-medium">
              {leaveValidation.error}
            </p>
          )}

          <div>
            <label htmlFor="leave-reason" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Lý do xin nghỉ
            </label>
            <textarea
              id="leave-reason"
              rows={2}
              required
              value={leaveReason}
              onChange={(e) => setLeaveReason(e.target.value)}
              placeholder="Ví dụ: Về quê làm giấy tờ gia đình / Khám sức khỏe định kỳ..."
              className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <button
            type="submit"
            data-testid="submit-leave-btn"
            disabled={!leaveValidation.ok}
            className="w-full min-h-[54px] rounded-xl bg-[#0B4A7D] text-white text-base font-bold hover:bg-[#083861] disabled:opacity-50 inline-flex items-center justify-center gap-2"
          >
            <Send className="w-4 h-4" />
            <span>Gửi đơn xin nghỉ</span>
          </button>
        </form>
      )}

      {/* Worker's Submitted Explanations & Leave Requests List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <h3 className="text-base font-bold text-slate-900 dark:text-white">
          Đơn đã gửi của tôi ({myExplanations.length + myLeaves.length})
        </h3>

        {myExplanations.length === 0 && myLeaves.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400 py-3 text-center">
            Chưa có đơn nào. Hạn gửi giải trình là 3 ngày kể từ ngày phát sinh.
          </p>
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {myExplanations.map((exp) => (
              <li key={exp.id} data-testid={`my-exp-item-${exp.date}`} className="py-3.5 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      Giải trình · <span className="font-mono tabular-nums">{exp.date}</span>
                      {exp.missingSlot ? ` (${ATTENDANCE_SLOT_LABELS[exp.missingSlot]})` : ''}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                      {exp.reasonTemplate} — {exp.detail}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                      exp.status === 'APPROVED_FINAL'
                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                        : exp.status === 'REJECTED'
                        ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                        : exp.status === 'APPROVED_L1'
                        ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300'
                        : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {APPROVAL_STATUS_LABELS[exp.status]}
                  </span>
                </div>

                {/* 2-step progress trace */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className={exp.level1ByName ? 'text-emerald-700 dark:text-emerald-400 font-medium' : ''}>
                    1. Tổ trưởng: {exp.level1ByName ? `Đã xác nhận (${exp.level1ByName})` : 'Đang chờ'}
                  </span>
                  <span className={exp.finalByName ? 'text-emerald-700 dark:text-emerald-400 font-medium' : ''}>
                    2. Chỉ huy: {exp.finalByName ? `${exp.status === 'REJECTED' ? 'Từ chối' : 'Đã duyệt'} (${exp.finalByName})` : 'Đang chờ'}
                  </span>
                </div>
                {exp.rejectReason && (
                  <p className="text-xs text-red-600 dark:text-red-400">
                    Lý do từ chối: {exp.rejectReason}
                  </p>
                )}
              </li>
            ))}

            {myLeaves.map((lv) => (
              <li key={lv.id} data-testid={`my-leave-item-${lv.fromDate}`} className="py-3.5 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {LEAVE_TYPE_LABELS[lv.leaveType]} ·{' '}
                      <span className="font-mono tabular-nums">
                        {lv.fromDate === lv.toDate ? lv.fromDate : `${lv.fromDate} → ${lv.toDate}`}
                      </span>{' '}
                      ({lv.totalDays} ngày)
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{lv.reason}</p>
                  </div>
                  <span
                    className={`shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                      lv.status === 'APPROVED_FINAL'
                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                        : lv.status === 'REJECTED'
                        ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                        : lv.status === 'APPROVED_L1'
                        ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300'
                        : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {APPROVAL_STATUS_LABELS[lv.status]}
                  </span>
                </div>
                {lv.rejectReason && (
                  <p className="text-xs text-red-600 dark:text-red-400">
                    Lý do từ chối: {lv.rejectReason}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};

// ---------------------------------------------------------------------------
// 2. Mobile Team Live Map (M-18) & Level-1 Approval Queue (M-13)
// ---------------------------------------------------------------------------
interface MobileTeamLiveTabProps {
  currentUserRole: UserRole;
  site: Site;
  siteZone: SiteZone;
  myTeam?: Team;
  teamRoster: WorkerProfile[];
  workerLocations: WorkerLocationPin[];
  todayEvents: AttendanceEvent[];
  explanations: ExplanationRequest[];
  leaveRequests: LeaveRequest[];
  onDecideExplanation: (
    id: string,
    level: 'L1' | 'FINAL',
    decision: 'APPROVE' | 'REJECT',
    note: string
  ) => void;
  onDecideLeave: (
    id: string,
    level: 'L1' | 'FINAL',
    decision: 'APPROVE' | 'REJECT',
    note: string
  ) => void;
}

export const MobileTeamLiveTab: React.FC<MobileTeamLiveTabProps> = ({
  currentUserRole,
  site,
  siteZone,
  myTeam,
  teamRoster,
  workerLocations,
  todayEvents,
  explanations,
  leaveRequests,
  onDecideExplanation,
  onDecideLeave,
}) => {
  const [rejectTarget, setRejectTarget] = useState<{
    kind: 'EXPLAIN' | 'LEAVE';
    id: string;
    label: string;
  } | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const teamPins = useMemo(
    () =>
      buildEffectiveSiteLivePins({
        siteWorkers: teamRoster,
        storedLocations: workerLocations,
        zone: siteZone,
        todayEvents,
      }),
    [teamRoster, workerLocations, siteZone, todayEvents]
  );

  const summary = useMemo(() => summarizeLivePresence(teamPins), [teamPins]);

  const mapMarkers: MapMarkerPoint[] = useMemo(
    () =>
      teamPins
        .filter((p) => p.presenceState !== 'NOT_ARRIVED')
        .map((p) => ({
          id: p.workerId,
          lat: p.lat,
          lng: p.lng,
          label: `${p.workerName} · ${LIVE_PRESENCE_LABELS[p.presenceState]}`,
          status:
            p.presenceState === 'IN_ZONE'
              ? 'INSIDE'
              : p.presenceState === 'TOLERANCE'
              ? 'TOLERANCE'
              : p.presenceState === 'GPS_LOST'
              ? 'GPS_LOST'
              : 'OUTSIDE',
        })),
    [teamPins]
  );

  const rosterIds = useMemo(() => new Set(teamRoster.map((w) => w.id)), [teamRoster]);
  const pendingL1Explanations = useMemo(
    () =>
      explanations.filter(
        (e) =>
          e.status === 'PENDING_L1' &&
          (currentUserRole === 'ADMIN' ||
            currentUserRole === 'COMMANDER' ||
            rosterIds.has(e.workerId) ||
            e.teamId === myTeam?.id)
      ),
    [explanations, currentUserRole, rosterIds, myTeam?.id]
  );

  const pendingL1Leaves = useMemo(
    () =>
      leaveRequests.filter(
        (l) =>
          l.status === 'PENDING_L1' &&
          (currentUserRole === 'ADMIN' ||
            currentUserRole === 'COMMANDER' ||
            rosterIds.has(l.workerId) ||
            l.teamId === myTeam?.id)
      ),
    [leaveRequests, currentUserRole, rosterIds, myTeam?.id]
  );

  const totalPendingL1 = pendingL1Explanations.length + pendingL1Leaves.length;

  const confirmReject = () => {
    if (!rejectTarget || rejectReason.trim().length < 3) return;
    if (rejectTarget.kind === 'EXPLAIN') {
      onDecideExplanation(rejectTarget.id, 'L1', 'REJECT', rejectReason.trim());
    } else {
      onDecideLeave(rejectTarget.id, 'L1', 'REJECT', rejectReason.trim());
    }
    setRejectTarget(null);
    setRejectReason('');
  };

  return (
    <section aria-label="Tổ của tôi" className="space-y-4">
      {/* Level-1 Approval Queue (M-13) */}
      <div
        data-testid="mobile-l1-approval-queue"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#0B4A7D] dark:text-sky-400" />
            <span>Xác nhận cấp 1 của Tổ ({totalPendingL1})</span>
          </h2>
        </div>

        {totalPendingL1 === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400 py-2">
            Không có đơn nào của tổ đang chờ xác nhận cấp 1.
          </p>
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {pendingL1Explanations.map((exp) => (
              <li
                key={exp.id}
                data-testid={`l1-exp-card-${exp.id}`}
                className="py-3.5 space-y-2.5"
              >
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {exp.workerName}{' '}
                    <span className="font-mono text-xs font-normal text-slate-500">
                      ({exp.employeeCode})
                    </span>
                  </p>
                  <p className="text-xs font-semibold text-[#0B4A7D] dark:text-sky-300 mt-0.5">
                    Giải trình ngày {exp.date}
                    {exp.missingSlot ? ` · Thiếu ${ATTENDANCE_SLOT_LABELS[exp.missingSlot]}` : ''}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                    {exp.reasonTemplate}: {exp.detail}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid={`l1-approve-exp-${exp.id}`}
                    onClick={() =>
                      onDecideExplanation(
                        exp.id,
                        'L1',
                        'APPROVE',
                        'Tổ trưởng xác nhận công nhân có mặt thi công thực tế'
                      )
                    }
                    className="min-h-[44px] px-3 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 inline-flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Xác nhận cấp 1</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setRejectTarget({
                        kind: 'EXPLAIN',
                        id: exp.id,
                        label: `Giải trình của ${exp.workerName} (${exp.date})`,
                      })
                    }
                    className="min-h-[44px] px-3 rounded-xl border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 text-xs font-bold hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center justify-center gap-1.5"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>Từ chối</span>
                  </button>
                </div>
              </li>
            ))}

            {pendingL1Leaves.map((lv) => (
              <li
                key={lv.id}
                data-testid={`l1-leave-card-${lv.id}`}
                className="py-3.5 space-y-2.5"
              >
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {lv.workerName}{' '}
                    <span className="font-mono text-xs font-normal text-slate-500">
                      ({lv.employeeCode})
                    </span>
                  </p>
                  <p className="text-xs font-semibold text-[#0B4A7D] dark:text-sky-300 mt-0.5">
                    {LEAVE_TYPE_LABELS[lv.leaveType]} · {lv.fromDate}
                    {lv.toDate !== lv.fromDate ? ` → ${lv.toDate}` : ''} ({lv.totalDays} ngày)
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{lv.reason}</p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid={`l1-approve-leave-${lv.id}`}
                    onClick={() =>
                      onDecideLeave(lv.id, 'L1', 'APPROVE', 'Tổ trưởng đã bố trí người thay thế')
                    }
                    className="min-h-[44px] px-3 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 inline-flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Xác nhận cấp 1</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setRejectTarget({
                        kind: 'LEAVE',
                        id: lv.id,
                        label: `Đơn nghỉ của ${lv.workerName} (${lv.fromDate})`,
                      })
                    }
                    className="min-h-[44px] px-3 rounded-xl border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 text-xs font-bold hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center justify-center gap-1.5"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>Từ chối</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Team Live Map (M-18) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <MapPin className="w-4 h-4 text-[#0B4A7D] dark:text-sky-400" />
            <span>
              Bản đồ tổ đội (M-18) ·{' '}
              {currentUserRole === 'ADMIN' || currentUserRole === 'COMMANDER'
                ? site.code
                : myTeam?.name || 'Tổ của tôi'}
            </span>
          </h3>
        </div>

        <div className="grid grid-cols-4 gap-2 text-center">
          <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/35">
            <p className="font-mono tabular-nums text-base font-bold text-emerald-700 dark:text-emerald-300">
              {summary.presentTotal}
            </p>
            <p className="text-[10px] text-emerald-800 dark:text-emerald-400">Trong vùng</p>
          </div>
          <div className="p-2 rounded-xl bg-red-50 dark:bg-red-950/35">
            <p className="font-mono tabular-nums text-base font-bold text-red-700 dark:text-red-300">
              {summary.outOfZone}
            </p>
            <p className="text-[10px] text-red-800 dark:text-red-400">Ngoài vùng</p>
          </div>
          <div className="p-2 rounded-xl bg-purple-50 dark:bg-purple-950/35">
            <p className="font-mono tabular-nums text-base font-bold text-purple-700 dark:text-purple-300">
              {summary.gpsLost}
            </p>
            <p className="text-[10px] text-purple-800 dark:text-purple-400">Mất GPS</p>
          </div>
          <div className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800">
            <p className="font-mono tabular-nums text-base font-bold text-slate-700 dark:text-slate-200">
              {summary.notArrived}
            </p>
            <p className="text-[10px] text-slate-600 dark:text-slate-400">Chưa vào</p>
          </div>
        </div>

        <SiteMapView
          zone={siteZone}
          markers={mapMarkers}
          heightClassName="h-[260px]"
          dataTestId="mobile-team-live-map"
        />

        {/* Roster status list */}
        <ul className="divide-y divide-slate-200 dark:divide-slate-800 pt-1">
          {teamPins.map((pin) => (
            <li key={pin.workerId} className="py-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {pin.workerName}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  <span className="font-mono">{pin.employeeCode}</span> · {pin.trade}
                </p>
              </div>
              <span
                className={`text-xs font-semibold shrink-0 ${
                  pin.presenceState === 'IN_ZONE'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : pin.presenceState === 'TOLERANCE'
                    ? 'text-amber-700 dark:text-amber-400'
                    : pin.presenceState === 'OUT_OF_ZONE'
                    ? 'text-red-600 dark:text-red-400'
                    : pin.presenceState === 'GPS_LOST'
                    ? 'text-purple-700 dark:text-purple-400'
                    : 'text-slate-500'
                }`}
              >
                {LIVE_PRESENCE_LABELS[pin.presenceState]}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {/* Reject Reason Modal (M-13 mandatory reason) */}
      {rejectTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Nhập lý do từ chối (bắt buộc)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">{rejectTarget.label}</p>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Ví dụ: Công nhân không có mặt tại tổ chiều hôm đó..."
              className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setRejectTarget(null);
                  setRejectReason('');
                }}
                className="min-h-[42px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={rejectReason.trim().length < 3}
                onClick={confirmReject}
                className="min-h-[42px] px-4 rounded-xl bg-red-600 text-white text-xs font-bold disabled:opacity-50"
              >
                Xác nhận từ chối
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

// ---------------------------------------------------------------------------
// 3. Mobile Notifications Slide-over Drawer (M-12)
// ---------------------------------------------------------------------------
interface MobileNotificationsDrawerProps {
  open: boolean;
  notifications: AppNotification[];
  onClose: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
}

export const MobileNotificationsDrawer: React.FC<MobileNotificationsDrawerProps> = ({
  open,
  notifications,
  onClose,
  onMarkRead,
  onMarkAllRead,
}) => {
  if (!open) return null;
  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/60"
      role="dialog"
      aria-modal="true"
      aria-labelledby="notif-drawer-title"
      data-testid="mobile-notifications-drawer"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 h-full flex flex-col border-l border-slate-200 dark:border-slate-800">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h2 id="notif-drawer-title" className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#0B4A7D] dark:text-sky-400" />
              <span>Thông báo ({unreadCount} chưa đọc)</span>
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="text-xs font-semibold text-[#0B4A7D] dark:text-sky-300 hover:underline"
              >
                Đọc tất cả
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng thông báo"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
          {notifications.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Chưa có thông báo nào.
            </div>
          ) : (
            notifications.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => onMarkRead(n.id)}
                className={`w-full text-left p-4 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                  !n.read ? 'bg-[#EBF4FB]/60 dark:bg-[#0B4A7D]/15' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    {!n.read && <span className="w-2 h-2 rounded-full bg-[#0B4A7D] shrink-0" />}
                    <span>{n.title}</span>
                  </p>
                  <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
                    {n.createdAtIso.slice(11, 16)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {n.body}
                </p>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
