import React, { useMemo, useState } from 'react';
import {
  Bell,
  Send,
  Users,
  User,
  Building2,
  AlertTriangle,
  CheckCircle2,
  Megaphone,
  Clock,
} from 'lucide-react';
import {
  BROADCAST_PRIORITY_LABELS,
  ROLE_LABELS,
  type BroadcastMessageRecord,
  type BroadcastPriority,
  type BroadcastTargetScope,
  type Site,
  type Team,
  type WorkerProfile,
} from '../shared/types';
import { resolveBroadcastRecipients } from '../shared/securityEngine';

interface BroadcastCenterPanelProps {
  activeSite: Site;
  teams: Team[];
  workers: WorkerProfile[];
  broadcasts: BroadcastMessageRecord[];
  onSendBroadcast: (payload: {
    siteId: string;
    targetScope: BroadcastTargetScope;
    targetTeamId?: string;
    targetWorkerId?: string;
    targetLabel: string;
    priority: BroadcastPriority;
    title: string;
    body: string;
    recipientWorkerIds: string[];
  }) => void;
}

function formatVnShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

export const BroadcastCenterPanel: React.FC<BroadcastCenterPanelProps> = ({
  activeSite,
  teams,
  workers,
  broadcasts,
  onSendBroadcast,
}) => {
  const siteTeams = useMemo(
    () => teams.filter((t) => t.siteId === activeSite.id),
    [teams, activeSite.id]
  );
  const siteWorkers = useMemo(
    () => workers.filter((w) => w.siteId === activeSite.id && w.status === 'ACTIVE'),
    [workers, activeSite.id]
  );
  const siteBroadcasts = useMemo(
    () => broadcasts.filter((b) => b.siteId === activeSite.id),
    [broadcasts, activeSite.id]
  );

  const [targetScope, setTargetScope] = useState<BroadcastTargetScope>('SITE');
  const [targetTeamId, setTargetTeamId] = useState<string>(siteTeams[0]?.id || '');
  const [targetWorkerId, setTargetWorkerId] = useState<string>(siteWorkers[0]?.id || '');
  const [priority, setPriority] = useState<BroadcastPriority>('WARNING');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sentFeedback, setSentFeedback] = useState<string | null>(null);

  const effectiveTeamId = targetTeamId || siteTeams[0]?.id || '';
  const effectiveWorkerId = targetWorkerId || siteWorkers[0]?.id || '';

  const resolvedRecipients = useMemo(
    () =>
      resolveBroadcastRecipients({
        siteId: activeSite.id,
        targetScope,
        targetTeamId: effectiveTeamId,
        targetWorkerId: effectiveWorkerId,
        workers,
      }),
    [activeSite.id, targetScope, effectiveTeamId, effectiveWorkerId, workers]
  );

  const totalRecipientsSent = siteBroadcasts.reduce((acc, b) => acc + b.recipientCount, 0);
  const totalReads = siteBroadcasts.reduce((acc, b) => acc + b.readCount, 0);
  const readRatePct =
    totalRecipientsSent > 0 ? Math.round((totalReads / totalRecipientsSent) * 100) : 0;
  const urgentCount = siteBroadcasts.filter((b) => b.priority === 'URGENT').length;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim() || resolvedRecipients.length === 0) return;

    const targetLabel =
      targetScope === 'SITE'
        ? `Toàn công trường ${activeSite.code}`
        : targetScope === 'TEAM'
        ? siteTeams.find((t) => t.id === effectiveTeamId)?.name || 'Tổ đội'
        : (() => {
            const w = siteWorkers.find((x) => x.id === effectiveWorkerId);
            return w ? `${w.fullName} (${w.employeeCode})` : 'Cá nhân';
          })();

    onSendBroadcast({
      siteId: activeSite.id,
      targetScope,
      targetTeamId: targetScope === 'TEAM' ? effectiveTeamId : undefined,
      targetWorkerId: targetScope === 'WORKER' ? effectiveWorkerId : undefined,
      targetLabel,
      priority,
      title: title.trim(),
      body: body.trim(),
      recipientWorkerIds: resolvedRecipients.map((w) => w.id),
    });

    setSentFeedback(
      `Đã phát thông báo "${title.trim()}" tới ${resolvedRecipients.length} nhân sự (${targetLabel}) và đẩy vào Chuông thông báo App Công nhân.`
    );
    setTitle('');
    setBody('');
  };

  return (
    <div className="space-y-6" data-testid="broadcast-center-panel">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          Trung tâm Thông báo Broadcast · {activeSite.code}
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Phát thông báo tức thì tới toàn công trường, từng tổ đội hoặc cá nhân; đồng bộ trực tiếp vào Chuông thông báo trên App Công nhân và ghi nhật ký phát tin.
        </p>
      </div>

      {/* 3 Compact KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Thông báo đã phát ({activeSite.code})</span>
            <Megaphone className="w-4 h-4 text-[#0B4A7D] dark:text-sky-400" />
          </div>
          <p className="mt-2 font-mono tabular-nums text-3xl font-bold text-slate-900 dark:text-white">
            {siteBroadcasts.length}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-red-700 dark:text-red-400">
            <span>Thông báo khẩn cấp</span>
            <AlertTriangle className="w-4 h-4" />
          </div>
          <p className="mt-2 font-mono tabular-nums text-3xl font-bold text-red-700 dark:text-red-400">
            {urgentCount}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <span>Tỷ lệ nhân sự đã đọc</span>
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <p className="mt-2 font-mono tabular-nums text-3xl font-bold text-emerald-700 dark:text-emerald-400">
            {readRatePct}%
          </p>
        </div>
      </div>

      {sentFeedback && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-300 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{sentFeedback}</span>
        </div>
      )}

      {/* Main Split: Compose Form + History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          data-testid="broadcast-compose-form"
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <Send className="w-4 h-4 text-[#0B4A7D] dark:text-sky-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Soạn thông báo mới
            </h2>
          </div>

          {/* Scope selector */}
          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Phạm vi người nhận
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'SITE', label: 'Toàn CT', icon: Building2 },
                  { id: 'TEAM', label: 'Theo tổ đội', icon: Users },
                  { id: 'WORKER', label: 'Cá nhân', icon: User },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = targetScope === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`broadcast-scope-${opt.id}`}
                    onClick={() => setTargetScope(opt.id)}
                    className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                      active
                        ? 'bg-[#0B4A7D] text-white border-[#0B4A7D]'
                        : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {targetScope === 'TEAM' && (
            <div>
              <label htmlFor="bc-team" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Chọn tổ đội nhận tin
              </label>
              <select
                id="bc-team"
                value={effectiveTeamId}
                onChange={(e) => setTargetTeamId(e.target.value)}
                className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                {siteTeams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {targetScope === 'WORKER' && (
            <div>
              <label htmlFor="bc-worker" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Chọn nhân sự nhận tin
              </label>
              <select
                id="bc-worker"
                value={effectiveWorkerId}
                onChange={(e) => setTargetWorkerId(e.target.value)}
                className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                {siteWorkers.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.employeeCode} · {w.fullName} ({w.trade})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Priority */}
          <div>
            <label htmlFor="bc-priority" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Mức độ ưu tiên
            </label>
            <select
              id="bc-priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as BroadcastPriority)}
              className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              {(Object.keys(BROADCAST_PRIORITY_LABELS) as BroadcastPriority[]).map((p) => (
                <option key={p} value={p}>
                  {BROADCAST_PRIORITY_LABELS[p]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="bc-title" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Tiêu đề thông báo
            </label>
            <input
              id="bc-title"
              data-testid="broadcast-title-input"
              type="text"
              required
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ví dụ: Lịch đổ bê tông sàn tầng 18 & yêu cầu bảo hộ"
              className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div>
            <label htmlFor="bc-body" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Nội dung chi tiết
            </label>
            <textarea
              id="bc-body"
              data-testid="broadcast-body-input"
              required
              rows={4}
              maxLength={800}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Nhập hướng dẫn cụ thể về thời gian, vị trí tập trung hoặc quy định an toàn..."
              className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 px-3 py-2 rounded-lg">
            <span>Người nhận dự kiến:</span>
            <strong className="font-mono tabular-nums text-[#0B4A7D] dark:text-sky-400">
              {resolvedRecipients.length} nhân sự hoạt động
            </strong>
          </div>

          <button
            type="submit"
            data-testid="send-broadcast-btn"
            disabled={!title.trim() || !body.trim() || resolvedRecipients.length === 0}
            className="w-full min-h-[42px] px-4 rounded-lg bg-[#0B4A7D] text-white text-sm font-semibold hover:bg-[#083861] disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-2"
          >
            <Send className="w-4 h-4" />
            <span>Phát thông báo ngay</span>
          </button>
        </form>

        {/* Right: History list */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#0B4A7D] dark:text-sky-400" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Lịch sử phát thông báo ({siteBroadcasts.length})
              </h2>
            </div>
          </div>

          <ul
            data-testid="broadcast-history-list"
            className="divide-y divide-slate-200 dark:divide-slate-800"
          >
            {siteBroadcasts.length === 0 ? (
              <li className="p-8 text-center text-sm text-slate-500">
                Chưa có thông báo nào được phát cho công trình {activeSite.code}.
              </li>
            ) : (
              siteBroadcasts.map((bc) => (
                <li key={bc.id} className="p-5 space-y-2 hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[11px] font-bold uppercase tracking-wide ${
                          bc.priority === 'URGENT'
                            ? 'text-red-700 dark:text-red-400'
                            : bc.priority === 'WARNING'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-[#0B4A7D] dark:text-sky-400'
                        }`}
                      >
                        {BROADCAST_PRIORITY_LABELS[bc.priority]}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                        {bc.targetLabel}
                      </span>
                    </div>
                    <span className="font-mono tabular-nums text-xs text-slate-500 inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      {formatVnShort(bc.sentAtIso)}
                    </span>
                  </div>

                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {bc.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {bc.body}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
                    <span>
                      Người phát: <strong className="text-slate-700 dark:text-slate-200">{bc.sentByName}</strong> ({ROLE_LABELS[bc.sentByRole]})
                    </span>
                    <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                      Đã đọc {bc.readCount}/{bc.recipientCount} nhân sự
                    </span>
                  </div>
                </li>
              ))
            )}
          </ul>
        </div>
      </div>
    </div>
  );
};
