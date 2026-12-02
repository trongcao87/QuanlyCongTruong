import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { enqueueOutbox, loadOutbox, removeFromOutbox } from './lib/attendanceOutbox';
import {
  onAuthStateChanged,
  signInWithCustomToken,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  type User,
} from 'firebase/auth';
import {
  auth,
  googleProvider,
  testConnection,
  seedFirestoreBaseline,
  recordConsentInFirestore,
  appendAuditLogInFirestore,
  fetchCollectionSafely,
  saveOtPolicyInFirestore,
  createOtOrderInFirestore,
  updateOtOrderStatusInFirestore,
  updateWorkerRatesInFirestore,
  createSiteInFirestore,
  subscribeAttendanceEvents,
  createManagementAccountInFirestore,
  updateManagementAccountInFirestore,
  saveSiteZoneInFirestore,
  saveShiftTemplateInFirestore,
  recordAttendanceEventInFirestore,
  syncImportedWorkersToFirestore,
  upsertWorkerLocationInFirestore,
  subscribeWorkerLocations,
  saveExplanationInFirestore,
  saveLeaveRequestInFirestore,
  saveLeaveBalanceInFirestore,
  saveNotificationInFirestore,
  markNotificationReadInFirestore,
  saveHolidayInFirestore,
  deleteHolidayInFirestore,
  saveWageRateHistoryInFirestore,
  saveTimesheetOverrideInFirestore,
  savePayrollAdjustmentInFirestore,
  deletePayrollAdjustmentInFirestore,
  savePayrollPeriodInFirestore,
  saveWorkerDocumentInFirestore,
  saveWorkerProfileInFirestore,
  saveBroadcastMessageInFirestore,
  saveDeviceBindingInFirestore,
  resolveSecurityFlagInFirestore,
} from './lib/firebase';
import { normalizeZones } from './shared/zoneNormalize';
import {
  SEED_COMPANY,
  SEED_SITES,
  SEED_SITE_ZONES,
  SEED_SHIFT_TEMPLATES,
  SEED_TEAMS,
  SEED_WORKERS,
  SEED_HOLIDAYS_2026,
  SEED_INITIAL_AUDIT_LOGS,
  SEED_OT_POLICIES,
  SEED_OT_ORDERS,
  SEED_MANAGEMENT_ACCOUNTS,
  SEED_ATTENDANCE_EVENTS,
  SEED_WORKER_LOCATIONS,
  SEED_EXPLANATIONS,
  SEED_LEAVE_REQUESTS,
  SEED_LEAVE_BALANCES,
  SEED_NOTIFICATIONS,
  SEED_NOVEMBER_ATTENDANCE_EVENTS,
  SEED_NOVEMBER_OT_ORDERS,
  SEED_NOVEMBER_LEAVES,
  SEED_WAGE_RATE_HISTORY,
  SEED_TIMESHEET_OVERRIDES,
  SEED_PAYROLL_ADJUSTMENTS,
  SEED_PAYROLL_PERIODS,
  SEED_WORKER_DOCUMENTS,
  SEED_BROADCAST_MESSAGES,
  SEED_LOCATION_HISTORY,
  SEED_DEVICE_BINDINGS,
  SEED_SECURITY_FLAGS,
} from './shared/seedData';
import type {
  AppNotification,
  AttendanceEvent,
  AttendanceSlot,
  ExplanationCategory,
  ExplanationRequest,
  ImportBatchRecord,
  LeaveBalance,
  LeaveRequest,
  LeaveType,
  Site,
  SiteZone,
  ShiftTemplate,
  Team,
  WorkerLocationPin,
  WorkerProfile,
  HolidayRecord,
  AuditLogRecord,
  OtRatePolicy,
  OtOrder,
  OtOrderStatus,
  ManagementAccount,
  Permission,
  UserRole,
  WorkspaceMode,
  ServerTimeInfo,
  WageRateHistoryEntry,
  TimesheetOverride,
  AttendanceDaySymbol,
  PayrollAdjustment,
  PayrollAdjustmentType,
  PayrollPeriodRecord,
  WorkerDocumentRecord,
  BroadcastMessageRecord,
  BroadcastTargetScope,
  BroadcastPriority,
  LocationHistoryPoint,
  DeviceBindingRecord,
  SecurityFlagRecord,
} from './shared/types';
import { canAccessSite, getDefaultPermissionsForRole, hasEffectivePermission } from './shared/rbac';
import { siteToDefaultZone } from './shared/geo';
import { mergeAttendanceEventsIdempotent } from './shared/attendanceEngine';
import {
  applyApprovedLeaveToBalance,
  calculateLeaveDays,
  classifyWorkerLivePresence,
  transitionRequestFinal,
  transitionRequestLevel1,
  validateLeaveAgainstBalance,
} from './shared/workflowEngine';
import { applyWorkerImportPreview, type evaluateWorkerImportRows } from './shared/excelImport';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthScreen, type PinAuthSuccess } from './components/AuthScreen';
import { findDemoCredential } from './lib/demoCredentials';
import { ConsentModal } from './components/ConsentModal';
import { WebAdminShell } from './components/WebAdminShell';
import { MobileWorkerShell } from './components/MobileWorkerShell';
import { OfflineBanner } from './components/PWAInstallButton';

interface SessionUser {
  uid: string;
  fullName: string;
  email?: string | null;
  phone?: string;
  role: UserRole;
  siteId: string;
  teamId?: string | null;
  allSitesAccess?: boolean;
  assignedSiteIds?: string[];
  permissions?: Permission[];
  impersonatedAccountId?: string | null;
  accessToken?: string | null;
  authSource: 'google' | 'pin' | 'demo';
}

function getInitialWorkspace(actor: { role: UserRole; permissions?: Permission[] }): WorkspaceMode {
  return hasEffectivePermission(actor, 'web_admin:access') ? 'admin' : 'mobile';
}

export default function App() {
  const [darkMode, setDarkMode] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [originalAdminSession, setOriginalAdminSession] = useState<SessionUser | null>(null);
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('admin');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [consentSubmitting, setConsentSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [firestoreConnected, setFirestoreConnected] = useState(false);
  const [seedingFirestore, setSeedingFirestore] = useState(false);
  const [seedMessage, setSeedMessage] = useState<string | null>(null);
  const [serverTime, setServerTime] = useState<ServerTimeInfo | null>(null);

  // Domain state (initialized from deterministic multi-site seed, hydrated from Firestore when signed in)
  const [sites, setSites] = useState<Site[]>(SEED_SITES);
  const [siteZones, setSiteZones] = useState<SiteZone[]>(SEED_SITE_ZONES);
  const [selectedSiteId, setSelectedSiteId] = useState<string>(SEED_SITES[0].id);
  const [shifts, setShifts] = useState<ShiftTemplate[]>(SEED_SHIFT_TEMPLATES);
  const [teams, setTeams] = useState<Team[]>(SEED_TEAMS);
  const [workers, setWorkers] = useState<WorkerProfile[]>(SEED_WORKERS);
  const [attendanceEvents, setAttendanceEvents] = useState<AttendanceEvent[]>(() => [
    ...SEED_ATTENDANCE_EVENTS,
    ...SEED_NOVEMBER_ATTENDANCE_EVENTS,
  ]);
  const [importBatches, setImportBatches] = useState<ImportBatchRecord[]>([]);
  const [holidays, setHolidays] = useState<HolidayRecord[]>(SEED_HOLIDAYS_2026);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>(SEED_INITIAL_AUDIT_LOGS);
  const [otPolicies, setOtPolicies] = useState<OtRatePolicy[]>(SEED_OT_POLICIES);
  const [otOrders, setOtOrders] = useState<OtOrder[]>(() => [
    ...SEED_OT_ORDERS,
    ...SEED_NOVEMBER_OT_ORDERS,
  ]);
  const [managementAccounts, setManagementAccounts] = useState<ManagementAccount[]>(
    SEED_MANAGEMENT_ACCOUNTS
  );
  // Sprint 2 domain state: Realtime locations, 2-level workflow, leave balances, notifications & confirmed days
  const [workerLocations, setWorkerLocations] = useState<WorkerLocationPin[]>(SEED_WORKER_LOCATIONS);
  const [explanations, setExplanations] = useState<ExplanationRequest[]>(SEED_EXPLANATIONS);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>(() => [
    ...SEED_LEAVE_REQUESTS,
    ...SEED_NOVEMBER_LEAVES,
  ]);
  const [leaveBalances, setLeaveBalances] = useState<LeaveBalance[]>(SEED_LEAVE_BALANCES);
  const [notifications, setNotifications] = useState<AppNotification[]>(SEED_NOTIFICATIONS);
  const [confirmedDayKeys, setConfirmedDayKeys] = useState<Set<string>>(() => new Set());
  // Sprint 3 domain state: Effective-dated wage rate history, timesheet overrides, payroll adjustments & period locks
  const [wageRateHistory, setWageRateHistory] = useState<WageRateHistoryEntry[]>(SEED_WAGE_RATE_HISTORY);
  const [timesheetOverrides, setTimesheetOverrides] = useState<TimesheetOverride[]>(SEED_TIMESHEET_OVERRIDES);
  const [payrollAdjustments, setPayrollAdjustments] = useState<PayrollAdjustment[]>(SEED_PAYROLL_ADJUSTMENTS);
  const [payrollPeriods, setPayrollPeriods] = useState<PayrollPeriodRecord[]>(SEED_PAYROLL_PERIODS);
  // Sprint 4 domain state: Documents/CCCD Vault, Broadcasts, Location History Replay, Device Bindings & Security Flags
  const [workerDocuments, setWorkerDocuments] = useState<WorkerDocumentRecord[]>(SEED_WORKER_DOCUMENTS);
  const [broadcastMessages, setBroadcastMessages] = useState<BroadcastMessageRecord[]>(SEED_BROADCAST_MESSAGES);
  const [locationHistory] = useState<LocationHistoryPoint[]>(SEED_LOCATION_HISTORY);
  const [deviceBindings, setDeviceBindings] = useState<DeviceBindingRecord[]>(SEED_DEVICE_BINDINGS);
  const [securityFlags, setSecurityFlags] = useState<SecurityFlagRecord[]>(SEED_SECURITY_FLAGS);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  // Fetch authoritative server Vietnam clock + test Firestore connectivity on mount
  useEffect(() => {
    void testConnection().then((ok) => setFirestoreConnected(ok));

    const fetchServerClock = async () => {
      try {
        const res = await fetch('/api/v1/time');
        if (res.ok) {
          const data: ServerTimeInfo = await res.json();
          setServerTime(data);
        }
      } catch {
        // Offline fallback handled gracefully
      }
    };
    void fetchServerClock();
    const timer = window.setInterval(() => {
      void fetchServerClock();
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  // Support ?autostart=1&mode=admin|mobile&role=ADMIN|WORKER for fast verification
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      const roleParam = (params.get('role') || 'ADMIN').toUpperCase() as UserRole;
      const validRoles: UserRole[] = [
        'WORKER',
        'ENGINEER',
        'TEAM_LEADER',
        'COMMANDER',
        'ACCOUNTANT',
        'ADMIN',
      ];
      const chosenRole = validRoles.includes(roleParam) ? roleParam : 'ADMIN';
      const modeParam = params.get('mode');
      const matched = SEED_WORKERS.find((w) => w.role === chosenRole) || SEED_WORKERS[0];
      const nextSession: SessionUser = {
        uid: matched.id,
        fullName: matched.fullName,
        email: chosenRole === 'ADMIN' ? 'giasuqsonline@gmail.com' : undefined,
        role: chosenRole,
        siteId: matched.siteId,
        teamId: matched.teamId || null,
        allSitesAccess: chosenRole === 'ADMIN' || chosenRole === 'ACCOUNTANT',
        assignedSiteIds:
          chosenRole === 'ADMIN' || chosenRole === 'ACCOUNTANT'
            ? SEED_SITES.map((s) => s.id)
            : [matched.siteId],
        permissions: getDefaultPermissionsForRole(chosenRole),
        authSource: 'demo',
      };
      setSessionUser(nextSession);
      setWorkspaceMode(modeParam === 'mobile' ? 'mobile' : getInitialWorkspace(nextSession));
      if (params.get('consent') !== 'required') {
        setConsentAccepted(true);
      }
    }
  }, []);

  const hydrateFromFirestore = useCallback(async () => {
    try {
      const [
        fsSites,
        fsZones,
        fsShifts,
        fsTeams,
        fsUsers,
        fsHolidays,
        fsOtPolicies,
        fsOtOrders,
        fsMgmtAccounts,
        fsAttendance,
        fsLocations,
        fsExplanations,
        fsLeaves,
        fsLeaveBalances,
        fsNotifications,
        fsWageRates,
        fsOverrides,
        fsAdjustments,
        fsPeriods,
        fsDocuments,
        fsBroadcasts,
        fsDevices,
        fsFlags,
      ] = await Promise.all([
        fetchCollectionSafely<Site>('sites'),
        fetchCollectionSafely<SiteZone>('site_zones'),
        fetchCollectionSafely<ShiftTemplate>('shift_templates'),
        fetchCollectionSafely<Team>('teams'),
        fetchCollectionSafely<WorkerProfile>('users'),
        fetchCollectionSafely<HolidayRecord>('holidays'),
        fetchCollectionSafely<OtRatePolicy>('ot_policies'),
        fetchCollectionSafely<OtOrder>('ot_orders'),
        fetchCollectionSafely<ManagementAccount>('management_accounts'),
        fetchCollectionSafely<AttendanceEvent>('attendance_events'),
        fetchCollectionSafely<WorkerLocationPin>('worker_locations'),
        fetchCollectionSafely<ExplanationRequest>('explanations'),
        fetchCollectionSafely<LeaveRequest>('leave_requests'),
        fetchCollectionSafely<LeaveBalance>('leave_balances'),
        fetchCollectionSafely<AppNotification>('notifications'),
        fetchCollectionSafely<WageRateHistoryEntry>('wage_rates'),
        fetchCollectionSafely<TimesheetOverride>('timesheet_overrides'),
        fetchCollectionSafely<PayrollAdjustment>('payroll_adjustments'),
        fetchCollectionSafely<PayrollPeriodRecord>('payroll_periods'),
        fetchCollectionSafely<WorkerDocumentRecord>('worker_documents'),
        fetchCollectionSafely<BroadcastMessageRecord>('broadcast_messages'),
        fetchCollectionSafely<DeviceBindingRecord>('device_bindings'),
        fetchCollectionSafely<SecurityFlagRecord>('security_flags'),
      ]);
      if (fsSites.length > 0) {
        setSites(fsSites);
        setSelectedSiteId((prev) => (fsSites.some((s) => s.id === prev) ? prev : fsSites[0].id));
      }
      if (fsZones.length > 0) setSiteZones(normalizeZones(fsZones));
      if (fsShifts.length > 0) setShifts(fsShifts);
      if (fsTeams.length > 0) setTeams(fsTeams);
      if (fsUsers.length > 0) setWorkers(fsUsers);
      if (fsHolidays.length > 0) {
        setHolidays([...fsHolidays].sort((a, b) => a.date.localeCompare(b.date)));
      }
      if (fsOtPolicies.length > 0) {
        setOtPolicies(fsOtPolicies);
      }
      if (fsOtOrders.length > 0) {
        setOtOrders(
          fsOtOrders.map((o) => ({
            ...o,
            createdAtIso: o.createdAtIso || new Date().toISOString(),
          }))
        );
      }
      if (fsMgmtAccounts.length > 0) {
        setManagementAccounts(
          fsMgmtAccounts.map((acc) => ({
            ...acc,
            createdAtIso: acc.createdAtIso || new Date().toISOString(),
            updatedAtIso: acc.updatedAtIso || new Date().toISOString(),
          }))
        );
      }
      if (fsAttendance.length > 0) {
        setAttendanceEvents((prev) => mergeAttendanceEventsIdempotent(prev, fsAttendance).merged);
      }
      if (fsLocations.length > 0) setWorkerLocations(fsLocations);
      if (fsExplanations.length > 0) setExplanations(fsExplanations);
      if (fsLeaves.length > 0) setLeaveRequests(fsLeaves);
      if (fsLeaveBalances.length > 0) setLeaveBalances(fsLeaveBalances);
      if (fsNotifications.length > 0) setNotifications(fsNotifications);
      if (fsWageRates.length > 0) setWageRateHistory(fsWageRates);
      if (fsOverrides.length > 0) setTimesheetOverrides(fsOverrides);
      if (fsAdjustments.length > 0) setPayrollAdjustments(fsAdjustments);
      if (fsPeriods.length > 0) setPayrollPeriods(fsPeriods);
      if (fsDocuments.length > 0) setWorkerDocuments(fsDocuments);
      if (fsBroadcasts.length > 0) setBroadcastMessages(fsBroadcasts);
      if (fsDevices.length > 0) setDeviceBindings(fsDevices);
      if (fsFlags.length > 0) setSecurityFlags(fsFlags);
    } catch (err) {
      // Keep local seed dataset interactive if Firestore hasn't been seeded yet
      console.warn('Firestore initial hydrate skipped or awaiting seed:', err);
    }
  }, []);

  // Realtime Firestore subscription for worker_locations when Google-authenticated
  useEffect(() => {
    if (!firebaseUser || sessionUser?.authSource !== 'google') return;
    const unsub = subscribeWorkerLocations((livePins) => {
      if (livePins.length > 0) {
        setWorkerLocations((prev) => {
          const map = new Map(prev.map((p) => [p.workerId, p]));
          for (const pin of livePins) {
            map.set(pin.workerId, pin);
          }
          return Array.from(map.values());
        });
      }
    });
    return () => unsub();
  }, [firebaseUser, sessionUser?.authSource]);

  // Firebase Auth listener
  useEffect(() => {
    void getRedirectResult(auth).catch((err: unknown) => {
      setAuthError(
        err instanceof Error ? `Không thể đăng nhập Google: ${err.message}` : 'Không thể đăng nhập bằng Google.'
      );
    });
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (!user) {
        setAuthReady(true);
        return;
      }
      void user
        .getIdTokenResult()
        .then((tok) => {
          // Công nhân đăng nhập bằng SĐT+PIN (custom token có claim workerPin):
          // phiên do onPinLoginSuccess dựng, tuyệt đối không cấp quyền Admin.
          if (tok.claims.workerPin === true) return;
          setSessionUser({
            uid: user.uid,
            fullName: user.displayName || user.email || 'Quản trị viên',
            email: user.email,
            role: 'ADMIN',
            siteId: SEED_SITES[0].id,
            allSitesAccess: true,
            assignedSiteIds: SEED_SITES.map((s) => s.id),
            permissions: getDefaultPermissionsForRole('ADMIN'),
            authSource: 'google',
          });
          setWorkspaceMode('admin');
          void hydrateFromFirestore();
        })
        .catch(() => undefined)
        .finally(() => setAuthReady(true));
    });
    return () => unsub();
  }, [hydrateFromFirestore]);

  const [syncAlert, setSyncAlert] = useState<string | null>(null);
  const [localOnlyDismissed, setLocalOnlyDismissed] = useState(false);
  /** Ghi lên đám mây và báo lỗi cho người dùng (trước đây lỗi bị nuốt im lặng). */
  const cloudWrite = useCallback((label: string, task: Promise<unknown>) => {
    task.catch((err: unknown) => {
      let reason = err instanceof Error ? err.message : String(err);
      try {
        const parsed = JSON.parse(reason) as { error?: string };
        if (parsed?.error) reason = parsed.error;
      } catch {
        // không phải JSON
      }
      console.error('Cloud sync failed:', label, reason);
      setSyncAlert(`Không đồng bộ được ${label} lên đám mây (${reason.slice(0, 160)}). Thay đổi này mới chỉ có trên máy này.`);
    });
  }, []);

  const appendAudit = useCallback(
    (action: string, entity: string, entityId: string, summary: string) => {
      if (!sessionUser) return;
      const newEntry: AuditLogRecord = {
        id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        actorUid: sessionUser.uid,
        actorName: sessionUser.fullName,
        actorRole: sessionUser.role,
        action,
        entity,
        entityId,
        summary,
        siteId: selectedSiteId,
        atIso: new Date().toISOString(),
      };
      setAuditLogs((prev) => [newEntry, ...prev]);

      if ((sessionUser.authSource === 'google' || sessionUser.authSource === 'pin') && firebaseUser) {
        void appendAuditLogInFirestore({
          actorUid: firebaseUser.uid,
          actorName: sessionUser.fullName,
          actorRole: sessionUser.role,
          action,
          entity,
          entityId,
          summary,
          siteId: selectedSiteId,
        }).catch(() => undefined);
      }
    },
    [sessionUser, selectedSiteId, firebaseUser]
  );

  const handleGoogleLogin = async () => {
    setAuthError(null);
    setGoogleLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string } | null)?.code || '';
      // Điện thoại / PWA hay chặn cửa sổ popup → chuyển sang đăng nhập chuyển trang.
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (err2) {
          err = err2;
        }
      }
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setAuthError(
          err instanceof Error
            ? `Không thể đăng nhập Google: ${err.message}`
            : 'Không thể đăng nhập bằng Google. Vui lòng thử lại.'
        );
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const handlePinLoginSuccess = async (data: PinAuthSuccess) => {
    setAuthError(null);
    let accessToken = data.accessToken ?? null;

    // Bản dùng thật: đăng nhập Firebase bằng custom token để ghi chấm công lên Firestore.
    if (data.customToken) {
      try {
        const cred = await signInWithCustomToken(auth, data.customToken);
        accessToken = await cred.user.getIdToken();
      } catch {
        setAuthError('Không thể kết nối dịch vụ dữ liệu. Vui lòng thử lại.');
        return;
      }
      const b = (data.bootstrap || {}) as {
        site?: Site | null;
        zones?: SiteZone[];
        shifts?: ShiftTemplate[];
        teams?: Team[];
        me?: WorkerProfile | null;
        members?: WorkerProfile[];
      };
      const upsert = <T extends { id: string }>(prev: T[], incoming: T[]): T[] => {
        const map = new Map(prev.map((x) => [x.id, x]));
        for (const item of incoming) map.set(item.id, item);
        return Array.from(map.values());
      };
      if (b.site) setSites((prev) => upsert(prev, [b.site as Site]));
      if (b.zones?.length) setSiteZones((prev) => upsert(prev, normalizeZones(b.zones as SiteZone[])));
      if (b.shifts?.length) setShifts((prev) => upsert(prev, b.shifts as ShiftTemplate[]));
      if (b.teams?.length) setTeams((prev) => upsert(prev, b.teams as Team[]));
      const people = [...(b.members || []), ...(b.me ? [b.me] : [])];
      if (people.length) setWorkers((prev) => upsert(prev, people));
    }

    const isGlobal = data.user.role === 'ADMIN' || data.user.role === 'ACCOUNTANT';
    const nextSession: SessionUser = {
      uid: data.user.id,
      fullName: data.user.fullName,
      phone: data.user.phone,
      role: data.user.role,
      siteId: data.user.siteId,
      teamId: data.user.teamId,
      allSitesAccess: isGlobal,
      assignedSiteIds: isGlobal ? sites.map((s) => s.id) : [data.user.siteId],
      permissions: getDefaultPermissionsForRole(data.user.role),
      accessToken,
      authSource: 'pin',
    };
    setSessionUser(nextSession);
    setSelectedSiteId(data.user.siteId);
    setWorkspaceMode(getInitialWorkspace(nextSession));
    setConsentAccepted(false);
  };

  const handleAcceptConsent = async () => {
    if (!sessionUser) return;
    setConsentSubmitting(true);
    try {
      if ((sessionUser.authSource === 'google' || sessionUser.authSource === 'pin') && firebaseUser) {
        await recordConsentInFirestore(firebaseUser.uid);
      }
      setConsentAccepted(true);
      appendAudit(
        'ACCEPT_PDPL_CONSENT',
        'consents',
        sessionUser.uid,
        `${sessionUser.fullName} xác nhận đồng ý xử lý dữ liệu vị trí trong giờ làm (Luật 91/2025/QH15).`
      );
    } finally {
      setConsentSubmitting(false);
    }
  };

  const handleSeedFirestore = async () => {
    if (!firebaseUser || !sessionUser) return;
    setSeedingFirestore(true);
    setSeedMessage(null);
    try {
      await seedFirestoreBaseline(firebaseUser.uid, sessionUser.fullName);
      await hydrateFromFirestore();
      setSeedMessage(
        'Đã nạp thành công dữ liệu mẫu đa công trình (2 công trình CT-01 & CT-02, 4 tổ, 28 nhân sự, 5 tài khoản quản trị, 11 ngày lễ) lên Cloud Firestore.'
      );
    } catch (err) {
      setSeedMessage(
        err instanceof Error
          ? `Không thể đồng bộ lên Firestore: ${err.message}`
          : 'Lỗi khi nạp dữ liệu mẫu lên Firestore.'
      );
    } finally {
      setSeedingFirestore(false);
    }
  };

  const handleLogout = async () => {
    if (sessionUser?.authSource === 'pin' && sessionUser.accessToken && !firebaseUser) {
      await fetch('/api/v1/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionUser.accessToken}` },
      }).catch(() => undefined);
    }
    if (firebaseUser) {
      await signOut(auth).catch(() => undefined);
    }
    setSessionUser(null);
    setOriginalAdminSession(null);
    setConsentAccepted(false);
    setSeedMessage(null);
  };

  const handleChangePreviewRole = (role: UserRole) => {
    setOriginalAdminSession(null);
    setSessionUser((prev) => {
      if (!prev) return prev;
      const sample = workers.find((w) => w.role === role);
      const isGlobal = role === 'ADMIN' || role === 'ACCOUNTANT';
      const nextSiteId = sample?.siteId || prev.siteId;
      return {
        ...prev,
        uid: sample?.id || prev.uid,
        fullName: sample?.fullName || prev.fullName,
        phone: sample?.phone || prev.phone,
        role,
        siteId: nextSiteId,
        teamId: sample?.teamId || null,
        allSitesAccess: isGlobal,
        assignedSiteIds: isGlobal ? sites.map((s) => s.id) : [nextSiteId],
        permissions: getDefaultPermissionsForRole(role),
        impersonatedAccountId: null,
      };
    });
    if (!hasEffectivePermission({ role }, 'web_admin:access')) {
      setWorkspaceMode('mobile');
    }
  };

  const handleActivateSiteWizard = (payload: {
    site: Omit<Site, 'id' | 'companyId' | 'shiftTemplateId'> & { id?: string };
    zone: Omit<SiteZone, 'id' | 'siteId'>;
    shift: ShiftTemplate;
  }) => {
    const isEdit = Boolean(payload.site.id);
    const slug = payload.site.code.toLowerCase().replace(/[^a-z0-9]+/g, '');
    const siteId = payload.site.id || `site-${slug || Date.now()}-${Date.now().toString().slice(-4)}`;
    const shiftId = isEdit ? payload.shift.id : `shift-${siteId}`;
    const savedShift: ShiftTemplate = { ...payload.shift, id: shiftId };

    const savedSite: Site = {
      ...payload.site,
      id: siteId,
      companyId: SEED_COMPANY.id,
      shiftTemplateId: savedShift.id,
    };

    const savedZone: SiteZone = {
      ...payload.zone,
      id: `zone-${siteId}-v${payload.zone.version}`,
      siteId,
    };

    setShifts((prev) => {
      const exists = prev.some((s) => s.id === savedShift.id);
      return exists ? prev.map((s) => (s.id === savedShift.id ? savedShift : s)) : [...prev, savedShift];
    });

    setSites((prev) => {
      const exists = prev.some((s) => s.id === siteId);
      return exists ? prev.map((s) => (s.id === siteId ? savedSite : s)) : [...prev, savedSite];
    });

    setSiteZones((prev) => [
      ...prev.map((z) => (z.siteId === siteId ? { ...z, status: 'DRAFT' as const } : z)),
      savedZone,
    ]);

    if (!isEdit) {
      const newPolicy: OtRatePolicy = {
        id: `ot-policy-${siteId}`,
        siteId,
        hoursPerWorkday: 8,
        roundUnitMinutes: 30,
        weekdayMultiplier: 1.5,
        weekendMultiplier: 2.0,
        holidayMultiplier: 3.0,
      };
      setOtPolicies((prev) => [...prev, newPolicy]);
      setSelectedSiteId(siteId);
      if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
        void saveOtPolicyInFirestore(newPolicy).catch(() => undefined);
      }
    }

    appendAudit(
      isEdit ? 'UPDATE_SITE_GEOFENCE' : 'CREATE_VIRTUAL_SITE',
      'sites',
      siteId,
      `${isEdit ? 'Cập nhật ranh giới ảo' : 'Khởi tạo Công trường ảo'} ${savedSite.code} — ${savedSite.name} (${savedZone.shape}, ${savedZone.areaM2.toLocaleString('vi-VN')} m², sai số ±${savedZone.toleranceM}m).`
    );

    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      cloudWrite('thông tin công trường', createSiteInFirestore(savedSite));
      // Bản ranh giới cũ phải chuyển DRAFT trên đám mây, nếu không sau khi tải lại sẽ có 2 bản ACTIVE.
      for (const old of siteZones) {
        if (old.siteId === siteId && old.id !== savedZone.id && old.status === 'ACTIVE') {
          cloudWrite('ranh giới cũ', saveSiteZoneInFirestore({ ...old, status: 'DRAFT' }));
        }
      }
      cloudWrite('ranh giới công trường', saveSiteZoneInFirestore(savedZone));
      cloudWrite('ca làm việc', saveShiftTemplateInFirestore(savedShift));
    }
  };

  const handleDeleteSite = (siteId: string): boolean => {
    const target = sites.find((s) => s.id === siteId);
    const remaining = sites.filter((s) => s.id !== siteId && s.status !== 'COMPLETED');
    if (!target || remaining.length === 0) return false;
    const archived: Site = { ...target, status: 'COMPLETED' };
    setSites((prev) => prev.map((s) => (s.id === siteId ? archived : s)));
    if (selectedSiteId === siteId) setSelectedSiteId(remaining[0].id);
    appendAudit(
      'ARCHIVE_SITE',
      'sites',
      siteId,
      `Xóa (lưu trữ) công trường ${target.code} — ${target.name}. Dữ liệu chấm công cũ được giữ nguyên.`
    );
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      cloudWrite('việc xóa công trường', createSiteInFirestore(archived));
    }
    return true;
  };

  // Gửi chấm công lên máy chủ qua hộp thư đi bền vững: lỗi thì giữ lại và tự gửi lại, không nuốt im lặng.
  const outboxFlushing = useRef(false);
  const outboxHadError = useRef(false);
  const hasCloudSession =
    (sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && Boolean(firebaseUser);
  const flushAttendanceOutbox = useCallback(async () => {
    if (outboxFlushing.current || !hasCloudSession) return;
    if (loadOutbox().length === 0) return;
    outboxFlushing.current = true;
    let lastError: string | null = null;
    try {
      for (const evt of loadOutbox()) {
        try {
          await recordAttendanceEventInFirestore({ ...evt, synced: true });
          removeFromOutbox(evt.id);
        } catch (err) {
          let reason = err instanceof Error ? err.message : String(err);
          try {
            const parsed = JSON.parse(reason) as { error?: string };
            if (parsed?.error) reason = parsed.error;
          } catch {
            /* không phải JSON */
          }
          lastError = reason;
        }
      }
    } finally {
      outboxFlushing.current = false;
    }
    const left = loadOutbox().length;
    if (left > 0) {
      outboxHadError.current = true;
      setSyncAlert(
        `Còn ${left} lượt chấm công chưa gửi được lên máy chủ (${lastError || 'mất kết nối'}). Dữ liệu được giữ trên máy và sẽ tự gửi lại.`
      );
    } else if (outboxHadError.current) {
      outboxHadError.current = false;
      setSyncAlert(null);
    }
  }, [hasCloudSession]);

  useEffect(() => {
    if (!hasCloudSession) return;
    void flushAttendanceOutbox();
    const onOnline = () => void flushAttendanceOutbox();
    window.addEventListener('online', onOnline);
    const id = window.setInterval(() => void flushAttendanceOutbox(), 30000);
    return () => {
      window.removeEventListener('online', onOnline);
      window.clearInterval(id);
    };
  }, [hasCloudSession, flushAttendanceOutbox]);

  // Admin Google: nhận chấm công của mọi công nhân theo thời gian thực.
  useEffect(() => {
    if (!firebaseUser || sessionUser?.authSource !== 'google') return;
    const unsub = subscribeAttendanceEvents(
      (events) => {
        if (events.length > 0) {
          setAttendanceEvents((prev) => mergeAttendanceEventsIdempotent(prev, events).merged);
        }
      },
      () => undefined
    );
    return () => unsub();
  }, [firebaseUser, sessionUser?.authSource]);

  const handleRecordAttendanceEvents = useCallback(
    (incoming: AttendanceEvent[]) => {
      if (incoming.length === 0) return;
      setAttendanceEvents((prev) => {
        const res = mergeAttendanceEventsIdempotent(prev, incoming);
        return res.merged;
      });
      for (const evt of incoming) {
        appendAudit(
          'RECORD_ATTENDANCE',
          'attendance_events',
          evt.id,
          `${evt.workerName} chấm công ${evt.slot} lúc ${evt.timeStr} (${evt.source}, ${evt.insideZone ? 'trong vùng' : `sai số +${evt.distanceToEdgeM}m`}).`
        );
      }
      if (hasCloudSession) {
        enqueueOutbox(incoming);
        void flushAttendanceOutbox();
      }
    },
    [appendAudit, hasCloudSession, flushAttendanceOutbox]
  );

  const handleCreateWorker = (worker: WorkerProfile) => {
    setWorkers((prev) => [...prev, worker]);
    appendAudit(
      'CREATE_WORKER',
      'users',
      worker.id,
      `Tạo nhân sự ${worker.fullName} (${worker.employeeCode}) và cấp mã PIN đăng nhập.`
    );
    if (sessionUser?.authSource === 'google' && firebaseUser) {
      cloudWrite('hồ sơ nhân sự', saveWorkerProfileInFirestore(worker));
    }
  };

  const handleUpdateWorker = (worker: WorkerProfile) => {
    setWorkers((prev) => prev.map((w) => (w.id === worker.id ? worker : w)));
    appendAudit('UPDATE_WORKER', 'users', worker.id, `Sửa thông tin nhân sự ${worker.fullName} (${worker.employeeCode}).`);
    if (sessionUser?.authSource === 'google' && firebaseUser) {
      cloudWrite('thông tin nhân sự', saveWorkerProfileInFirestore(worker));
    }
  };

  /** Xóa nhân sự khỏi danh sách; lịch sử chấm công đã ghi vẫn giữ (lưu tên tại thời điểm chấm). */
  const handleDeleteWorker = (workerId: string): boolean => {
    const target = workers.find((w) => w.id === workerId);
    if (!target || target.id === sessionUser?.uid) return false;
    setWorkers((prev) => prev.filter((w) => w.id !== workerId));
    appendAudit('DELETE_WORKER', 'users', workerId, `Xóa nhân sự ${target.fullName} (${target.employeeCode}) và thu hồi PIN.`);
    if (sessionUser?.authSource === 'google' && firebaseUser) {
      // Luật Firestore không cho xóa hẳn hồ sơ: khóa hồ sơ trên đám mây.
      cloudWrite('việc xóa nhân sự', saveWorkerProfileInFirestore({ ...target, status: 'LOCKED' }));
    }
    return true;
  };

  const handleConfirmWorkerImport = (payload: {
    siteId: string;
    fileName: string;
    preview: ReturnType<typeof evaluateWorkerImportRows>;
  }): WorkerProfile[] => {
    const previousSnapshot = [...workers];
    const nextWorkers = applyWorkerImportPreview(workers, payload.preview);
    setWorkers(nextWorkers);
    const previousIds = new Set(previousSnapshot.map((w) => w.id));
    const createdWorkers = nextWorkers.filter((w) => !previousIds.has(w.id));

    const nowMs = Date.now();
    const batch: ImportBatchRecord = {
      id: `imp-${nowMs}`,
      siteId: payload.siteId,
      fileName: payload.fileName,
      importedByName: sessionUser?.fullName || 'Quản trị viên',
      createdCount: payload.preview.createCount,
      updatedCount: payload.preview.updateCount,
      errorCount: payload.preview.errorCount,
      skippedCount: payload.preview.skipCount,
      createdAtIso: new Date(nowMs).toISOString(),
      expiresUndoAtIso: new Date(nowMs + 24 * 60 * 60 * 1000).toISOString(),
      reverted: false,
      previousWorkersSnapshot: previousSnapshot,
    };
    setImportBatches((prev) => [batch, ...prev]);

    appendAudit(
      'IMPORT_WORKERS_EXCEL',
      'import_batches',
      batch.id,
      `Nhập Excel/CSV ${batch.fileName}: +${batch.createdCount} tạo mới, ${batch.updatedCount} cập nhật, ${batch.errorCount} dòng lỗi.`
    );

    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      const affected = nextWorkers.filter((w) => w.siteId === payload.siteId);
      void syncImportedWorkersToFirestore(affected, batch).catch(() => undefined);
    }
    return createdWorkers;
  };

  const handleUndoImportBatch = (batchId: string) => {
    const target = importBatches.find((b) => b.id === batchId);
    if (!target || target.reverted) return;
    setWorkers(target.previousWorkersSnapshot);
    setImportBatches((prev) =>
      prev.map((b) => (b.id === batchId ? { ...b, reverted: true } : b))
    );
    appendAudit(
      'UNDO_IMPORT_BATCH',
      'import_batches',
      batchId,
      `Hoàn tác lô nhập Excel ${target.fileName} (khôi phục ${target.previousWorkersSnapshot.length} nhân sự).`
    );
  };

  const handleSaveOtPolicy = (nextPolicy: OtRatePolicy) => {
    setOtPolicies((prev) => {
      const exists = prev.some((p) => p.siteId === nextPolicy.siteId);
      if (exists) {
        return prev.map((p) => (p.siteId === nextPolicy.siteId ? nextPolicy : p));
      }
      return [...prev, nextPolicy];
    });
    appendAudit(
      'UPDATE_OT_POLICY',
      'ot_policies',
      nextPolicy.id,
      `Cập nhật hệ số tăng ca: ${Math.round(nextPolicy.weekdayMultiplier * 100)}% / ${Math.round(
        nextPolicy.weekendMultiplier * 100
      )}% / ${Math.round(nextPolicy.holidayMultiplier * 100)}%, chuẩn ${nextPolicy.hoursPerWorkday}h/công, làm tròn xuống ${nextPolicy.roundUnitMinutes} phút.`
    );
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void saveOtPolicyInFirestore(nextPolicy).catch(() => undefined);
    }
  };

  const handleCreateOtOrder = (draft: Omit<OtOrder, 'id' | 'createdAtIso'>) => {
    const newOrder: OtOrder = {
      ...draft,
      id: `ot-ord-${Date.now()}`,
      createdAtIso: new Date().toISOString(),
    };
    setOtOrders((prev) => [newOrder, ...prev]);
    const worker = workers.find((w) => w.id === newOrder.workerId);
    appendAudit(
      'CREATE_OT_ORDER',
      'ot_orders',
      newOrder.id,
      `Tạo lệnh tăng ca ngày ${newOrder.date} (${newOrder.fromTime}–${newOrder.toTime}) cho ${worker?.fullName || newOrder.workerId} — trạng thái ${newOrder.status}.`
    );
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void createOtOrderInFirestore(newOrder).catch(() => undefined);
    }
  };

  const handleDecideOtOrder = (orderId: string, status: OtOrderStatus) => {
    const approverName = sessionUser?.fullName || 'Quản trị viên';
    setOtOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, status, approvedByName: approverName } : o))
    );
    const target = otOrders.find((o) => o.id === orderId);
    const worker = workers.find((w) => w.id === target?.workerId);
    appendAudit(
      status === 'APPROVED' ? 'APPROVE_OT_ORDER' : 'REJECT_OT_ORDER',
      'ot_orders',
      orderId,
      `${status === 'APPROVED' ? 'Duyệt' : 'Từ chối'} lệnh tăng ca của ${worker?.fullName || orderId} (${target?.date || ''} ${target?.fromTime || ''}–${target?.toTime || ''}).`
    );
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void updateOtOrderStatusInFirestore(orderId, status, approverName).catch(() => undefined);
    }
  };

  const handleUpdateWorkerRates = (
    workerId: string,
    updates: { dailyRate: number; dailyAllowance: number; customOtHourlyRate: number | null }
  ) => {
    setWorkers((prev) =>
      prev.map((w) =>
        w.id === workerId
          ? {
              ...w,
              dailyRate: updates.dailyRate,
              dailyAllowance: updates.dailyAllowance,
              customOtHourlyRate: updates.customOtHourlyRate,
            }
          : w
      )
    );
    const worker = workers.find((w) => w.id === workerId);
    appendAudit(
      'UPDATE_WORKER_OT_RATE',
      'users',
      workerId,
      `Cập nhật đơn giá cho ${worker?.fullName || workerId}: ngày công ${updates.dailyRate.toLocaleString('vi-VN')}đ, phụ cấp ${updates.dailyAllowance.toLocaleString('vi-VN')}đ${
        updates.customOtHourlyRate
          ? `, giờ gốc tăng ca riêng ${updates.customOtHourlyRate.toLocaleString('vi-VN')}đ/h`
          : ' (giờ tăng ca tự tính theo ngày công)'
      }.`
    );
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void updateWorkerRatesInFirestore(workerId, updates).catch(() => undefined);
    }
  };

  const handleCreateManagementAccount = (
    draft: Omit<ManagementAccount, 'id' | 'createdAtIso' | 'updatedAtIso'>
  ) => {
    const nowIso = new Date().toISOString();
    const newAccount: ManagementAccount = {
      ...draft,
      id: `mgmt-${Date.now()}`,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    setManagementAccounts((prev) => [newAccount, ...prev]);

    const scopeSummary = newAccount.allSitesAccess
      ? 'Toàn bộ công trình'
      : sites
          .filter((s) => newAccount.assignedSiteIds.includes(s.id))
          .map((s) => s.code)
          .join(', ');
    appendAudit(
      'CREATE_MANAGEMENT_ACCOUNT',
      'management_accounts',
      newAccount.id,
      `Tạo tài khoản ${newAccount.role} cho ${newAccount.fullName} (${newAccount.employeeCode}), phạm vi: ${scopeSummary}, ${newAccount.permissions.length} quyền.`
    );
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void createManagementAccountInFirestore(newAccount).catch(() => undefined);
    }
  };

  const handleUpdateManagementAccount = (updated: ManagementAccount) => {
    setManagementAccounts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));

    // If currently previewing this account, apply changes live
    if (sessionUser?.impersonatedAccountId === updated.id) {
      setSessionUser((prev) =>
        prev
          ? {
              ...prev,
              fullName: updated.fullName,
              role: updated.role,
              allSitesAccess: updated.allSitesAccess,
              assignedSiteIds: updated.assignedSiteIds,
              permissions: updated.permissions,
            }
          : prev
      );
    }

    const scopeSummary = updated.allSitesAccess
      ? 'Toàn bộ công trình'
      : sites
          .filter((s) => updated.assignedSiteIds.includes(s.id))
          .map((s) => s.code)
          .join(', ');
    appendAudit(
      'UPDATE_MANAGEMENT_ACCOUNT',
      'management_accounts',
      updated.id,
      `Cập nhật phân quyền tài khoản ${updated.fullName} (${updated.employeeCode}): vai trò ${updated.role}, phạm vi ${scopeSummary}, ${updated.permissions.length} quyền.`
    );
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void updateManagementAccountInFirestore(updated).catch(() => undefined);
    }
  };

  const handleToggleManagementAccountStatus = (accountId: string) => {
    const target = managementAccounts.find((a) => a.id === accountId);
    if (!target) return;
    const nextStatus = target.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE';
    const updated: ManagementAccount = {
      ...target,
      status: nextStatus,
      updatedAtIso: new Date().toISOString(),
    };
    setManagementAccounts((prev) => prev.map((a) => (a.id === accountId ? updated : a)));
    appendAudit(
      nextStatus === 'LOCKED' ? 'LOCK_MANAGEMENT_ACCOUNT' : 'UNLOCK_MANAGEMENT_ACCOUNT',
      'management_accounts',
      accountId,
      `${nextStatus === 'LOCKED' ? 'Tạm khóa' : 'Mở khóa'} tài khoản quản lý ${target.fullName} (${target.employeeCode}).`
    );
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void updateManagementAccountInFirestore(updated).catch(() => undefined);
    }
  };

  const handleImpersonateAccount = (account: ManagementAccount) => {
    if (!sessionUser) return;
    if (!originalAdminSession) {
      setOriginalAdminSession(sessionUser);
    }
    const allowedSites = sites.filter((s) => canAccessSite(account, s.id));
    const fallbackSiteId = allowedSites[0]?.id || sites[0].id;
    const nextSession: SessionUser = {
      uid: account.id,
      fullName: account.fullName,
      email: account.email,
      phone: account.phone,
      role: account.role,
      siteId: fallbackSiteId,
      allSitesAccess: account.allSitesAccess,
      assignedSiteIds: account.assignedSiteIds,
      permissions: account.permissions,
      impersonatedAccountId: account.id,
      authSource: sessionUser.authSource,
    };
    setSessionUser(nextSession);
    if (!allowedSites.some((s) => s.id === selectedSiteId)) {
      setSelectedSiteId(fallbackSiteId);
    }
    if (!hasEffectivePermission(nextSession, 'web_admin:access')) {
      setWorkspaceMode('mobile');
    } else {
      setWorkspaceMode('admin');
    }
  };

  const handleRestoreAdminSession = () => {
    if (!originalAdminSession) return;
    setSessionUser(originalAdminSession);
    setOriginalAdminSession(null);
    setWorkspaceMode('admin');
  };

  // ---------------------------------------------------------------------------
  // Sprint 2 Handlers: Live Location, 2-Level Approvals, Leave, Auto-Confirm, Holidays, Notifications
  // ---------------------------------------------------------------------------
  const pushNotification = useCallback(
    (draft: Omit<AppNotification, 'id' | 'read' | 'createdAtIso'>) => {
      const notif: AppNotification = {
        ...draft,
        id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        read: false,
        createdAtIso: new Date().toISOString(),
      };
      setNotifications((prev) => [notif, ...prev]);
      if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
        void saveNotificationInFirestore(notif).catch(() => undefined);
      }
    },
    [sessionUser?.authSource, firebaseUser]
  );

  const handleUpdateWorkerLocation = useCallback(
    (
      workerId: string,
      lat: number,
      lng: number,
      accuracyM: number = 10,
      minutesSinceUpdate: number = 0,
      note?: string
    ) => {
      const worker = workers.find((w) => w.id === workerId);
      if (!worker) return;
      const wSite = sites.find((s) => s.id === worker.siteId) || sites[0];
      const wZone =
        siteZones.find((z) => z.siteId === worker.siteId && z.status === 'ACTIVE') ||
        siteToDefaultZone(wSite);
      const checkedToday = attendanceEvents.some(
        (e) => e.workerId === workerId && e.date === (serverTime?.dateStr || '2026-12-02')
      );
      const evalRes = classifyWorkerLivePresence({
        hasLocation: true,
        lat,
        lng,
        minutesSinceUpdate,
        zone: wZone,
        hasCheckedInToday: checkedToday,
      });
      const pin: WorkerLocationPin = {
        workerId: worker.id,
        workerName: worker.fullName,
        employeeCode: worker.employeeCode,
        role: worker.role,
        siteId: worker.siteId,
        teamId: worker.teamId,
        trade: worker.trade,
        lat,
        lng,
        accuracyM,
        distanceToEdgeM: evalRes.distanceToEdgeM,
        presenceState: evalRes.presenceState,
        lastUpdatedIso: new Date().toISOString(),
        minutesSinceUpdate,
        batteryPct: 86,
        note,
      };
      setWorkerLocations((prev) => {
        const exists = prev.some((p) => p.workerId === workerId);
        return exists ? prev.map((p) => (p.workerId === workerId ? pin : p)) : [pin, ...prev];
      });
      if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
        void upsertWorkerLocationInFirestore(pin).catch(() => undefined);
      }
    },
    [workers, sites, siteZones, attendanceEvents, serverTime?.dateStr, sessionUser?.authSource, firebaseUser]
  );

  const handleSimulateMoveWorker = useCallback(
    (workerId: string, lat: number, lng: number, minutesSinceUpdate = 0, note?: string) => {
      handleUpdateWorkerLocation(workerId, lat, lng, 10, minutesSinceUpdate, note);
      const w = workers.find((x) => x.id === workerId);
      if (w) {
        appendAudit(
          'UPDATE_LIVE_LOCATION',
          'worker_locations',
          workerId,
          `Cập nhật vị trí trực tiếp ${w.fullName} (${lat.toFixed(5)}, ${lng.toFixed(5)})${note ? ` · ${note}` : ''}.`
        );
      }
    },
    [handleUpdateWorkerLocation, workers, appendAudit]
  );

  const handleSubmitExplanation = (draft: {
    worker: WorkerProfile;
    date: string;
    category: ExplanationCategory;
    missingSlot?: AttendanceSlot;
    requestedTimeStr?: string;
    reasonTemplate: string;
    detail: string;
    photoAttached: boolean;
    voiceNoteLabel?: string;
  }) => {
    const nowIso = new Date().toISOString();
    const newExp: ExplanationRequest = {
      id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      siteId: draft.worker.siteId,
      teamId: draft.worker.teamId,
      workerId: draft.worker.id,
      workerName: draft.worker.fullName,
      employeeCode: draft.worker.employeeCode,
      date: draft.date,
      category: draft.category,
      missingSlot: draft.missingSlot,
      requestedTimeStr: draft.requestedTimeStr,
      reasonTemplate: draft.reasonTemplate,
      detail: draft.detail,
      photoDataUrl: draft.photoAttached ? 'attached://scene-photo' : undefined,
      voiceNoteLabel: draft.voiceNoteLabel,
      status: 'PENDING_L1',
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    setExplanations((prev) => [newExp, ...prev]);
    appendAudit(
      'SUBMIT_EXPLANATION',
      'explanations',
      newExp.id,
      `${draft.worker.fullName} gửi đơn giải trình ngày ${draft.date} (${draft.reasonTemplate}).`
    );
    // Notify team leader
    const leader = workers.find(
      (w) => w.role === 'TEAM_LEADER' && w.teamId === draft.worker.teamId
    );
    if (leader) {
      pushNotification({
        targetUserId: leader.id,
        siteId: draft.worker.siteId,
        category: 'APPROVAL',
        title: `Đơn giải trình mới từ ${draft.worker.fullName}`,
        body: `Ngày ${draft.date} · ${draft.reasonTemplate}. Vui lòng kiểm tra và xác nhận Cấp 1.`,
      });
    }
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void saveExplanationInFirestore(newExp, true).catch(() => undefined);
    }
  };

  const handleDecideExplanation = (
    id: string,
    level: 'L1' | 'FINAL',
    decision: 'APPROVE' | 'REJECT',
    note: string
  ) => {
    if (!sessionUser) return;
    const target = explanations.find((e) => e.id === id);
    if (!target) return;
    const actor = {
      uid: sessionUser.uid,
      fullName: sessionUser.fullName,
      role: sessionUser.role,
      permissions: sessionUser.permissions,
    };
    const res =
      level === 'L1'
        ? transitionRequestLevel1(target, actor, decision, note)
        : transitionRequestFinal(target, actor, decision, note);
    if (!res.ok || !res.updated) return;
    const updated = res.updated;
    setExplanations((prev) => prev.map((e) => (e.id === id ? updated : e)));
    appendAudit(
      `${level}_${decision}_EXPLANATION`,
      'explanations',
      id,
      `${sessionUser.fullName} ${decision === 'APPROVE' ? 'duyệt' : 'từ chối'} (${level}) đơn giải trình ngày ${updated.date} của ${updated.workerName}.`
    );
    pushNotification({
      targetUserId: updated.workerId,
      siteId: updated.siteId,
      category: 'APPROVAL',
      title:
        decision === 'REJECT'
          ? `Đơn giải trình ${updated.date} bị từ chối`
          : level === 'L1'
          ? `Tổ trưởng đã xác nhận Cấp 1 (${updated.date})`
          : `Chỉ huy đã duyệt cuối đơn giải trình ${updated.date}`,
      body:
        decision === 'REJECT'
          ? `Lý do: ${updated.rejectReason}`
          : level === 'L1'
          ? `${sessionUser.fullName} đã xác nhận hiện trường. Đang chuyển Chỉ huy trưởng duyệt cuối.`
          : `Ngày công ${updated.date} đã được tự động tính lại thành X (1,0 công · CONFIRMED).`,
    });
    if ((sessionUser.authSource === 'google' || sessionUser.authSource === 'pin') && firebaseUser) {
      void saveExplanationInFirestore(updated, false).catch(() => undefined);
    }
  };

  const handleBatchApproveExplanations = (ids: string[]) => {
    for (const id of ids) {
      handleDecideExplanation(id, 'FINAL', 'APPROVE', 'Duyệt hàng loạt bởi Chỉ huy/Admin');
    }
  };

  const handleSubmitLeaveRequest = (draft: {
    worker: WorkerProfile;
    leaveType: LeaveType;
    fromDate: string;
    toDate: string;
    halfDay: 'FULL' | 'AM' | 'PM';
    reason: string;
  }): { ok: boolean; error?: string } => {
    const balance = leaveBalances.find((b) => b.workerId === draft.worker.id) || {
      workerId: draft.worker.id,
      year: 2026,
      annualEntitlementDays: 12,
      usedDays: 2,
      pendingDays: 0,
    };
    const totalDays = calculateLeaveDays(draft.fromDate, draft.toDate, draft.halfDay);
    const check = validateLeaveAgainstBalance(draft.leaveType, totalDays, balance);
    if (!check.ok) return check;

    const nowIso = new Date().toISOString();
    const newLeave: LeaveRequest = {
      id: `lv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      siteId: draft.worker.siteId,
      teamId: draft.worker.teamId,
      workerId: draft.worker.id,
      workerName: draft.worker.fullName,
      employeeCode: draft.worker.employeeCode,
      leaveType: draft.leaveType,
      fromDate: draft.fromDate,
      toDate: draft.toDate,
      halfDay: draft.halfDay,
      totalDays,
      reason: draft.reason,
      status: 'PENDING_L1',
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    setLeaveRequests((prev) => [newLeave, ...prev]);

    if (draft.leaveType === 'ANNUAL_PAID') {
      const nextBalance: LeaveBalance = {
        ...balance,
        pendingDays: Math.round((balance.pendingDays + totalDays) * 10) / 10,
      };
      setLeaveBalances((prev) => {
        const exists = prev.some((b) => b.workerId === draft.worker.id);
        return exists
          ? prev.map((b) => (b.workerId === draft.worker.id ? nextBalance : b))
          : [...prev, nextBalance];
      });
      if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
        void saveLeaveBalanceInFirestore(nextBalance).catch(() => undefined);
      }
    }

    appendAudit(
      'SUBMIT_LEAVE_REQUEST',
      'leave_requests',
      newLeave.id,
      `${draft.worker.fullName} gửi đơn xin nghỉ ${draft.leaveType} (${draft.fromDate} → ${draft.toDate}, ${totalDays} ngày).`
    );
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void saveLeaveRequestInFirestore(newLeave, true).catch(() => undefined);
    }
    return { ok: true };
  };

  const handleDecideLeave = (
    id: string,
    level: 'L1' | 'FINAL',
    decision: 'APPROVE' | 'REJECT',
    note: string
  ) => {
    if (!sessionUser) return;
    const target = leaveRequests.find((l) => l.id === id);
    if (!target) return;
    const actor = {
      uid: sessionUser.uid,
      fullName: sessionUser.fullName,
      role: sessionUser.role,
      permissions: sessionUser.permissions,
    };
    const res =
      level === 'L1'
        ? transitionRequestLevel1(target, actor, decision, note)
        : transitionRequestFinal(target, actor, decision, note);
    if (!res.ok || !res.updated) return;
    const updated = res.updated;
    setLeaveRequests((prev) => prev.map((l) => (l.id === id ? updated : l)));

    // Update worker's leave balance on final approval or rejection
    if (updated.leaveType === 'ANNUAL_PAID') {
      setLeaveBalances((prev) =>
        prev.map((b) => {
          if (b.workerId !== updated.workerId) return b;
          const nextBal =
            updated.status === 'APPROVED_FINAL'
              ? applyApprovedLeaveToBalance(b, updated)
              : updated.status === 'REJECTED'
              ? {
                  ...b,
                  pendingDays: Math.max(
                    0,
                    Math.round((b.pendingDays - updated.totalDays) * 10) / 10
                  ),
                }
              : b;
          if ((sessionUser.authSource === 'google' || sessionUser.authSource === 'pin') && firebaseUser) {
            void saveLeaveBalanceInFirestore(nextBal).catch(() => undefined);
          }
          return nextBal;
        })
      );
    }

    appendAudit(
      `${level}_${decision}_LEAVE`,
      'leave_requests',
      id,
      `${sessionUser.fullName} ${decision === 'APPROVE' ? 'duyệt' : 'từ chối'} (${level}) đơn xin nghỉ ${updated.fromDate} của ${updated.workerName}.`
    );
    pushNotification({
      targetUserId: updated.workerId,
      siteId: updated.siteId,
      category: 'APPROVAL',
      title:
        decision === 'REJECT'
          ? `Đơn xin nghỉ ${updated.fromDate} bị từ chối`
          : level === 'L1'
          ? `Tổ trưởng xác nhận Cấp 1 đơn nghỉ ${updated.fromDate}`
          : `Đơn xin nghỉ ${updated.fromDate} đã được duyệt cuối`,
      body:
        decision === 'REJECT'
          ? `Lý do: ${updated.rejectReason}`
          : level === 'L1'
          ? `${sessionUser.fullName} đã xác nhận. Chờ Chỉ huy trưởng duyệt cuối.`
          : `Đơn nghỉ ${updated.totalDays} ngày đã chốt trên bảng công và cập nhật quỹ phép năm.`,
    });
    if ((sessionUser.authSource === 'google' || sessionUser.authSource === 'pin') && firebaseUser) {
      void saveLeaveRequestInFirestore(updated, false).catch(() => undefined);
    }
  };

  const handleBatchApproveLeaves = (ids: string[]) => {
    for (const id of ids) {
      handleDecideLeave(id, 'FINAL', 'APPROVE', 'Duyệt hàng loạt bởi Chỉ huy/Admin');
    }
  };

  const handleRunAutoConfirm = (dayKeys: string[]) => {
    if (dayKeys.length === 0) return;
    setConfirmedDayKeys((prev) => {
      const next = new Set(prev);
      for (const k of dayKeys) next.add(k);
      return next;
    });
    appendAudit(
      'AUTO_CONFIRM_ATTENDANCE',
      'attendance_days',
      selectedSiteId,
      `Tự động xác nhận (AUTO_OK → CONFIRMED) thành công ${dayKeys.length} ngày công hợp lệ.`
    );
  };

  const handleSaveHoliday = (holiday: HolidayRecord, isNew: boolean) => {
    setHolidays((prev) => {
      const next = isNew
        ? [...prev, holiday]
        : prev.map((h) => (h.id === holiday.id ? holiday : h));
      return next.sort((a, b) => a.date.localeCompare(b.date));
    });
    appendAudit(
      isNew ? 'CREATE_HOLIDAY' : 'UPDATE_HOLIDAY',
      'holidays',
      holiday.id,
      `${isNew ? 'Thêm mới' : 'Cập nhật'} ngày lễ/nghỉ bù: ${holiday.name} (${holiday.date}, loại ${holiday.type}).`
    );
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void saveHolidayInFirestore(holiday, isNew).catch(() => undefined);
    }
  };

  const handleDeleteHoliday = (holidayId: string) => {
    const target = holidays.find((h) => h.id === holidayId);
    setHolidays((prev) => prev.filter((h) => h.id !== holidayId));
    appendAudit(
      'DELETE_HOLIDAY',
      'holidays',
      holidayId,
      `Xóa ngày lễ ${target?.name || holidayId} (${target?.date || ''}).`
    );
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void deleteHolidayInFirestore(holidayId).catch(() => undefined);
    }
  };

  const handleMarkNotificationRead = (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void markNotificationReadInFirestore(id).catch(() => undefined);
    }
  };

  const handleMarkAllNotificationsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  // ---------------------------------------------------------------------------
  // Sprint 3 Handlers: Effective-Dated Wage Rates, Manual Overrides, Adjustments & Period Lock/Unlock
  // ---------------------------------------------------------------------------
  const handleAddWageRateHistory = (draft: {
    siteId: string;
    workerId: string;
    effectiveFrom: string;
    dailyRate: number;
    dailyAllowance: number;
    customOtHourlyRate: number | null;
    note: string;
  }) => {
    const entry: WageRateHistoryEntry = {
      id: `wr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      siteId: draft.siteId,
      workerId: draft.workerId,
      effectiveFrom: draft.effectiveFrom,
      dailyRate: draft.dailyRate,
      dailyAllowance: draft.dailyAllowance,
      customOtHourlyRate: draft.customOtHourlyRate,
      note: draft.note,
      createdByName: sessionUser?.fullName || 'Kế toán',
      createdAtIso: new Date().toISOString(),
    };
    setWageRateHistory((prev) => [entry, ...prev]);

    // Also reflect the newest current rate on worker profile if effectiveFrom is latest
    const todayDate = serverTime?.dateStr || '2026-12-02';
    if (draft.effectiveFrom <= todayDate) {
      setWorkers((prev) =>
        prev.map((w) =>
          w.id === draft.workerId
            ? {
                ...w,
                dailyRate: draft.dailyRate,
                dailyAllowance: draft.dailyAllowance,
                customOtHourlyRate: draft.customOtHourlyRate,
              }
            : w
        )
      );
    }

    const worker = workers.find((w) => w.id === draft.workerId);
    appendAudit(
      'ADD_WAGE_RATE_HISTORY',
      'wage_rates',
      entry.id,
      `Thêm đơn giá lịch sử cho ${worker?.fullName || draft.workerId} hiệu lực từ ${draft.effectiveFrom}: ${draft.dailyRate.toLocaleString('vi-VN')}đ/ngày, PC ${draft.dailyAllowance.toLocaleString('vi-VN')}đ.`
    );
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void saveWageRateHistoryInFirestore(entry).catch(() => undefined);
    }
  };

  const handleSaveTimesheetOverride = (payload: {
    siteId: string;
    workerId: string;
    workerName: string;
    date: string;
    symbol: AttendanceDaySymbol;
    workUnits: number;
    reason: string;
  }) => {
    const overrideId = `ov-${payload.workerId}-${payload.date}`;
    const record: TimesheetOverride = {
      id: overrideId,
      siteId: payload.siteId,
      workerId: payload.workerId,
      date: payload.date,
      symbol: payload.symbol,
      workUnits: payload.workUnits,
      reason: payload.reason,
      editedByName: sessionUser?.fullName || 'Quản trị viên',
      editedAtIso: new Date().toISOString(),
    };
    setTimesheetOverrides((prev) => {
      const exists = prev.some((o) => o.workerId === payload.workerId && o.date === payload.date);
      return exists
        ? prev.map((o) => (o.workerId === payload.workerId && o.date === payload.date ? record : o))
        : [record, ...prev];
    });
    appendAudit(
      'OVERRIDE_TIMESHEET_CELL',
      'timesheet_overrides',
      overrideId,
      `Chỉnh sửa ô công ${payload.date} của ${payload.workerName} thành ${payload.symbol} (${payload.workUnits} công). Lý do: ${payload.reason}`
    );
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void saveTimesheetOverrideInFirestore(record).catch(() => undefined);
    }
  };

  const handleAddPayrollAdjustment = (draft: {
    siteId: string;
    workerId: string;
    monthKey: string;
    type: PayrollAdjustmentType;
    title: string;
    amount: number;
    date: string;
    note?: string;
  }) => {
    const record: PayrollAdjustment = {
      id: `adj-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      siteId: draft.siteId,
      workerId: draft.workerId,
      monthKey: draft.monthKey,
      type: draft.type,
      title: draft.title,
      amount: draft.amount,
      date: draft.date,
      note: draft.note,
      createdByName: sessionUser?.fullName || 'Kế toán',
      createdAtIso: new Date().toISOString(),
    };
    setPayrollAdjustments((prev) => [record, ...prev]);
    const worker = workers.find((w) => w.id === draft.workerId);
    appendAudit(
      'ADD_PAYROLL_ADJUSTMENT',
      'payroll_adjustments',
      record.id,
      `Ghi nhận ${draft.type} (${draft.amount.toLocaleString('vi-VN')}đ — ${draft.title}) cho ${worker?.fullName || draft.workerId} kỳ ${draft.monthKey}.`
    );
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void savePayrollAdjustmentInFirestore(record).catch(() => undefined);
    }
  };

  const handleDeletePayrollAdjustment = (id: string) => {
    const target = payrollAdjustments.find((a) => a.id === id);
    setPayrollAdjustments((prev) => prev.filter((a) => a.id !== id));
    appendAudit(
      'DELETE_PAYROLL_ADJUSTMENT',
      'payroll_adjustments',
      id,
      `Xóa khoản điều chỉnh lương "${target?.title || id}" (${target?.amount.toLocaleString('vi-VN') || 0}đ).`
    );
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void deletePayrollAdjustmentInFirestore(id).catch(() => undefined);
    }
  };

  const handleLockPayrollPeriod = (siteId: string, monthKey: string) => {
    const periodId = `${siteId}_${monthKey}`;
    const nowIso = new Date().toISOString();
    const record: PayrollPeriodRecord = {
      id: periodId,
      siteId,
      monthKey,
      status: 'LOCKED',
      lockedByName: sessionUser?.fullName || 'Quản trị viên',
      lockedAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    setPayrollPeriods((prev) => {
      const exists = prev.some((p) => p.siteId === siteId && p.monthKey === monthKey);
      return exists
        ? prev.map((p) => (p.siteId === siteId && p.monthKey === monthKey ? record : p))
        : [record, ...prev];
    });
    appendAudit(
      'LOCK_PAYROLL_PERIOD',
      'payroll_periods',
      periodId,
      `Chốt kỳ công & bảng lương tháng ${monthKey} cho công trình ${siteId}.`
    );
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void savePayrollPeriodInFirestore(record).catch(() => undefined);
    }
  };

  const handleUnlockPayrollPeriod = (siteId: string, monthKey: string, reason: string) => {
    const periodId = `${siteId}_${monthKey}`;
    const nowIso = new Date().toISOString();
    const record: PayrollPeriodRecord = {
      id: periodId,
      siteId,
      monthKey,
      status: 'OPEN',
      unlockReason: reason,
      unlockedByName: sessionUser?.fullName || 'Quản trị viên',
      unlockedAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    setPayrollPeriods((prev) => {
      const exists = prev.some((p) => p.siteId === siteId && p.monthKey === monthKey);
      return exists
        ? prev.map((p) => (p.siteId === siteId && p.monthKey === monthKey ? record : p))
        : [record, ...prev];
    });
    appendAudit(
      'UNLOCK_PAYROLL_PERIOD',
      'payroll_periods',
      periodId,
      `Mở chốt kỳ công & bảng lương tháng ${monthKey} (${siteId}). Lý do: ${reason}`
    );
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void savePayrollPeriodInFirestore(record).catch(() => undefined);
    }
  };

  // ---------------------------------------------------------------------------
  // Sprint 4 Handlers: Documents/PII Vault, Broadcasts, Map Replay Audit, Field Walk & Device Security
  // ---------------------------------------------------------------------------
  const handleAddWorkerDocument = (doc: WorkerDocumentRecord) => {
    setWorkerDocuments((prev) => [doc, ...prev]);
    appendAudit(
      'UPLOAD_WORKER_DOCUMENT',
      'worker_documents',
      doc.id,
      `Tải lên & mã hóa AES-256-GCM hồ sơ "${doc.title}" (${doc.documentNumberMasked}) cho ${doc.workerName}.`
    );
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void saveWorkerDocumentInFirestore(doc).catch(() => undefined);
    }
  };

  const handleAuditDocumentView = (doc: WorkerDocumentRecord, actionDetail = 'Xem hồ sơ tài liệu') => {
    appendAudit(
      'VIEW_SENSITIVE_DOCUMENT',
      'worker_documents',
      doc.id,
      `${actionDetail}: "${doc.title}" của ${doc.workerName} (${doc.employeeCode}, ${doc.documentNumberMasked}).`
    );
  };

  const handleSendBroadcast = (payload: {
    siteId: string;
    targetScope: BroadcastTargetScope;
    targetTeamId?: string;
    targetWorkerId?: string;
    targetLabel: string;
    priority: BroadcastPriority;
    title: string;
    body: string;
    recipientWorkerIds: string[];
  }) => {
    const nowIso = new Date().toISOString();
    const record: BroadcastMessageRecord = {
      id: `bc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      siteId: payload.siteId,
      targetScope: payload.targetScope,
      targetTeamId: payload.targetTeamId,
      targetWorkerId: payload.targetWorkerId,
      targetLabel: payload.targetLabel,
      priority: payload.priority,
      title: payload.title,
      body: payload.body,
      recipientCount: payload.recipientWorkerIds.length,
      readCount: 0,
      sentByName: sessionUser?.fullName || 'Quản trị viên',
      sentByRole: sessionUser?.role || 'ADMIN',
      sentAtIso: nowIso,
    };
    setBroadcastMessages((prev) => [record, ...prev]);

    // Push live in-app notifications to all targeted mobile workers
    for (const wId of payload.recipientWorkerIds) {
      pushNotification({
        targetUserId: wId,
        siteId: payload.siteId,
        category: 'SYSTEM',
        title: `[${payload.priority === 'URGENT' ? 'KHẨN' : 'Thông báo'}] ${payload.title}`,
        body: payload.body,
        relatedEntityId: record.id,
      });
    }

    appendAudit(
      'SEND_BROADCAST',
      'broadcast_messages',
      record.id,
      `Phát thông báo (${payload.priority}) "${payload.title}" tới ${payload.targetLabel} (${payload.recipientWorkerIds.length} nhân sự).`
    );

    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void saveBroadcastMessageInFirestore(record).catch(() => undefined);
    }
  };

  const handleAuditLocationReplay = (worker: WorkerProfile, dateStr: string, pointsCount: number) => {
    appendAudit(
      'VIEW_LOCATION_HISTORY',
      'location_history',
      `${worker.id}_${dateStr}`,
      `Mở xem lại hành trình GPS 1 ngày (${dateStr}, ${pointsCount} điểm) của ${worker.fullName} (${worker.employeeCode}).`
    );
  };

  const handleSaveFieldWalkPolygon = (payload: {
    siteId: string;
    polygonCoords: Array<[number, number]>;
    centerLat: number;
    centerLng: number;
    areaM2: number;
    perimeterM: number;
  }) => {
    const site = sites.find((s) => s.id === payload.siteId);
    const prevZone = siteZones.find((z) => z.siteId === payload.siteId && z.status === 'ACTIVE');
    const nextVersion = (prevZone?.version || 1) + 1;
    const newZone: SiteZone = {
      id: `zone-${payload.siteId}-walk-v${nextVersion}`,
      siteId: payload.siteId,
      name: `Ranh giới đi bộ hiện trường — ${site?.code || payload.siteId}`,
      zoneType: prevZone?.zoneType || 'WORK',
      shape: 'POLYGON',
      polygonCoords: payload.polygonCoords,
      centerLat: payload.centerLat,
      centerLng: payload.centerLng,
      radiusM: prevZone?.radiusM || site?.radiusM || 150,
      toleranceM: prevZone?.toleranceM || site?.toleranceM || 30,
      areaM2: payload.areaM2,
      perimeterM: payload.perimeterM,
      version: nextVersion,
      status: 'ACTIVE',
      effectiveFrom: serverTime?.dateStr || '2026-12-02',
    };

    setSiteZones((prev) => [
      ...prev.map((z) => (z.siteId === payload.siteId ? { ...z, status: 'DRAFT' as const } : z)),
      newZone,
    ]);
    setSites((prev) =>
      prev.map((s) =>
        s.id === payload.siteId
          ? { ...s, centerLat: payload.centerLat, centerLng: payload.centerLng }
          : s
      )
    );

    appendAudit(
      'FIELD_WALK_GEOFENCE_SAVED',
      'site_zones',
      newZone.id,
      `${sessionUser?.fullName || 'Quản lý'} khởi tạo ranh giới đi bộ hiện trường (${payload.polygonCoords.length - 1} góc, ${payload.areaM2.toLocaleString('vi-VN')} m², chu vi ${payload.perimeterM.toLocaleString('vi-VN')} m).`
    );

    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      if (site) cloudWrite('thông tin công trường', createSiteInFirestore({ ...site, centerLat: payload.centerLat, centerLng: payload.centerLng }));
      siteZones
        .filter((z) => z.siteId === payload.siteId && z.status === 'ACTIVE')
        .forEach((old) => cloudWrite('ranh giới cũ', saveSiteZoneInFirestore({ ...old, status: 'DRAFT' })));
      cloudWrite('ranh giới đi bộ', saveSiteZoneInFirestore(newZone));
    }
  };

  const handleResetDeviceBinding = (workerId: string) => {
    const target = deviceBindings.find((d) => d.workerId === workerId);
    if (!target) return;
    const updated: DeviceBindingRecord = {
      ...target,
      deviceBound: false,
      deviceId: null,
      deviceLabel: 'Đã mở khóa — chờ đăng nhập máy mới',
      failedPinAttempts: 0,
      pinLocked: false,
    };
    setDeviceBindings((prev) => prev.map((d) => (d.workerId === workerId ? updated : d)));

    const matchedWorker = workers.find((w) => w.id === workerId);
    void fetch('/api/v1/security/reset-device', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workerId,
        phone: matchedWorker?.phone,
        actorRole: sessionUser?.role || 'ADMIN',
        actorName: sessionUser?.fullName || 'Admin',
      }),
    }).catch(() => undefined);

    appendAudit(
      'RESET_DEVICE_BINDING',
      'device_bindings',
      workerId,
      `Mở khóa thiết bị (1 máy / 1 tài khoản) cho ${target.workerName} (${target.employeeCode}, máy cũ: ${target.deviceLabel}).`
    );

    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void saveDeviceBindingInFirestore(updated).catch(() => undefined);
    }
  };

  const handleResolveSecurityFlag = (flagId: string) => {
    const target = securityFlags.find((f) => f.id === flagId);
    setSecurityFlags((prev) =>
      prev.map((f) => (f.id === flagId ? { ...f, resolved: true } : f))
    );
    appendAudit(
      'RESOLVE_SECURITY_FLAG',
      'security_flags',
      flagId,
      `Đánh dấu đã xác minh xử lý cảnh báo ${target?.flagType || flagId} của ${target?.workerName || ''}.`
    );
    if ((sessionUser?.authSource === 'google' || sessionUser?.authSource === 'pin') && firebaseUser) {
      void resolveSecurityFlagInFirestore(flagId).catch(() => undefined);
    }
  };

  // Enforce site access scope for current session
  // Công trường đã xóa được lưu trữ (status COMPLETED) — ẩn khỏi mọi danh sách nhưng không mất dữ liệu.
  const liveSites = useMemo(() => {
    const visible = sites.filter((s) => s.status !== 'COMPLETED');
    return visible.length > 0 ? visible : sites;
  }, [sites]);
  const accessibleSites = useMemo(() => {
    if (!sessionUser) return liveSites;
    const allowed = liveSites.filter((s) => canAccessSite(sessionUser, s.id));
    return allowed.length > 0 ? allowed : [liveSites[0]];
  }, [liveSites, sessionUser]);

  const activeSite =
    accessibleSites.find((s) => s.id === selectedSiteId) || accessibleSites[0] || sites[0];
  const activeSiteZone = useMemo(() => {
    const found = siteZones.find((z) => z.siteId === activeSite?.id && z.status === 'ACTIVE');
    return found || siteToDefaultZone(activeSite);
  }, [siteZones, activeSite]);
  const activeShift = shifts.find((s) => s.id === activeSite?.shiftTemplateId) || shifts[0];
  const activeOtPolicy =
    otPolicies.find((p) => p.siteId === activeSite?.id) ||
    otPolicies[0] || {
      id: `ot-policy-${activeSite?.id || 'site-ct01'}`,
      siteId: activeSite?.id || 'site-ct01',
      hoursPerWorkday: 8,
      roundUnitMinutes: 30,
      weekdayMultiplier: 1.5,
      weekendMultiplier: 2.0,
      holidayMultiplier: 3.0,
    };

  if (!authReady && !sessionUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Đang khởi tạo Công trường ảo...
      </div>
    );
  }

  const showLocalOnlyNotice =
    Boolean(sessionUser) && !firebaseUser && workspaceMode === 'admin' && !localOnlyDismissed && !syncAlert;

  return (
    <ErrorBoundary>
      {(syncAlert || showLocalOnlyNotice) && (
        <div
          role="status"
          className={`fixed bottom-3 left-1/2 -translate-x-1/2 z-[70] max-w-[min(92vw,640px)] flex items-start gap-3 rounded-xl px-4 py-3 text-sm shadow-lg border ${
            syncAlert
              ? 'bg-red-50 border-red-300 text-red-900 dark:bg-red-950 dark:border-red-800 dark:text-red-100'
              : 'bg-amber-50 border-amber-300 text-amber-900 dark:bg-amber-950 dark:border-amber-800 dark:text-amber-100'
          }`}
        >
          <span>
            {syncAlert ||
              'Phiên đăng nhập bằng SĐT + PIN (bản demo) không có tài khoản đám mây: thay đổi chỉ lưu tạm trên trình duyệt này, tải lại trang sẽ mất. Đăng xuất rồi đăng nhập "Google Cloud Admin" để đồng bộ lên hệ thống.'}
          </span>
          <button
            type="button"
            aria-label="Đóng thông báo"
            onClick={() => (syncAlert ? setSyncAlert(null) : setLocalOnlyDismissed(true))}
            className="shrink-0 font-bold leading-none"
          >
            ×
          </button>
        </div>
      )}
      {!sessionUser ? (
        <AuthScreen
          onGoogleLogin={handleGoogleLogin}
          onPinLoginSuccess={(data) => void handlePinLoginSuccess(data)}
          onDemoPinLogin={(phone, pin) => {
            const cred = findDemoCredential(phone, pin);
            const w = cred ? workers.find((x) => x.id === cred.workerId) : undefined;
            if (!cred || !w) return false;
            if (w.status !== 'ACTIVE') {
              setAuthError('Tài khoản đang bị tạm khóa. Liên hệ Ban chỉ huy.');
              return true;
            }
            void handlePinLoginSuccess({
              accessToken: `demo-${w.id}`,
              user: {
                id: w.id,
                phone,
                fullName: w.fullName,
                role: w.role,
                siteId: w.siteId,
                teamId: w.teamId ?? null,
                mustChangePin: false,
                deviceBound: false,
              },
            });
            return true;
          }}
          onDemoEnter={(role) => {
            const matched = workers.find((w) => w.role === role) || workers[0];
            const isGlobal = role === 'ADMIN' || role === 'ACCOUNTANT';
            const nextSession: SessionUser = {
              uid: matched.id,
              fullName: matched.fullName,
              email: role === 'ADMIN' ? 'giasuqsonline@gmail.com' : undefined,
              phone: matched.phone,
              role,
              siteId: matched.siteId,
              teamId: matched.teamId || null,
              allSitesAccess: isGlobal,
              assignedSiteIds: isGlobal ? sites.map((s) => s.id) : [matched.siteId],
              permissions: getDefaultPermissionsForRole(role),
              authSource: 'demo',
            };
            setSessionUser(nextSession);
            setSelectedSiteId(matched.siteId);
            setWorkspaceMode(getInitialWorkspace(nextSession));
            setConsentAccepted(false);
          }}
          googleLoading={googleLoading}
          authError={authError}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((v) => !v)}
        />
      ) : !consentAccepted ? (
        <ConsentModal
          userName={sessionUser.fullName}
          onAccept={handleAcceptConsent}
          submitting={consentSubmitting}
        />
      ) : workspaceMode === 'admin' && hasEffectivePermission(sessionUser, 'web_admin:access') ? (
        <WebAdminShell
          currentUser={sessionUser}
          isImpersonating={Boolean(originalAdminSession)}
          onRestoreAdminSession={handleRestoreAdminSession}
          company={SEED_COMPANY}
          sites={accessibleSites}
          allSites={liveSites}
          siteZones={siteZones}
          selectedSiteId={activeSite.id}
          onSelectSiteId={setSelectedSiteId}
          onActivateSiteWizard={handleActivateSiteWizard}
          onDeleteSite={handleDeleteSite}
          shifts={shifts}
          teams={teams}
          workers={workers}
          attendanceEvents={attendanceEvents}
          importBatches={importBatches}
          onConfirmWorkerImport={handleConfirmWorkerImport}
          onCreateWorker={handleCreateWorker}
          onUpdateWorker={handleUpdateWorker}
          onDeleteWorker={handleDeleteWorker}
          onUndoImportBatch={handleUndoImportBatch}
          holidays={holidays}
          onSaveHoliday={handleSaveHoliday}
          onDeleteHoliday={handleDeleteHoliday}
          workerLocations={workerLocations}
          onSimulateMoveWorker={handleSimulateMoveWorker}
          explanations={explanations}
          leaveRequests={leaveRequests}
          leaveBalances={leaveBalances}
          confirmedDayKeys={confirmedDayKeys}
          onDecideExplanation={handleDecideExplanation}
          onBatchApproveExplanations={handleBatchApproveExplanations}
          onDecideLeave={handleDecideLeave}
          onBatchApproveLeaves={handleBatchApproveLeaves}
          onRunAutoConfirm={handleRunAutoConfirm}
          auditLogs={auditLogs}
          otPolicy={activeOtPolicy}
          otPolicies={otPolicies}
          otOrders={otOrders}
          onSaveOtPolicy={handleSaveOtPolicy}
          onCreateOtOrder={handleCreateOtOrder}
          onDecideOtOrder={handleDecideOtOrder}
          onUpdateWorkerRates={handleUpdateWorkerRates}
          wageRateHistory={wageRateHistory}
          timesheetOverrides={timesheetOverrides}
          payrollAdjustments={payrollAdjustments}
          payrollPeriods={payrollPeriods}
          onAddWageRateHistory={handleAddWageRateHistory}
          onSaveTimesheetOverride={handleSaveTimesheetOverride}
          onAddPayrollAdjustment={handleAddPayrollAdjustment}
          onDeletePayrollAdjustment={handleDeletePayrollAdjustment}
          onLockPayrollPeriod={handleLockPayrollPeriod}
          onUnlockPayrollPeriod={handleUnlockPayrollPeriod}
          managementAccounts={managementAccounts}
          onCreateManagementAccount={handleCreateManagementAccount}
          onUpdateManagementAccount={handleUpdateManagementAccount}
          onToggleManagementAccountStatus={handleToggleManagementAccountStatus}
          onImpersonateAccount={handleImpersonateAccount}
          workerDocuments={workerDocuments}
          broadcastMessages={broadcastMessages}
          locationHistory={locationHistory}
          deviceBindings={deviceBindings}
          securityFlags={securityFlags}
          onAddWorkerDocument={handleAddWorkerDocument}
          onAuditDocumentView={handleAuditDocumentView}
          onSendBroadcast={handleSendBroadcast}
          onAuditLocationReplay={handleAuditLocationReplay}
          onResetDeviceBinding={handleResetDeviceBinding}
          onResolveSecurityFlag={handleResolveSecurityFlag}
          serverTime={serverTime}
          firestoreConnected={firestoreConnected}
          seedingFirestore={seedingFirestore}
          seedMessage={seedMessage}
          onSeedFirestore={handleSeedFirestore}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((v) => !v)}
          onSwitchToMobile={() => setWorkspaceMode('mobile')}
          onChangePreviewRole={handleChangePreviewRole}
          onLogout={() => void handleLogout()}
        />
      ) : (
        <MobileWorkerShell
          currentUser={sessionUser}
          site={activeSite}
          siteZone={activeSiteZone}
          shift={activeShift}
          teams={teams}
          workers={workers}
          holidays={holidays}
          attendanceEvents={attendanceEvents}
          onRecordAttendanceEvents={handleRecordAttendanceEvents}
          workerLocations={workerLocations}
          onUpdateMyLocation={(workerId, lat, lng, accuracyM) =>
            handleUpdateWorkerLocation(workerId, lat, lng, accuracyM, 0, 'Cập nhật từ App Công nhân')
          }
          explanations={explanations}
          leaveRequests={leaveRequests}
          leaveBalances={leaveBalances}
          confirmedDayKeys={confirmedDayKeys}
          notifications={notifications}
          onSubmitExplanation={handleSubmitExplanation}
          onSubmitLeaveRequest={handleSubmitLeaveRequest}
          onDecideExplanation={handleDecideExplanation}
          onDecideLeave={handleDecideLeave}
          onMarkNotificationRead={handleMarkNotificationRead}
          onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
          otPolicy={activeOtPolicy}
          otOrders={otOrders}
          wageRateHistory={wageRateHistory}
          timesheetOverrides={timesheetOverrides}
          payrollAdjustments={payrollAdjustments}
          payrollPeriods={payrollPeriods}
          workerDocuments={workerDocuments}
          deviceBindings={deviceBindings}
          onSaveFieldWalkPolygon={handleSaveFieldWalkPolygon}
          serverTime={serverTime}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((v) => !v)}
          onSwitchToAdmin={() => setWorkspaceMode('admin')}
          onChangePreviewRole={handleChangePreviewRole}
          onLogout={() => void handleLogout()}
          onLogAudit={appendAudit}
        />
      )}
      <OfflineBanner />
    </ErrorBoundary>
  );
}
