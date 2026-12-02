import { useEffect, useRef, useState } from 'react';
import type { ServerTimeInfo } from '../shared/types';

const VN_OFFSET_MS = 7 * 3600 * 1000; // Việt Nam UTC+7, không có giờ mùa hè

export interface VnClock {
  /** YYYY-MM-DD theo giờ Việt Nam */
  dateStr: string;
  /** HH:mm theo giờ Việt Nam */
  timeStr: string;
  /** true nếu đồng hồ đã neo vào giờ máy chủ (chính xác); false = đang dùng giờ điện thoại */
  synced: boolean;
}

function vnParts(epochMs: number): { dateStr: string; timeStr: string } {
  const iso = new Date(epochMs + VN_OFFSET_MS).toISOString(); // YYYY-MM-DDTHH:mm:ss.sssZ
  return { dateStr: iso.slice(0, 10), timeStr: iso.slice(11, 16) };
}

/**
 * Đồng hồ thời gian thực neo vào giờ máy chủ: lấy chênh lệch (máy chủ − điện thoại) mỗi lần
 * nhận được giờ máy chủ, rồi tự chạy ở máy. Chống chỉnh giờ điện thoại và vẫn chạy khi mất mạng.
 * Chỉ cập nhật state khi đổi phút, nên không làm màn hình vẽ lại liên tục.
 */
export function useVnClock(serverTime: ServerTimeInfo | null): VnClock {
  const anchorRef = useRef<{ serverMs: number; clientMs: number } | null>(null);

  const compute = (): VnClock => {
    const a = anchorRef.current;
    const now = a ? a.serverMs + (Date.now() - a.clientMs) : Date.now();
    return { ...vnParts(now), synced: Boolean(a) };
  };

  if (serverTime?.epochMs && (!anchorRef.current || anchorRef.current.serverMs !== serverTime.epochMs)) {
    anchorRef.current = { serverMs: serverTime.epochMs, clientMs: Date.now() };
  }

  const [clock, setClock] = useState<VnClock>(compute);

  useEffect(() => {
    const tick = () => {
      const next = compute();
      setClock((prev) =>
        prev.timeStr === next.timeStr && prev.dateStr === next.dateStr && prev.synced === next.synced ? prev : next
      );
    };
    tick();
    const id = window.setInterval(tick, 5000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverTime?.epochMs]);

  return clock;
}
