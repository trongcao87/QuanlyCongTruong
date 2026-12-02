import type { OtDayType, OtOrder, OtRatePolicy, WorkerProfile } from './types';

export const DEFAULT_OT_POLICY: OtRatePolicy = {
  id: 'ot-policy-ct01',
  siteId: 'site-ct01',
  hoursPerWorkday: 8,
  roundUnitMinutes: 30,
  weekdayMultiplier: 1.5,
  weekendMultiplier: 2.0,
  holidayMultiplier: 3.0,
};

/**
 * Parses HH:MM into minutes from 00:00.
 */
export function parseTimeToMinutes(hhmm: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return 0;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return 0;
  return h * 60 + m;
}

/**
 * Calculates elapsed minutes between fromTime and toTime.
 * Supports overnight overtime crossing midnight (e.g., 22:00 -> 01:30 = 210 min).
 */
export function calcRawOvertimeMinutes(fromTime: string, toTime: string): number {
  const start = parseTimeToMinutes(fromTime);
  const end = parseTimeToMinutes(toTime);
  if (end === start) return 0;
  return end > start ? end - start : 24 * 60 - start + end;
}

/**
 * Section 4.4 rule: Overtime hours are rounded DOWN to the configured unit (default 30 minutes = 0.5h).
 */
export function roundOvertimeHoursDown(rawMinutes: number, roundUnitMinutes = 30): number {
  if (rawMinutes <= 0 || roundUnitMinutes <= 0) return 0;
  const units = Math.floor(rawMinutes / roundUnitMinutes);
  return (units * roundUnitMinutes) / 60;
}

export function getMultiplierForDayType(dayType: OtDayType, policy: OtRatePolicy): number {
  switch (dayType) {
    case 'WEEKDAY':
      return policy.weekdayMultiplier;
    case 'WEEKEND':
      return policy.weekendMultiplier;
    case 'HOLIDAY':
      return policy.holidayMultiplier;
  }
}

/**
 * Section 4.8 rule: Base hourly rate = dailyRate / 8 (unless custom OT hourly base is set for worker).
 */
export function computeBaseHourlyRate(
  dailyRate: number,
  policy: OtRatePolicy,
  customOtHourlyRate?: number | null
): number {
  if (customOtHourlyRate && customOtHourlyRate > 0) {
    return customOtHourlyRate;
  }
  const divisor = policy.hoursPerWorkday > 0 ? policy.hoursPerWorkday : 8;
  return Math.round(dailyRate / divisor);
}

/**
 * Effective overtime rate per hour = Base hourly rate × Day-type multiplier (150% / 200% / 300%).
 */
export function computeOvertimeHourlyRate(
  dailyRate: number,
  dayType: OtDayType,
  policy: OtRatePolicy,
  customOtHourlyRate?: number | null
): number {
  const baseHourly = computeBaseHourlyRate(dailyRate, policy, customOtHourlyRate);
  const multiplier = getMultiplierForDayType(dayType, policy);
  return Math.round(baseHourly * multiplier);
}

export interface ComputedOtOrderLine {
  order: OtOrder;
  rawMinutes: number;
  roundedHours: number;
  multiplier: number;
  hourlyOtRate: number;
  amount: number;
}

export function computeOtOrderLine(
  order: OtOrder,
  worker: Pick<WorkerProfile, 'dailyRate' | 'customOtHourlyRate'>,
  policy: OtRatePolicy
): ComputedOtOrderLine {
  const rawMinutes = calcRawOvertimeMinutes(order.fromTime, order.toTime);
  const roundedHours = roundOvertimeHoursDown(rawMinutes, policy.roundUnitMinutes);
  const multiplier = getMultiplierForDayType(order.dayType, policy);
  const hourlyOtRate = computeOvertimeHourlyRate(
    worker.dailyRate,
    order.dayType,
    policy,
    worker.customOtHourlyRate
  );
  const amount = Math.round(roundedHours * hourlyOtRate);
  return {
    order,
    rawMinutes,
    roundedHours,
    multiplier,
    hourlyOtRate,
    amount,
  };
}

export interface WorkerOvertimeSummary {
  workerId: string;
  baseHourlyRate: number;
  weekdayHourlyRate: number;
  weekendHourlyRate: number;
  holidayHourlyRate: number;
  approvedWeekdayHours: number;
  approvedWeekendHours: number;
  approvedHolidayHours: number;
  totalApprovedHours: number;
  pendingHours: number;
  totalApprovedOtPay: number;
  lines: ComputedOtOrderLine[];
}

export function calculateWorkerOvertimeSummary(
  worker: Pick<WorkerProfile, 'id' | 'dailyRate' | 'customOtHourlyRate'>,
  orders: OtOrder[],
  policy: OtRatePolicy
): WorkerOvertimeSummary {
  const workerOrders = orders.filter((o) => o.workerId === worker.id);
  const lines = workerOrders.map((order) => computeOtOrderLine(order, worker, policy));

  let approvedWeekdayHours = 0;
  let approvedWeekendHours = 0;
  let approvedHolidayHours = 0;
  let pendingHours = 0;
  let totalApprovedOtPay = 0;

  for (const line of lines) {
    if (line.order.status === 'APPROVED') {
      if (line.order.dayType === 'WEEKDAY') approvedWeekdayHours += line.roundedHours;
      if (line.order.dayType === 'WEEKEND') approvedWeekendHours += line.roundedHours;
      if (line.order.dayType === 'HOLIDAY') approvedHolidayHours += line.roundedHours;
      totalApprovedOtPay += line.amount;
    } else if (line.order.status === 'PENDING') {
      pendingHours += line.roundedHours;
    }
  }

  return {
    workerId: worker.id,
    baseHourlyRate: computeBaseHourlyRate(worker.dailyRate, policy, worker.customOtHourlyRate),
    weekdayHourlyRate: computeOvertimeHourlyRate(worker.dailyRate, 'WEEKDAY', policy, worker.customOtHourlyRate),
    weekendHourlyRate: computeOvertimeHourlyRate(worker.dailyRate, 'WEEKEND', policy, worker.customOtHourlyRate),
    holidayHourlyRate: computeOvertimeHourlyRate(worker.dailyRate, 'HOLIDAY', policy, worker.customOtHourlyRate),
    approvedWeekdayHours,
    approvedWeekendHours,
    approvedHolidayHours,
    totalApprovedHours: approvedWeekdayHours + approvedWeekendHours + approvedHolidayHours,
    pendingHours,
    totalApprovedOtPay,
    lines,
  };
}
