import React, { useMemo, useState } from 'react';
import {
  ShieldCheck,
  Search,
  Download,
  Smartphone,
  Unlock,
  AlertTriangle,
  CheckCircle2,
  Lock,
  History,
} from 'lucide-react';
import {
  ROLE_LABELS,
  type AuditLogRecord,
  type DeviceBindingRecord,
  type SecurityFlagRecord,
  type Site,
} from '../shared/types';
import {
  buildAuditLogsCsv,
  classifyAuditCategory,
  summarizeSecurityFlags,
  type AuditLogCategory,
} from '../shared/securityEngine';

interface AuditSecurityPanelProps {
  activeSite: Site;
  auditLogs: AuditLogRecord[];
  deviceBindings: DeviceBindingRecord[];
  securityFlags: SecurityFlagRecord[];
  canManageSecurity: boolean;
  onResetDeviceBinding: (workerId: string) => void;
  onResolveSecurityFlag: (flagId: string) => void;
}

const AUDIT_CATEGORY_LABELS: Record<AuditLogCategory, string> = {
  ALL: 'Tất cả danh mục',
  DOCUMENTS_PII: 'Hồ sơ & PII (W-05)',
  MAP_REPLAY: 'Bản đồ & Hành trình (W-20)',
  BROADCAST: 'Thông báo (W-11)',
  SECURITY: 'Bảo mật & Thiết bị',
  PAYROLL: 'Bảng công & Lương',
  APPROVAL: 'Đơn từ & Duyệt 2 cấp',
  ATTENDANCE: 'Chấm công GPS',
};

const FLAG_TYPE_LABELS: Record<SecurityFlagRecord['flagType'], string> = {
  MOCK_GPS: 'Giả lập GPS (Mock Location)',
  TELEPORT_SPEED: 'Nhảy tọa độ > 150 km/h',
  DEVICE_MISMATCH: 'Đăng nhập sai thiết bị',
  OUTSIDE_PUNCH: 'Chấm công ngoài vùng',
  PIN_LOCKOUT: 'Khóa PIN do nhập sai nhiều lần',
};

function formatVnTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value])
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

export const AuditSecurityPanel: React.FC<AuditSecurityPanelProps> = ({
  activeSite,
  auditLogs,
  deviceBindings,
  securityFlags,
  canManageSecurity,
  onResetDeviceBinding,
  onResolveSecurityFlag,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<AuditLogCategory>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [subTab, setSubTab] = useState<'AUDIT' | 'DEVICES' | 'FLAGS'>('AUDIT');
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const siteDevices = useMemo(
    () => deviceBindings.filter((d) => d.siteId === activeSite.id),
    [deviceBindings, activeSite.id]
  );

  const siteFlags = useMemo(
    () => securityFlags.filter((f) => f.siteId === activeSite.id),
    [securityFlags, activeSite.id]
  );

  const flagSummary = useMemo(() => summarizeSecurityFlags(siteFlags), [siteFlags]);
  const boundDevicesCount = siteDevices.filter((d) => d.deviceBound).length;

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return auditLogs.filter((log) => {
      const cat = classifyAuditCategory(log);
      if (categoryFilter !== 'ALL' && cat !== categoryFilter) return false;
      if (!q) return true;
      return (
        log.actorName.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        log.entity.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, categoryFilter, searchQuery]);

  const handleExportCsv = () => {
    const csv = buildAuditLogsCsv(filteredLogs);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `nhat-ky-he-thong-${activeSite.code}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setActionMsg(`Đã xuất ${filteredLogs.length} bản ghi nhật ký hệ thống sang tệp CSV (UTF-8).`);
  };

  return (
    <div className="space-y-5" data-testid="audit-security-panel">
      {/* Security Posture Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <span>Mã hóa dữ liệu nhạy cảm (PII)</span>
            <Lock className="w-4 h-4" />
          </div>
          <p className="mt-1.5 font-mono text-lg font-bold text-slate-900 dark:text-white">
            AES-256-GCM
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            CCCD &amp; STK ngân hàng mã hóa tầng trường ở máy chủ
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#0B4A7D] dark:text-sky-400">
            <span>Khóa 1 thiết bị / tài khoản</span>
            <Smartphone className="w-4 h-4" />
          </div>
          <p className="mt-1.5 font-mono tabular-nums text-lg font-bold text-slate-900 dark:text-white">
            {boundDevicesCount}/{siteDevices.length} thiết bị đang khóa
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Ngăn chấm công hộ bằng thiết bị lạ tại {activeSite.code}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-medium text-red-700 dark:text-red-400">
            <span>Cảnh báo chống giả lập GPS</span>
            <AlertTriangle className="w-4 h-4" />
          </div>
          <p className="mt-1.5 font-mono tabular-nums text-lg font-bold text-red-700 dark:text-red-400">
            {flagSummary.unresolved} chưa xử lý
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Phát hiện Mock GPS &amp; vận tốc &gt; 150 km/h
          </p>
        </div>
      </div>

      {actionMsg && (
        <div
          role="status"
          className="px-4 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs font-medium text-emerald-800 dark:text-emerald-300 flex items-center gap-2"
        >
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>{actionMsg}</span>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 p-1 bg-slate-50 dark:bg-slate-950">
            <button
              type="button"
              data-testid="security-tab-audit"
              onClick={() => setSubTab('AUDIT')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 ${
                subTab === 'AUDIT'
                  ? 'bg-[#0B4A7D] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Nhật ký hệ thống ({auditLogs.length})
            </button>
            <button
              type="button"
              data-testid="security-tab-devices"
              onClick={() => setSubTab('DEVICES')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 ${
                subTab === 'DEVICES'
                  ? 'bg-[#0B4A7D] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              Thiết bị gắn kết ({siteDevices.length})
            </button>
            <button
              type="button"
              data-testid="security-tab-flags"
              onClick={() => setSubTab('FLAGS')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 ${
                subTab === 'FLAGS'
                  ? 'bg-[#0B4A7D] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Cảnh báo giả lập ({flagSummary.unresolved})
            </button>
          </div>

          {subTab === 'AUDIT' && (
            <button
              type="button"
              data-testid="export-audit-csv-btn"
              onClick={handleExportCsv}
              className="min-h-[34px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Xuất CSV ({filteredLogs.length})</span>
            </button>
          )}
        </div>

        {/* SUB-TAB 1: COMPREHENSIVE AUDIT LOGS (W-12) */}
        {subTab === 'AUDIT' && (
          <div>
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  data-testid="audit-search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm theo người thực hiện, mã hành động (VIEW_SENSITIVE_DOCUMENT, VIEW_LOCATION_HISTORY...)"
                  className="w-full min-h-[36px] pl-9 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              <select
                aria-label="Lọc danh mục nhật ký"
                data-testid="audit-category-select"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as AuditLogCategory)}
                className="min-h-[36px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
              >
                {(Object.keys(AUDIT_CATEGORY_LABELS) as AuditLogCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {AUDIT_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
              <table className="w-full text-sm text-left" data-testid="audit-log-table">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400 sticky top-0">
                  <tr>
                    <th className="py-3 px-5 font-semibold">Thời gian</th>
                    <th className="py-3 px-4 font-semibold">Người thực hiện</th>
                    <th className="py-3 px-4 font-semibold">Hành động</th>
                    <th className="py-3 px-5 font-semibold">Nội dung chi tiết</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredLogs.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-xs text-slate-500">
                        Không có bản ghi nhật ký khớp điều kiện lọc.
                      </td>
                    </tr>
                  ) : (
                    filteredLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-5 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {formatVnTimestamp(log.atIso)}
                        </td>
                        <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {log.actorName}
                          </span>
                          <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {ROLE_LABELS[log.actorRole]}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs font-semibold text-[#0B4A7D] dark:text-sky-400 whitespace-nowrap">
                          {log.action}
                        </td>
                        <td className="py-2.5 px-5 text-xs text-slate-600 dark:text-slate-300">
                          {log.summary}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SUB-TAB 2: 1-DEVICE-PER-ACCOUNT BINDING TABLE */}
        {subTab === 'DEVICES' && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left" data-testid="device-bindings-table">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-3 px-5 font-semibold">Nhân sự</th>
                  <th className="py-3 px-4 font-semibold">Thiết bị gắn kết</th>
                  <th className="py-3 px-4 font-semibold">Mã thiết bị</th>
                  <th className="py-3 px-4 font-semibold">Trạng thái khóa</th>
                  <th className="py-3 px-5 font-semibold text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {siteDevices.map((d) => (
                  <tr key={d.workerId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-5 whitespace-nowrap">
                      <div className="font-semibold text-slate-900 dark:text-white text-xs">
                        {d.workerName}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {d.employeeCode} · {ROLE_LABELS[d.role]}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-200">
                      <div>{d.deviceLabel}</div>
                      <div className="text-[11px] text-slate-500">{d.osVersion}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                      {d.deviceId || 'Chưa gắn kết'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-xs">
                      {d.deviceBound ? (
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                          <Lock className="w-3.5 h-3.5" />
                          Đang khóa 1 máy
                        </span>
                      ) : (
                        <span className="font-semibold text-amber-700 dark:text-amber-400 inline-flex items-center gap-1">
                          <Unlock className="w-3.5 h-3.5" />
                          Đã mở — chờ máy mới
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      {canManageSecurity && d.deviceBound ? (
                        <button
                          type="button"
                          data-testid={`reset-device-btn-${d.workerId}`}
                          onClick={() => {
                            onResetDeviceBinding(d.workerId);
                            setActionMsg(
                              `Đã mở khóa thiết bị cho ${d.workerName} (${d.employeeCode}). Nhân sự có thể đăng nhập trên điện thoại mới.`
                            );
                          }}
                          className="min-h-[32px] px-3 rounded-lg border border-amber-300 dark:border-amber-800 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 inline-flex items-center gap-1.5"
                        >
                          <Unlock className="w-3.5 h-3.5" />
                          <span>Mở khóa đổi máy</span>
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* SUB-TAB 3: ANTI-SPOOFING SECURITY FLAGS */}
        {subTab === 'FLAGS' && (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800" data-testid="security-flags-list">
            {siteFlags.length === 0 ? (
              <li className="p-8 text-center text-xs text-slate-500">
                Không có cảnh báo giả lập GPS nào tại công trình {activeSite.code}.
              </li>
            ) : (
              siteFlags.map((flag) => (
                <li
                  key={flag.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`font-bold ${
                          flag.severity === 'HIGH'
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        [{flag.severity === 'HIGH' ? 'NGHIÊM TRỌNG' : 'CẢNH BÁO'}] {FLAG_TYPE_LABELS[flag.flagType]}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {flag.workerName} ({flag.employeeCode})
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {formatVnTimestamp(flag.detectedAtIso)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{flag.detail}</p>
                  </div>

                  <div className="shrink-0">
                    {flag.resolved ? (
                      <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-4 h-4" />
                        Đã xác minh xử lý
                      </span>
                    ) : canManageSecurity ? (
                      <button
                        type="button"
                        data-testid={`resolve-flag-btn-${flag.id}`}
                        onClick={() => {
                          onResolveSecurityFlag(flag.id);
                          setActionMsg(`Đã đánh dấu xử lý cảnh báo chống giả lập cho ${flag.workerName}.`);
                        }}
                        className="min-h-[34px] px-3 rounded-lg border border-emerald-300 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                      >
                        Đánh dấu đã xử lý
                      </button>
                    ) : (
                      <span className="text-xs text-red-600 font-semibold">Chờ Admin xử lý</span>
                    )}
                  </div>
                </li>
              ))
            )}
          </ul>
        )}
      </div>
    </div>
  );
};
