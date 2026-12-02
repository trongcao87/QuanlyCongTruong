import { parseTimeToMinutes } from './overtime.ts';
import { computeTravelSpeedKmh } from './geo.ts';
import type {
  AttendanceDaySummary,
  AttendanceEvent,
  AttendanceSlot,
  GpsFix,
  HolidayRecord,
  ShiftTemplate,
  WageRateSegment,
} from './types.ts';

export interface SlotWindow {
  slot: AttendanceSlot;
  targetTime: string;
  openTime: string;
  closeTime: string;
  openMin: number;
  targetMin: number;
  closeMin: number;
}

export interface GpsValidationResult {
  valid: boolean;
  code: 'OK' | 'MOCK_LOCATION' | 'LOW_ACCURACY' | 'IMPOSSIBLE_SPEED';
  message: string;
  speedKmh?: number;
}

export const MAX_ALLOWED_ACCURACY_M = 50;
export const MAX_ALLOWED_TRAVEL_SPEED_KMH = 150;

function minutesToHhMm(totalMinutes: number): string {
  const clamped = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Derives the 4 attendance acceptance windows dynamically from a ShiftTemplate.
 * Default standard shift (07:00-11:00 / 13:00-17:00) produces:
 *   AM_IN:  06:00 - 09:00
 *   AM_OUT: 10:30 - 12:30
 *   PM_IN:  12:00 - 15:00
 *   PM_OUT: 16:30 - 22:00
 */
export function getShiftSlotWindows(shift: ShiftTemplate): SlotWindow[] {
  const amIn = parseTimeToMinutes(shift.amIn);
  const amOut = parseTimeToMinutes(shift.amOut);
  const pmIn = parseTimeToMinutes(shift.pmIn);
  const pmOut = parseTimeToMinutes(shift.pmOut);

  return [
    {
      slot: 'AM_IN',
      targetTime: shift.amIn,
      openMin: Math.max(0, amIn - 60),
      targetMin: amIn,
      closeMin: amIn + 120,
      openTime: minutesToHhMm(Math.max(0, amIn - 60)),
      closeTime: minutesToHhMm(amIn + 120),
    },
    {
      slot: 'AM_OUT',
      targetTime: shift.amOut,
      openMin: amOut - 30,
      targetMin: amOut,
      closeMin: amOut + 90,
      openTime: minutesToHhMm(amOut - 30),
      closeTime: minutesToHhMm(amOut + 90),
    },
    {
      slot: 'PM_IN',
      targetTime: shift.pmIn,
      openMin: pmIn - 60,
      targetMin: pmIn,
      closeMin: pmIn + 120,
      openTime: minutesToHhMm(pmIn - 60),
      closeTime: minutesToHhMm(pmIn + 120),
    },
    {
      slot: 'PM_OUT',
      targetTime: shift.pmOut,
      openMin: pmOut - 30,
      targetMin: pmOut,
      closeMin: Math.min(23 * 60 + 59, pmOut + 300),
      openTime: minutesToHhMm(pmOut - 30),
      closeTime: minutesToHhMm(Math.min(23 * 60 + 59, pmOut + 300)),
    },
  ];
}

/**
 * Determines which attendance slot is currently active for a given HH:mm timestamp,
 * preferring an unpunched slot if two windows overlap (e.g., 12:00–12:30 between AM_OUT and PM_IN).
 */
export function resolveActiveSlotForTime(
  timeStr: string,
  shift: ShiftTemplate,
  existingSlots: Partial<Record<AttendanceSlot, AttendanceEvent | null>> = {}
): AttendanceSlot | null {
  const min = parseTimeToMinutes(timeStr);
  if (min < 0) return null;
  const windows = getShiftSlotWindows(shift);
  const matching = windows.filter((w) => min >= w.openMin && min <= w.closeMin);
  if (matching.length === 0) return null;
  const unpunched = matching.find((w) => !existingSlots[w.slot]);
  return (unpunched || matching[0]).slot;
}

/**
 * Validates GPS integrity against anti-spoofing rules:
 * 1. Rejects mock location providers (`isMocked === true`)
 * 2. Rejects poor GPS accuracy (> 50m)
 * 3. Rejects impossible travel speeds (> 150 km/h) compared to previous fix
 */
export function validateGpsFixIntegrity(
  fix: GpsFix,
  previousFix?: GpsFix | null
): GpsValidationResult {
  if (fix.isMocked) {
    return {
      valid: false,
      code: 'MOCK_LOCATION',
      message: 'Phát hiện vị trí giả lập (Mock GPS). Vui lòng tắt ứng dụng Fake GPS để chấm công.',
    };
  }
  if (fix.accuracyM > MAX_ALLOWED_ACCURACY_M) {
    return {
      valid: false,
      code: 'LOW_ACCURACY',
      message: `Sai số GPS hiện tại là ±${Math.round(fix.accuracyM)} m (vượt ngưỡng cho phép ≤ ${MAX_ALLOWED_ACCURACY_M} m). Vui lòng di chuyển ra nơi thoáng trời.`,
    };
  }
  if (previousFix) {
    const speedKmh = computeTravelSpeedKmh(previousFix, fix);
    if (speedKmh > MAX_ALLOWED_TRAVEL_SPEED_KMH) {
      return {
        valid: false,
        code: 'IMPOSSIBLE_SPEED',
        message: `Phát hiện dịch chuyển bất thường (${speedKmh} km/h > ${MAX_ALLOWED_TRAVEL_SPEED_KMH} km/h). Sự kiện chấm công bị từ chối chống gian lận.`,
        speedKmh,
      };
    }
    return { valid: true, code: 'OK', message: 'Tín hiệu GPS hợp lệ.', speedKmh };
  }
  return { valid: true, code: 'OK', message: 'Tín hiệu GPS hợp lệ.' };
}

/**
 * Computes absence deduction in 0.125-workday steps (1 hour = 0.125 of an 8-hour workday)
 * based on total unexcused absence minutes outside the site during shift hours.
 * Rules per Section 4:
 *   - Under threshold (< 30 min): 0 deduction (only worker reminder at 15 min)
 *   - 30–59 min (e.g. 45 min): rounds up to 0.125 workday steps -> ceil(min / 60) * 0.125 = 0.125
 *   - >= 60 min (e.g. 75 min): ceil(75 / 60) * 0.125 = 0.25 workday deduction + explanation required
 */
export function calculateAbsenceDeductionUnits(
  absenceMinutes: number,
  shift: ShiftTemplate
): { deductionUnits: number; severity: 'NONE' | 'WARN_WORKER' | 'ALERT_COMMANDER' | 'EXPLAIN_REQUIRED' } {
  if (absenceMinutes < shift.absenceWarnWorkerMin) {
    return { deductionUnits: 0, severity: 'NONE' };
  }
  if (absenceMinutes < shift.absenceAlertCommanderMin) {
    return { deductionUnits: 0, severity: 'WARN_WORKER' };
  }

  // Round to 0.125 workday increments (1 hour = 0.125 workday; every started hour beyond alert threshold)
  const units = Math.min(1, Math.ceil(absenceMinutes / 60) * 0.125);
  if (absenceMinutes >= shift.absenceExplainThresholdMin) {
    return { deductionUnits: units, severity: 'EXPLAIN_REQUIRED' };
  }
  return { deductionUnits: units, severity: 'ALERT_COMMANDER' };
}

/**
 * Deduplicates attendance events by `clientEventId` (idempotent offline queue sync).
 */
export function mergeAttendanceEventsIdempotent(
  existing: AttendanceEvent[],
  incoming: AttendanceEvent[]
): { merged: AttendanceEvent[]; addedCount: number; duplicateCount: number } {
  const seen = new Set(existing.map((e) => e.clientEventId));
  const added: AttendanceEvent[] = [];
  let duplicateCount = 0;

  for (const evt of incoming) {
    if (seen.has(evt.clientEventId)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(evt.clientEventId);
    added.push({ ...evt, synced: true });
  }

  return {
    merged: [...added, ...existing],
    addedCount: added.length,
    duplicateCount,
  };
}

/**
 * Evaluates a worker's full attendance day from raw 4-slot events, shift configuration,
 * absence gap minutes, holiday calendar, and optional approved overtime.
 */
export function evaluateAttendanceDay(params: {
  date: string;
  events: AttendanceEvent[];
  shift: ShiftTemplate;
  absenceGapMinutes?: number;
  holidays?: HolidayRecord[];
  hasApprovedOvertime?: boolean;
  approvedLeaveType?: 'PAID_LEAVE' | 'UNPAID_LEAVE' | null;
}): AttendanceDaySummary {
  const {
    date,
    events,
    shift,
    absenceGapMinutes = 0,
    holidays = [],
    hasApprovedOvertime = false,
    approvedLeaveType = null,
  } = params;

  const dayEvents = events.filter((e) => e.date === date);
  const slots: Record<AttendanceSlot, AttendanceEvent | null> = {
    AM_IN: null,
    AM_OUT: null,
    PM_IN: null,
    PM_OUT: null,
  };

  for (const evt of dayEvents) {
    // Keep earliest IN punch and latest OUT punch per slot
    const prev = slots[evt.slot];
    if (!prev) {
      slots[evt.slot] = evt;
    } else if (evt.slot === 'AM_IN' || evt.slot === 'PM_IN') {
      if (parseTimeToMinutes(evt.timeStr) < parseTimeToMinutes(prev.timeStr)) {
        slots[evt.slot] = evt;
      }
    } else if (parseTimeToMinutes(evt.timeStr) > parseTimeToMinutes(prev.timeStr)) {
      slots[evt.slot] = evt;
    }
  }

  const reasons: string[] = [];
  const isHoliday = holidays.some((h) => h.date === date && h.type !== 'MAKEUP_WORKDAY');

  // Holiday with no attendance -> 'L' (1.0 paid statutory holiday)
  if (isHoliday && dayEvents.length === 0) {
    return {
      date,
      symbol: 'L',
      status: 'CONFIRMED',
      workUnits: 1,
      lateMinutes: 0,
      earlyMinutes: 0,
      absenceGapMinutes: 0,
      absenceDeductionUnits: 0,
      missingSlots: [],
      outsideZoneEvents: 0,
      slots,
      reasons: ['Nghỉ lễ hưởng nguyên lương theo Điều 112 BLLĐ 2019.'],
    };
  }

  if (approvedLeaveType === 'PAID_LEAVE') {
    return {
      date,
      symbol: 'P',
      status: 'CONFIRMED',
      workUnits: 1,
      lateMinutes: 0,
      earlyMinutes: 0,
      absenceGapMinutes: 0,
      absenceDeductionUnits: 0,
      missingSlots: [],
      outsideZoneEvents: 0,
      slots,
      reasons: ['Nghỉ phép năm đã duyệt.'],
    };
  }

  if (approvedLeaveType === 'UNPAID_LEAVE') {
    return {
      date,
      symbol: 'KL',
      status: 'CONFIRMED',
      workUnits: 0,
      lateMinutes: 0,
      earlyMinutes: 0,
      absenceGapMinutes: 0,
      absenceDeductionUnits: 0,
      missingSlots: [],
      outsideZoneEvents: 0,
      slots,
      reasons: ['Nghỉ không lương đã duyệt.'],
    };
  }

  const missingSlots = (['AM_IN', 'AM_OUT', 'PM_IN', 'PM_OUT'] as AttendanceSlot[]).filter(
    (s) => !slots[s]
  );

  // Absent all day
  if (missingSlots.length === 4) {
    return {
      date,
      symbol: 'V',
      status: 'NEED_EXPLAIN',
      workUnits: 0,
      lateMinutes: 0,
      earlyMinutes: 0,
      absenceGapMinutes,
      absenceDeductionUnits: 0,
      missingSlots,
      outsideZoneEvents: 0,
      slots,
      reasons: ['Chưa có dữ liệu chấm công trong ngày.'],
    };
  }

  // Late & early calculations
  let lateMinutes = 0;
  let earlyMinutes = 0;
  const amInTarget = parseTimeToMinutes(shift.amIn);
  const amOutTarget = parseTimeToMinutes(shift.amOut);
  const pmInTarget = parseTimeToMinutes(shift.pmIn);
  const pmOutTarget = parseTimeToMinutes(shift.pmOut);

  if (slots.AM_IN) {
    const diff = parseTimeToMinutes(slots.AM_IN.timeStr) - amInTarget;
    if (diff > shift.lateToleranceMin) {
      lateMinutes += diff;
      reasons.push(`Đi muộn ca sáng ${diff} phút.`);
    }
  }
  if (slots.PM_IN) {
    const diff = parseTimeToMinutes(slots.PM_IN.timeStr) - pmInTarget;
    if (diff > shift.lateToleranceMin) {
      lateMinutes += diff;
      reasons.push(`Đi muộn ca chiều ${diff} phút.`);
    }
  }
  if (slots.AM_OUT) {
    const diff = amOutTarget - parseTimeToMinutes(slots.AM_OUT.timeStr);
    if (diff > shift.earlyToleranceMin) {
      earlyMinutes += diff;
      reasons.push(`Về sớm ca sáng ${diff} phút.`);
    }
  }
  if (slots.PM_OUT) {
    const diff = pmOutTarget - parseTimeToMinutes(slots.PM_OUT.timeStr);
    if (diff > shift.earlyToleranceMin) {
      earlyMinutes += diff;
      reasons.push(`Về sớm ca chiều ${diff} phút.`);
    }
  }

  const outsideZoneEvents = dayEvents.filter((e) => !e.insideTolerance).length;
  if (outsideZoneEvents > 0) {
    reasons.push(`Có ${outsideZoneEvents} mốc chấm ngoài vùng công trường cần giải trình.`);
  }

  const morningComplete = Boolean(slots.AM_IN && slots.AM_OUT);
  const afternoonComplete = Boolean(slots.PM_IN && slots.PM_OUT);
  const morningPartial = Boolean(slots.AM_IN || slots.AM_OUT) && !morningComplete;
  const afternoonPartial = Boolean(slots.PM_IN || slots.PM_OUT) && !afternoonComplete;

  let baseUnits = 0;
  if (morningComplete) baseUnits += 0.5;
  if (afternoonComplete) baseUnits += 0.5;

  const absenceCalc = calculateAbsenceDeductionUnits(absenceGapMinutes, shift);
  if (absenceCalc.severity === 'WARN_WORKER') {
    reasons.push(`Rời vị trí ${absenceGapMinutes} phút (đã nhắc công nhân).`);
  } else if (absenceCalc.severity === 'ALERT_COMMANDER') {
    reasons.push(
      `Rời vị trí ${absenceGapMinutes} phút (cảnh báo Chỉ huy, trừ ${absenceCalc.deductionUnits} công).`
    );
  } else if (absenceCalc.severity === 'EXPLAIN_REQUIRED') {
    reasons.push(
      `Rời vị trí ${absenceGapMinutes} phút (yêu cầu giải trình, trừ ${absenceCalc.deductionUnits} công).`
    );
  }

  const netWorkUnits = Math.max(
    0,
    Math.round((baseUnits - absenceCalc.deductionUnits) * 1000) / 1000
  );

  let symbol: AttendanceDaySummary['symbol'] = 'X';
  let status: AttendanceDaySummary['status'] = 'AUTO_OK';

  if (morningPartial || afternoonPartial) {
    symbol = '?';
    status = 'NEED_EXPLAIN';
    reasons.push('Thiếu mốc chấm trong ca — cần gửi giải trình công.');
  } else if (morningComplete && afternoonComplete) {
    symbol = hasApprovedOvertime ? 'TC' : 'X';
    status =
      outsideZoneEvents > 0 || absenceCalc.severity === 'EXPLAIN_REQUIRED'
        ? 'NEED_EXPLAIN'
        : 'AUTO_OK';
  } else if (morningComplete || afternoonComplete) {
    symbol = 'X/2';
    status =
      outsideZoneEvents > 0 || absenceCalc.severity === 'EXPLAIN_REQUIRED'
        ? 'NEED_EXPLAIN'
        : 'AUTO_OK';
  }

  return {
    date,
    symbol,
    status,
    workUnits: netWorkUnits,
    lateMinutes,
    earlyMinutes,
    absenceGapMinutes,
    absenceDeductionUnits: absenceCalc.deductionUnits,
    missingSlots,
    outsideZoneEvents,
    slots,
    reasons,
  };
}

/**
 * Calculates segmented payroll across effective-date wage rate changes within the same period
 * (Section 4.6 — splits workdays accurately when a worker's daily rate changes mid-month).
 */
export function calculateSegmentedWagePay(
  dailyWorkLogs: Array<{ date: string; workUnits: number }>,
  rateHistory: WageRateSegment[]
): {
  totalWage: number;
  totalAllowance: number;
  grandTotal: number;
  breakdown: Array<{
    effectiveFrom: string;
    dailyRate: number;
    dailyAllowance: number;
    workUnits: number;
    wageAmount: number;
    allowanceAmount: number;
  }>;
} {
  const sortedRates = [...rateHistory].sort((a, b) =>
    a.effectiveFrom.localeCompare(b.effectiveFrom)
  );
  const buckets = new Map<
    string,
    {
      effectiveFrom: string;
      dailyRate: number;
      dailyAllowance: number;
      workUnits: number;
    }
  >();

  for (const log of dailyWorkLogs) {
    if (log.workUnits <= 0) continue;
    // Find latest rate whose effectiveFrom <= log.date (or earliest rate as fallback)
    let activeRate = sortedRates[0];
    for (const seg of sortedRates) {
      if (seg.effectiveFrom <= log.date) {
        activeRate = seg;
      }
    }
    if (!activeRate) continue;
    const key = activeRate.effectiveFrom;
    const prev = buckets.get(key) || {
      effectiveFrom: activeRate.effectiveFrom,
      dailyRate: activeRate.dailyRate,
      dailyAllowance: activeRate.dailyAllowance,
      workUnits: 0,
    };
    prev.workUnits = Math.round((prev.workUnits + log.workUnits) * 1000) / 1000;
    buckets.set(key, prev);
  }

  const breakdown = Array.from(buckets.values()).map((b) => {
    const wageAmount = Math.round(b.workUnits * b.dailyRate);
    const allowanceAmount = Math.round(b.workUnits * b.dailyAllowance);
    return {
      ...b,
      wageAmount,
      allowanceAmount,
    };
  });

  const totalWage = breakdown.reduce((sum, b) => sum + b.wageAmount, 0);
  const totalAllowance = breakdown.reduce((sum, b) => sum + b.allowanceAmount, 0);

  return {
    totalWage,
    totalAllowance,
    grandTotal: totalWage + totalAllowance,
    breakdown,
  };
}
