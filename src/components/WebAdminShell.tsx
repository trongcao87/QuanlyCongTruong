import React, { useMemo, useState } from 'react';
import {
  LayoutDashboard,
  MapPinned,
  Users,
  Table2,
  ClipboardCheck,
  Wallet,
  FolderLock,
  CalendarDays,
  Bell,
  Settings,
  HardHat,
  Smartphone,
  Sun,
  Moon,
  LogOut,
  Search,
  Database,
  CheckCircle2,
  Clock,
  Menu,
  X,
  Shield,
  UserCog,
  Plus,
  ArrowRight,
  RotateCcw,
  FileSpreadsheet,
  Sliders,
  Radio,
} from 'lucide-react';
import {
  ROLE_LABELS,
  ROLE_CHANNELS,
  type AttendanceEvent,
  type Company,
  type ExplanationRequest,
  type ImportBatchRecord,
  type LeaveBalance,
  type LeaveRequest,
  type Site,
  type SiteZone,
  type ShiftTemplate,
  type Team,
  type WorkerLocationPin,
  type WorkerProfile,
  type HolidayRecord,
  type AuditLogRecord,
  type OtRatePolicy,
  type OtOrder,
  type OtOrderStatus,
  type ManagementAccount,
  type Permission,
  type UserRole,
  type ServerTimeInfo,
  type WageRateHistoryEntry,
  type TimesheetOverride,
  type AttendanceDaySymbol,
  type PayrollAdjustment,
  type PayrollAdjustmentType,
  type PayrollPeriodRecord,
  type WorkerDocumentRecord,
  type BroadcastMessageRecord,
  type BroadcastTargetScope,
  type BroadcastPriority,
  type LocationHistoryPoint,
  type DeviceBindingRecord,
  type SecurityFlagRecord,
} from '../shared/types';
import { calculateWorkerOvertimeSummary, computeOvertimeHourlyRate } from '../shared/overtime';
import { canViewWorkerPii, hasEffectivePermission, hasPermission } from '../shared/rbac';
import { siteToDefaultZone } from '../shared/geo';
import { evaluateAttendanceDay } from '../shared/attendanceEngine';
import type { evaluateWorkerImportRows } from '../shared/excelImport';
import { PWAInstallButton } from './PWAInstallButton';
import { OvertimePayrollPanel } from './OvertimePayrollPanel';
import { TimesheetMatrixPanel } from './TimesheetMatrixPanel';
import { AccountManagementPanel } from './AccountManagementPanel';
import { SiteMapView, type MapMarkerPoint } from './SiteMapView';
import { SiteSetupWizard } from './SiteSetupWizard';
import { WorkerImportModal } from './WorkerImportModal';
import { AddWorkerModal } from './AddWorkerModal';
import { WorkerPinSheetModal } from './WorkerPinSheetModal';
import { LIVE_MODE } from './AuthScreen';
import {
  issueWorkerCredentials,
  resetWorkerDevice,
  roleGetsPin,
  setWorkerCredentialActive,
  type IssuedCredential,
} from '../lib/workerCredentials';
import { KeyRound, UserPlus, Trash2, Pencil as PencilIcon, Eye as EyeIcon, EyeOff as EyeOffIcon } from 'lucide-react';
import { issueDemoCredentials, getDemoPin, removeDemoCredential } from '../lib/demoCredentials';
import { LiveSiteMapPanel } from './LiveSiteMapPanel';
import { ApprovalsCenterPanel } from './ApprovalsCenterPanel';
import { HolidaysManagerPanel } from './HolidaysManagerPanel';
import { DocumentsVaultPanel } from './DocumentsVaultPanel';
import { BroadcastCenterPanel } from './BroadcastCenterPanel';
import { AuditSecurityPanel } from './AuditSecurityPanel';

export type AdminSection =
  | 'overview'
  | 'sites'
  | 'livemap'
  | 'workers'
  | 'timesheets'
  | 'approvals'
  | 'payroll'
  | 'documents'
  | 'holidays'
  | 'notifications'
  | 'accounts'
  | 'settings';

interface WebAdminShellProps {
  currentUser: {
    uid: string;
    fullName: string;
    email?: string | null;
    role: UserRole;
    siteId: string;
    allSitesAccess?: boolean;
    assignedSiteIds?: string[];
    permissions?: Permission[];
    authSource: 'google' | 'pin' | 'demo';
  };
  isImpersonating: boolean;
  onRestoreAdminSession: () => void;
  company: Company;
  sites: Site[];
  allSites: Site[];
  siteZones: SiteZone[];
  selectedSiteId: string;
  onSelectSiteId: (id: string) => void;
  onDeleteSite: (siteId: string) => boolean;
  onActivateSiteWizard: (payload: {
    site: Omit<Site, 'id' | 'companyId' | 'shiftTemplateId'> & { id?: string };
    zone: Omit<SiteZone, 'id' | 'siteId'>;
    shift: ShiftTemplate;
  }) => void;
  shifts: ShiftTemplate[];
  teams: Team[];
  workers: WorkerProfile[];
  attendanceEvents: AttendanceEvent[];
  importBatches: ImportBatchRecord[];
  onConfirmWorkerImport: (payload: {
    siteId: string;
    fileName: string;
    preview: ReturnType<typeof evaluateWorkerImportRows>;
  }) => WorkerProfile[] | void;
  onCreateWorker: (worker: WorkerProfile) => void;
  onUpdateWorker: (worker: WorkerProfile) => void;
  onDeleteWorker: (workerId: string) => boolean;
  onUndoImportBatch: (batchId: string) => void;
  holidays: HolidayRecord[];
  onSaveHoliday: (holiday: HolidayRecord, isNew: boolean) => void;
  onDeleteHoliday: (holidayId: string) => void;
  workerLocations: WorkerLocationPin[];
  onSimulateMoveWorker: (workerId: string, lat: number, lng: number, minutesSinceUpdate?: number, note?: string) => void;
  explanations: ExplanationRequest[];
  leaveRequests: LeaveRequest[];
  leaveBalances: LeaveBalance[];
  confirmedDayKeys: Set<string>;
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
  onRunAutoConfirm: (dayKeys: string[]) => void;
  auditLogs: AuditLogRecord[];
  otPolicy: OtRatePolicy;
  otPolicies: OtRatePolicy[];
  otOrders: OtOrder[];
  onSaveOtPolicy: (policy: OtRatePolicy) => void;
  onCreateOtOrder: (order: Omit<OtOrder, 'id' | 'createdAtIso'>) => void;
  onDecideOtOrder: (orderId: string, status: OtOrderStatus) => void;
  onUpdateWorkerRates: (
    workerId: string,
    updates: { dailyRate: number; dailyAllowance: number; customOtHourlyRate: number | null }
  ) => void;
  // Sprint 3: Monthly timesheet overrides, effective-dated rate history, payroll adjustments & period locking
  wageRateHistory: WageRateHistoryEntry[];
  timesheetOverrides: TimesheetOverride[];
  payrollAdjustments: PayrollAdjustment[];
  payrollPeriods: PayrollPeriodRecord[];
  onAddWageRateHistory: (draft: {
    siteId: string;
    workerId: string;
    effectiveFrom: string;
    dailyRate: number;
    dailyAllowance: number;
    customOtHourlyRate: number | null;
    note: string;
  }) => void;
  onSaveTimesheetOverride: (payload: {
    siteId: string;
    workerId: string;
    workerName: string;
    date: string;
    symbol: AttendanceDaySymbol;
    workUnits: number;
    reason: string;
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
  onLockPayrollPeriod: (siteId: string, monthKey: string) => void;
  onUnlockPayrollPeriod: (siteId: string, monthKey: string, reason: string) => void;
  managementAccounts: ManagementAccount[];
  onCreateManagementAccount: (
    draft: Omit<ManagementAccount, 'id' | 'createdAtIso' | 'updatedAtIso'>
  ) => void;
  onUpdateManagementAccount: (account: ManagementAccount) => void;
  onToggleManagementAccountStatus: (accountId: string) => void;
  onImpersonateAccount: (account: ManagementAccount) => void;
  // Sprint 4: Documents/PII Vault (W-05), Broadcasts (W-11), Location Replay (W-20), Devices & Security (W-12)
  workerDocuments: WorkerDocumentRecord[];
  broadcastMessages: BroadcastMessageRecord[];
  locationHistory: LocationHistoryPoint[];
  deviceBindings: DeviceBindingRecord[];
  securityFlags: SecurityFlagRecord[];
  onAddWorkerDocument: (doc: WorkerDocumentRecord) => void;
  onAuditDocumentView: (doc: WorkerDocumentRecord, actionDetail?: string) => void;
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
  onAuditLocationReplay: (worker: WorkerProfile, dateStr: string, pointsCount: number) => void;
  onResetDeviceBinding: (workerId: string) => void;
  onResolveSecurityFlag: (flagId: string) => void;
  serverTime: ServerTimeInfo | null;
  firestoreConnected: boolean;
  seedingFirestore: boolean;
  seedMessage: string | null;
  onSeedFirestore: () => Promise<void>;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onSwitchToMobile: () => void;
  onChangePreviewRole: (role: UserRole) => void;
  onLogout: () => void;
}

const NAV_ITEMS: Array<{
  id: AdminSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  sprintTag?: string;
}> = [
  { id: 'overview', label: 'Tổng quan', icon: LayoutDashboard },
  { id: 'sites', label: 'Công trường', icon: MapPinned },
  { id: 'livemap', label: 'Bản đồ trực tiếp', icon: Radio },
  { id: 'workers', label: 'Nhân sự', icon: Users },
  { id: 'timesheets', label: 'Bảng công', icon: Table2 },
  { id: 'approvals', label: 'Duyệt đơn', icon: ClipboardCheck },
  { id: 'payroll', label: 'Tăng ca & Lương', icon: Wallet },
  { id: 'documents', label: 'Hồ sơ', icon: FolderLock },
  { id: 'holidays', label: 'Ngày lễ', icon: CalendarDays },
  { id: 'notifications', label: 'Thông báo', icon: Bell },
  { id: 'accounts', label: 'Tài khoản & Quyền', icon: UserCog },
  { id: 'settings', label: 'Cài đặt', icon: Settings },
];

const SPRINT_ROADMAP = [
  { sprint: 'Sprint 0', title: 'Nền móng, Firebase & Khung giao diện', status: 'Hoàn thành' },
  { sprint: 'Sprint 1', title: 'Bản đồ MapLibre, Chấm công GPS 4 mốc & Nhập Excel', status: 'Hoàn thành' },
  { sprint: 'Sprint 2', title: 'Bản đồ trực tiếp thời gian thực, Đơn từ & Duyệt 2 cấp', status: 'Hoàn thành' },
  { sprint: 'Sprint 3', title: 'Bảng công Người × Ngày, Đơn giá lịch sử & Xuất Excel/PDF', status: 'Hoàn thành' },
  { sprint: 'Sprint 4', title: 'Hồ sơ CCCD/Hợp đồng, DXF VN-2000 & Bảo mật nâng cao', status: 'Hoàn thành' },
];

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
      hour12: false,
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value])
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

export const WebAdminShell: React.FC<WebAdminShellProps> = ({
  currentUser,
  isImpersonating,
  onRestoreAdminSession,
  company,
  sites,
  allSites,
  siteZones,
  selectedSiteId,
  onSelectSiteId,
  onActivateSiteWizard,
  onDeleteSite,
  shifts,
  teams,
  workers,
  attendanceEvents,
  importBatches,
  onConfirmWorkerImport,
  onCreateWorker,
  onUpdateWorker,
  onDeleteWorker,
  onUndoImportBatch,
  holidays,
  onSaveHoliday,
  onDeleteHoliday,
  workerLocations,
  onSimulateMoveWorker,
  explanations,
  leaveRequests,
  leaveBalances,
  confirmedDayKeys,
  onDecideExplanation,
  onBatchApproveExplanations,
  onDecideLeave,
  onBatchApproveLeaves,
  onRunAutoConfirm,
  auditLogs,
  otPolicy,
  otPolicies,
  otOrders,
  onSaveOtPolicy,
  onCreateOtOrder,
  onDecideOtOrder,
  onUpdateWorkerRates,
  wageRateHistory,
  timesheetOverrides,
  payrollAdjustments,
  payrollPeriods,
  onAddWageRateHistory,
  onSaveTimesheetOverride,
  onAddPayrollAdjustment,
  onDeletePayrollAdjustment,
  onLockPayrollPeriod,
  onUnlockPayrollPeriod,
  managementAccounts,
  onCreateManagementAccount,
  onUpdateManagementAccount,
  onToggleManagementAccountStatus,
  onImpersonateAccount,
  workerDocuments,
  broadcastMessages,
  locationHistory,
  deviceBindings,
  securityFlags,
  onAddWorkerDocument,
  onAuditDocumentView,
  onSendBroadcast,
  onAuditLocationReplay,
  onResetDeviceBinding,
  onResolveSecurityFlag,
  serverTime,
  firestoreConnected,
  seedingFirestore,
  seedMessage,
  onSeedFirestore,
  darkMode,
  onToggleDarkMode,
  onSwitchToMobile,
  onChangePreviewRole,
  onLogout,
}) => {
  const [section, setSection] = useState<AdminSection>('overview');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('2026-11');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [workerSearch, setWorkerSearch] = useState('');
  const [teamFilter, setTeamFilter] = useState<string>('ALL');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');

  // Sprint 1: 5-step Site Setup Wizard & 4-step Excel Import Modal
  const [siteWizard, setSiteWizard] = useState<{ open: boolean; mode: 'create' | 'edit' }>({
    open: false,
    mode: 'create',
  });
  const [showImportModal, setShowImportModal] = useState(false);
  const [showAddWorkerModal, setShowAddWorkerModal] = useState(false);
  const [pinSheet, setPinSheet] = useState<{
    title: string;
    rows: IssuedCredential[];
    error: string | null;
  } | null>(null);
  const [credBusyId, setCredBusyId] = useState<string | null>(null);
  const [editingWorker, setEditingWorker] = useState<WorkerProfile | null>(null);
  const [revealPinId, setRevealPinId] = useState<string | null>(null);
  const [siteNotice, setSiteNotice] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  /** Cấp PIN cho danh sách nhân sự (chỉ bản dùng thật) rồi hiện phiếu tài khoản. */
  const issuePinsAndShow = async (list: WorkerProfile[], title: string, reissue = false) => {
    try {
      // Bản demo: PIN lưu trong bộ nhớ trình duyệt; bản dùng thật: server + Firestore.
      const rows = LIVE_MODE ? await issueWorkerCredentials(list, reissue) : issueDemoCredentials(list, reissue);
      setPinSheet({ title, rows, error: null });
    } catch (err) {
      setPinSheet({
        title,
        rows: [],
        error:
          (err instanceof Error ? err.message : 'Không thể cấp PIN.') +
          ' Hồ sơ nhân sự đã được lưu; bấm "Cấp lại PIN" ở dòng nhân sự để cấp sau.',
      });
    }
  };
  const [workerNotice, setWorkerNotice] = useState<string | null>(null);

  const activeSite = sites.find((s) => s.id === selectedSiteId) || sites[0];
  const activeZone = useMemo(() => {
    const found = siteZones.find((z) => z.siteId === activeSite?.id && z.status === 'ACTIVE');
    if (found) return found;
    return activeSite ? siteToDefaultZone(activeSite) : siteZones[0];
  }, [siteZones, activeSite]);

  const siteTeams = teams.filter((t) => t.siteId === activeSite?.id);
  const siteWorkers = workers.filter((w) => w.siteId === activeSite?.id);
  const activeShift = shifts.find((sh) => sh.id === activeSite?.shiftTemplateId) || shifts[0];
  const canSeePii = canViewWorkerPii(
    { id: currentUser.uid, role: currentUser.role, permissions: currentUser.permissions },
    '__other__'
  );
  const canConfigureSites = hasEffectivePermission(currentUser, 'sites:configure');
  const canManageWorkers =
    hasEffectivePermission(currentUser, 'sites:configure') ||
    hasEffectivePermission(currentUser, 'accounts:manage') ||
    hasEffectivePermission(currentUser, 'payroll:manage');
  const todayDateStr = serverTime?.dateStr || '2026-12-02';

  const todaySiteEvents = useMemo(
    () => attendanceEvents.filter((e) => e.siteId === activeSite?.id && e.date === todayDateStr),
    [attendanceEvents, activeSite?.id, todayDateStr]
  );

  const todayAttendanceStats = useMemo(() => {
    const byWorker = new Map<string, AttendanceEvent[]>();
    for (const evt of todaySiteEvents) {
      const list = byWorker.get(evt.workerId) || [];
      list.push(evt);
      byWorker.set(evt.workerId, list);
    }
    let presentCount = 0;
    let lateCount = 0;
    const markers: MapMarkerPoint[] = [];

    for (const [workerId, evts] of byWorker.entries()) {
      presentCount += 1;
      const summary = evaluateAttendanceDay({
        date: todayDateStr,
        events: evts,
        shift: activeShift,
        holidays,
      });
      if (summary.lateMinutes > 0) lateCount += 1;
      const latest = evts[0];
      if (latest) {
        const nameParts = latest.workerName.trim().split(/\s+/);
        const shortName =
          nameParts.length >= 2 ? nameParts.slice(-2).join(' ') : latest.workerName;
        markers.push({
          id: workerId,
          lat: latest.lat,
          lng: latest.lng,
          label: `${shortName} · ${latest.timeStr}`,
          status: latest.insideZone ? 'INSIDE' : latest.insideTolerance ? 'TOLERANCE' : 'OUTSIDE',
        });
      }
    }
    return {
      presentCount,
      lateCount,
      eventCount: todaySiteEvents.length,
      autoCount: todaySiteEvents.filter((e) => e.source === 'AUTO_GPS').length,
      markers,
    };
  }, [todaySiteEvents, todayDateStr, activeShift, holidays]);

  const activeUndoBatch = useMemo(() => {
    const nowIso = new Date().toISOString();
    return (
      importBatches.find(
        (b) => b.siteId === activeSite?.id && !b.reverted && b.expiresUndoAtIso > nowIso
      ) || null
    );
  }, [importBatches, activeSite?.id]);

  const multiSiteMetrics = useMemo(() => {
    return sites.map((s) => {
      const sWorkers = workers.filter((w) => w.siteId === s.id);
      const sTeams = teams.filter((t) => t.siteId === s.id);
      const sPolicy = otPolicies.find((p) => p.siteId === s.id) || otPolicy;
      const sOrders = otOrders.filter((o) => o.siteId === s.id);
      let approvedOtHours = 0;
      let approvedOtPay = 0;
      for (const w of sWorkers) {
        const sum = calculateWorkerOvertimeSummary(w, sOrders, sPolicy);
        approvedOtHours += sum.totalApprovedHours;
        approvedOtPay += sum.totalApprovedOtPay;
      }
      const commander = workers.find((w) => w.id === s.commanderUserId);
      return {
        site: s,
        workerCount: sWorkers.length,
        activeWorkerCount: sWorkers.filter((w) => w.status === 'ACTIVE').length,
        teamCount: sTeams.length,
        approvedOtHours,
        approvedOtPay,
        pendingOtCount: sOrders.filter((o) => o.status === 'PENDING').length,
        commanderName: commander?.fullName || 'Chưa gán',
      };
    });
  }, [sites, workers, teams, otPolicies, otPolicy, otOrders]);

  const commandersList = useMemo(
    () => workers.filter((w) => w.role === 'COMMANDER' || w.role === 'ADMIN'),
    [workers]
  );

  const filteredWorkers = useMemo(() => {
    const q = workerSearch.trim().toLowerCase();
    return siteWorkers.filter((w) => {
      if (teamFilter !== 'ALL' && (w.teamId || 'NONE') !== teamFilter) return false;
      if (roleFilter !== 'ALL' && w.role !== roleFilter) return false;
      if (!q) return true;
      return (
        w.fullName.toLowerCase().includes(q) ||
        w.employeeCode.toLowerCase().includes(q) ||
        w.trade.toLowerCase().includes(q) ||
        (canSeePii && (w.phone || '').includes(q))
      );
    });
  }, [siteWorkers, teamFilter, roleFilter, workerSearch, canSeePii]);

  const currentNavLabel = NAV_ITEMS.find((n) => n.id === section)?.label || 'Tổng quan';

  const SidebarContent = (
    <div className="flex flex-col h-full">
      <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="w-8 h-8 rounded-lg bg-[#0B4A7D] text-white flex items-center justify-center shrink-0">
          <HardHat className="w-4 h-4" />
        </div>
        <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
          Công trường ảo
        </span>
      </div>

      <nav aria-label="Điều hướng Web Admin" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSection(item.id);
                setMobileDrawerOpen(false);
              }}
              className={`w-full min-h-[40px] px-3 rounded-lg flex items-center justify-between gap-2 text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#0B4A7D] text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.sprintTag && (
                <span
                  className={`text-[11px] font-mono tabular-nums ${
                    active ? 'text-sky-200' : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {item.sprintTag}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3 shrink-0">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
            {currentUser.fullName}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
            {ROLE_LABELS[currentUser.role]}
          </p>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center gap-2 transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Đăng xuất</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop 256px Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 h-full">
            {SidebarContent}
          </div>
          <button
            type="button"
            aria-label="Đóng thanh điều hướng"
            onClick={() => setMobileDrawerOpen(false)}
            className="flex-1 bg-slate-950/50"
          />
        </div>
      )}

      {/* Right Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean 3-Zone Top Bar */}
        <header className="sticky top-0 z-30 h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen((v) => !v)}
              aria-label="Mở menu điều hướng"
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800"
            >
              {mobileDrawerOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 dark:text-slate-400 hidden sm:inline truncate">
                {company.name}
              </span>
              <span className="text-slate-400 hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                {currentNavLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <label htmlFor="site-switcher" className="sr-only">
              Chọn công trường
            </label>
            <select
              id="site-switcher"
              value={activeSite?.id || ''}
              onChange={(e) => onSelectSiteId(e.target.value)}
              className="min-h-[40px] max-w-[220px] sm:max-w-[280px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 truncate"
            >
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} · {s.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label={darkMode ? 'Chuyển giao diện sáng' : 'Chuyển giao diện tối'}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onSwitchToMobile}
              className="min-h-[40px] px-3.5 rounded-lg bg-[#0B4A7D] text-white text-xs sm:text-sm font-medium hover:bg-[#083861] transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <Smartphone className="w-4 h-4" />
              <span className="hidden sm:inline">App Công nhân</span>
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-5 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {isImpersonating && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#EBF4FB] dark:bg-[#0B4A7D]/25 border border-[#0B4A7D]/30 text-sm text-slate-900 dark:text-slate-100"
            >
              <span>
                Đang kiểm thử quyền của tài khoản{' '}
                <strong>{currentUser.fullName}</strong> ({ROLE_LABELS[currentUser.role]} ·{' '}
                {sites.length} công trình khả dụng).
              </span>
              <button
                type="button"
                onClick={onRestoreAdminSession}
                className="min-h-[34px] px-3 rounded-lg bg-[#0B4A7D] text-white text-xs font-semibold hover:bg-[#083861] inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Quay về Admin gốc</span>
              </button>
            </div>
          )}

          {/* OVERVIEW */}
          {section === 'overview' && (
            <>
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
                    Tổng quan công trường {activeSite?.code}
                  </h1>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    {activeSite?.address} · Giờ máy chủ:{' '}
                    <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                      {serverTime ? `${serverTime.dateStr} ${serverTime.timeStr}` : '--:--'}
                    </span>
                  </p>
                </div>

                {currentUser.authSource === 'google' && canConfigureSites && (
                  <button
                    type="button"
                    disabled={seedingFirestore}
                    onClick={() => void onSeedFirestore()}
                    className="min-h-[40px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <Database className="w-4 h-4 text-[#0B4A7D] dark:text-sky-400" />
                    <span>{seedingFirestore ? 'Đang đồng bộ Firestore...' : 'Nạp dữ liệu mẫu lên Firestore'}</span>
                  </button>
                )}
              </div>

              {seedMessage && (
                <div role="status" className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-300">
                  {seedMessage}
                </div>
              )}

              {/* 4 Live Operational KPI Summary Strip (Flat 1px hairline border) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Quân số kế hoạch</p>
                  <p className="mt-2 font-mono tabular-nums text-3xl font-bold text-slate-900 dark:text-white">
                    {siteWorkers.length}
                  </p>
                  <p className="mt-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                    {siteWorkers.filter((w) => w.status === 'ACTIVE').length} hoạt động · {siteTeams.length} tổ đội
                  </p>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Có mặt hôm nay ({todayDateStr})</p>
                  <p className="mt-2 font-mono tabular-nums text-3xl font-bold text-emerald-700 dark:text-emerald-400">
                    {todayAttendanceStats.presentCount}
                    <span className="text-base font-normal text-slate-400">/{siteWorkers.length}</span>
                  </p>
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    {todayAttendanceStats.lateCount > 0 ? (
                      <span className="text-amber-700 dark:text-amber-400 font-medium">
                        {todayAttendanceStats.lateCount} người đi muộn ca sáng
                      </span>
                    ) : (
                      '100% đúng giờ ca làm việc'
                    )}
                  </p>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Ranh giới công trường ảo</p>
                  <p className="mt-2 font-mono tabular-nums text-3xl font-bold text-slate-900 dark:text-white">
                    {activeZone ? `${activeZone.areaM2.toLocaleString('vi-VN')} m²` : `${activeSite?.radiusM || 150} m`}
                  </p>
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    {activeZone?.shape === 'POLYGON' ? 'Đa giác (Polygon)' : `Hình tròn ${activeSite?.radiusM}m`} · Sai số ±{activeZone?.toleranceM ?? activeSite?.toleranceM ?? 30} m
                  </p>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Lượt chấm công hôm nay</p>
                  <p className="mt-2 font-mono tabular-nums text-3xl font-bold text-[#0B4A7D] dark:text-sky-400">
                    {todayAttendanceStats.eventCount}
                  </p>
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    {todayAttendanceStats.autoCount} tự động GPS · {todayAttendanceStats.eventCount - todayAttendanceStats.autoCount} chạm tay/offline
                  </p>
                </div>
              </div>

              {/* Live MapLibre Geofence Overview Card */}
              {activeZone && (
                <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">
                        Bản đồ ranh giới công trường {activeSite?.code} (MapLibre OSM)
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Hiển thị ranh giới {activeZone.shape === 'POLYGON' ? 'đa giác' : 'hình tròn'}, vòng sai số ±{activeZone.toleranceM}m và {todayAttendanceStats.markers.length} vị trí nhân sự đã chấm công hôm nay.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {canConfigureSites && (
                        <button
                          type="button"
                          onClick={() => setSiteWizard({ open: true, mode: 'edit' })}
                          className="min-h-[34px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                        >
                          <Sliders className="w-3.5 h-3.5" />
                          <span>Sửa ranh giới &amp; Ca</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSection('sites')}
                        className="text-xs font-semibold text-[#0B4A7D] dark:text-sky-400 hover:underline whitespace-nowrap"
                      >
                        Mở mục Công trường
                      </button>
                    </div>
                  </div>
                  <div className="p-4">
                    <SiteMapView
                      zone={activeZone}
                      markers={todayAttendanceStats.markers}
                      heightClassName="h-[300px]"
                      dataTestId="overview-site-map"
                    />
                  </div>
                </section>
              )}

              {/* Multi-Site Comparison Table (shown when user has access to 2+ sites) */}
              {multiSiteMetrics.length > 1 && (
                <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">
                        Quản lý đa công trình ({multiSiteMetrics.length} công trình khả dụng)
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        So sánh nhanh quân số, tổ đội và quỹ tăng ca giữa các công trình — chọn công trình để chuyển ngữ cảnh làm việc.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSection('sites')}
                      className="text-xs font-semibold text-[#0B4A7D] dark:text-sky-400 hover:underline whitespace-nowrap inline-flex items-center gap-1"
                    >
                      <span>Quản lý tất cả công trình</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="py-3 px-5 font-semibold">Công trình</th>
                          <th className="py-3 px-4 font-semibold">Chỉ huy trưởng</th>
                          <th className="py-3 px-4 font-semibold text-right">Quân số / Tổ</th>
                          <th className="py-3 px-4 font-semibold text-right">Giờ TC duyệt</th>
                          <th className="py-3 px-4 font-semibold text-right">Tiền tăng ca</th>
                          <th className="py-3 px-5 font-semibold text-right">Ngữ cảnh</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {multiSiteMetrics.map((m) => {
                          const isCurrent = m.site.id === activeSite?.id;
                          return (
                            <tr
                              key={m.site.id}
                              className={
                                isCurrent
                                  ? 'bg-[#EBF4FB]/50 dark:bg-[#0B4A7D]/15'
                                  : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                              }
                            >
                              <td className="py-3 px-5">
                                <div className="font-semibold text-slate-900 dark:text-white">
                                  <span className="font-mono tabular-nums text-[#0B4A7D] dark:text-sky-400 mr-1.5">
                                    {m.site.code}
                                  </span>
                                  {m.site.name}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  {m.site.address}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                {m.commanderName}
                              </td>
                              <td className="py-3 px-4 font-mono tabular-nums text-right text-xs whitespace-nowrap">
                                <strong className="text-slate-900 dark:text-white">{m.workerCount}</strong> người · {m.teamCount} tổ
                              </td>
                              <td className="py-3 px-4 font-mono tabular-nums text-right text-xs font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                                {m.approvedOtHours.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h
                                {m.pendingOtCount > 0 && (
                                  <span className="ml-1.5 text-amber-700 dark:text-amber-400 font-normal">
                                    ({m.pendingOtCount} chờ)
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-4 font-mono tabular-nums text-right font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                                {m.approvedOtPay.toLocaleString('vi-VN')}đ
                              </td>
                              <td className="py-3 px-5 text-right whitespace-nowrap">
                                {isCurrent ? (
                                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Đang chọn
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => onSelectSiteId(m.site.id)}
                                    className="min-h-[32px] px-3 rounded-lg border border-[#0B4A7D]/40 text-xs font-semibold text-[#0B4A7D] dark:text-sky-300 hover:bg-[#EBF4FB] dark:hover:bg-[#0B4A7D]/25 transition-colors"
                                  >
                                    Chuyển tới
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {/* 2-Column Operational Summary */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                {/* Left: Sprint Roadmap Tracker */}
                <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Tiến độ triển khai theo Sprint
                    </h2>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Nền tảng Firebase Firestore, luật phân quyền, xác thực PIN/Google và 2 không gian làm việc đã sẵn sàng.
                    </p>

                    <div className="mt-5 divide-y divide-slate-200 dark:divide-slate-800">
                      {SPRINT_ROADMAP.map((item) => (
                        <div key={item.sprint} className="py-3 flex items-center justify-between gap-4">
                          <div className="min-w-0">
                            <span className="font-mono tabular-nums text-xs font-semibold text-[#0B4A7D] dark:text-sky-400">
                              {item.sprint}
                            </span>
                            <span className="mx-2 text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                            <span className="text-sm font-medium text-slate-900 dark:text-white">
                              {item.title}
                            </span>
                          </div>
                          <span
                            className={`text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 ${
                              item.status === 'Hoàn thành'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : item.status === 'Tiếp theo'
                                ? 'text-[#0B4A7D] dark:text-sky-300'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {item.status === 'Hoàn thành' ? (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            ) : (
                              <Clock className="w-3.5 h-3.5" />
                            )}
                            {item.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>

                {/* Right: Recent Audit Logs */}
                <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Nhật ký hoạt động gần đây
                    </h2>
                    <button
                      type="button"
                      onClick={() => setSection('settings')}
                      className="text-xs font-medium text-[#0B4A7D] dark:text-sky-400 hover:underline whitespace-nowrap"
                    >
                      Xem tất cả
                    </button>
                  </div>

                  <ul className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
                    {auditLogs.slice(0, 5).map((log) => (
                      <li key={log.id} className="py-3 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-900 dark:text-white">{log.actorName}</span>
                          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {formatVnTimestamp(log.atIso)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {log.summary}
                        </p>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            </>
          )}

          {/* SITES & SHIFT CONFIG (MULTI-SITE MANAGEMENT) */}
          {section === 'sites' && activeSite && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
                    Quản lý công trường ({sites.length} công trình)
                  </h1>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    Chọn công trình để xem chi tiết ca làm việc, vùng GPS và danh sách tổ đội; Admin có thể tạo thêm công trình mới.
                  </p>
                </div>

                {canConfigureSites && (
                  <button
                    type="button"
                    data-testid="open-site-wizard-btn"
                    onClick={() => setSiteWizard({ open: true, mode: 'create' })}
                    className="min-h-[42px] px-4 rounded-lg bg-[#0B4A7D] text-white text-sm font-semibold hover:bg-[#083861] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Khởi tạo công trường (5 bước)</span>
                  </button>
                )}
              </div>

              {siteNotice && (
                <div
                  role="status"
                  className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-300"
                >
                  <span>{siteNotice}</span>
                  <button
                    type="button"
                    onClick={() => setSiteNotice(null)}
                    aria-label="Đóng thông báo"
                    className="text-emerald-700 dark:text-emerald-300 shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Multi-site selectable directory cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {multiSiteMetrics.map((m) => {
                  const selected = m.site.id === activeSite.id;
                  return (
                    <div key={m.site.id} className="flex flex-col">
                    <button
                      type="button"
                      onClick={() => onSelectSiteId(m.site.id)}
                      className={`text-left rounded-xl p-5 border transition-colors flex-1 ${
                        selected
                          ? 'bg-white dark:bg-slate-900 border-[#0B4A7D] ring-1 ring-[#0B4A7D]/25'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <span className="font-mono tabular-nums text-xs font-bold text-[#0B4A7D] dark:text-sky-400">
                            {m.site.code}
                          </span>
                          <h2 className="mt-0.5 text-base font-bold text-slate-900 dark:text-white">
                            {m.site.name}
                          </h2>
                        </div>
                        <span
                          className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                            selected
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {selected ? 'Đang xem' : 'Chọn xem'}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                        {m.site.address}
                      </p>
                      <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                        <span>
                          Chỉ huy: <strong className="text-slate-900 dark:text-white">{m.commanderName}</strong>
                        </span>
                        <span className="font-mono tabular-nums">
                          <strong>{m.workerCount}</strong> nhân sự · {m.teamCount} tổ · GPS {m.site.radiusM}m
                        </span>
                      </div>
                    </button>
                    {canConfigureSites && (
                      <div className="mt-1.5 flex flex-wrap items-center justify-end gap-2">
                        {deleteConfirmId === m.site.id ? (
                          <>
                            <span className="text-xs text-red-700 dark:text-red-400 mr-auto">
                              Xóa {m.site.code}? Dữ liệu chấm công cũ vẫn được giữ.
                            </span>
                            <button
                              type="button"
                              data-testid={`confirm-delete-site-${m.site.code}`}
                              onClick={() => {
                                const ok = onDeleteSite(m.site.id);
                                setDeleteConfirmId(null);
                                setSiteNotice(
                                  ok
                                    ? `Đã xóa công trường ${m.site.code} — ${m.site.name}.`
                                    : 'Không thể xóa: cần giữ lại ít nhất một công trường.'
                                );
                              }}
                              className="min-h-[32px] px-3 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
                            >
                              Xác nhận xóa
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmId(null)}
                              className="min-h-[32px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                            >
                              Hủy
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              data-testid={`edit-site-${m.site.code}`}
                              onClick={() => {
                                onSelectSiteId(m.site.id);
                                setSiteWizard({ open: true, mode: 'edit' });
                              }}
                              className="min-h-[32px] px-3 rounded-lg border border-[#0B4A7D] text-[#0B4A7D] dark:text-sky-300 text-xs font-semibold hover:bg-[#EBF4FB] dark:hover:bg-[#0B4A7D]/25 inline-flex items-center gap-1.5"
                            >
                              <Sliders className="w-3.5 h-3.5" />
                              Sửa
                            </button>
                            <button
                              type="button"
                              data-testid={`delete-site-${m.site.code}`}
                              onClick={() => setDeleteConfirmId(m.site.id)}
                              className="min-h-[32px] px-3 rounded-lg border border-red-300 dark:border-red-900 text-red-700 dark:text-red-400 text-xs font-semibold hover:bg-red-50 dark:hover:bg-red-950/30 inline-flex items-center gap-1.5"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Xóa
                            </button>
                          </>
                        )}
                      </div>
                    )}
                    </div>
                  );
                })}
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                      {activeSite.code} — {activeSite.name}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {activeZone?.name} · Phiên bản ranh giới v{activeZone?.version || 1}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                      <CheckCircle2 className="w-4 h-4" />
                      Đang hoạt động
                    </span>
                    {canConfigureSites && (
                      <button
                        type="button"
                        data-testid="edit-site-geofence-btn"
                        onClick={() => setSiteWizard({ open: true, mode: 'edit' })}
                        className="min-h-[34px] px-3 rounded-lg border border-[#0B4A7D] text-[#0B4A7D] dark:text-sky-300 text-xs font-semibold hover:bg-[#EBF4FB] dark:hover:bg-[#0B4A7D]/25 inline-flex items-center gap-1.5"
                      >
                        <Sliders className="w-3.5 h-3.5" />
                        <span>Sửa ranh giới &amp; Ca 4 mốc</span>
                      </button>
                    )}
                  </div>
                </div>

                {activeZone && (
                  <SiteMapView
                    zone={activeZone}
                    markers={todayAttendanceStats.markers}
                    heightClassName="h-[340px]"
                    dataTestId="sites-detail-map"
                  />
                )}

                <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">Chủ đầu tư</dt>
                    <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">{activeSite.investor}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">Địa chỉ</dt>
                    <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">{activeSite.address}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">Thời gian thi công</dt>
                    <dd className="mt-0.5 font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                      {activeSite.startDate} → {activeSite.endDate}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">Tâm vùng GPS (WGS84)</dt>
                    <dd className="mt-0.5 font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                      {activeSite.centerLat.toFixed(6)}, {activeSite.centerLng.toFixed(6)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">Diện tích / Chu vi ranh giới</dt>
                    <dd className="mt-0.5 font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                      {activeZone ? `${activeZone.areaM2.toLocaleString('vi-VN')} m² · ${activeZone.perimeterM.toLocaleString('vi-VN')} m` : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">Hình dạng / Sai số mép vùng</dt>
                    <dd className="mt-0.5 font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                      {activeZone?.shape === 'POLYGON' ? 'Đa giác (Polygon)' : `Tròn ${activeSite.radiusM} m`} / ±{activeZone?.toleranceM ?? activeSite.toleranceM} m
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Shift 4-slot table */}
              {activeShift && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Mẫu ca áp dụng: {activeShift.name}
                    </h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="py-3 px-6 font-semibold">Mốc chấm công</th>
                          <th className="py-3 px-4 font-semibold">Giờ chuẩn</th>
                          <th className="py-3 px-4 font-semibold">Khung nhận chấm</th>
                          <th className="py-3 px-6 font-semibold">Quy tắc đi muộn / về sớm</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        <tr>
                          <td className="py-3 px-6 font-medium">Vào sáng</td>
                          <td className="py-3 px-4 font-mono tabular-nums">{activeShift.amIn}</td>
                          <td className="py-3 px-4 font-mono tabular-nums">06:00 – 09:00</td>
                          <td className="py-3 px-6 text-slate-600 dark:text-slate-300">Sau giờ chuẩn {activeShift.lateToleranceMin} phút tính đi muộn</td>
                        </tr>
                        <tr>
                          <td className="py-3 px-6 font-medium">Ra trưa</td>
                          <td className="py-3 px-4 font-mono tabular-nums">{activeShift.amOut}</td>
                          <td className="py-3 px-4 font-mono tabular-nums">10:30 – 12:30</td>
                          <td className="py-3 px-6 text-slate-600 dark:text-slate-300">Trước giờ chuẩn {activeShift.earlyToleranceMin} phút tính về sớm</td>
                        </tr>
                        <tr>
                          <td className="py-3 px-6 font-medium">Vào chiều</td>
                          <td className="py-3 px-4 font-mono tabular-nums">{activeShift.pmIn}</td>
                          <td className="py-3 px-4 font-mono tabular-nums">12:00 – 15:00</td>
                          <td className="py-3 px-6 text-slate-600 dark:text-slate-300">Sau giờ chuẩn {activeShift.lateToleranceMin} phút tính đi muộn</td>
                        </tr>
                        <tr>
                          <td className="py-3 px-6 font-medium">Ra chiều</td>
                          <td className="py-3 px-4 font-mono tabular-nums">{activeShift.pmOut}</td>
                          <td className="py-3 px-4 font-mono tabular-nums">16:30 – 22:00</td>
                          <td className="py-3 px-6 text-slate-600 dark:text-slate-300">Sau {activeShift.otStart} tính tăng ca nếu có lệnh duyệt</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Teams list */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {siteTeams.map((team) => {
                  const count = siteWorkers.filter((w) => w.teamId === team.id).length;
                  const leader = siteWorkers.find((w) => w.id === team.leaderUserId);
                  return (
                    <div
                      key={team.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <h3 className="text-base font-bold text-slate-900 dark:text-white">{team.name}</h3>
                        <span className="font-mono tabular-nums text-sm font-semibold text-[#0B4A7D] dark:text-sky-400">
                          {count} nhân sự
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">{team.tradeFocus}</p>
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                        Phụ trách: <strong className="text-slate-800 dark:text-slate-200">{leader?.fullName || 'Chưa gán'}</strong>
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* WORKERS DIRECTORY (20 seeded workers) */}
          {section === 'workers' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
                    Danh sách nhân sự ({filteredWorkers.length}/{siteWorkers.length})
                  </h1>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    Quản lý hồ sơ công nhân, nhập hàng loạt từ Excel/CSV (W-21) và hỗ trợ hoàn tác lô nhập trong 24 giờ.
                  </p>
                </div>

                {canManageWorkers && (
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <button
                      type="button"
                      data-testid="open-add-worker-btn"
                      onClick={() => setShowAddWorkerModal(true)}
                      className="min-h-[42px] px-4 rounded-lg border border-[#0B4A7D] text-[#0B4A7D] dark:text-sky-300 text-sm font-semibold hover:bg-[#EBF4FB] dark:hover:bg-[#0B4A7D]/25 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>Thêm nhân sự</span>
                    </button>
                    <button
                      type="button"
                      data-testid="open-excel-import-btn"
                      onClick={() => setShowImportModal(true)}
                      className="min-h-[42px] px-4 rounded-lg bg-[#0B4A7D] text-white text-sm font-semibold hover:bg-[#083861] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      <span>Nhập từ Excel / CSV</span>
                    </button>
                  </div>
                )}
              </div>

              {workerNotice && (
                <div
                  role="status"
                  className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-300"
                >
                  <span>{workerNotice}</span>
                  <button
                    type="button"
                    onClick={() => setWorkerNotice(null)}
                    aria-label="Đóng thông báo nhân sự"
                    className="text-emerald-700 dark:text-emerald-300 shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {activeUndoBatch && canManageWorkers && (
                <div
                  data-testid="import-undo-banner"
                  className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-[#EBF4FB] dark:bg-[#0B4A7D]/25 border border-[#0B4A7D]/30 text-sm text-slate-900 dark:text-slate-100"
                >
                  <div>
                    <p className="font-semibold">
                      Lô nhập gần nhất: <span className="font-mono">{activeUndoBatch.fileName}</span> (+{activeUndoBatch.createdCount} mới, {activeUndoBatch.updatedCount} cập nhật)
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Hỗ trợ hoàn tác an toàn trong 24 giờ (đến {formatVnTimestamp(activeUndoBatch.expiresUndoAtIso)}).
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="undo-import-batch-btn"
                    onClick={() => {
                      onUndoImportBatch(activeUndoBatch.id);
                      setWorkerNotice(`Đã hoàn tác lô nhập ${activeUndoBatch.fileName} về trạng thái trước đó.`);
                    }}
                    className="min-h-[36px] px-3.5 rounded-lg bg-white dark:bg-slate-900 border border-[#0B4A7D] text-[#0B4A7D] dark:text-sky-300 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Hoàn tác lô nhập (24h)</span>
                  </button>
                </div>
              )}

              {/* Filter toolbar */}
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <label htmlFor="worker-search" className="sr-only">Tìm nhân sự</label>
                  <input
                    id="worker-search"
                    type="text"
                    value={workerSearch}
                    onChange={(e) => setWorkerSearch(e.target.value)}
                    placeholder="Tìm theo họ tên, mã nhân sự, bậc thợ..."
                    className="w-full min-h-[42px] pl-10 pr-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>

                <select
                  aria-label="Lọc theo tổ đội"
                  value={teamFilter}
                  onChange={(e) => setTeamFilter(e.target.value)}
                  className="min-h-[42px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                >
                  <option value="ALL">Tất cả tổ đội</option>
                  {siteTeams.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                  <option value="NONE">Ban chỉ huy / Văn phòng</option>
                </select>

                <select
                  aria-label="Lọc theo vai trò"
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className="min-h-[42px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                >
                  <option value="ALL">Tất cả vai trò</option>
                  {(Object.keys(ROLE_LABELS) as UserRole[]).map((r) => (
                    <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                  ))}
                </select>
              </div>

              {/* High-density table */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="py-3 px-4 font-semibold">Mã NV</th>
                        <th className="py-3 px-4 font-semibold">Họ và tên</th>
                        <th className="py-3 px-4 font-semibold">Vai trò</th>
                        <th className="py-3 px-4 font-semibold">Tổ / Bậc thợ</th>
                        {canSeePii && <th className="py-3 px-4 font-semibold">SĐT đăng nhập</th>}
                        {canManageWorkers && <th className="py-3 px-4 font-semibold">Mã PIN</th>}
                        <th className="py-3 px-4 font-semibold text-right">Đơn giá ngày</th>
                        <th className="py-3 px-4 font-semibold text-right">
                          TC {Math.round(otPolicy.weekdayMultiplier * 100)}%/h
                        </th>
                        <th className="py-3 px-4 font-semibold">Trạng thái</th>
                        {canManageWorkers && <th className="py-3 px-4 font-semibold">Thao tác</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {filteredWorkers.map((w) => {
                        const teamName = teams.find((t) => t.id === w.teamId)?.name || 'Ban chỉ huy';
                        const weekdayOtHourly = computeOvertimeHourlyRate(
                          w.dailyRate,
                          'WEEKDAY',
                          otPolicy,
                          w.customOtHourlyRate
                        );
                        return (
                          <tr key={w.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                            <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {w.employeeCode}
                            </td>
                            <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                              {w.fullName}
                            </td>
                            <td className="py-2.5 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {ROLE_LABELS[w.role]}
                            </td>
                            <td className="py-2.5 px-4 text-xs text-slate-600 dark:text-slate-300">
                              <span className="font-medium text-slate-800 dark:text-slate-200">{teamName}</span>
                              <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                              <span>{w.trade}</span>
                            </td>
                            {canSeePii && (
                              <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                {w.phone || '—'}
                              </td>
                            )}
                            {canManageWorkers && (
                              <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                                {roleGetsPin(w.role) ? (
                                  <span className="inline-flex items-center gap-2 font-mono tabular-nums text-slate-700 dark:text-slate-200">
                                    {LIVE_MODE ? (
                                      <span title="PIN được băm, chỉ hiện một lần khi cấp. Quên PIN → bấm Cấp lại PIN.">••••••</span>
                                    ) : (
                                      <>
                                        <span>{revealPinId === w.id ? getDemoPin(w.id) : '••••••'}</span>
                                        <button
                                          type="button"
                                          aria-label={revealPinId === w.id ? 'Ẩn PIN' : 'Xem PIN'}
                                          onClick={() => setRevealPinId(revealPinId === w.id ? null : w.id)}
                                          className="text-slate-500 hover:text-slate-800 dark:hover:text-white"
                                        >
                                          {revealPinId === w.id ? <EyeOffIcon className="w-3.5 h-3.5" /> : <EyeIcon className="w-3.5 h-3.5" />}
                                        </button>
                                      </>
                                    )}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">Đăng nhập Google</span>
                                )}
                              </td>
                            )}
                            <td className="py-2.5 px-4 font-mono tabular-nums text-right font-medium text-slate-900 dark:text-white whitespace-nowrap">
                              {w.dailyRate.toLocaleString('vi-VN')}đ
                            </td>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-right text-xs text-[#0B4A7D] dark:text-sky-400 whitespace-nowrap">
                              {weekdayOtHourly.toLocaleString('vi-VN')}đ
                            </td>
                            <td className="py-2.5 px-4 text-xs font-medium whitespace-nowrap">
                              <span
                                className={
                                  w.status === 'ACTIVE'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-red-600 dark:text-red-400'
                                }
                              >
                                {w.status === 'ACTIVE' ? 'Hoạt động' : 'Tạm khóa'}
                              </span>
                            </td>
                            {canManageWorkers && (
                              <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                                {roleGetsPin(w.role) ? (
                                  <div className="inline-flex items-center gap-3 mr-3 align-middle">
                                    <button
                                      type="button"
                                      disabled={credBusyId === w.id}
                                      onClick={() => {
                                        if (!window.confirm(`Cấp lại PIN cho ${w.fullName}? PIN cũ sẽ không còn dùng được.`)) return;
                                        setCredBusyId(w.id);
                                        void issuePinsAndShow([w], `Phiếu tài khoản — ${w.fullName}`, true).finally(() =>
                                          setCredBusyId(null)
                                        );
                                      }}
                                      className="inline-flex items-center gap-1 font-semibold text-[#0B4A7D] dark:text-sky-300 hover:underline disabled:opacity-50"
                                    >
                                      <KeyRound className="w-3.5 h-3.5" /> Cấp lại PIN
                                    </button>
                                    <button
                                      type="button"
                                      disabled={credBusyId === w.id}
                                      onClick={() => {
                                        if (!LIVE_MODE) {
                                          setWorkerNotice(`Bản demo: thiết bị của ${w.fullName} chưa bị khóa. Bản dùng thật khóa mỗi tài khoản vào 1 điện thoại và Admin mở khóa tại đây.`);
                                          return;
                                        }
                                        setCredBusyId(w.id);
                                        resetWorkerDevice(w.id)
                                          .then(() => setWorkerNotice(`Đã mở khóa thiết bị cho ${w.fullName}. Họ có thể đăng nhập trên điện thoại mới.`))
                                          .catch((err: unknown) =>
                                            setWorkerNotice(err instanceof Error ? err.message : 'Không thể mở khóa thiết bị.')
                                          )
                                          .finally(() => setCredBusyId(null));
                                      }}
                                      className="inline-flex items-center gap-1 font-semibold text-slate-600 dark:text-slate-300 hover:underline disabled:opacity-50"
                                    >
                                      <Smartphone className="w-3.5 h-3.5" /> Mở khóa máy
                                    </button>
                                  </div>
                                ) : null}
                                <button
                                  type="button"
                                  data-testid={`edit-worker-${w.employeeCode}`}
                                  onClick={() => setEditingWorker(w)}
                                  className="inline-flex items-center gap-1 mr-3 align-middle font-semibold text-[#0B4A7D] dark:text-sky-300 hover:underline"
                                >
                                  <PencilIcon className="w-3.5 h-3.5" /> Sửa
                                </button>
                                <button
                                  type="button"
                                  data-testid={`delete-worker-${w.employeeCode}`}
                                  disabled={w.id === currentUser.uid}
                                  title={w.id === currentUser.uid ? 'Không thể xóa chính tài khoản đang đăng nhập' : undefined}
                                  onClick={() => {
                                    if (!window.confirm(`Xóa nhân sự ${w.fullName} (${w.employeeCode})? PIN sẽ bị thu hồi; lịch sử chấm công đã ghi vẫn được giữ.`)) return;
                                    if (onDeleteWorker(w.id)) {
                                      if (!LIVE_MODE) removeDemoCredential(w.id);
                                      else void setWorkerCredentialActive(w.id, false).catch(() => undefined);
                                      setWorkerNotice(`Đã xóa nhân sự ${w.fullName} (${w.employeeCode}).`);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 align-middle font-semibold text-red-700 dark:text-red-400 hover:underline disabled:opacity-40 disabled:no-underline"
                                >
                                  <Trash2 className="w-3.5 h-3.5" /> Xóa
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                      {filteredWorkers.length === 0 && (
                        <tr>
                          <td colSpan={(canSeePii ? 8 : 7) + (canManageWorkers ? 2 : 0)} className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                            Không tìm thấy nhân sự phù hợp với bộ lọc hiện tại.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* LIVE SITE MAP (W-15, W-16, W-17, W-18) */}
          {section === 'livemap' && activeSite && activeShift && (
            <LiveSiteMapPanel
              sites={sites}
              activeSite={activeSite}
              siteZones={siteZones}
              teams={teams}
              workers={workers}
              workerLocations={workerLocations}
              attendanceEvents={attendanceEvents}
              shift={activeShift}
              holidays={holidays}
              explanations={explanations}
              leaveRequests={leaveRequests}
              otOrders={otOrders}
              confirmedDayKeys={confirmedDayKeys}
              todayDateStr={todayDateStr}
              canViewPii={canSeePii}
              locationHistory={locationHistory}
              securityFlags={securityFlags}
              onAuditLocationReplay={onAuditLocationReplay}
              onSelectSiteId={onSelectSiteId}
              onSimulateMoveWorker={onSimulateMoveWorker}
              onJumpToApprovals={() => setSection('approvals')}
            />
          )}

          {/* APPROVALS CENTER (W-06: 2-level, batch approve, OT & AUTO_OK -> CONFIRMED) */}
          {section === 'approvals' && activeSite && activeShift && (
            <ApprovalsCenterPanel
              activeSite={activeSite}
              workers={workers}
              shift={activeShift}
              holidays={holidays}
              attendanceEvents={attendanceEvents}
              explanations={explanations}
              leaveRequests={leaveRequests}
              leaveBalances={leaveBalances}
              otOrders={otOrders}
              otPolicy={otPolicy}
              confirmedDayKeys={confirmedDayKeys}
              todayDateStr={todayDateStr}
              canApproveL1={
                hasEffectivePermission(currentUser, 'approval:level1') ||
                hasEffectivePermission(currentUser, 'approval:final')
              }
              canApproveFinal={hasEffectivePermission(currentUser, 'approval:final')}
              onDecideExplanation={onDecideExplanation}
              onBatchApproveExplanations={onBatchApproveExplanations}
              onDecideLeave={onDecideLeave}
              onBatchApproveLeaves={onBatchApproveLeaves}
              onDecideOtOrder={onDecideOtOrder}
              onRunAutoConfirm={onRunAutoConfirm}
            />
          )}

          {/* HOLIDAYS CRUD (W-07: 11 preloaded Vietnamese holidays + add/edit/delete) */}
          {section === 'holidays' && (
            <HolidaysManagerPanel
              holidays={holidays}
              sites={sites}
              canConfigure={hasEffectivePermission(currentUser, 'holidays:configure')}
              onSaveHoliday={onSaveHoliday}
              onDeleteHoliday={onDeleteHoliday}
            />
          )}

          {/* SETTINGS, RBAC MATRIX & AUDIT LOGS */}
          {section === 'settings' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
                  Cài đặt hệ thống, Phân quyền &amp; Nhật ký
                </h1>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Cấu hình phân quyền RBAC 6 vai trò, nhật ký hệ thống bất biến và cài đặt ứng dụng PWA.
                </p>
              </div>

              {/* Role Preview & Firestore Seed Controls */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                  <div className="flex items-center gap-2">
                    <Shield className="w-5 h-5 text-[#0B4A7D] dark:text-sky-400" />
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Chuyển vai trò kiểm thử phân quyền
                    </h2>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Đổi vai trò để kiểm tra quyền xem dữ liệu PII (chỉ Admin và Kế toán thấy cột SĐT công nhân).
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {(['ADMIN', 'ACCOUNTANT', 'COMMANDER', 'ENGINEER', 'TEAM_LEADER', 'WORKER'] as UserRole[]).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => onChangePreviewRole(r)}
                        className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors ${
                          currentUser.role === r
                            ? 'border-[#0B4A7D] bg-[#EBF4FB] dark:bg-[#0B4A7D]/30 text-[#0B4A7D] dark:text-sky-300'
                            : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {ROLE_LABELS[r]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Đồng bộ Cloud Firestore &amp; Cài đặt PWA
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {firestoreConnected
                      ? 'Đã kết nối cơ sở dữ liệu Cloud Firestore với bộ luật bảo mật 8 trụ cột.'
                      : 'Đang chạy trên dữ liệu mẫu cục bộ. Đăng nhập Google Admin để đồng bộ trực tiếp lên Cloud Firestore.'}
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    {currentUser.authSource === 'google' && (
                      <button
                        type="button"
                        disabled={seedingFirestore}
                        onClick={() => void onSeedFirestore()}
                        className="min-h-[40px] px-4 rounded-lg bg-[#0B4A7D] text-white text-xs font-semibold hover:bg-[#083861] disabled:opacity-50 inline-flex items-center gap-2"
                      >
                        <Database className="w-4 h-4" />
                        <span>{seedingFirestore ? 'Đang nạp...' : 'Nạp lại dữ liệu mẫu Firestore'}</span>
                      </button>
                    )}
                    <PWAInstallButton compact />
                  </div>
                </div>
              </div>

              {/* RBAC Matrix */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Ma trận phân quyền 6 vai trò (Mục 2)
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="py-3 px-5 font-semibold">Vai trò</th>
                        <th className="py-3 px-4 font-semibold">Kênh dùng</th>
                        <th className="py-3 px-4 font-semibold">Duyệt cấp 1</th>
                        <th className="py-3 px-4 font-semibold">Duyệt cuối &amp; Chốt công</th>
                        <th className="py-3 px-4 font-semibold">Lương &amp; Hồ sơ PII</th>
                        <th className="py-3 px-5 font-semibold">Cấu hình công trường</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {(['WORKER', 'TEAM_LEADER', 'ENGINEER', 'COMMANDER', 'ACCOUNTANT', 'ADMIN'] as UserRole[]).map((r) => (
                        <tr key={r}>
                          <td className="py-2.5 px-5 font-medium text-slate-900 dark:text-white">{ROLE_LABELS[r]}</td>
                          <td className="py-2.5 px-4 text-xs text-slate-600 dark:text-slate-300">{ROLE_CHANNELS[r]}</td>
                          <td className="py-2.5 px-4 text-xs">{hasPermission(r, 'approval:level1') ? 'Có' : '—'}</td>
                          <td className="py-2.5 px-4 text-xs">{hasPermission(r, 'approval:final') ? 'Có' : '—'}</td>
                          <td className="py-2.5 px-4 text-xs">{hasPermission(r, 'documents:pii_view') ? 'Có' : '—'}</td>
                          <td className="py-2.5 px-5 text-xs">{hasPermission(r, 'sites:configure') ? 'Có' : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* W-12 Comprehensive Audit Log Search/Export, Device Binding & Anti-Spoofing Security */}
              {activeSite && (
                <AuditSecurityPanel
                  activeSite={activeSite}
                  auditLogs={auditLogs}
                  deviceBindings={deviceBindings}
                  securityFlags={securityFlags}
                  canManageSecurity={
                    hasEffectivePermission(currentUser, 'accounts:manage') ||
                    currentUser.role === 'ADMIN'
                  }
                  onResetDeviceBinding={onResetDeviceBinding}
                  onResolveSecurityFlag={onResolveSecurityFlag}
                />
              )}
            </div>
          )}

          {/* MONTHLY TIMESHEET MATRIX (W-08: Người × Ngày, Override Drawer, Lock/Unlock, Excel/PDF) */}
          {section === 'timesheets' && activeSite && activeShift && (
            <TimesheetMatrixPanel
              company={company}
              site={activeSite}
              teams={siteTeams}
              workers={workers}
              shift={activeShift}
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
              todayDateStr={todayDateStr}
              selectedMonthKey={selectedMonthKey}
              onChangeMonthKey={setSelectedMonthKey}
              currentUser={currentUser}
              onSaveOverride={onSaveTimesheetOverride}
              onLockPeriod={onLockPayrollPeriod}
              onUnlockPeriod={onUnlockPayrollPeriod}
            />
          )}

          {/* OVERTIME, SEGMENTED PAYROLL, RATE HISTORY & ADJUSTMENTS (W-09 + W-10) */}
          {section === 'payroll' && activeSite && activeShift && (
            <OvertimePayrollPanel
              company={company}
              site={activeSite}
              teams={siteTeams}
              workers={siteWorkers}
              shift={activeShift}
              holidays={holidays}
              attendanceEvents={attendanceEvents}
              explanations={explanations}
              leaveRequests={leaveRequests}
              confirmedDayKeys={confirmedDayKeys}
              policy={otPolicy}
              orders={otOrders}
              wageRateHistory={wageRateHistory}
              timesheetOverrides={timesheetOverrides}
              payrollAdjustments={payrollAdjustments}
              payrollPeriods={payrollPeriods}
              todayDateStr={todayDateStr}
              selectedMonthKey={selectedMonthKey}
              onChangeMonthKey={setSelectedMonthKey}
              currentUserRole={currentUser.role}
              currentUserPermissions={currentUser.permissions}
              currentUserName={currentUser.fullName}
              onSavePolicy={onSaveOtPolicy}
              onCreateOrder={onCreateOtOrder}
              onDecideOrder={onDecideOtOrder}
              onUpdateWorkerRates={onUpdateWorkerRates}
              onAddWageRateHistory={onAddWageRateHistory}
              onAddPayrollAdjustment={onAddPayrollAdjustment}
              onDeletePayrollAdjustment={onDeletePayrollAdjustment}
            />
          )}

          {/* ADMIN & MANAGEMENT ACCOUNTS + GRANULAR PERMISSIONS */}
          {section === 'accounts' && (
            <AccountManagementPanel
              currentUser={currentUser}
              sites={allSites}
              accounts={managementAccounts}
              onCreateAccount={onCreateManagementAccount}
              onUpdateAccount={onUpdateManagementAccount}
              onToggleAccountStatus={onToggleManagementAccountStatus}
              onImpersonateAccount={onImpersonateAccount}
            />
          )}

          {/* SPRINT 4: DOCUMENTS & CCCD VAULT (W-05) */}
          {section === 'documents' && activeSite && (
            <DocumentsVaultPanel
              activeSite={activeSite}
              workers={workers}
              documents={workerDocuments}
              todayDateStr={todayDateStr}
              canViewPii={canSeePii}
              currentUserName={currentUser.fullName}
              currentUserRole={currentUser.role}
              onAddDocument={onAddWorkerDocument}
              onAuditDocumentView={onAuditDocumentView}
            />
          )}

          {/* SPRINT 4: BROADCAST NOTIFICATIONS CENTER (W-11) */}
          {section === 'notifications' && activeSite && (
            <BroadcastCenterPanel
              activeSite={activeSite}
              teams={teams}
              workers={workers}
              broadcasts={broadcastMessages}
              onSendBroadcast={onSendBroadcast}
            />
          )}
        </main>
      </div>

      {/* 5-STEP VIRTUAL SITE SETUP WIZARD (W-14, W-02, W-03) */}
      {siteWizard.open && activeShift && (
        <SiteSetupWizard
          mode={siteWizard.mode}
          initialSite={siteWizard.mode === 'edit' ? activeSite : undefined}
          initialZone={siteWizard.mode === 'edit' ? activeZone : undefined}
          initialShift={activeShift}
          nextSuggestedCode={`CT-${String(allSites.length + 1).padStart(2, '0')}`}
          commanders={commandersList}
          onClose={() => setSiteWizard({ open: false, mode: 'create' })}
          onActivate={(payload) => {
            onActivateSiteWizard(payload);
            setSiteNotice(
              siteWizard.mode === 'edit'
                ? `Đã cập nhật ranh giới GPS (${payload.zone.shape}) và cấu hình ca 4 mốc cho ${payload.site.code}.`
                : `Đã kích hoạt Công trường ảo ${payload.site.code} — ${payload.site.name} (${payload.zone.areaM2.toLocaleString('vi-VN')} m²).`
            );
            setSiteWizard({ open: false, mode: 'create' });
          }}
        />
      )}

      {/* 4-STEP EXCEL / CSV WORKER IMPORT MODAL (W-21) */}
      {showImportModal && activeSite && (
        <WorkerImportModal
          site={activeSite}
          teams={teams}
          existingWorkers={workers}
          onClose={() => setShowImportModal(false)}
          onConfirmImport={({ fileName, preview }) => {
            const created = onConfirmWorkerImport({ siteId: activeSite.id, fileName, preview });
            setWorkerNotice(
              `Đã nhập thành công từ ${fileName}: +${preview.createCount} nhân sự mới, ${preview.updateCount} cập nhật (bỏ qua ${preview.errorCount} lỗi & ${preview.skipCount} trùng).`
            );
            setShowImportModal(false);
            if (created && created.length > 0) {
              void issuePinsAndShow(created, `Phiếu tài khoản — nhập từ ${fileName}`);
            }
          }}
        />
      )}

      {/* THÊM NHÂN SỰ THỦ CÔNG → tự cấp PIN */}
      {showAddWorkerModal && activeSite && (
        <AddWorkerModal
          site={activeSite}
          teams={teams}
          existingWorkers={workers}
          onClose={() => setShowAddWorkerModal(false)}
          onSubmit={(worker) => {
            onCreateWorker(worker);
            setShowAddWorkerModal(false);
            setWorkerNotice(`Đã thêm nhân sự ${worker.fullName} (${worker.employeeCode}).`);
            void issuePinsAndShow([worker], `Phiếu tài khoản — ${worker.fullName}`);
          }}
        />
      )}

      {/* SỬA THÔNG TIN NHÂN SỰ */}
      {editingWorker && activeSite && (
        <AddWorkerModal
          site={activeSite}
          teams={teams}
          existingWorkers={workers}
          initial={editingWorker}
          onClose={() => setEditingWorker(null)}
          onSubmit={(worker) => {
            const old = editingWorker;
            onUpdateWorker(worker);
            setEditingWorker(null);
            setWorkerNotice(`Đã cập nhật thông tin ${worker.fullName} (${worker.employeeCode}).`);
            if (roleGetsPin(worker.role) && old.phone !== worker.phone) {
              // Đổi SĐT đăng nhập → thu hồi PIN cũ và cấp PIN mới.
              if (!LIVE_MODE) removeDemoCredential(worker.id);
              void issuePinsAndShow([worker], `Phiếu tài khoản — ${worker.fullName}`, true);
            }
            if (LIVE_MODE && old.status !== worker.status) {
              void setWorkerCredentialActive(worker.id, worker.status === 'ACTIVE').catch(() => undefined);
            }
          }}
        />
      )}

      {/* PHIẾU TÀI KHOẢN: SĐT + PIN (hiện một lần) */}
      {pinSheet && (
        <WorkerPinSheetModal
          title={pinSheet.title}
          rows={pinSheet.rows}
          error={pinSheet.error}
          onClose={() => setPinSheet(null)}
        />
      )}
    </div>
  );
};
