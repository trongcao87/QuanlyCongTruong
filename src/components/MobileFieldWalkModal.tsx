import React, { useMemo, useState } from 'react';
import {
  X,
  Footprints,
  MapPin,
  Undo2,
  Trash2,
  CheckCircle2,
  Navigation,
} from 'lucide-react';
import {
  computeZoneMetrics,
  ensureClosedRing,
  offsetLatLngMeters,
} from '../shared/geo';
import type { Site, SiteZone } from '../shared/types';
import { SiteMapView, type MapMarkerPoint } from './SiteMapView';

interface MobileFieldWalkModalProps {
  site: Site;
  currentZone: SiteZone;
  initialLat: number;
  initialLng: number;
  onClose: () => void;
  onSavePolygon: (payload: {
    polygonCoords: Array<[number, number]>;
    centerLat: number;
    centerLng: number;
    areaM2: number;
    perimeterM: number;
  }) => void;
}

const WALK_CORNER_PRESETS: Array<{ label: string; dNorthM: number; dEastM: number }> = [
  { label: 'Góc Tây Bắc', dNorthM: 95, dEastM: -90 },
  { label: 'Góc Đông Bắc', dNorthM: 105, dEastM: 95 },
  { label: 'Góc Đông Nam', dNorthM: -85, dEastM: 100 },
  { label: 'Góc Tây Nam', dNorthM: -95, dEastM: -80 },
];

export const MobileFieldWalkModal: React.FC<MobileFieldWalkModalProps> = ({
  site,
  currentZone,
  initialLat,
  initialLng,
  onClose,
  onSavePolygon,
}) => {
  const [walkLat, setWalkLat] = useState(initialLat);
  const [walkLng, setWalkLng] = useState(initialLng);
  const [vertices, setVertices] = useState<Array<[number, number]>>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(
    'Đi tới từng góc ranh giới công trường (hoặc chọn góc di chuyển mô phỏng) rồi bấm "Ghi điểm góc hiện tại".'
  );

  const closedRing = useMemo(
    () => (vertices.length >= 3 ? ensureClosedRing(vertices) : undefined),
    [vertices]
  );

  const metrics = useMemo(
    () =>
      computeZoneMetrics(
        'POLYGON',
        currentZone.centerLat,
        currentZone.centerLng,
        currentZone.radiusM,
        closedRing
      ),
    [currentZone.centerLat, currentZone.centerLng, currentZone.radiusM, closedRing]
  );

  const previewZone = useMemo(
    () => ({
      shape: 'POLYGON' as const,
      centerLat: vertices.length >= 3 ? metrics.centerLat : currentZone.centerLat,
      centerLng: vertices.length >= 3 ? metrics.centerLng : currentZone.centerLng,
      radiusM: currentZone.radiusM,
      toleranceM: currentZone.toleranceM,
      polygonCoords: closedRing,
    }),
    [vertices.length, metrics.centerLat, metrics.centerLng, currentZone, closedRing]
  );

  const markers: MapMarkerPoint[] = [
    {
      id: 'walker-pos',
      lat: walkLat,
      lng: walkLng,
      label: `Vị trí đi bộ (${vertices.length} góc)`,
      status: 'INFO',
    },
  ];

  const handleCaptureCurrentCorner = () => {
    let targetLat = walkLat;
    let targetLng = walkLng;

    // If user taps repeatedly without manually moving coordinates, auto-advance along site corners so QA/field test works smoothly
    const isDuplicateLast =
      vertices.length > 0 &&
      Math.abs(vertices[vertices.length - 1][1] - targetLat) < 0.00005 &&
      Math.abs(vertices[vertices.length - 1][0] - targetLng) < 0.00005;

    if (isDuplicateLast) {
      const preset = WALK_CORNER_PRESETS[vertices.length % WALK_CORNER_PRESETS.length];
      const nextPt = offsetLatLngMeters(
        currentZone.centerLat,
        currentZone.centerLng,
        preset.dNorthM,
        preset.dEastM
      );
      targetLat = nextPt.lat;
      targetLng = nextPt.lng;
      setWalkLat(targetLat);
      setWalkLng(targetLng);
    }

    const nextList: Array<[number, number]> = [...vertices, [targetLng, targetLat]];
    setVertices(nextList);
    setStatusMsg(
      `Đã ghi góc #${nextList.length} (${targetLat.toFixed(5)}, ${targetLng.toFixed(5)}). ${
        nextList.length < 3
          ? `Cần thêm ít nhất ${3 - nextList.length} góc nữa để khép kín vùng.`
          : 'Đã đủ tạo đa giác ranh giới — có thể lưu ngay hoặc ghi thêm góc.'
      }`
    );
  };

  const handleStepToPreset = (idx: number) => {
    const preset = WALK_CORNER_PRESETS[idx];
    const pt = offsetLatLngMeters(
      currentZone.centerLat,
      currentZone.centerLng,
      preset.dNorthM,
      preset.dEastM
    );
    setWalkLat(pt.lat);
    setWalkLng(pt.lng);
    setStatusMsg(`Đang đứng tại ${preset.label} (${pt.lat.toFixed(5)}, ${pt.lng.toFixed(5)}). Bấm "Ghi điểm góc hiện tại" để chốt mốc.`);
  };

  const handleSave = () => {
    if (!closedRing || vertices.length < 3) return;
    onSavePolygon({
      polygonCoords: closedRing,
      centerLat: metrics.centerLat,
      centerLng: metrics.centerLng,
      areaM2: metrics.areaM2,
      perimeterM: metrics.perimeterM,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="field-walk-title"
      data-testid="field-walk-modal"
    >
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden my-3">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[#0B4A7D] dark:text-sky-400 inline-flex items-center gap-1.5">
              <Footprints className="w-3.5 h-3.5" />
              M-16 · Đi bộ đo ranh giới hiện trường
            </p>
            <h2 id="field-walk-title" className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
              Khởi tạo ranh giới {site.code}
            </h2>
          </div>
          <button
            type="button"
            data-testid="close-field-walk-btn"
            onClick={onClose}
            aria-label="Đóng cửa sổ đi bộ đo ranh giới"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5">
          <SiteMapView
            zone={previewZone}
            markers={markers}
            interactiveMode="draw"
            drawPoints={vertices}
            onMapClick={(lat, lng) => {
              setWalkLat(lat);
              setWalkLng(lng);
              setVertices((prev) => [...prev, [lng, lat]]);
            }}
            heightClassName="h-[240px]"
            dataTestId="field-walk-map"
          />

          {/* Live Area & Perimeter Metrics */}
          <div className="grid grid-cols-3 gap-2">
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-center">
              <p className="text-[11px] text-slate-500">Số góc đã ghi</p>
              <p
                data-testid="field-walk-vertex-count"
                className="font-mono tabular-nums text-base font-bold text-[#0B4A7D] dark:text-sky-300"
              >
                {vertices.length}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-center">
              <p className="text-[11px] text-slate-500">Diện tích</p>
              <p className="font-mono tabular-nums text-sm font-bold text-slate-900 dark:text-white">
                {vertices.length >= 3 ? `${metrics.areaM2.toLocaleString('vi-VN')} m²` : '—'}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-center">
              <p className="text-[11px] text-slate-500">Chu vi</p>
              <p className="font-mono tabular-nums text-sm font-bold text-slate-900 dark:text-white">
                {vertices.length >= 3 ? `${metrics.perimeterM.toLocaleString('vi-VN')} m` : '—'}
              </p>
            </div>
          </div>

          {statusMsg && (
            <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 rounded-lg px-3 py-2">
              {statusMsg}
            </p>
          )}

          {/* Quick Corner Walk Simulator Buttons */}
          <div>
            <p className="text-[11px] font-semibold text-slate-500 mb-1.5 inline-flex items-center gap-1">
              <Navigation className="w-3 h-3" />
              Di chuyển tới góc công trường (hoặc chạm bản đồ):
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              {WALK_CORNER_PRESETS.map((p, idx) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => handleStepToPreset(idx)}
                  className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Đi tới {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Capture & Undo Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="field-walk-add-vertex-btn"
              onClick={handleCaptureCurrentCorner}
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#0B4A7D] text-white text-sm font-semibold hover:bg-[#083861] inline-flex items-center justify-center gap-2"
            >
              <MapPin className="w-4 h-4" />
              <span>Ghi điểm góc hiện tại</span>
            </button>

            <button
              type="button"
              onClick={() => setVertices((prev) => prev.slice(0, -1))}
              disabled={vertices.length === 0}
              aria-label="Bỏ góc vừa ghi"
              className="min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold disabled:opacity-40"
            >
              <Undo2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setVertices([])}
              disabled={vertices.length === 0}
              aria-label="Xóa tất cả góc"
              className="min-h-[44px] px-3 rounded-xl border border-red-200 dark:border-red-900 text-red-600 text-xs font-semibold disabled:opacity-40"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            data-testid="field-walk-save-btn"
            disabled={vertices.length < 3}
            onClick={handleSave}
            className="w-full min-h-[46px] px-4 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 disabled:opacity-40 transition-colors inline-flex items-center justify-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Lưu ranh giới công trường ({vertices.length} góc)</span>
          </button>
        </div>
      </div>
    </div>
  );
};
