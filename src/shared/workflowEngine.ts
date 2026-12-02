import type {
  AttendanceDaySummary,
  AttendanceEvent,
  AttendanceSlot,
  ApprovalWorkflowStatus,
  ExplanationRequest,
  HolidayRecord,
  LeaveBalance,
  LeaveRequest,
  LivePresenceState,
  OtOrder,
  ShiftTemplate,
  SiteZone,
  UserRole,
  WorkerLocationPin,
  WorkerProfile,
} from './types';
import { evaluateAttendanceDay } from './attendanceEngine';
import { evaluatePointInGeofence } from './geo';
import { hasEffectivePermission } from './rbac';

export interface WorkflowActor {
  uid: string;
  fullName: string;
  role: UserRole;
  permissions?: Parameters<typeof hasEffectivePermission>[0]['permissions'];
}

export interface WorkflowTransitionResult<T> {
  ok: boolean;
  error?: string;
  updated?: T;
}

// ---------------------------------------------------------------------------
// 1. Live Presence Classification & Interactive Statistics (W-15, W-16, W-17)
// ---------------------------------------------------------------------------
export function classifyWorkerLivePresence(params: {
  hasLocation: boolean;
  lat?: number;
  lng?: number;
  minutesSinceUpdate?: number;
  zone: SiteZone;
  hasCheckedInToday: boolean;
}): {
  presenceState: LivePresenceState;
  distanceToEdgeM: number;
} {
  if (!params.hasLocation || params.lat === undefined || params.lng === undefined) {
    return {
      presenceState: params.hasCheckedInToday ? 'GPS_LOST' : 'NOT_ARRIVED',
      distanceToEdgeM: 0,
    };
  }
  const minutes = params.minutesSinceUpdate ?? 0;
  const geo = evaluatePointInGeofence(params.lat, params.lng, params.zone);
  if (minutes > 30) {
    return {
      presenceState: 'GPS_LOST',
      distanceToEdgeM: geo.distanceToEdgeM,
    };
  }
  if (geo.zoneStatus === 'INSIDE') {
    return { presenceState: 'IN_ZONE', distanceToEdgeM: 0 };
  }
  if (geo.zoneStatus === 'TOLERANCE') {
    return { presenceState: 'TOLERANCE', distanceToEdgeM: geo.distanceToEdgeM };
  }
  return { presenceState: 'OUT_OF_ZONE', distanceToEdgeM: geo.distanceToEdgeM };
}

export interface LivePresenceSummary {
  total: number;
  inZone: number;
  tolerance: number;
  outOfZone: number;
  gpsLost: number;
  notArrived: number;
  presentTotal: number; // inZone + tolerance
}

export function summarizeLivePresence(pins: WorkerLocationPin[]): LivePresenceSummary {
  let inZone = 0;
  let tolerance = 0;
  let outOfZone = 0;
  let gpsLost = 0;
  let notArrived = 0;
  for (const p of pins) {
    if (p.presenceState === 'IN_ZONE') inZone += 1;
    else if (p.presenceState === 'TOLERANCE') tolerance += 1;
    else if (p.presenceState === 'OUT_OF_ZONE') outOfZone += 1;
    else if (p.presenceState === 'GPS_LOST') gpsLost += 1;
    else notArrived += 1;
  }
  return {
    total: pins.length,
    inZone,
    tolerance,
    outOfZone,
    gpsLost,
    notArrived,
    presentTotal: inZone + tolerance,
  };
}

export function buildEffectiveSiteLivePins(params: {
  siteWorkers: WorkerProfile[];
  storedLocations: WorkerLocationPin[];
  zone: SiteZone;
  todayEvents: AttendanceEvent[];
}): WorkerLocationPin[] {
  const byWorker = new Map<string, WorkerLocationPin>();
  for (const loc of params.storedLocations) {
    byWorker.set(loc.workerId, loc);
  }
  const checkedWorkerIds = new Set(params.todayEvents.map((e) => e.workerId));

  return params.siteWorkers
    .filter((w) => w.status === 'ACTIVE')
    .map((w) => {
      const existing = byWorker.get(w.id);
      if (existing) {
        const evalRes = classifyWorkerLivePresence({
          hasLocation: true,
          lat: existing.lat,
          lng: existing.lng,
          minutesSinceUpdate: existing.minutesSinceUpdate,
          zone: params.zone,
          hasCheckedInToday: checkedWorkerIds.has(w.id),
        });
        return {
          ...existing,
          workerName: w.fullName,
          employeeCode: w.employeeCode,
          role: w.role,
          teamId: w.teamId,
          trade: w.trade,
          presenceState: evalRes.presenceState,
          distanceToEdgeM: evalRes.distanceToEdgeM,
        };
      }
      const checked = checkedWorkerIds.has(w.id);
      const latestEvt = params.todayEvents.find((e) => e.workerId === w.id);
      if (latestEvt) {
        const evalRes = classifyWorkerLivePresence({
          hasLocation: true,
          lat: latestEvt.lat,
          lng: latestEvt.lng,
          minutesSinceUpdate: 3,
          zone: params.zone,
          hasCheckedInToday: true,
        });
        return {
          workerId: w.id,
          workerName: w.fullName,
          employeeCode: w.employeeCode,
          role: w.role,
          siteId: w.siteId,
          teamId: w.teamId,
          trade: w.trade,
          lat: latestEvt.lat,
          lng: latestEvt.lng,
          accuracyM: latestEvt.accuracyM,
          distanceToEdgeM: evalRes.distanceToEdgeM,
          presenceState: evalRes.presenceState,
          lastUpdatedIso: latestEvt.recordedAtIso,
          minutesSinceUpdate: 3,
          batteryPct: 84,
        };
      }
      return {
        workerId: w.id,
        workerName: w.fullName,
        employeeCode: w.employeeCode,
        role: w.role,
        siteId: w.siteId,
        teamId: w.teamId,
        trade: w.trade,
        lat: params.zone.centerLat,
        lng: params.zone.centerLng,
        accuracyM: 0,
        distanceToEdgeM: 0,
        presenceState: checked ? 'GPS_LOST' : 'NOT_ARRIVED',
        lastUpdatedIso: '',
        minutesSinceUpdate: 999,
      };
    });
}

// ---------------------------------------------------------------------------
// 2. Two-Level Approval Transitions (M-13 Level 1 & W-06 Final / Batch)
// ---------------------------------------------------------------------------
export function transitionRequestLevel1<
  T extends {
    status: ApprovalWorkflowStatus;
    level1ByName?: string;
    level1AtIso?: string;
    level1Note?: string;
    rejectReason?: string;
    updatedAtIso: string;
  }
>(
  item: T,
  actor: WorkflowActor,
  decision: 'APPROVE' | 'REJECT',
  note: string,
  nowIso: string = new Date().toISOString()
): WorkflowTransitionResult<T> {
  const canL1 =
    hasEffectivePermission(actor, 'approval:level1') ||
    hasEffectivePermission(actor, 'approval:final');
  if (!canL1) {
    return { ok: false, error: 'Tài khoản không có quyền xác nhận cấp 1.' };
  }
  if (item.status !== 'PENDING_L1') {
    return { ok: false, error: 'Đơn này không còn ở trạng thái Chờ xác nhận cấp 1.' };
  }
  if (decision === 'REJECT') {
    if (!note || note.trim().length < 3) {
      return { ok: false, error: 'Vui lòng nhập lý do từ chối (tối thiểu 3 ký tự).' };
    }
    return {
      ok: true,
      updated: {
        ...item,
        status: 'REJECTED',
        level1ByName: actor.fullName,
        level1AtIso: nowIso,
        rejectReason: note.trim(),
        updatedAtIso: nowIso,
      },
    };
  }
  return {
    ok: true,
    updated: {
      ...item,
      status: 'APPROVED_L1',
      level1ByName: actor.fullName,
      level1AtIso: nowIso,
      level1Note: note.trim() || 'Đã xác nhận hiện trường (Cấp 1)',
      updatedAtIso: nowIso,
    },
  };
}

export function transitionRequestFinal<
  T extends {
    status: ApprovalWorkflowStatus;
    level1ByName?: string;
    level1AtIso?: string;
    finalByName?: string;
    finalAtIso?: string;
    finalNote?: string;
    rejectReason?: string;
    updatedAtIso: string;
  }
>(
  item: T,
  actor: WorkflowActor,
  decision: 'APPROVE' | 'REJECT',
  note: string,
  nowIso: string = new Date().toISOString()
): WorkflowTransitionResult<T> {
  if (!hasEffectivePermission(actor, 'approval:final')) {
    return { ok: false, error: 'Chỉ Chỉ huy trưởng hoặc Admin có quyền duyệt cuối.' };
  }
  if (item.status === 'APPROVED_FINAL' || item.status === 'REJECTED') {
    return { ok: false, error: 'Đơn đã được xử lý hoàn tất trước đó.' };
  }
  if (decision === 'REJECT') {
    if (!note || note.trim().length < 3) {
      return { ok: false, error: 'Vui lòng nhập lý do từ chối (tối thiểu 3 ký tự).' };
    }
    return {
      ok: true,
      updated: {
        ...item,
        status: 'REJECTED',
        finalByName: actor.fullName,
        finalAtIso: nowIso,
        rejectReason: note.trim(),
        updatedAtIso: nowIso,
      },
    };
  }
  return {
    ok: true,
    updated: {
      ...item,
      status: 'APPROVED_FINAL',
      level1ByName: item.level1ByName || actor.fullName,
      level1AtIso: item.level1AtIso || nowIso,
      finalByName: actor.fullName,
      finalAtIso: nowIso,
      finalNote: note.trim() || 'Chỉ huy đã phê duyệt cuối',
      updatedAtIso: nowIso,
    },
  };
}

// ---------------------------------------------------------------------------
// 3. Leave Days & Leave Balance Calculation (M-10 & W-06)
// ---------------------------------------------------------------------------
export function calculateLeaveDays(
  fromDate: string,
  toDate: string,
  halfDay: 'FULL' | 'AM' | 'PM' = 'FULL'
): number {
  const start = new Date(`${fromDate}T00:00:00Z`);
  const end = new Date(`${toDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return 0;
  }
  const diffDays = Math.floor((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)) + 1;
  if (diffDays === 1 && halfDay !== 'FULL') {
    return 0.5;
  }
  return diffDays;
}

export function getRemainingAnnualLeave(balance: LeaveBalance): number {
  return Math.max(
    0,
    Math.round((balance.annualEntitlementDays - balance.usedDays) * 10) / 10
  );
}

export function validateLeaveAgainstBalance(
  leaveType: LeaveRequest['leaveType'],
  requestedDays: number,
  balance: LeaveBalance
): { ok: boolean; error?: string } {
  if (requestedDays <= 0) {
    return { ok: false, error: 'Khoảng ngày nghỉ không hợp lệ (ngày kết thúc phải từ ngày bắt đầu trở đi).' };
  }
  if (leaveType === 'ANNUAL_PAID') {
    const remaining = getRemainingAnnualLeave(balance);
    if (requestedDays > remaining) {
      return {
        ok: false,
        error: `Số ngày nghỉ phép năm (${requestedDays} ngày) vượt quá quỹ phép còn lại (${remaining} ngày).`,
      };
    }
  }
  return { ok: true };
}

export function applyApprovedLeaveToBalance(
  balance: LeaveBalance,
  leave: LeaveRequest
): LeaveBalance {
  if (leave.leaveType !== 'ANNUAL_PAID' || leave.status !== 'APPROVED_FINAL') {
    return balance;
  }
  return {
    ...balance,
    usedDays: Math.round((balance.usedDays + leave.totalDays) * 10) / 10,
    pendingDays: Math.max(0, Math.round((balance.pendingDays - leave.totalDays) * 10) / 10),
  };
}

// ---------------------------------------------------------------------------
// 4. Attendance Day Recalculation with Approved Explanations, Leaves & Auto-Confirm
// ---------------------------------------------------------------------------
export function isDateInRange(dateStr: string, fromDate: string, toDate: string): boolean {
  return dateStr >= fromDate && dateStr <= toDate;
}

export function evaluateAttendanceDayWithWorkflow(params: {
  date: string;
  workerId: string;
  events: AttendanceEvent[];
  shift: ShiftTemplate;
  holidays: HolidayRecord[];
  approvedExplanations: ExplanationRequest[];
  approvedLeaves: LeaveRequest[];
  approvedOtOrders?: OtOrder[];
  confirmedDayKeys?: Set<string>;
  absenceGapMinutes?: number;
}): AttendanceDaySummary {
  const {
    date,
    workerId,
    events,
    shift,
    holidays,
    approvedExplanations,
    approvedLeaves,
    approvedOtOrders = [],
    confirmedDayKeys,
    absenceGapMinutes = 0,
  } = params;

  const dayKey = `${workerId}:${date}`;
  const isHoliday = holidays.some((h) => h.date === date && h.type === 'HOLIDAY');
  const hasApprovedOt = approvedOtOrders.some(
    (o) => o.workerId === workerId && o.date === date && o.status === 'APPROVED'
  );

  // 1. Check approved leave covering this date
  const activeLeave = approvedLeaves.find(
    (l) =>
      l.workerId === workerId &&
      l.status === 'APPROVED_FINAL' &&
      isDateInRange(date, l.fromDate, l.toDate)
  );
  if (activeLeave && activeLeave.halfDay === 'FULL') {
    const isPaid = activeLeave.leaveType === 'ANNUAL_PAID' || activeLeave.leaveType === 'SICK_PAID';
    return {
      date,
      symbol: isPaid ? 'P' : 'KL',
      status: 'CONFIRMED',
      workUnits: isPaid ? 1.0 : 0,
      lateMinutes: 0,
      earlyMinutes: 0,
      absenceGapMinutes: 0,
      absenceDeductionUnits: 0,
      missingSlots: [],
      outsideZoneEvents: 0,
      slots: { AM_IN: null, AM_OUT: null, PM_IN: null, PM_OUT: null },
      reasons: [
        isPaid
          ? `Nghỉ có phép hưởng lương đã duyệt (${activeLeave.reason})`
          : `Nghỉ không lương đã duyệt (${activeLeave.reason})`,
      ],
    };
  }

  // 2. Apply approved explanations for this worker & date as verified virtual slot events
  const dayExplanations = approvedExplanations.filter(
    (e) => e.workerId === workerId && e.date === date && e.status === 'APPROVED_FINAL'
  );

  const workerDayEvents = events.filter((e) => e.workerId === workerId && e.date === date);
  const augmentedEvents: AttendanceEvent[] = [...workerDayEvents];

  const defaultSlotTime: Record<AttendanceSlot, string> = {
    AM_IN: shift.amIn,
    AM_OUT: shift.amOut,
    PM_IN: shift.pmIn,
    PM_OUT: shift.pmOut,
  };

  for (const exp of dayExplanations) {
    if (exp.missingSlot) {
      const alreadyHas = augmentedEvents.some((e) => e.slot === exp.missingSlot);
      if (!alreadyHas) {
        augmentedEvents.push({
          id: `exp-resolved-${exp.id}`,
          clientEventId: `exp-resolved-${exp.id}`,
          siteId: exp.siteId,
          workerId: exp.workerId,
          workerName: exp.workerName,
          date: exp.date,
          slot: exp.missingSlot,
          timeStr: exp.requestedTimeStr || defaultSlotTime[exp.missingSlot],
          source: 'ONE_TAP',
          lat: 0,
          lng: 0,
          accuracyM: 0,
          distanceToEdgeM: 0,
          insideZone: true,
          insideTolerance: true,
          isMocked: false,
          note: `Bổ sung từ giải trình đã duyệt: ${exp.reasonTemplate}`,
          synced: true,
          recordedAtIso: exp.finalAtIso || exp.updatedAtIso,
        });
      }
    } else {
      // Explanation resolves outside-zone or absence-gap anomaly
      for (let i = 0; i < augmentedEvents.length; i += 1) {
        if (!augmentedEvents[i].insideTolerance) {
          augmentedEvents[i] = { ...augmentedEvents[i], insideTolerance: true, insideZone: true };
        }
      }
    }
  }

  const effectiveGap = dayExplanations.length > 0 ? 0 : absenceGapMinutes;
  const baseEval = evaluateAttendanceDay({
    date,
    events: augmentedEvents,
    shift,
    absenceGapMinutes: effectiveGap,
    holidays,
    hasApprovedOvertime: hasApprovedOt,
  });

  // Half-day approved paid leave tops up 0.5 workUnit
  if (activeLeave && activeLeave.halfDay && activeLeave.halfDay !== 'FULL') {
    const isPaid = activeLeave.leaveType === 'ANNUAL_PAID' || activeLeave.leaveType === 'SICK_PAID';
    const nextUnits = Math.min(1.0, Math.round((baseEval.workUnits + (isPaid ? 0.5 : 0)) * 1000) / 1000);
    return {
      ...baseEval,
      workUnits: nextUnits,
      symbol: nextUnits >= 1 ? 'X' : nextUnits >= 0.5 ? 'X/2' : isPaid ? 'P' : 'KL',
      status: 'CONFIRMED',
      reasons: [
        ...baseEval.reasons,
        `Nghỉ nửa ngày (${activeLeave.halfDay === 'AM' ? 'Sáng' : 'Chiều'}) đã duyệt`,
      ],
    };
  }

  if (dayExplanations.length > 0 && baseEval.status !== 'NEED_EXPLAIN') {
    return {
      ...baseEval,
      status: 'CONFIRMED',
      reasons: [
        ...baseEval.reasons,
        `Giải trình đã được duyệt bởi ${dayExplanations[0].finalByName || 'Chỉ huy trưởng'}`,
      ],
    };
  }

  if (confirmedDayKeys?.has(dayKey) && baseEval.status === 'AUTO_OK') {
    return {
      ...baseEval,
      status: 'CONFIRMED',
      reasons: [...baseEval.reasons, 'Đã tự động xác nhận công (AUTO_OK → CONFIRMED)'],
    };
  }

  return baseEval;
}

/**
 * Batch Auto-Confirm Engine (W-06): upgrades all eligible AUTO_OK attendance day keys to CONFIRMED.
 */
export function runAutoConfirmBatch(params: {
  days: Array<{ workerId: string; date: string; summary: AttendanceDaySummary }>;
  existingConfirmedKeys: Set<string>;
}): {
  newlyConfirmedKeys: string[];
  nextConfirmedKeys: Set<string>;
} {
  const next = new Set(params.existingConfirmedKeys);
  const newlyConfirmed: string[] = [];
  for (const d of params.days) {
    const key = `${d.workerId}:${d.date}`;
    if (d.summary.status === 'AUTO_OK' && !next.has(key)) {
      next.add(key);
      newlyConfirmed.push(key);
    }
  }
  return {
    newlyConfirmedKeys: newlyConfirmed,
    nextConfirmedKeys: next,
  };
}
