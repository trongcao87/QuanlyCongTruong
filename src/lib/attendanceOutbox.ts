import type { AttendanceEvent } from '../shared/types';

/** Hộp thư đi bền vững: chấm công chưa gửi được lên máy chủ được giữ ở máy, tự gửi lại. */
const KEY = 'cta_cloud_attendance_outbox_v1';

export function loadOutbox(): AttendanceEvent[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as AttendanceEvent[]) : [];
  } catch {
    return [];
  }
}

function save(items: AttendanceEvent[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    /* bộ nhớ đầy hoặc bị chặn: bỏ qua */
  }
}

export function enqueueOutbox(events: AttendanceEvent[]): void {
  const cur = loadOutbox();
  const ids = new Set(cur.map((e) => e.id));
  save([...cur, ...events.filter((e) => !ids.has(e.id))]);
}

export function removeFromOutbox(id: string): void {
  save(loadOutbox().filter((e) => e.id !== id));
}
