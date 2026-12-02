import React, { useEffect, useMemo, useRef, useState } from 'react';
import { auth as firebaseAuth } from '../lib/firebase';
import {
  CheckCircle2,
  Clock,
  Calendar,
  FileText,
  Users,
  User,
  MapPin,
  ShieldCheck,
  PhoneCall,
  KeyRound,
  LogOut,
  Monitor,
  Sun,
  Moon,
  AlertCircle,
  AlertTriangle,
  WifiOff,
  RefreshCw,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Bell,
  X,
  Footprints,
  Eye,
  EyeOff,
  Smartphone,
  Lock,
} from 'lucide-react';
import {
  ATTENDANCE_SLOT_LABELS,
  ROLE_LABELS,
  WORKER_DOCUMENT_TYPE_LABELS,
  pinSchema,
  type AppNotification,
  type AttendanceEvent,
  type AttendanceSlot,
  type ExplanationCategory,
  type ExplanationRequest,
  type GpsFix,
  type HolidayRecord,
  type LeaveBalance,
  type LeaveRequest,
  type LeaveType,
  type Site,
  type SiteZone,
  type ShiftTemplate,
  type Team,
  type WorkerLocationPin,
  type WorkerProfile,
  type OtRatePolicy,
  type OtOrder,
  type UserRole,
  type ServerTimeInfo,
  type WageRateHistoryEntry,
  type TimesheetOverride,
  type PayrollAdjustment,
  type PayrollPeriodRecord,
  type WorkerDocumentRecord,
  type DeviceBindingRecord,
} from '../shared/types';
import { calculateWorkerOvertimeSummary } from '../shared/overtime';
import { computeShiftPhase } from '../shared/shiftPhase';
import { useVnClock } from '../lib/vnClock';
import { LIVE_MODE } from './AuthScreen';
import {
  calculateAbsenceDeductionUnits,
  evaluateAttendanceDay,
  getShiftSlotWindows,
  mergeAttendanceEventsIdempotent,
  resolveActiveSlotForTime,
  validateGpsFixIntegrity,
} from '../shared/attendanceEngine';
import { evaluatePointInGeofence, offsetLatLngMeters } from '../shared/geo';
import { classifyDocumentExpiry } from '../shared/securityEngine';
import { hasPermission, hasTeamTab } from '../shared/rbac';
import { PWAInstallButton } from './PWAInstallButton';
import { SiteMapView, type MapMarkerPoint } from './SiteMapView';
import { SelfieCaptureModal, playAttendanceChime } from './SelfieCaptureModal';
import { GpsSimulatorBar, type GpsSimulatorState } from './GpsSimulatorBar';
import { MobileCalendarTab } from './MobileCalendarTab';
import { MobileFieldWalkModal } from './MobileFieldWalkModal';
import {
  MobileRequestsTab,
  MobileTeamLiveTab,
  MobileNotificationsDrawer,
} from './MobileRequestsAndTeam';

type MobileTab = 'today' | 'history' | 'requests' | 'team' | 'profile';

const OFFLINE_QUEUE_KEY = 'cta_offline_attendance_queue_v1';

interface MobileWorkerShellProps {
  currentUser: {
    uid: string;
    fullName: string;
    role: UserRole;
    siteId: string;
    teamId?: string | null;
    phone?: string;
    accessToken?: string | null;
    authSource: 'google' | 'pin' | 'demo';
  };
  site: Site;
  siteZone: SiteZone;
  shift: ShiftTemplate;
  teams: Team[];
  workers: WorkerProfile[];
  holidays: HolidayRecord[];
  attendanceEvents: AttendanceEvent[];
  onRecordAttendanceEvents: (events: AttendanceEvent[]) => void;
  workerLocations: WorkerLocationPin[];
  onUpdateMyLocation: (
    workerId: string,
    lat: number,
    lng: number,
    accuracyM: number
  ) => void;
  explanations: ExplanationRequest[];
  leaveRequests: LeaveRequest[];
  leaveBalances: LeaveBalance[];
  confirmedDayKeys: Set<string>;
  notifications: AppNotification[];
  onSubmitExplanation: (draft: {
    worker: WorkerProfile;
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
    worker: WorkerProfile;
    leaveType: LeaveType;
    fromDate: string;
    toDate: string;
    halfDay: 'FULL' | 'AM' | 'PM';
    reason: string;
  }) => { ok: boolean; error?: string };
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
  onMarkNotificationRead: (id: string) => void;
  onMarkAllNotificationsRead: () => void;
  otPolicy: OtRatePolicy;
  otOrders: OtOrder[];
  wageRateHistory: WageRateHistoryEntry[];
  timesheetOverrides: TimesheetOverride[];
  payrollAdjustments: PayrollAdjustment[];
  payrollPeriods: PayrollPeriodRecord[];
  workerDocuments: WorkerDocumentRecord[];
  deviceBindings: DeviceBindingRecord[];
  onSaveFieldWalkPolygon: (payload: {
    siteId: string;
    polygonCoords: Array<[number, number]>;
    centerLat: number;
    centerLng: number;
    areaM2: number;
    perimeterM: number;
  }) => void;
  serverTime: ServerTimeInfo | null;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onSwitchToAdmin: () => void;
  onChangePreviewRole: (role: UserRole) => void;
  onLogout: () => void;
  onLogAudit: (action: string, entity: string, entityId: string, summary: string) => void;
}

function loadOfflineQueue(): AttendanceEvent[] {
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveOfflineQueue(items: AttendanceEvent[]) {
  try {
    window.localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export const MobileWorkerShell: React.FC<MobileWorkerShellProps> = ({
  currentUser,
  site,
  siteZone,
  shift,
  teams,
  workers,
  holidays,
  attendanceEvents,
  onRecordAttendanceEvents,
  workerLocations,
  onUpdateMyLocation,
  explanations,
  leaveRequests,
  leaveBalances,
  confirmedDayKeys,
  notifications,
  onSubmitExplanation,
  onSubmitLeaveRequest,
  onDecideExplanation,
  onDecideLeave,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  otPolicy,
  otOrders,
  wageRateHistory,
  timesheetOverrides,
  payrollAdjustments,
  payrollPeriods,
  workerDocuments,
  deviceBindings,
  onSaveFieldWalkPolygon,
  serverTime,
  darkMode,
  onToggleDarkMode,
  onSwitchToAdmin,
  onChangePreviewRole,
  onLogout,
  onLogAudit,
}) => {
  const [activeTab, setActiveTab] = useState<MobileTab>('today');
  const [showChangePin, setShowChangePin] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showFieldWalkModal, setShowFieldWalkModal] = useState(false);
  const [revealOwnPii, setRevealOwnPii] = useState(false);
  const [fieldWalkNotice, setFieldWalkNotice] = useState<string | null>(null);
  const [prefillExplain, setPrefillExplain] = useState<{
    date: string;
    slot?: AttendanceSlot;
  } | null>(null);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinMsg, setPinMsg] = useState<{ type: 'error' | 'ok'; text: string } | null>(null);
  const [pinSaving, setPinSaving] = useState(false);
  const [geoStatus, setGeoStatus] = useState<'idle' | 'granted' | 'denied'>('idle');
  const [actionNotice, setActionNotice] = useState<{
    tone: 'info' | 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  // Sprint 1: Live GPS / Simulator, Offline Queue, Selfie Modal & Interactive Map Modal
  const [sim, setSim] = useState<GpsSimulatorState>({
    useSimulated: !LIVE_MODE, // bản dịch vụ thật luôn dùng GPS thật
    northOffsetM: 0,
    eastOffsetM: 0,
    accuracyM: 10,
    isMocked: false,
    simulatedTimeStr: '', // '' = giờ thật (đồng hồ máy chủ); có giá trị = giờ giả lập để thử nghiệm
    absenceGapMin: 0,
    offlineMode: false,
    autoCheckInEnabled: false,
  });
  const [realGpsFix, setRealGpsFix] = useState<GpsFix | null>(null);
  const [offlineQueue, setOfflineQueue] = useState<AttendanceEvent[]>(() => loadOfflineQueue());
  const [showMyMapModal, setShowMyMapModal] = useState(false);
  const [pendingSelfieSlot, setPendingSelfieSlot] = useState<AttendanceSlot | null>(null);
  const [mobileSimExpanded, setMobileSimExpanded] = useState(false);
  const lastValidFixRef = useRef<GpsFix | null>(null);

  const showTeam = hasTeamTab(currentUser.role);
  const canOpenAdmin = hasPermission(currentUser.role, 'web_admin:access');
  const myTeam = teams.find((t) => t.id === currentUser.teamId) || teams[0];
  const teamRoster = workers.filter((w) =>
    currentUser.role === 'ADMIN' || currentUser.role === 'COMMANDER'
      ? w.siteId === site.id && w.role === 'WORKER'
      : w.teamId === myTeam?.id
  );
  const myProfile =
    workers.find((w) => w.id === currentUser.uid) ||
    workers.find((w) => w.role === currentUser.role && w.siteId === site.id) ||
    workers[0];
  const myOtSummary = calculateWorkerOvertimeSummary(myProfile, otOrders, otPolicy);

  // Đồng hồ thời gian thực neo giờ máy chủ; giờ giả lập (thanh thử nghiệm) chỉ dùng khi được chọn.
  const clock = useVnClock(serverTime);
  const nowTimeStr = sim.simulatedTimeStr || clock.timeStr;
  const todayDateStr = clock.dateStr;

  // Compute current GPS coordinates (simulated offset around siteZone center or real browser GPS)
  const currentCoords = useMemo(() => {
    if (!sim.useSimulated && realGpsFix) {
      return { lat: realGpsFix.lat, lng: realGpsFix.lng };
    }
    return offsetLatLngMeters(
      siteZone.centerLat,
      siteZone.centerLng,
      sim.northOffsetM,
      sim.eastOffsetM
    );
  }, [sim.useSimulated, sim.northOffsetM, sim.eastOffsetM, realGpsFix, siteZone.centerLat, siteZone.centerLng]);

  const geofenceEval = useMemo(
    () => evaluatePointInGeofence(currentCoords.lat, currentCoords.lng, siteZone),
    [currentCoords.lat, currentCoords.lng, siteZone]
  );

  // Merge synced + locally queued offline events for this worker today
  const myWorkerId = myProfile?.id || currentUser.uid;
  const myLeaveBalance: LeaveBalance = useMemo(() => {
    return (
      leaveBalances.find((b) => b.workerId === myWorkerId) || {
        workerId: myWorkerId,
        year: 2026,
        annualEntitlementDays: 12,
        usedDays: 2,
        pendingDays: 0,
      }
    );
  }, [leaveBalances, myWorkerId]);

  const myNotifications = useMemo(
    () =>
      notifications
        .filter(
          (n) =>
            n.targetUserId === myWorkerId ||
            n.targetUserId === currentUser.uid ||
            (n.targetUserId === 'ALL_SITE' && n.siteId === site.id)
        )
        .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso)),
    [notifications, myWorkerId, currentUser.uid, site.id]
  );
  const unreadNotifCount = myNotifications.filter((n) => !n.read).length;

  // Broadcast live worker position to Admin Live Map whenever coordinates change (Sprint 2)
  const lastBroadcastKeyRef = useRef<string>('');
  useEffect(() => {
    if (!myWorkerId || sim.offlineMode || sim.isMocked) return;
    const key = `${myWorkerId}:${currentCoords.lat.toFixed(6)},${currentCoords.lng.toFixed(6)}:${sim.accuracyM}`;
    if (lastBroadcastKeyRef.current === key) return;
    lastBroadcastKeyRef.current = key;
    onUpdateMyLocation(myWorkerId, currentCoords.lat, currentCoords.lng, sim.accuracyM);
  }, [myWorkerId, currentCoords.lat, currentCoords.lng, sim.accuracyM, sim.offlineMode, sim.isMocked, onUpdateMyLocation]);

  const myTodayEvents = useMemo(() => {
    const mineSynced = attendanceEvents.filter(
      (e) => e.workerId === myWorkerId && e.date === todayDateStr && e.siteId === site.id
    );
    const mineQueued = offlineQueue.filter(
      (e) => e.workerId === myWorkerId && e.date === todayDateStr && e.siteId === site.id
    );
    return mergeAttendanceEventsIdempotent(mineSynced, mineQueued).merged;
  }, [attendanceEvents, offlineQueue, myWorkerId, todayDateStr, site.id]);

  const daySummary = useMemo(
    () =>
      evaluateAttendanceDay({
        date: todayDateStr,
        events: myTodayEvents,
        shift,
        absenceGapMinutes: sim.absenceGapMin,
        holidays,
        hasApprovedOvertime: myOtSummary.lines.some(
          (l) => l.order.date === todayDateStr && l.order.status === 'APPROVED'
        ),
      }),
    [todayDateStr, myTodayEvents, shift, sim.absenceGapMin, holidays, myOtSummary.lines]
  );

  const absenceCalc = useMemo(
    () => calculateAbsenceDeductionUnits(sim.absenceGapMin, shift),
    [sim.absenceGapMin, shift]
  );

  const slotWindows = useMemo(() => getShiftSlotWindows(shift), [shift]);

  // Pha làm việc theo giờ thật + lệnh tăng ca đã duyệt (cửa sổ chấm công cố định theo ca)
  const phaseInfo = useMemo(
    () =>
      computeShiftPhase({
        timeStr: nowTimeStr,
        shift,
        slots: daySummary.slots,
        approvedOvertime: myOtSummary.lines
          .filter((l) => l.order.date === todayDateStr && l.order.status === 'APPROVED')
          .map((l) => ({ fromTime: l.order.fromTime, toTime: l.order.toTime })),
      }),
    [nowTimeStr, shift, daySummary.slots, myOtSummary.lines, todayDateStr]
  );
  /** Chỉ chấm được khi đang trong cửa sổ của một mốc chưa chấm */
  const canPunch = phaseInfo.punchableSlot !== null && !phaseInfo.punchableAlreadyDone;

  const activeSlot: AttendanceSlot = useMemo(() => {
    if (phaseInfo.punchableSlot) return phaseInfo.punchableSlot;
    if (phaseInfo.nextSlot) return phaseInfo.nextSlot;
    const firstMissing = (['AM_IN', 'AM_OUT', 'PM_IN', 'PM_OUT'] as AttendanceSlot[]).find(
      (s) => !daySummary.slots[s]
    );
    return firstMissing || 'PM_OUT';
  }, [phaseInfo, daySummary.slots]);

  const activeSlotWindow = slotWindows.find((w) => w.slot === activeSlot) || slotWindows[0];

  // Auto GPS check-in (M-04): fires automatically when enabled, valid GPS, inside tolerance, and slot unpunched
  useEffect(() => {
    if (!sim.autoCheckInEnabled) return;
    if (!canPunch) return;
    if (sim.isMocked || sim.accuracyM > 50 || !geofenceEval.insideWithTolerance) return;
    if (daySummary.slots[activeSlot]) return;

    const autoEvent: AttendanceEvent = {
      id: `att-auto-${Date.now()}`,
      clientEventId: `auto-${todayDateStr}-${myWorkerId}-${activeSlot}`,
      siteId: site.id,
      workerId: myWorkerId,
      workerName: currentUser.fullName,
      date: todayDateStr,
      slot: activeSlot,
      timeStr: nowTimeStr,
      source: 'AUTO_GPS',
      lat: currentCoords.lat,
      lng: currentCoords.lng,
      accuracyM: sim.accuracyM,
      distanceToEdgeM: geofenceEval.distanceToEdgeM,
      insideZone: geofenceEval.insideCore,
      insideTolerance: geofenceEval.insideWithTolerance,
      isMocked: false,
      synced: !sim.offlineMode,
      note: 'Tự động chấm công GPS khi vào vùng công trường (M-04)',
      recordedAtIso: new Date().toISOString(),
    };

    playAttendanceChime();
    if (sim.offlineMode) {
      setOfflineQueue((prev) => {
        const next = mergeAttendanceEventsIdempotent(prev, [autoEvent]).merged.map((e) =>
          e.clientEventId === autoEvent.clientEventId ? { ...e, synced: false } : e
        );
        saveOfflineQueue(next);
        return next;
      });
      setActionNotice({
        tone: 'warning',
        text: `Đã tự động lưu mốc ${ATTENDANCE_SLOT_LABELS[activeSlot]} (${nowTimeStr}) vào hàng đợi Offline.`,
      });
    } else {
      onRecordAttendanceEvents([autoEvent]);
      setActionNotice({
        tone: 'success',
        text: `Tự động chấm công GPS thành công: ${ATTENDANCE_SLOT_LABELS[activeSlot]} lúc ${nowTimeStr}.`,
      });
    }
  }, [
    sim.autoCheckInEnabled,
    canPunch,
    sim.isMocked,
    sim.accuracyM,
    nowTimeStr,
    sim.offlineMode,
    geofenceEval.insideWithTolerance,
    geofenceEval.insideCore,
    geofenceEval.distanceToEdgeM,
    daySummary.slots,
    activeSlot,
    todayDateStr,
    myWorkerId,
    site.id,
    currentUser.fullName,
    currentCoords.lat,
    currentCoords.lng,
    onRecordAttendanceEvents,
  ]);

  // Bản dịch vụ thật: theo dõi GPS thật của điện thoại (không có thanh giả lập).
  useEffect(() => {
    if (!LIVE_MODE) return;
    if (!('geolocation' in navigator)) {
      setGeoStatus('denied');
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const accuracy = Math.round(pos.coords.accuracy || 15);
        setGeoStatus('granted');
        setRealGpsFix({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracyM: accuracy,
          isMocked: false,
          capturedAtMs: Date.now(),
        });
        setSim((prev) => (prev.accuracyM === accuracy ? prev : { ...prev, accuracyM: accuracy }));
      },
      () => setGeoStatus('denied'),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
    );
    return () => navigator.geolocation.clearWatch(id);
  }, []);

  const tabs: Array<{ id: MobileTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'today', label: 'Hôm nay', icon: Clock },
    { id: 'history', label: 'Công của tôi', icon: Calendar },
    { id: 'requests', label: 'Đơn từ', icon: FileText },
    ...(showTeam ? [{ id: 'team' as const, label: 'Tổ của tôi', icon: Users }] : []),
    { id: 'profile', label: 'Tôi', icon: User },
  ];

  const handleCheckGeoPermission = () => {
    if (!('geolocation' in navigator)) {
      setGeoStatus('denied');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoStatus('granted');
        setRealGpsFix({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracyM: Math.round(pos.coords.accuracy || 15),
          isMocked: false,
          capturedAtMs: Date.now(),
        });
      },
      () => setGeoStatus('denied'),
      { enableHighAccuracy: true, timeout: 6000 }
    );
  };

  const handleTriggerSpeedJump = () => {
    const now = Date.now();
    const prevFix: GpsFix = {
      lat: currentCoords.lat,
      lng: currentCoords.lng,
      accuracyM: 10,
      isMocked: false,
      capturedAtMs: now - 30_000,
    };
    const jumpedCoords = offsetLatLngMeters(currentCoords.lat, currentCoords.lng, 12000, 0);
    const jumpFix: GpsFix = {
      lat: jumpedCoords.lat,
      lng: jumpedCoords.lng,
      accuracyM: 10,
      isMocked: false,
      capturedAtMs: now,
    };
    const check = validateGpsFixIntegrity(jumpFix, prevFix);
    setActionNotice({
      tone: 'error',
      text: check.message,
    });
    onLogAudit(
      'REJECT_IMPOSSIBLE_SPEED',
      'attendance_events',
      myWorkerId,
      `${currentUser.fullName}: ${check.message}`
    );
  };

  const handleInitiateOneTapPunch = () => {
    if (!canPunch) {
      setActionNotice({ tone: 'info', text: `${phaseInfo.label}. ${phaseInfo.detail}.` });
      return;
    }
    const currentFix: GpsFix = {
      lat: currentCoords.lat,
      lng: currentCoords.lng,
      accuracyM: sim.accuracyM,
      isMocked: sim.isMocked,
      capturedAtMs: Date.now(),
    };
    const integrity = validateGpsFixIntegrity(currentFix, lastValidFixRef.current);
    if (!integrity.valid) {
      setActionNotice({ tone: 'error', text: integrity.message });
      onLogAudit(
        `REJECT_${integrity.code}`,
        'attendance_events',
        myWorkerId,
        `${currentUser.fullName}: ${integrity.message}`
      );
      return;
    }

    if (!geofenceEval.insideWithTolerance) {
      setActionNotice({
        tone: 'warning',
        text: `Bạn đang cách ranh giới công trường ${geofenceEval.distanceToEdgeM} m (vượt sai số ±${siteZone.toleranceM} m). Di chuyển vào vùng công trường để chấm công hợp lệ.`,
      });
      return;
    }

    lastValidFixRef.current = currentFix;
    setPendingSelfieSlot(activeSlot);
  };

  const handleConfirmSelfiePunch = async (selfieDataUrl: string, note: string) => {
    if (!pendingSelfieSlot) return;
    const slotToRecord = pendingSelfieSlot;
    setPendingSelfieSlot(null);

    const newEvent: AttendanceEvent = {
      id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      clientEventId: `tap-${todayDateStr}-${myWorkerId}-${slotToRecord}-${Date.now()}`,
      siteId: site.id,
      workerId: myWorkerId,
      workerName: currentUser.fullName,
      date: todayDateStr,
      slot: slotToRecord,
      timeStr: nowTimeStr,
      source: sim.offlineMode ? 'OFFLINE_SYNC' : 'ONE_TAP',
      lat: currentCoords.lat,
      lng: currentCoords.lng,
      accuracyM: sim.accuracyM,
      distanceToEdgeM: geofenceEval.distanceToEdgeM,
      insideZone: geofenceEval.insideCore,
      insideTolerance: geofenceEval.insideWithTolerance,
      isMocked: false,
      selfieDataUrl,
      note: note || undefined,
      synced: !sim.offlineMode,
      recordedAtIso: new Date().toISOString(),
    };

    if (sim.offlineMode) {
      setOfflineQueue((prev) => {
        const next = [newEvent, ...prev];
        saveOfflineQueue(next);
        return next;
      });
      setActionNotice({
        tone: 'warning',
        text: `Đã lưu mốc ${ATTENDANCE_SLOT_LABELS[slotToRecord]} (${nowTimeStr}) vào hàng đợi Offline. Sẽ tự đồng bộ chống trùng khi có mạng.`,
      });
      return;
    }

    // Authoritative server validation call (with graceful fallback)
    try {
      const res = await fetch('/api/v1/attendance/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientEventId: newEvent.clientEventId,
          lat: newEvent.lat,
          lng: newEvent.lng,
          accuracyM: newEvent.accuracyM,
          isMocked: newEvent.isMocked,
          capturedAtMs: Date.now(),
          previousFix: null,
        }),
      });
      if (res.status === 422) {
        const errData = await res.json();
        setActionNotice({
          tone: 'error',
          text: errData.message || 'Máy chủ từ chối sự kiện chấm công do vi phạm chống gian lận.',
        });
        return;
      }
    } catch {
      // Fallback to offline queue if backend is momentarily unreachable
      const queuedEvt = { ...newEvent, synced: false, source: 'OFFLINE_SYNC' as const };
      setOfflineQueue((prev) => {
        const next = [queuedEvt, ...prev];
        saveOfflineQueue(next);
        return next;
      });
      setActionNotice({
        tone: 'warning',
        text: `Không kết nối được máy chủ — đã lưu ${ATTENDANCE_SLOT_LABELS[slotToRecord]} vào hàng đợi Offline.`,
      });
      return;
    }

    onRecordAttendanceEvents([newEvent]);
    setActionNotice({
      tone: 'success',
      text: `Đã chấm công ${ATTENDANCE_SLOT_LABELS[slotToRecord]} lúc ${nowTimeStr} kèm ảnh xác nhận hiện trường.`,
    });
  };

  const handleSyncOfflineQueue = () => {
    if (offlineQueue.length === 0) return;
    const toSync = offlineQueue.map((e) => ({ ...e, synced: true }));
    onRecordAttendanceEvents(toSync);
    setOfflineQueue([]);
    saveOfflineQueue([]);
    if (sim.offlineMode) {
      setSim((prev) => ({ ...prev, offlineMode: false }));
    }
    setActionNotice({
      tone: 'success',
      text: `Đã đồng bộ thành công ${toSync.length} sự kiện chấm công offline (chống trùng lặp theo clientEventId).`,
    });
  };

  const handleMapPickPoint = (lat: number, lng: number) => {
    // Convert picked lat/lng back into approximate north/east meter offsets from siteZone center
    const northOffsetM = Math.round((lat - siteZone.centerLat) * 111320);
    const cosLat = Math.cos((siteZone.centerLat * Math.PI) / 180) || 1;
    const eastOffsetM = Math.round((lng - siteZone.centerLng) * 111320 * cosLat);
    setSim((prev) => ({
      ...prev,
      useSimulated: true,
      northOffsetM: Math.max(-500, Math.min(500, northOffsetM)),
      eastOffsetM: Math.max(-500, Math.min(500, eastOffsetM)),
      isMocked: false,
    }));
  };

  const handleChangePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinMsg(null);
    if (newPin !== confirmPin) {
      setPinMsg({ type: 'error', text: 'Mã PIN xác nhận không khớp.' });
      return;
    }
    const check = pinSchema.safeParse(newPin);
    if (!check.success) {
      setPinMsg({ type: 'error', text: check.error.issues[0]?.message || 'Mã PIN mới không hợp lệ.' });
      return;
    }

    setPinSaving(true);
    try {
      if (currentUser.authSource === 'pin' && currentUser.accessToken) {
        // Bản dùng thật: xác thực bằng Firebase ID token (luôn mới); bản demo: token phiên trong bộ nhớ.
        const fbUser = firebaseAuth.currentUser;
        const bearerToken = fbUser ? await fbUser.getIdToken() : currentUser.accessToken;
        const res = await fetch(fbUser ? '/api/v1/auth/change-pin-worker' : '/api/v1/auth/change-pin', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${bearerToken}`,
          },
          body: JSON.stringify({ currentPin, newPin }),
        });
        const data = await res.json();
        if (!res.ok) {
          setPinMsg({ type: 'error', text: data.message || 'Không thể đổi mã PIN.' });
          return;
        }
      }
      onLogAudit('CHANGE_PIN', 'users', currentUser.uid, `${currentUser.fullName} đã đổi mã PIN 6 số.`);
      setPinMsg({ type: 'ok', text: 'Đã đổi mã PIN thành công.' });
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
    } catch {
      setPinMsg({ type: 'error', text: 'Lỗi kết nối máy chủ khi đổi mã PIN.' });
    } finally {
      setPinSaving(false);
    }
  };

  // Status Ring visual state (M-03 — 1-second glance status)
  const ringTone: 'green' | 'amber' | 'red' = useMemo(() => {
    if (sim.isMocked || sim.accuracyM > 50 || !geofenceEval.insideWithTolerance) return 'red';
    if (geofenceEval.zoneStatus === 'TOLERANCE' || absenceCalc.severity !== 'NONE') return 'amber';
    return 'green';
  }, [sim.isMocked, sim.accuracyM, geofenceEval.insideWithTolerance, geofenceEval.zoneStatus, absenceCalc.severity]);

  const ringHeadline = sim.isMocked
    ? 'GPS giả lập bị chặn'
    : sim.accuracyM > 50
    ? `GPS yếu (±${sim.accuracyM}m)`
    : !geofenceEval.insideWithTolerance
    ? `Ngoài vùng (+${geofenceEval.distanceToEdgeM}m)`
    : geofenceEval.zoneStatus === 'TOLERANCE'
    ? `Ở mép sai số (+${geofenceEval.distanceToEdgeM}m)`
    : absenceCalc.severity !== 'NONE'
    ? `Rời vị trí ${sim.absenceGapMin} phút`
    : 'Đang ở công trường';

  const ringSubtext = sim.isMocked
    ? 'Tắt Mock Location để chấm công'
    : geofenceEval.insideCore
    ? `${siteZone.shape === 'POLYGON' ? 'Trong đa giác' : `Trong bán kính ${siteZone.radiusM}m`} · ±${sim.accuracyM}m`
    : geofenceEval.insideWithTolerance
    ? `Trong dung sai ±${siteZone.toleranceM}m · Hợp lệ`
    : `Vượt ranh giới · Cần vào vùng`;

  const workerMapMarkers: MapMarkerPoint[] = [
    {
      id: 'me',
      lat: currentCoords.lat,
      lng: currentCoords.lng,
      label: `${currentUser.fullName} (${
        geofenceEval.zoneStatus === 'INSIDE'
          ? 'Trong vùng'
          : geofenceEval.zoneStatus === 'TOLERANCE'
          ? `Mép +${geofenceEval.distanceToEdgeM}m`
          : `Ngoài +${geofenceEval.distanceToEdgeM}m`
      })`,
      status: sim.isMocked ? 'OUTSIDE' : geofenceEval.zoneStatus,
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Compact Sticky Top Bar (< 56px to respect 15% mobile sticky cap) */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4">
        <div className="max-w-6xl mx-auto h-full flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-bold text-slate-900 dark:text-white truncate">
              {currentUser.fullName}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {site.code} · {site.name}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="mobile-notif-bell-btn"
              onClick={() => setShowNotifications(true)}
              aria-label={`Thông báo (${unreadNotifCount} chưa đọc)`}
              className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifCount > 0 && (
                <span
                  data-testid="mobile-notif-badge"
                  className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold font-mono flex items-center justify-center"
                >
                  {unreadNotifCount > 9 ? '9+' : unreadNotifCount}
                </span>
              )}
            </button>
            {canOpenAdmin && (
              <button
                type="button"
                data-testid="mobile-switch-admin-btn"
                onClick={onSwitchToAdmin}
                className="min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Monitor className="w-4 h-4" />
                <span>Web Admin</span>
              </button>
            )}
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label={darkMode ? 'Chế độ sáng' : 'Chế độ tối'}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Responsive Content: Full-bleed mobile + 2-column desktop companion */}
      <main className="max-w-6xl mx-auto px-4 pt-5 pb-24 lg:pb-10 lg:grid lg:grid-cols-12 lg:gap-8">
        {/* Primary Mobile Worker App Canvas */}
        <div className="lg:col-span-7 space-y-4">
          {actionNotice && (
            <div
              role="status"
              data-testid="mobile-action-notice"
              className={`flex items-start justify-between gap-3 p-3.5 rounded-xl border text-sm ${
                actionNotice.tone === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200'
                  : actionNotice.tone === 'error'
                  ? 'bg-red-50 dark:bg-red-950/35 border-red-200 dark:border-red-900 text-red-900 dark:text-red-200'
                  : actionNotice.tone === 'warning'
                  ? 'bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200'
                  : 'bg-[#EBF4FB] dark:bg-[#0B4A7D]/25 border-[#0B4A7D]/25 text-slate-800 dark:text-slate-100'
              }`}
            >
              <span>{actionNotice.text}</span>
              <button
                type="button"
                onClick={() => setActionNotice(null)}
                aria-label="Đóng thông báo"
                className="opacity-70 hover:opacity-100 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Offline Queue Sync Bar (M-07) */}
          {(sim.offlineMode || offlineQueue.length > 0) && (
            <div
              data-testid="offline-queue-banner"
              className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200"
            >
              <div className="flex items-center gap-2">
                <WifiOff className="w-4 h-4 shrink-0" />
                <span>
                  {sim.offlineMode ? 'Đang ở chế độ mất mạng · ' : ''}
                  Hàng đợi offline:{' '}
                  <strong className="font-mono tabular-nums">{offlineQueue.length}</strong> sự kiện chờ đồng bộ
                </span>
              </div>
              {offlineQueue.length > 0 && (
                <button
                  type="button"
                  data-testid="banner-sync-offline-btn"
                  onClick={handleSyncOfflineQueue}
                  className="min-h-[32px] px-3 rounded-lg bg-emerald-700 text-white font-semibold hover:bg-emerald-800 inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Đồng bộ ngay</span>
                </button>
              )}
            </div>
          )}

          {/* TAB 1: HÔM NAY */}
          {activeTab === 'today' && (
            <section aria-label="Màn hình Hôm nay" className="space-y-4">
              {/* Absence Alert Banner (M-06) */}
              {absenceCalc.severity !== 'NONE' && (
                <div
                  role="alert"
                  data-testid="absence-alert-banner"
                  className={`p-4 rounded-2xl border space-y-1.5 ${
                    absenceCalc.severity === 'EXPLAIN_REQUIRED'
                      ? 'bg-red-50 dark:bg-red-950/35 border-red-200 dark:border-red-900 text-red-900 dark:text-red-200'
                      : 'bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200'
                  }`}
                >
                  <div className="flex items-center gap-2 text-sm font-bold">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      {absenceCalc.severity === 'WARN_WORKER'
                        ? `Nhắc nhở rời công trường ${sim.absenceGapMin} phút (M-06)`
                        : absenceCalc.severity === 'ALERT_COMMANDER'
                        ? `Cảnh báo Tổ trưởng & Chỉ huy trưởng · Rời vùng ${sim.absenceGapMin} phút`
                        : `Yêu cầu giải trình · Rời công trường ${sim.absenceGapMin} phút`}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed">
                    {absenceCalc.severity === 'WARN_WORKER'
                      ? 'Bạn đã rời khỏi ranh giới công trường quá 15 phút trong giờ làm. Vui lòng quay lại vị trí thi công.'
                      : `Hệ thống tạm trừ ${absenceCalc.deductionUnits} công (mức làm tròn 0,125 công/giờ). ${
                          absenceCalc.severity === 'EXPLAIN_REQUIRED'
                            ? 'Bắt buộc gửi đơn Giải trình trong 3 ngày để Chỉ huy trưởng xem xét.'
                            : 'Đã gửi cảnh báo tới Tổ trưởng và Chỉ huy trưởng.'
                        }`}
                  </p>
                </div>
              )}

              {/* 1-Second Dynamic Status Ring Card (M-03) */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 text-center">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  <span>
                    {todayDateStr} · {nowTimeStr} (VN)
                    {sim.simulatedTimeStr ? ' · giờ thử nghiệm' : clock.synced ? '' : ' · giờ điện thoại'}
                  </span>
                  <span className="font-semibold text-[#0B4A7D] dark:text-sky-300">
                    Công hôm nay: {daySummary.symbol} ({daySummary.workUnits} công)
                  </span>
                </div>

                <div
                  data-testid="status-ring"
                  data-ring-tone={ringTone}
                  className={`mt-4 mx-auto w-48 h-48 rounded-full border-[10px] flex flex-col items-center justify-center px-5 transition-colors ${
                    ringTone === 'green'
                      ? 'border-emerald-600/25 dark:border-emerald-500/30 bg-emerald-50/75 dark:bg-emerald-950/30'
                      : ringTone === 'amber'
                      ? 'border-amber-500/35 dark:border-amber-500/35 bg-amber-50/80 dark:bg-amber-950/30'
                      : 'border-red-500/35 dark:border-red-500/35 bg-red-50/80 dark:bg-red-950/30'
                  }`}
                >
                  {ringTone === 'green' ? (
                    <CheckCircle2 className="w-10 h-10 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : ringTone === 'amber' ? (
                    <AlertTriangle className="w-10 h-10 text-amber-600 dark:text-amber-400 shrink-0" />
                  ) : (
                    <AlertCircle className="w-10 h-10 text-red-600 dark:text-red-400 shrink-0" />
                  )}
                  <span
                    className={`mt-2 text-[15px] leading-snug font-bold ${
                      ringTone === 'green'
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : ringTone === 'amber'
                        ? 'text-amber-800 dark:text-amber-300'
                        : 'text-red-700 dark:text-red-300'
                    }`}
                  >
                    {ringHeadline}
                  </span>
                  <span className="mt-1 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {ringSubtext}
                  </span>
                </div>

                <div
                  data-testid="shift-phase-chip"
                  data-phase={phaseInfo.phase}
                  className={`mt-4 rounded-xl px-3.5 py-2.5 text-left border ${
                    phaseInfo.phase === 'MORNING' || phaseInfo.phase === 'AFTERNOON'
                      ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200'
                      : phaseInfo.phase === 'OVERTIME'
                      ? 'bg-violet-50 dark:bg-violet-950/30 border-violet-200 dark:border-violet-900 text-violet-900 dark:text-violet-200'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  <p className="text-sm font-bold">{phaseInfo.label}</p>
                  <p className="text-xs mt-0.5 opacity-90">{phaseInfo.detail}</p>
                </div>

                <p className="mt-3 text-[15px] sm:text-base text-slate-700 dark:text-slate-200">
                  {canPunch ? 'Chấm công bây giờ:' : phaseInfo.nextSlot ? 'Mốc kế tiếp:' : 'Hôm nay:'}{' '}
                  {phaseInfo.nextSlot || canPunch ? (
                    <>
                      <strong className="font-bold text-[#0B4A7D] dark:text-sky-300">
                        {ATTENDANCE_SLOT_LABELS[activeSlot]}
                      </strong>
                      <span className="mx-1.5 text-slate-400" aria-hidden="true">·</span>
                      <strong className="font-mono tabular-nums font-bold text-[#0B4A7D] dark:text-sky-300">
                        {activeSlotWindow.targetTime}
                      </strong>
                    </>
                  ) : (
                    <strong className="font-bold text-[#0B4A7D] dark:text-sky-300">đã hoàn tất các mốc chấm công</strong>
                  )}
                </p>

                <button
                  type="button"
                  data-testid="open-my-map-btn"
                  onClick={() => setShowMyMapModal(true)}
                  className="mt-2 inline-flex items-center gap-2 min-h-[44px] px-4 text-sm font-semibold text-[#0B4A7D] dark:text-sky-300 hover:underline"
                >
                  <MapPin className="w-4 h-4" />
                  <span>Xem vị trí trên bản đồ (Bản đồ của tôi)</span>
                </button>
              </div>

              {/* 2x2 Four Attendance Slots (Real Live Events) */}
              <div className="grid grid-cols-2 gap-3">
                {slotWindows.map((win) => {
                  const evt = daySummary.slots[win.slot];
                  const isCurrent = win.slot === activeSlot && !evt;
                  return (
                    <div
                      key={win.slot}
                      data-testid={`slot-card-${win.slot}`}
                      className={`bg-white dark:bg-slate-900 border rounded-2xl p-4 transition-colors ${
                        evt
                          ? 'border-emerald-300 dark:border-emerald-800'
                          : isCurrent
                          ? 'border-[#0B4A7D] dark:border-sky-500'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[16px] font-semibold text-slate-900 dark:text-white">
                          {ATTENDANCE_SLOT_LABELS[win.slot]}
                        </p>
                      </div>
                      <p className="mt-0.5 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        Chuẩn {win.targetTime} ({win.openTime}–{win.closeTime})
                      </p>

                      {evt ? (
                        <div className="mt-3 space-y-0.5">
                          <p className="text-sm font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>{evt.timeStr}</span>
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {evt.synced
                              ? evt.source === 'AUTO_GPS'
                                ? 'Tự động GPS'
                                : '1 chạm + Ảnh'
                              : 'Đang chờ đồng bộ offline'}
                          </p>
                        </div>
                      ) : (
                        <p className="mt-3 text-sm font-medium text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                          <Clock className="w-4 h-4 shrink-0" />
                          <span>Chưa chấm</span>
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Glove-friendly 64px Primary CTA (M-05) */}
              <button
                type="button"
                data-testid="one-tap-checkin-btn"
                onClick={handleInitiateOneTapPunch}
                disabled={!canPunch}
                className="w-full h-16 rounded-2xl bg-[#0B4A7D] text-white text-lg sm:text-xl font-bold tracking-wide hover:bg-[#083861] active:scale-[0.99] transition-all disabled:bg-slate-300 disabled:text-slate-600 dark:disabled:bg-slate-700 dark:disabled:text-slate-400 disabled:cursor-not-allowed disabled:active:scale-100"
              >
                {canPunch
                  ? `CHẤM CÔNG · ${ATTENDANCE_SLOT_LABELS[activeSlot].toUpperCase()}`
                  : phaseInfo.punchableAlreadyDone
                  ? `ĐÃ CHẤM · ${ATTENDANCE_SLOT_LABELS[activeSlot].toUpperCase()}`
                  : phaseInfo.nextSlot && phaseInfo.nextOpensAt
                  ? `${ATTENDANCE_SLOT_LABELS[phaseInfo.nextSlot].toUpperCase()} MỞ LÚC ${phaseInfo.nextOpensAt}`
                  : 'HẾT GIỜ CHẤM CÔNG'}
              </button>

              {/* Mobile Collapsible GPS Simulator (visible < lg so 390px can test all Sprint 1 flows) */}
              <div className={LIVE_MODE ? 'hidden' : 'lg:hidden'}>
                <button
                  type="button"
                  data-testid="mobile-sim-toggle"
                  onClick={() => setMobileSimExpanded((v) => !v)}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-sm font-semibold text-slate-800 dark:text-slate-100"
                >
                  <span className="inline-flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-[#0B4A7D] dark:text-sky-400" />
                    <span>Thanh giả lập GPS &amp; Kiểm thử ({nowTimeStr})</span>
                  </span>
                  {mobileSimExpanded ? (
                    <ChevronUp className="w-4 h-4 text-slate-500" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500" />
                  )}
                </button>
                {mobileSimExpanded && (
                  <div className="mt-3">
                    <GpsSimulatorBar
                      sim={sim}
                      onChange={setSim}
                      evaluation={geofenceEval}
                      currentLat={currentCoords.lat}
                      currentLng={currentCoords.lng}
                      pendingOfflineCount={offlineQueue.length}
                      onSyncOfflineQueue={handleSyncOfflineQueue}
                      onTriggerSpeedJump={handleTriggerSpeedJump}
                      onRequestRealGps={handleCheckGeoPermission}
                      realGpsStatus={geoStatus}
                      compact
                    />
                  </div>
                )}
              </div>
            </section>
          )}

          {/* TAB 2: CÔNG CỦA TÔI (M-08 Color-Coded Monthly Calendar + M-11 Payslip) */}
          {activeTab === 'history' && myProfile && (
            <MobileCalendarTab
              worker={myProfile}
              siteId={site.id}
              teams={teams}
              todayDateStr={todayDateStr}
              shift={shift}
              holidays={holidays}
              attendanceEvents={attendanceEvents}
              explanations={explanations}
              leaveRequests={leaveRequests}
              confirmedDayKeys={confirmedDayKeys}
              otPolicy={otPolicy}
              otOrders={otOrders}
              wageRateHistory={wageRateHistory}
              timesheetOverrides={timesheetOverrides}
              payrollAdjustments={payrollAdjustments}
              payrollPeriods={payrollPeriods}
              onQuickExplainDay={(dateStr, missingSlot) => {
                setPrefillExplain({ date: dateStr, slot: missingSlot });
                setActiveTab('requests');
              }}
            />
          )}

          {/* TAB 3: ĐƠN TỪ (M-09 Explanation + M-10 Leave Request & Balance) */}
          {activeTab === 'requests' && myProfile && (
            <MobileRequestsTab
              worker={myProfile}
              site={site}
              todayDateStr={todayDateStr}
              explanations={explanations}
              leaveRequests={leaveRequests}
              leaveBalance={myLeaveBalance}
              prefillExplain={prefillExplain}
              onClearPrefillExplain={() => setPrefillExplain(null)}
              onSubmitExplanation={(draft) =>
                onSubmitExplanation({ worker: myProfile, ...draft })
              }
              onSubmitLeaveRequest={(draft) =>
                onSubmitLeaveRequest({ worker: myProfile, ...draft })
              }
            />
          )}

          {/* TAB 4 (CONDITIONAL): TỔ CỦA TÔI (M-18 Live Team Map + M-13 L1 Approval Queue) */}
          {activeTab === 'team' && showTeam && (
            <MobileTeamLiveTab
              currentUserRole={currentUser.role}
              site={site}
              siteZone={siteZone}
              myTeam={myTeam}
              teamRoster={teamRoster}
              workerLocations={workerLocations}
              todayEvents={attendanceEvents.filter(
                (e) => e.date === todayDateStr && e.siteId === site.id
              )}
              explanations={explanations}
              leaveRequests={leaveRequests}
              onDecideExplanation={onDecideExplanation}
              onDecideLeave={onDecideLeave}
            />
          )}

          {/* TAB 5: TÔI (M-14 Hồ sơ/Hợp đồng chỉ đọc, Thiết bị gắn kết, Đổi PIN + M-16 Đi bộ đo ranh giới) */}
          {activeTab === 'profile' && (() => {
            const myDocs = workerDocuments.filter((d) => d.workerId === (myProfile?.id || currentUser.uid));
            const myDevice = deviceBindings.find((b) => b.workerId === (myProfile?.id || currentUser.uid));
            const expiringDocs = myDocs.filter((d) => {
              const st = classifyDocumentExpiry(d.expiryDate, todayDateStr, 30).state;
              return st === 'EXPIRING_SOON' || st === 'EXPIRED';
            });
            const canFieldWalk =
              currentUser.role === 'TEAM_LEADER' ||
              currentUser.role === 'ENGINEER' ||
              currentUser.role === 'COMMANDER' ||
              currentUser.role === 'ADMIN';

            return (
              <section aria-label="Hồ sơ cá nhân" className="space-y-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                        {currentUser.fullName}
                      </h2>
                      <p className="text-xs font-mono text-[#0B4A7D] dark:text-sky-400">
                        {myProfile?.employeeCode || 'NV'} · {ROLE_LABELS[currentUser.role]}
                      </p>
                    </div>
                  </div>
                  <div className="text-sm text-slate-600 dark:text-slate-300 space-y-1.5">
                    <p>Công trường: <strong className="text-slate-900 dark:text-white">{site.code} · {site.name}</strong></p>
                    {myTeam && <p>Tổ đội: <strong className="text-slate-900 dark:text-white">{myTeam.name}</strong></p>}
                    <p>Bậc thợ / Chức danh: <strong className="text-slate-900 dark:text-white">{myProfile?.trade || 'Công nhân'}</strong></p>
                    <p>
                      Đơn giá ngày công:{' '}
                      <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                        {(myProfile?.dailyRate || 480000).toLocaleString('vi-VN')} đ/ngày
                      </strong>
                    </p>
                    <p>
                      Đơn giá tăng ca ({Math.round(otPolicy.weekdayMultiplier * 100)}% / {Math.round(otPolicy.weekendMultiplier * 100)}% / {Math.round(otPolicy.holidayMultiplier * 100)}%):{' '}
                      <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {myOtSummary.weekdayHourlyRate.toLocaleString('vi-VN')}đ · {myOtSummary.weekendHourlyRate.toLocaleString('vi-VN')}đ · {myOtSummary.holidayHourlyRate.toLocaleString('vi-VN')}đ/giờ
                      </strong>
                    </p>
                  </div>
                </div>

                {fieldWalkNotice && (
                  <div
                    role="status"
                    data-testid="field-walk-success-banner"
                    className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs font-medium text-emerald-800 dark:text-emerald-300 flex items-start gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{fieldWalkNotice}</span>
                  </div>
                )}

                {/* M-14 Read-Only Documents & Contract Expiry Warnings */}
                <div
                  data-testid="mobile-m14-docs-card"
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
                      <FileText className="w-4 h-4 text-[#0B4A7D] dark:text-sky-400" />
                      Hồ sơ &amp; Hợp đồng của tôi (Chỉ đọc)
                    </h3>
                    {myDocs.length > 0 && (
                      <button
                        type="button"
                        data-testid="mobile-reveal-own-pii-btn"
                        onClick={() => {
                          const next = !revealOwnPii;
                          setRevealOwnPii(next);
                          if (next) {
                            onLogAudit(
                              'VIEW_OWN_PII',
                              'worker_documents',
                              myProfile?.id || currentUser.uid,
                              `${currentUser.fullName} tự mở xem số CCCD/tài khoản cá nhân trên App (M-14).`
                            );
                          }
                        }}
                        className="text-xs font-semibold text-[#0B4A7D] dark:text-sky-400 inline-flex items-center gap-1"
                      >
                        {revealOwnPii ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        <span>{revealOwnPii ? 'Che số' : 'Hiện số'}</span>
                      </button>
                    )}
                  </div>

                  {expiringDocs.length > 0 && (
                    <div
                      data-testid="mobile-doc-expiry-alert"
                      className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2"
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                      <div>
                        <p className="font-semibold">
                          Có {expiringDocs.length} giấy tờ/hợp đồng sắp hoặc đã hết hạn
                        </p>
                        <p className="mt-0.5 text-[11px]">
                          Vui lòng liên hệ Phòng Nhân sự/Kế toán công trường để gia hạn kịp thời.
                        </p>
                      </div>
                    </div>
                  )}

                  {myDocs.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Hồ sơ CCCD và hợp đồng lao động sẽ hiển thị tại đây sau khi Nhân sự tải lên.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                      {myDocs.map((doc) => {
                        const exp = classifyDocumentExpiry(doc.expiryDate, todayDateStr, 30);
                        return (
                          <li key={doc.id} className="py-2.5 space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-slate-900 dark:text-white">
                                {WORKER_DOCUMENT_TYPE_LABELS[doc.docType]}
                              </span>
                              <span
                                className={`font-semibold ${
                                  exp.state === 'EXPIRED'
                                    ? 'text-red-600 dark:text-red-400'
                                    : exp.state === 'EXPIRING_SOON'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {exp.label}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-300">{doc.title}</p>
                            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
                              <span>
                                Số: {revealOwnPii && doc.protectedPlaintextRef ? doc.protectedPlaintextRef : doc.documentNumberMasked}
                              </span>
                              <span>Hạn: {doc.expiryDate || 'Không thời hạn'}</span>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* Bound Device Card (1-Device-Per-Account) */}
                {myDevice && (
                  <div
                    data-testid="mobile-device-binding-card"
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[#EBF4FB] dark:bg-[#0B4A7D]/30 text-[#0B4A7D] dark:text-sky-300 flex items-center justify-center shrink-0">
                        <Smartphone className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {myDevice.deviceLabel}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {myDevice.osVersion} · {myDevice.deviceId || 'Chưa khóa'}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1 shrink-0">
                      <Lock className="w-3.5 h-3.5" />
                      {myDevice.deviceBound ? 'Đã gắn kết' : 'Mở đổi máy'}
                    </span>
                  </div>
                )}

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200 dark:divide-slate-800">
                  {canFieldWalk && (
                    <button
                      type="button"
                      data-testid="open-field-walk-btn"
                      onClick={() => setShowFieldWalkModal(true)}
                      className="w-full min-h-[60px] px-5 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                    >
                      <span className="flex items-center gap-3 text-[16px] font-semibold text-[#0B4A7D] dark:text-sky-300">
                        <Footprints className="w-5 h-5 shrink-0" />
                        Đo ranh giới đi bộ (M-16)
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="mobile-change-pin-btn"
                    onClick={() => {
                      setPinMsg(null);
                      setShowChangePin(true);
                    }}
                    className="w-full min-h-[60px] px-5 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <span className="flex items-center gap-3 text-[17px] font-medium text-slate-900 dark:text-white">
                      <KeyRound className="w-5 h-5 text-[#0B4A7D] dark:text-sky-400" />
                      Đổi mã PIN 6 số
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCheckGeoPermission}
                    className="w-full min-h-[60px] px-5 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <span className="flex items-center gap-3 text-[17px] font-medium text-slate-900 dark:text-white">
                      <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                      Kiểm tra quyền vị trí GPS
                    </span>
                    <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
                      {geoStatus === 'granted'
                        ? 'Đã cấp quyền'
                        : geoStatus === 'denied'
                        ? 'Chưa bật GPS'
                        : 'Kiểm tra'}
                    </span>
                  </button>

                  <a
                    href="tel:0901000002"
                    className="w-full min-h-[60px] px-5 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <span className="flex items-center gap-3 text-[17px] font-medium text-slate-900 dark:text-white">
                      <PhoneCall className="w-5 h-5 text-[#0B4A7D] dark:text-sky-400" />
                      Gọi Chỉ huy trưởng
                    </span>
                    <span className="font-mono tabular-nums text-sm text-slate-500 dark:text-slate-400">
                      0901 000 002
                    </span>
                  </a>
                </div>

                <PWAInstallButton />

              {/* Mobile Quick Role Switcher (visible < lg for seamless field role verification) */}
              <div className="lg:hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2.5">
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  Chuyển nhanh vai trò kiểm thử (Demo)
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {(['WORKER', 'TEAM_LEADER', 'COMMANDER', 'ADMIN'] as UserRole[]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      data-testid={`mobile-role-switch-${r}`}
                      onClick={() => onChangePreviewRole(r)}
                      className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold border transition-colors text-left ${
                        currentUser.role === r
                          ? 'border-[#0B4A7D] bg-[#EBF4FB] dark:bg-[#0B4A7D]/30 text-[#0B4A7D] dark:text-sky-300'
                          : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {ROLE_LABELS[r]}
                    </button>
                  ))}
                </div>
              </div>

                <button
                  type="button"
                  onClick={onLogout}
                  className="w-full min-h-[56px] rounded-2xl border border-red-300 dark:border-red-900 text-red-700 dark:text-red-400 text-[17px] font-semibold hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors flex items-center justify-center gap-2"
                >
                  <LogOut className="w-5 h-5" />
                  <span>Đăng xuất</span>
                </button>
              </section>
            );
          })()}
        </div>

        {/* Desktop Companion Panel (GPS Simulator + Navigation + Role Switcher) */}
        <aside className="hidden lg:block lg:col-span-5 space-y-5">
          {!LIVE_MODE && (
            <GpsSimulatorBar
              sim={sim}
              onChange={setSim}
              evaluation={geofenceEval}
              currentLat={currentCoords.lat}
              currentLng={currentCoords.lng}
              pendingOfflineCount={offlineQueue.length}
              onSyncOfflineQueue={handleSyncOfflineQueue}
              onTriggerSpeedJump={handleTriggerSpeedJump}
              onRequestRealGps={handleCheckGeoPermission}
              realGpsStatus={geoStatus}
            />
          )}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Điều hướng App Công nhân (PWA)
            </h2>
            <div className="grid grid-cols-1 gap-1.5">
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`min-h-[40px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors ${
                      active
                        ? 'bg-[#0B4A7D] text-white'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Thử nghiệm nhanh theo vai trò
            </h2>
            <div className="grid grid-cols-2 gap-2">
              {(['WORKER', 'TEAM_LEADER', 'ENGINEER', 'COMMANDER', 'ADMIN'] as UserRole[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => onChangePreviewRole(r)}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-medium border transition-colors text-left ${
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
        </aside>
      </main>

      {/* Fixed Bottom Tab Bar for Mobile / Tablet */}
      <nav
        aria-label="Điều hướng chính App Công nhân"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
      >
        <div
          className="h-16 grid items-center"
          style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`h-full flex flex-col items-center justify-center gap-1 transition-colors ${
                  active
                    ? 'text-[#0B4A7D] dark:text-sky-300 font-semibold'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] leading-none whitespace-nowrap">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Interactive "Bản đồ của tôi" MapLibre Modal (M-17) */}
      {showMyMapModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="my-map-modal-title"
        >
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h2 id="my-map-modal-title" className="text-base font-bold text-slate-900 dark:text-white">
                  Bản đồ của tôi · {site.code}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Bấm trực tiếp lên bản đồ để di chuyển vị trí giả lập và kiểm tra ranh giới chấm công.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowMyMapModal(false)}
                aria-label="Đóng bản đồ của tôi"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <SiteMapView
                zone={siteZone}
                markers={workerMapMarkers}
                interactiveMode="pick-point"
                onMapClick={handleMapPickPoint}
                heightClassName="h-[360px]"
                dataTestId="worker-my-map"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  Vị trí của bạn: {currentCoords.lat.toFixed(6)}, {currentCoords.lng.toFixed(6)}
                </span>
                <span
                  className={`font-semibold ${
                    geofenceEval.zoneStatus === 'INSIDE'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : geofenceEval.zoneStatus === 'TOLERANCE'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {geofenceEval.zoneStatus === 'INSIDE'
                    ? 'Đang nằm trong ranh giới thi công'
                    : geofenceEval.zoneStatus === 'TOLERANCE'
                    ? `Trong vùng sai số (+${geofenceEval.distanceToEdgeM}m / ±${siteZone.toleranceM}m)`
                    : `Ngoài ranh giới công trường (+${geofenceEval.distanceToEdgeM}m)`}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 1-Tap Selfie Capture Verification Modal (M-05) */}
      {pendingSelfieSlot && (
        <SelfieCaptureModal
          workerName={currentUser.fullName}
          siteCode={site.code}
          slot={pendingSelfieSlot}
          timeStr={nowTimeStr}
          dateStr={todayDateStr}
          lat={currentCoords.lat}
          lng={currentCoords.lng}
          zoneLabel={
            geofenceEval.zoneStatus === 'INSIDE'
              ? 'Trong vùng'
              : `Mép sai số +${geofenceEval.distanceToEdgeM}m`
          }
          offlineMode={sim.offlineMode}
          onClose={() => setPendingSelfieSlot(null)}
          onConfirm={(dataUrl, note) => void handleConfirmSelfiePunch(dataUrl, note)}
        />
      )}

      {/* Change PIN Modal */}
      {showChangePin && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="change-pin-title"
        >
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 id="change-pin-title" className="text-lg font-bold text-slate-900 dark:text-white">
                Đổi mã PIN 6 số
              </h2>
              <button
                type="button"
                onClick={() => setShowChangePin(false)}
                aria-label="Đóng hộp thoại đổi PIN"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleChangePinSubmit} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="cur-pin" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Mã PIN hiện tại
                </label>
                <input
                  id="cur-pin"
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums tracking-widest"
                />
              </div>

              <div>
                <label htmlFor="new-pin" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Mã PIN mới (6 chữ số)
                </label>
                <input
                  id="new-pin"
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums tracking-widest"
                />
              </div>

              <div>
                <label htmlFor="confirm-pin" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nhập lại mã PIN mới
                </label>
                <input
                  id="confirm-pin"
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums tracking-widest"
                />
              </div>

              {pinMsg && (
                <p
                  role="alert"
                  className={`text-sm rounded-lg px-3 py-2 flex items-start gap-2 ${
                    pinMsg.type === 'error'
                      ? 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400'
                      : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{pinMsg.text}</span>
                </p>
              )}

              <button
                type="submit"
                disabled={pinSaving}
                className="w-full min-h-[48px] rounded-xl bg-[#0B4A7D] text-white text-sm font-semibold hover:bg-[#083861] disabled:opacity-50 transition-colors"
              >
                {pinSaving ? 'Đang cập nhật...' : 'Lưu mã PIN mới'}
              </button>
            </form>
          </div>
        </div>
      )}
      {/* M-16 Field Walk Geofence Capture Modal */}
      {showFieldWalkModal && (
        <MobileFieldWalkModal
          site={site}
          currentZone={siteZone}
          initialLat={currentCoords.lat}
          initialLng={currentCoords.lng}
          onClose={() => setShowFieldWalkModal(false)}
          onSavePolygon={(payload) => {
            onSaveFieldWalkPolygon({
              siteId: site.id,
              ...payload,
            });
            setFieldWalkNotice(
              `Đã cập nhật ranh giới ${site.code} bằng đi bộ hiện trường (${payload.polygonCoords.length - 1} góc · ${payload.areaM2.toLocaleString('vi-VN')} m² · chu vi ${payload.perimeterM.toLocaleString('vi-VN')} m).`
            );
            setShowFieldWalkModal(false);
          }}
        />
      )}

      {/* Notifications Slide-over Drawer (M-12) */}
      <MobileNotificationsDrawer
        open={showNotifications}
        notifications={myNotifications}
        onClose={() => setShowNotifications(false)}
        onMarkRead={onMarkNotificationRead}
        onMarkAllRead={onMarkAllNotificationsRead}
      />
    </div>
  );
};
