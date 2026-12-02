import React from 'react';
import {
  Compass,
  Navigation,
  Wifi,
  WifiOff,
  AlertTriangle,
  RefreshCw,
  Clock,
  Sliders,
} from 'lucide-react';
import type { GeofenceCheckResult } from '../shared/geo';

export interface GpsSimulatorState {
  useSimulated: boolean;
  northOffsetM: number;
  eastOffsetM: number;
  accuracyM: number;
  isMocked: boolean;
  simulatedTimeStr: string;
  absenceGapMin: number;
  offlineMode: boolean;
  autoCheckInEnabled: boolean;
}

interface GpsSimulatorBarProps {
  sim: GpsSimulatorState;
  onChange: (next: GpsSimulatorState) => void;
  evaluation: GeofenceCheckResult;
  currentLat: number;
  currentLng: number;
  pendingOfflineCount: number;
  onSyncOfflineQueue: () => void;
  onTriggerSpeedJump: () => void;
  onRequestRealGps: () => void;
  realGpsStatus: 'idle' | 'granted' | 'denied';
  compact?: boolean;
}

const TIME_PRESETS = [
  { label: 'Giờ thực (đồng hồ máy chủ)', value: '' },
  { label: '05:30 (Chưa đến giờ)', value: '05:30' },
  { label: '07:05 (Sáng đúng giờ)', value: '07:05' },
  { label: '07:22 (Sáng muộn 22p)', value: '07:22' },
  { label: '11:02 (Ra về trưa)', value: '11:02' },
  { label: '13:05 (Vào ca chiều)', value: '13:05' },
  { label: '17:08 (Ra về chiều)', value: '17:08' },
  { label: '19:00 (Tăng ca nếu có lệnh)', value: '19:00' },
  { label: '23:30 (Hết giờ làm việc)', value: '23:30' },
];

const ABSENCE_PRESETS = [
  { label: '0p (Đủ)', value: 0 },
  { label: '15p (Nhắc CN)', value: 15 },
  { label: '45p (Báo CHT)', value: 45 },
  { label: '75p (Giải trình)', value: 75 },
];

export const GpsSimulatorBar: React.FC<GpsSimulatorBarProps> = ({
  sim,
  onChange,
  evaluation,
  currentLat,
  currentLng,
  pendingOfflineCount,
  onSyncOfflineQueue,
  onTriggerSpeedJump,
  onRequestRealGps,
  realGpsStatus,
  compact = false,
}) => {
  const applyPreset = (
    northOffsetM: number,
    eastOffsetM: number,
    accuracyM = 12,
    isMocked = false
  ) => {
    onChange({
      ...sim,
      useSimulated: true,
      northOffsetM,
      eastOffsetM,
      accuracyM,
      isMocked,
    });
  };

  return (
    <div
      data-testid="gps-simulator-panel"
      className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl ${
        compact ? 'p-4' : 'p-5'
      } space-y-4`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Compass className="w-4 h-4 text-[#0B4A7D] dark:text-sky-400 shrink-0" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Thanh giả lập GPS &amp; Kiểm thử hiện trường
          </h2>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChange({ ...sim, useSimulated: true })}
            className={`min-h-[30px] px-2.5 rounded-lg text-xs font-semibold border transition-colors ${
              sim.useSimulated
                ? 'bg-[#0B4A7D] text-white border-[#0B4A7D]'
                : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            Giả lập
          </button>
          <button
            type="button"
            onClick={() => {
              onChange({ ...sim, useSimulated: false, isMocked: false });
              onRequestRealGps();
            }}
            className={`min-h-[30px] px-2.5 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1 ${
              !sim.useSimulated
                ? 'bg-[#0B4A7D] text-white border-[#0B4A7D]'
                : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Navigation className="w-3 h-3" />
            <span>GPS thật</span>
          </button>
        </div>
      </div>

      {/* Live coordinates + geofence distance */}
      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
          {currentLat.toFixed(6)}, {currentLng.toFixed(6)} · ±{sim.accuracyM}m
        </span>
        <span
          className={`font-semibold ${
            sim.isMocked
              ? 'text-red-600 dark:text-red-400'
              : evaluation.zoneStatus === 'INSIDE'
              ? 'text-emerald-700 dark:text-emerald-400'
              : evaluation.zoneStatus === 'TOLERANCE'
              ? 'text-amber-700 dark:text-amber-400'
              : 'text-red-600 dark:text-red-400'
          }`}
        >
          {sim.isMocked
            ? 'Mock GPS (Chặn)'
            : evaluation.zoneStatus === 'INSIDE'
            ? 'Trong vùng'
            : evaluation.zoneStatus === 'TOLERANCE'
            ? `Mép sai số (+${evaluation.distanceToEdgeM}m)`
            : `Ngoài vùng (+${evaluation.distanceToEdgeM}m)`}
        </span>
      </div>

      {!sim.useSimulated && realGpsStatus === 'denied' && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          Trình duyệt chưa cấp quyền vị trí thật. Bạn có thể chuyển lại chế độ Giả lập để kiểm thử.
        </p>
      )}

      {/* 1-click Position & Anti-Spoofing Presets */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Vị trí nhanh &amp; Chống gian lận
        </p>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            data-testid="sim-preset-inside"
            onClick={() => applyPreset(0, 0, 10, false)}
            className="min-h-[32px] px-2.5 rounded-lg border border-emerald-300 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
          >
            Giữa công trường
          </button>
          <button
            type="button"
            data-testid="sim-preset-tolerance"
            onClick={() => applyPreset(142, 0, 14, false)}
            className="min-h-[32px] px-2.5 rounded-lg border border-amber-300 dark:border-amber-800 text-xs font-semibold text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40"
          >
            Mép sai số
          </button>
          <button
            type="button"
            data-testid="sim-preset-outside"
            onClick={() => applyPreset(320, 0, 14, false)}
            className="min-h-[32px] px-2.5 rounded-lg border border-red-300 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
          >
            Ngoài vùng (+320m)
          </button>
          <button
            type="button"
            data-testid="sim-preset-mock"
            onClick={() => applyPreset(0, 0, 12, !sim.isMocked)}
            className={`min-h-[32px] px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 ${
              sim.isMocked
                ? 'bg-red-600 text-white border-red-600'
                : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <AlertTriangle className="w-3 h-3" />
            <span>{sim.isMocked ? 'Đang bật Mock GPS' : 'Giả lập Mock GPS'}</span>
          </button>
          <button
            type="button"
            data-testid="sim-preset-speed-jump"
            onClick={onTriggerSpeedJump}
            className="min-h-[32px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Nhảy vị trí (&gt;150km/h)
          </button>
        </div>
      </div>

      {/* Sliders for movement & GPS accuracy */}
      {sim.useSimulated && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <div>
            <label
              htmlFor="sim-north"
              className="flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              <span>Dịch Bắc/Nam</span>
              <span className="font-mono tabular-nums">{sim.northOffsetM}m</span>
            </label>
            <input
              id="sim-north"
              type="range"
              min={-350}
              max={350}
              step={10}
              value={sim.northOffsetM}
              onChange={(e) => onChange({ ...sim, northOffsetM: Number(e.target.value) })}
              className="w-full accent-[#0B4A7D]"
            />
          </div>

          <div>
            <label
              htmlFor="sim-east"
              className="flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              <span>Dịch Đông/Tây</span>
              <span className="font-mono tabular-nums">{sim.eastOffsetM}m</span>
            </label>
            <input
              id="sim-east"
              type="range"
              min={-350}
              max={350}
              step={10}
              value={sim.eastOffsetM}
              onChange={(e) => onChange({ ...sim, eastOffsetM: Number(e.target.value) })}
              className="w-full accent-[#0B4A7D]"
            />
          </div>

          <div>
            <label
              htmlFor="sim-acc"
              className="flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              <span className="inline-flex items-center gap-1">
                <Sliders className="w-3 h-3" />
                Sai số GPS
              </span>
              <span
                className={`font-mono tabular-nums ${
                  sim.accuracyM > 50 ? 'text-red-600 font-bold' : ''
                }`}
              >
                ±{sim.accuracyM}m
              </span>
            </label>
            <input
              id="sim-acc"
              type="range"
              min={6}
              max={80}
              step={2}
              value={sim.accuracyM}
              onChange={(e) => onChange({ ...sim, accuracyM: Number(e.target.value) })}
              className="w-full accent-[#0B4A7D]"
            />
          </div>
        </div>
      )}

      {/* Simulated Shift Clock & Absence Gap */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
        <div>
          <label
            htmlFor="sim-time-select"
            className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
          >
            <Clock className="w-3 h-3" />
            Giờ ca kiểm thử (4 mốc)
          </label>
          <select
            id="sim-time-select"
            data-testid="sim-time-select"
            value={sim.simulatedTimeStr}
            onChange={(e) => onChange({ ...sim, simulatedTimeStr: e.target.value })}
            className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-xs"
          >
            {TIME_PRESETS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
            Rời vị trí giữa ca (M-06)
          </span>
          <div className="grid grid-cols-4 gap-1">
            {ABSENCE_PRESETS.map((p) => (
              <button
                key={p.value}
                type="button"
                data-testid={`sim-absence-${p.value}`}
                onClick={() => onChange({ ...sim, absenceGapMin: p.value })}
                className={`min-h-[36px] px-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                  sim.absenceGapMin === p.value
                    ? 'bg-[#0B4A7D] text-white border-[#0B4A7D]'
                    : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {p.value}p
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Auto GPS + Offline Queue Controls */}
      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={sim.autoCheckInEnabled}
            onChange={(e) => onChange({ ...sim, autoCheckInEnabled: e.target.checked })}
            className="w-4 h-4 rounded accent-[#0B4A7D]"
          />
          <span>Tự động chấm GPS khi vào vùng (M-04)</span>
        </label>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="toggle-offline-sim"
            onClick={() => onChange({ ...sim, offlineMode: !sim.offlineMode })}
            className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors ${
              sim.offlineMode
                ? 'bg-amber-600 text-white border-amber-600'
                : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {sim.offlineMode ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
            <span>{sim.offlineMode ? 'Đang mất mạng' : 'Giả lập mất mạng'}</span>
          </button>

          {pendingOfflineCount > 0 && (
            <button
              type="button"
              data-testid="sync-offline-queue-btn"
              onClick={onSyncOfflineQueue}
              className="min-h-[34px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Đồng bộ ({pendingOfflineCount})</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
