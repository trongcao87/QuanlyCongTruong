import { getShiftSlotWindows, resolveActiveSlotForTime } from './attendanceEngine';
import type { AttendanceEvent, AttendanceSlot, ShiftTemplate } from './types';

export type ShiftPhase = 'BEFORE_SHIFT' | 'MORNING' | 'LUNCH' | 'AFTERNOON' | 'OVERTIME' | 'AFTER_SHIFT';

export interface OvertimeWindow {
  fromTime: string; // HH:mm
  toTime: string;
}

export interface ShiftPhaseInfo {
  phase: ShiftPhase;
  /** Dòng chính cho công nhân, vd. "Đang trong ca sáng" */
  label: string;
  /** Giải thích ngắn, vd. "Mở chấm công Ra về trưa lúc 10:30" */
  detail: string;
  /** Mốc được phép chấm NGAY BÂY GIỜ (trong cửa sổ cố định), null nếu không có */
  punchableSlot: AttendanceSlot | null;
  /** Mốc chấm công tiếp theo (đã chấm xong thì bỏ qua), null nếu hết ngày */
  nextSlot: AttendanceSlot | null;
  nextOpensAt: string | null;
  /** true nếu mốc đang chấm được đã có bản ghi (không cần chấm lại) */
  punchableAlreadyDone: boolean;
}

function toMin(t: string): number {
  const m = /^(\d{1,2}):(\d{2})/.exec(t);
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
}

const SLOT_NAME: Record<AttendanceSlot, string> = {
  AM_IN: 'Vào ca sáng',
  AM_OUT: 'Ra về trưa',
  PM_IN: 'Vào ca chiều',
  PM_OUT: 'Ra về chiều',
};

/**
 * Xác định pha làm việc từ GIỜ THẬT + ca làm việc (cửa sổ chấm công cố định theo getShiftSlotWindows)
 * + lệnh tăng ca đã duyệt trong ngày. Thuần hàm, dễ kiểm thử.
 */
export function computeShiftPhase(params: {
  timeStr: string;
  shift: ShiftTemplate;
  slots: Partial<Record<AttendanceSlot, AttendanceEvent | null>>;
  approvedOvertime?: OvertimeWindow[];
}): ShiftPhaseInfo {
  const { timeStr, shift, slots } = params;
  const t = toMin(timeStr);
  const windows = getShiftSlotWindows(shift);
  const amIn = toMin(shift.amIn);
  const amOut = toMin(shift.amOut);
  const pmIn = toMin(shift.pmIn);
  const pmOut = toMin(shift.pmOut);
  const firstOpen = windows[0].openMin;

  const punchableSlot = resolveActiveSlotForTime(timeStr, shift, slots);
  const punchableAlreadyDone = punchableSlot ? Boolean(slots[punchableSlot]) : false;

  // Mốc kế tiếp: mốc chưa chấm có cửa sổ còn mở hoặc sắp mở
  const upcoming = windows.find((w) => !slots[w.slot] && w.closeMin >= t && (w.openMin > t || w.slot === punchableSlot));
  const nextSlot = upcoming ? upcoming.slot : null;
  const nextOpensAt = upcoming && upcoming.openMin > t ? upcoming.openTime : null;

  const ot = (params.approvedOvertime || []).find((o) => t >= toMin(o.fromTime) && t <= toMin(o.toTime));

  let phase: ShiftPhase;
  let label: string;
  if (t < amIn) {
    phase = 'BEFORE_SHIFT';
  } else if (t < amOut) {
    phase = 'MORNING';
  } else if (t < pmIn) {
    phase = 'LUNCH';
  } else if (t < pmOut) {
    phase = 'AFTERNOON';
  } else if (ot) {
    phase = 'OVERTIME';
  } else {
    phase = 'AFTER_SHIFT';
  }

  switch (phase) {
    case 'BEFORE_SHIFT':
      label = t >= firstOpen ? 'Sắp đến giờ làm việc' : 'Chưa đến giờ làm việc';
      break;
    case 'MORNING':
      label = 'Đang trong ca sáng';
      break;
    case 'LUNCH':
      label = 'Đang nghỉ trưa';
      break;
    case 'AFTERNOON':
      label = 'Đang trong ca chiều';
      break;
    case 'OVERTIME':
      label = 'Đang trong giờ tăng ca';
      break;
    default:
      label = 'Đã hết giờ làm việc';
  }

  let detail: string;
  if (punchableSlot && !punchableAlreadyDone) {
    detail = `Đang mở chấm công: ${SLOT_NAME[punchableSlot]}`;
  } else if (punchableSlot && punchableAlreadyDone && nextSlot && nextOpensAt) {
    detail = `Đã chấm ${SLOT_NAME[punchableSlot]}. ${SLOT_NAME[nextSlot]} mở lúc ${nextOpensAt}`;
  } else if (punchableSlot && punchableAlreadyDone) {
    detail = `Đã chấm ${SLOT_NAME[punchableSlot]}`;
  } else if (nextSlot && nextOpensAt) {
    detail = `${SLOT_NAME[nextSlot]} mở chấm công lúc ${nextOpensAt}`;
  } else if (phase === 'OVERTIME' && ot) {
    detail = `Lệnh tăng ca ${ot.fromTime}–${ot.toTime}. Chấm Ra về chiều khi kết thúc`;
  } else if (phase === 'AFTER_SHIFT') {
    detail = 'Không có mốc chấm công nào đang mở. Nếu quên chấm, hãy gửi đơn Giải trình';
  } else {
    detail = 'Không có mốc chấm công nào đang mở';
  }

  return { phase, label, detail, punchableSlot, nextSlot, nextOpensAt, punchableAlreadyDone };
}
