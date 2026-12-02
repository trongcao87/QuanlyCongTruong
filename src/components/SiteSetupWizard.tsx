import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Search,
  MapPin,
  Compass,
  Upload,
  Undo2,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Clock,
  Crosshair,
} from 'lucide-react';
import {
  VN2000_MERIDIANS,
  computeZoneMetrics,
  convertVn2000ToWgs84,
  convertWgs84ToVn2000,
  ensureClosedRing,
  evaluatePointInGeofence,
  generateSampleVn2000Dxf,
  offsetLatLngMeters,
  parseGeofenceFileText,
} from '../shared/geo';
import type {
  ShiftTemplate,
  Site,
  SiteZone,
  SiteZoneShape,
  SiteZoneType,
  WorkerProfile,
} from '../shared/types';
import { SiteMapView, type MapMarkerPoint } from './SiteMapView';
import { isGoogleMapsLink, parseLatLngFromText } from '../shared/mapLink';

interface GeoSearchResult {
  label: string;
  address: string;
  lat: number;
  lng: number;
  source: 'photon-osm' | 'vietnam-catalog';
}

interface SiteSetupWizardProps {
  mode: 'create' | 'edit';
  initialSite?: Site;
  initialZone?: SiteZone;
  initialShift: ShiftTemplate;
  nextSuggestedCode: string;
  commanders: WorkerProfile[];
  onClose: () => void;
  onActivate: (payload: {
    site: Omit<Site, 'id' | 'companyId' | 'shiftTemplateId'> & { id?: string };
    zone: Omit<SiteZone, 'id' | 'siteId'>;
    shift: ShiftTemplate;
  }) => void;
}

const DRAFT_STORAGE_KEY = 'cta_site_setup_draft_v1';

const STEP_LABELS = [
  '1. Thông tin chung',
  '2. Vị trí & VN-2000',
  '3. Vẽ ranh giới ảo',
  '4. Ca 4 mốc',
  '5. Kiểm thử & Kích hoạt',
];

function makeDefaultBoxAround(lat: number, lng: number, halfSizeM = 120): Array<[number, number]> {
  const nw = offsetLatLngMeters(lat, lng, halfSizeM, -halfSizeM);
  const ne = offsetLatLngMeters(lat, lng, halfSizeM, halfSizeM);
  const se = offsetLatLngMeters(lat, lng, -halfSizeM, halfSizeM);
  const sw = offsetLatLngMeters(lat, lng, -halfSizeM, -halfSizeM);
  return [
    [nw.lng, nw.lat],
    [ne.lng, ne.lat],
    [se.lng, se.lat],
    [sw.lng, sw.lat],
  ];
}

export const SiteSetupWizard: React.FC<SiteSetupWizardProps> = ({
  mode,
  initialSite,
  initialZone,
  initialShift,
  nextSuggestedCode,
  commanders,
  onClose,
  onActivate,
}) => {
  const [step, setStep] = useState(1);

  // Step 1: General Info
  const [code, setCode] = useState(initialSite?.code || nextSuggestedCode);
  const [name, setName] = useState(initialSite?.name || '');
  const [investor, setInvestor] = useState(initialSite?.investor || '');
  const [address, setAddress] = useState(initialSite?.address || '');
  const [startDate, setStartDate] = useState(initialSite?.startDate || '2026-12-01');
  const [endDate, setEndDate] = useState(initialSite?.endDate || '2028-06-30');
  const [commanderUserId, setCommanderUserId] = useState(
    initialSite?.commanderUserId || commanders[0]?.id || 'usr-cmd-01'
  );

  // Step 2: Location search & VN-2000 conversion
  const [centerLat, setCenterLat] = useState(initialSite?.centerLat || 10.8012);
  const [centerLng, setCenterLng] = useState(initialSite?.centerLng || 106.7418);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GeoSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [meridian, setMeridian] = useState(VN2000_MERIDIANS[0].centralMeridian);
  const [zoneWidth, setZoneWidth] = useState<3 | 6>(3);
  const initVn = convertWgs84ToVn2000(
    initialSite?.centerLat || 10.8012,
    initialSite?.centerLng || 106.7418,
    VN2000_MERIDIANS[0].centralMeridian,
    3
  );
  const [vnX, setVnX] = useState(String(initVn.northingX));
  const [vnY, setVnY] = useState(String(initVn.eastingY));
  const [vnMessage, setVnMessage] = useState<string | null>(null);

  // Step 3: Geofence boundary
  const [zoneType, setZoneType] = useState<SiteZoneType>(initialZone?.zoneType || 'WORK');
  const [shape, setShape] = useState<SiteZoneShape>(initialZone?.shape || 'POLYGON');
  const [radiusM, setRadiusM] = useState(initialZone?.radiusM || initialSite?.radiusM || 160);
  const [toleranceM, setToleranceM] = useState(initialZone?.toleranceM || initialSite?.toleranceM || 30);
  const [drawPoints, setDrawPoints] = useState<Array<[number, number]>>(() => {
    if (initialZone?.polygonCoords && initialZone.polygonCoords.length >= 4) {
      return initialZone.polygonCoords.slice(0, -1);
    }
    return makeDefaultBoxAround(initialSite?.centerLat || 10.8012, initialSite?.centerLng || 106.7418, 120);
  });
  const [fileImportMsg, setFileImportMsg] = useState<string | null>(null);

  // Step 4: 4-slot Shift config
  const [shiftDraft, setShiftDraft] = useState<ShiftTemplate>({ ...initialShift });

  // Step 5: Test Point
  const [testPoint, setTestPoint] = useState<{ lat: number; lng: number }>({
    lat: initialSite?.centerLat || 10.8012,
    lng: initialSite?.centerLng || 106.7418,
  });
  const [stepError, setStepError] = useState<string | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);

  // Auto-save draft locally (site_setup_drafts persistence)
  useEffect(() => {
    if (mode !== 'create') return;
    const payload = { code, name, investor, address, centerLat, centerLng, shape, radiusM, toleranceM };
    try {
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
      setDraftSavedAt(new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }));
    } catch {
      // Ignore storage quota issues
    }
  }, [mode, code, name, investor, address, centerLat, centerLng, shape, radiusM, toleranceM]);

  const activePolygonClosed = useMemo(
    () => (drawPoints.length >= 3 ? ensureClosedRing(drawPoints) : undefined),
    [drawPoints]
  );

  const metrics = useMemo(
    () => computeZoneMetrics(shape, centerLat, centerLng, radiusM, activePolygonClosed),
    [shape, centerLat, centerLng, radiusM, activePolygonClosed]
  );

  const previewZone = useMemo(
    () => ({
      shape,
      centerLat: shape === 'POLYGON' && drawPoints.length >= 3 ? metrics.centerLat : centerLat,
      centerLng: shape === 'POLYGON' && drawPoints.length >= 3 ? metrics.centerLng : centerLng,
      radiusM,
      toleranceM,
      polygonCoords: activePolygonClosed,
    }),
    [shape, drawPoints.length, metrics.centerLat, metrics.centerLng, centerLat, centerLng, radiusM, toleranceM, activePolygonClosed]
  );

  const testResult = useMemo(
    () => evaluatePointInGeofence(testPoint.lat, testPoint.lng, previewZone),
    [testPoint.lat, testPoint.lng, previewZone]
  );

  const handleSearchAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim().length < 2) return;
    setSearching(true);
    try {
      const res = await fetch(`/api/v1/geo/search?q=${encodeURIComponent(searchQuery.trim())}`);
      if (res.ok) {
        const data = await res.json();
        setSearchResults(data.results || []);
      }
    } finally {
      setSearching(false);
    }
  };

  const applySelectedLocation = (lat: number, lng: number, addr?: string) => {
    setCenterLat(lat);
    setCenterLng(lng);
    if (addr && !address.trim()) setAddress(addr);
    const vn = convertWgs84ToVn2000(lat, lng, meridian, zoneWidth);
    setVnX(String(vn.northingX));
    setVnY(String(vn.eastingY));
    setDrawPoints(makeDefaultBoxAround(lat, lng, 120));
    setTestPoint({ lat, lng });
  };

  const [mapLink, setMapLink] = useState('');
  const [locBusy, setLocBusy] = useState(false);
  const [locMessage, setLocMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const handleUseDeviceLocation = () => {
    if (!navigator.geolocation) {
      setLocMessage({ ok: false, text: 'Thiết bị/trình duyệt này không hỗ trợ định vị.' });
      return;
    }
    setLocBusy(true);
    setLocMessage(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        applySelectedLocation(lat, lng);
        setLocMessage({
          ok: true,
          text: `Đã lấy vị trí hiện tại: ${lat}, ${lng} (sai số ~${Math.round(pos.coords.accuracy)} m).`,
        });
        setLocBusy(false);
      },
      (err) => {
        const reason =
          err.code === err.PERMISSION_DENIED
            ? 'Bạn chưa cấp quyền Vị trí cho trình duyệt/app.'
            : err.code === err.TIMEOUT
              ? 'Hết thời gian chờ định vị, hãy ra nơi thoáng và thử lại.'
              : 'Không xác định được vị trí.';
        setLocMessage({ ok: false, text: reason });
        setLocBusy(false);
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  };

  const handleApplyMapLink = async () => {
    const text = mapLink.trim();
    if (!text) return;
    setLocBusy(true);
    setLocMessage(null);
    try {
      let found = parseLatLngFromText(text);
      if (!found && isGoogleMapsLink(text)) {
        const res = await fetch(`/api/v1/geo/resolve-link?url=${encodeURIComponent(text)}`);
        if (res.ok) {
          const data = await res.json();
          found = parseLatLngFromText(String(data.resolvedUrl || ''));
        }
      }
      if (!found) {
        setLocMessage({
          ok: false,
          text: 'Không tìm thấy tọa độ trong link. Hãy dán link chia sẻ từ Google Maps hoặc nhập dạng "10.8012, 106.7418".',
        });
        return;
      }
      applySelectedLocation(Number(found.lat.toFixed(6)), Number(found.lng.toFixed(6)));
      setLocMessage({ ok: true, text: `Đã lấy tọa độ từ link: ${found.lat.toFixed(6)}, ${found.lng.toFixed(6)}.` });
    } catch {
      setLocMessage({ ok: false, text: 'Không đọc được link. Kiểm tra kết nối mạng rồi thử lại.' });
    } finally {
      setLocBusy(false);
    }
  };

  const handleConvertVn2000 = () => {
    const x = Number(vnX);
    const y = Number(vnY);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      setVnMessage('Vui lòng nhập số hợp lệ cho X (Bắc) và Y (Đông).');
      return;
    }
    const wgs = convertVn2000ToWgs84(x, y, meridian, zoneWidth);
    applySelectedLocation(wgs.lat, wgs.lng);
    setVnMessage(`Đã quy đổi sang WGS84: ${wgs.lat.toFixed(6)}, ${wgs.lng.toFixed(6)}.`);
  };

  const handleGeofenceFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = parseGeofenceFileText(text, file.name, {
      centralMeridian: meridian,
      zoneWidth,
    });
    if ('error' in res) {
      setFileImportMsg(res.error);
      return;
    }
    setShape('POLYGON');
    const openPts = res.polygonCoords.slice(0, -1);
    setDrawPoints(openPts);
    const m = computeZoneMetrics('POLYGON', centerLat, centerLng, radiusM, res.polygonCoords);
    setCenterLat(m.centerLat);
    setCenterLng(m.centerLng);
    setTestPoint({ lat: m.centerLat, lng: m.centerLng });
    setFileImportMsg(`Đã nhập thành công đa giác ${res.format} (${openPts.length} đỉnh · ${m.areaM2.toLocaleString('vi-VN')} m²).`);
  };

  const handleLoadSampleGeoJson = () => {
    const box = makeDefaultBoxAround(centerLat, centerLng, 145);
    // Slightly irregular 5-vertex site parcel polygon
    const customPoly: Array<[number, number]> = [
      box[0],
      [(box[0][0] + box[1][0]) / 2, box[0][1] + 0.00035],
      box[1],
      box[2],
      box[3],
    ];
    setShape('POLYGON');
    setDrawPoints(customPoly);
    setFileImportMsg('Đã nạp mẫu đa giác KML/GeoJSON 5 đỉnh quanh vị trí công trường.');
  };

  const handleLoadSampleDxfVn2000 = () => {
    const dxfText = generateSampleVn2000Dxf(centerLat, centerLng, meridian, zoneWidth);
    const res = parseGeofenceFileText(dxfText, 'ranh-gioi-vn2000.dxf', {
      centralMeridian: meridian,
      zoneWidth,
    });
    if ('error' in res) {
      setFileImportMsg(res.error);
      return;
    }
    setShape('POLYGON');
    const openPts = res.polygonCoords.slice(0, -1);
    setDrawPoints(openPts);
    const m = computeZoneMetrics('POLYGON', centerLat, centerLng, radiusM, res.polygonCoords);
    setCenterLat(m.centerLat);
    setCenterLng(m.centerLng);
    setTestPoint({ lat: m.centerLat, lng: m.centerLng });
    setFileImportMsg(
      `Đã nhập bản vẽ CAD DXF hệ VN-2000 (KT trục ${meridian}°, múi ${zoneWidth}°) → quy đổi WGS84 thành công (${openPts.length} đỉnh · ${m.areaM2.toLocaleString('vi-VN')} m²).`
    );
  };

  const validateAndNext = () => {
    setStepError(null);
    if (step === 1) {
      if (!/^[A-Z0-9_-]{2,32}$/.test(code.trim().toUpperCase())) {
        setStepError('Mã công trình chỉ gồm chữ hoa, số và dấu gạch ngang (ví dụ: CT-03).');
        return;
      }
      if (name.trim().length < 2) {
        setStepError('Tên công trình phải có ít nhất 2 ký tự.');
        return;
      }
    }
    if (step === 3 && shape === 'POLYGON' && drawPoints.length < 3) {
      setStepError('Đa giác ranh giới cần ít nhất 3 đỉnh trên bản đồ (hoặc chuyển sang Hình tròn).');
      return;
    }
    if (step === 4) {
      setTestPoint({ lat: previewZone.centerLat, lng: previewZone.centerLng });
    }
    setStep((s) => Math.min(5, s + 1));
  };

  const handleActivate = () => {
    const cleanCode = code.trim().toUpperCase();
    const finalCenterLat = previewZone.centerLat;
    const finalCenterLng = previewZone.centerLng;
    onActivate({
      site: {
        ...(initialSite?.id ? { id: initialSite.id } : {}),
        code: cleanCode,
        name: name.trim(),
        investor: investor.trim() || 'Chủ đầu tư dự án',
        address: address.trim() || 'TP. Hồ Chí Minh',
        status: 'ACTIVE',
        startDate,
        endDate,
        commanderUserId,
        centerLat: finalCenterLat,
        centerLng: finalCenterLng,
        radiusM: Math.min(10000, Math.max(20, Number(radiusM) || 160)),
        toleranceM: Math.min(200, Math.max(0, Number(toleranceM) || 30)),
      },
      zone: {
        name: `Ranh giới ${zoneType === 'WORK' ? 'thi công' : zoneType === 'CAMP' ? 'lán trại' : 'bãi tập kết'} — ${cleanCode}`,
        zoneType,
        shape,
        ...(shape === 'POLYGON' && activePolygonClosed ? { polygonCoords: activePolygonClosed } : {}),
        centerLat: finalCenterLat,
        centerLng: finalCenterLng,
        radiusM: Math.min(10000, Math.max(20, Number(radiusM) || 160)),
        toleranceM: Math.min(200, Math.max(0, Number(toleranceM) || 30)),
        areaM2: metrics.areaM2,
        perimeterM: metrics.perimeterM,
        version: (initialZone?.version || 0) + 1,
        status: 'ACTIVE',
        effectiveFrom: startDate,
      },
      shift: shiftDraft,
    });
    try {
      window.localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Ignore
    }
  };

  const testMarkers: MapMarkerPoint[] =
    step === 5
      ? [
          {
            id: 'test-pt',
            lat: testPoint.lat,
            lng: testPoint.lng,
            label:
              testResult.zoneStatus === 'INSIDE'
                ? 'Điểm thử · Trong vùng'
                : testResult.zoneStatus === 'TOLERANCE'
                ? `Mép sai số (+${testResult.distanceToEdgeM}m)`
                : `Ngoài vùng (+${testResult.distanceToEdgeM}m)`,
            status: testResult.zoneStatus,
          },
        ]
      : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="site-wizard-title"
    >
      <div className="w-full max-w-4xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden my-4 flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 id="site-wizard-title" className="text-lg font-bold text-slate-900 dark:text-white">
              {mode === 'edit'
                ? `Cấu hình Công trường ảo — ${initialSite?.code}`
                : 'Khởi tạo Công trường ảo (5 bước)'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Vẽ ranh giới đa giác/tròn trên MapLibre OSM, quy đổi VN-2000, cấu hình ca 4 mốc và kiểm thử điểm GPS.
              {draftSavedAt && mode === 'create' && (
                <span className="ml-2 font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  · Đã lưu nháp lúc {draftSavedAt}
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng trình khởi tạo công trường"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 5-Step Progress Bar */}
        <div className="px-6 py-3 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 grid grid-cols-5 gap-2 shrink-0">
          {STEP_LABELS.map((label, idx) => {
            const num = idx + 1;
            const active = step === num;
            const done = step > num;
            return (
              <button
                key={label}
                type="button"
                onClick={() => (num < step ? setStep(num) : undefined)}
                className={`text-left px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors truncate ${
                  active
                    ? 'bg-[#0B4A7D] text-white'
                    : done
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900'
                    : 'text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Step Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {/* STEP 1: GENERAL INFO */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="wiz-code" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Mã công trình
                  </label>
                  <input
                    id="wiz-code"
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="CT-03"
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="wiz-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Tên công trình
                  </label>
                  <input
                    id="wiz-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ví dụ: Nhà máy Logistics Long Hậu — Xưởng A3"
                    className="w-full min-h-[42px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="wiz-investor" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Chủ đầu tư / Ban QLDA
                  </label>
                  <input
                    id="wiz-investor"
                    type="text"
                    value={investor}
                    onChange={(e) => setInvestor(e.target.value)}
                    placeholder="Công ty TNHH Đầu tư..."
                    className="w-full min-h-[42px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="wiz-commander" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Chỉ huy trưởng phụ trách
                  </label>
                  <select
                    id="wiz-commander"
                    value={commanderUserId}
                    onChange={(e) => setCommanderUserId(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {commanders.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName} ({c.employeeCode})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="wiz-address" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Địa chỉ thi công
                </label>
                <input
                  id="wiz-address"
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Đường, Phường/Xã, Quận/Huyện, Tỉnh/Thành phố"
                  className="w-full min-h-[42px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="wiz-start" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Ngày khởi công
                  </label>
                  <input
                    id="wiz-start"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="wiz-end" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Ngày dự kiến hoàn thành
                  </label>
                  <input
                    id="wiz-end"
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                  />
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: PHOTON ADDRESS SEARCH & VN-2000 CONVERTER */}
          {step === 2 && (
            <div className="space-y-5">
              {/* Photon OSM Geocoder Proxy */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                  <Search className="w-4 h-4 text-[#0B4A7D] dark:text-sky-400" />
                  <span>Tìm địa chỉ trên OpenStreetMap (Photon Proxy có cache)</span>
                </div>
                <form onSubmit={handleSearchAddress} className="flex gap-2">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Nhập tên đường, KCN, dự án... (ví dụ: Long Hậu, Thủ Đức, An Phú)"
                    className="flex-1 min-h-[40px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={searching}
                    className="min-h-[40px] px-4 rounded-lg bg-[#0B4A7D] text-white text-xs font-semibold hover:bg-[#083861] disabled:opacity-50 whitespace-nowrap"
                  >
                    {searching ? 'Đang tìm...' : 'Tìm địa điểm'}
                  </button>
                </form>

                {searchResults.length > 0 && (
                  <ul className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                    {searchResults.map((item, idx) => (
                      <li key={`${item.lat}-${item.lng}-${idx}`}>
                        <button
                          type="button"
                          onClick={() => applySelectedLocation(item.lat, item.lng, item.address)}
                          className="w-full px-3.5 py-2.5 text-left hover:bg-[#EBF4FB]/60 dark:hover:bg-slate-800 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                              {item.label}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {item.address}
                            </p>
                          </div>
                          <span className="font-mono tabular-nums text-[11px] text-[#0B4A7D] dark:text-sky-400 shrink-0">
                            {item.lat.toFixed(5)}, {item.lng.toFixed(5)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* VN-2000 <-> WGS84 Surveying Coordinate Converter */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                    <Compass className="w-4 h-4 text-[#0B4A7D] dark:text-sky-400" />
                    <span>Quy đổi tọa độ VN-2000 (Bản vẽ trắc đạc)</span>
                  </div>
                  <div>
                    <label htmlFor="vn-meridian" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Kinh tuyến trục tỉnh/thành
                    </label>
                    <select
                      id="vn-meridian"
                      value={`${meridian}-${zoneWidth}`}
                      onChange={(e) => {
                        const [m, z] = e.target.value.split('-');
                        setMeridian(Number(m));
                        setZoneWidth(Number(z) as 3 | 6);
                      }}
                      className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    >
                      {VN2000_MERIDIANS.map((m) => (
                        <option key={m.code} value={`${m.centralMeridian}-${m.zoneWidth}`}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="vn-x" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        X (Bắc / Northing m)
                      </label>
                      <input
                        id="vn-x"
                        type="number"
                        step="0.01"
                        value={vnX}
                        onChange={(e) => setVnX(e.target.value)}
                        className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="vn-y" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Y (Đông / Easting m)
                      </label>
                      <input
                        id="vn-y"
                        type="number"
                        step="0.01"
                        value={vnY}
                        onChange={(e) => setVnY(e.target.value)}
                        className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-xs"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleConvertVn2000}
                    className="w-full min-h-[38px] px-3 rounded-lg border border-[#0B4A7D] text-[#0B4A7D] dark:text-sky-300 text-xs font-semibold hover:bg-[#EBF4FB] dark:hover:bg-[#0B4A7D]/25"
                  >
                    Quy đổi VN-2000 → WGS84
                  </button>
                  {vnMessage && (
                    <p className="text-xs text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                      {vnMessage}
                    </p>
                  )}
                </div>

                {/* Direct WGS84 inputs */}
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                    <MapPin className="w-4 h-4 text-[#0B4A7D] dark:text-sky-400" />
                    <span>Tọa độ tâm công trường (WGS84)</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleUseDeviceLocation}
                    disabled={locBusy}
                    className="w-full min-h-[42px] px-3 rounded-lg bg-[#0B4A7D] text-white text-xs font-semibold hover:bg-[#083861] disabled:opacity-50 inline-flex items-center justify-center gap-2"
                  >
                    <Crosshair className="w-4 h-4" />
                    {locBusy ? 'Đang lấy vị trí...' : 'Dùng vị trí hiện tại của điện thoại'}
                  </button>
                  <div>
                    <label htmlFor="wgs-maplink" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Hoặc dán link Google Maps (link chia sẻ / tọa độ)
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="wgs-maplink"
                        type="text"
                        inputMode="url"
                        value={mapLink}
                        onChange={(e) => setMapLink(e.target.value)}
                        placeholder="https://maps.app.goo.gl/... hoặc 10.8012, 106.7418"
                        className="flex-1 min-w-0 min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleApplyMapLink}
                        disabled={locBusy || !mapLink.trim()}
                        className="min-h-[38px] px-3 rounded-lg border border-[#0B4A7D] text-[#0B4A7D] dark:text-sky-300 text-xs font-semibold hover:bg-[#EBF4FB] dark:hover:bg-[#0B4A7D]/25 disabled:opacity-50 whitespace-nowrap"
                      >
                        Lấy tọa độ
                      </button>
                    </div>
                  </div>
                  {locMessage && (
                    <p
                      className={`text-xs font-mono ${
                        locMessage.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {locMessage.text}
                    </p>
                  )}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="wgs-lat" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Vĩ độ (Latitude)
                      </label>
                      <input
                        id="wgs-lat"
                        type="number"
                        step="0.000001"
                        value={centerLat}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v)) applySelectedLocation(v, centerLng);
                        }}
                        className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="wgs-lng" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Kinh độ (Longitude)
                      </label>
                      <input
                        id="wgs-lng"
                        type="number"
                        step="0.000001"
                        value={centerLng}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v)) applySelectedLocation(centerLat, v);
                        }}
                        className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-xs"
                      />
                    </div>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Tọa độ này dùng làm tâm định vị bản đồ MapLibre ở Bước 3 và tự đồng bộ với hệ VN-2000 theo thông số 7 tham số Bộ TN&amp;MT.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: DRAW POLYGON / CIRCLE / IMPORT KML-GEOJSON ON MAPLIBRE */}
          {step === 3 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShape('POLYGON')}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold border transition-colors ${
                      shape === 'POLYGON'
                        ? 'bg-[#0B4A7D] text-white border-[#0B4A7D]'
                        : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    Vẽ đa giác (Polygon)
                  </button>
                  <button
                    type="button"
                    onClick={() => setShape('CIRCLE')}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold border transition-colors ${
                      shape === 'CIRCLE'
                        ? 'bg-[#0B4A7D] text-white border-[#0B4A7D]'
                        : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    Hình tròn (Tâm + Bán kính)
                  </button>

                  <select
                    aria-label="Loại khu vực"
                    value={zoneType}
                    onChange={(e) => setZoneType(e.target.value as SiteZoneType)}
                    className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="WORK">Khu thi công chính (WORK)</option>
                    <option value="CAMP">Lán trại công nhân (CAMP)</option>
                    <option value="YARD">Bãi tập kết vật tư (YARD)</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="min-h-[36px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Nhập KML / GeoJSON / DXF</span>
                    <input
                      type="file"
                      accept=".kml,.geojson,.json,.dxf"
                      onChange={(e) => void handleGeofenceFileUpload(e)}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    data-testid="load-sample-dxf-btn"
                    onClick={handleLoadSampleDxfVn2000}
                    className="min-h-[36px] px-3 rounded-lg border border-emerald-600/40 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/80 dark:hover:bg-emerald-950/50"
                  >
                    Nạp mẫu DXF (VN-2000)
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadSampleGeoJson}
                    className="min-h-[36px] px-3 rounded-lg border border-[#0B4A7D]/30 text-xs font-semibold text-[#0B4A7D] dark:text-sky-300 hover:bg-[#EBF4FB] dark:hover:bg-[#0B4A7D]/25"
                  >
                    Mẫu 5 đỉnh
                  </button>
                </div>
              </div>

              {fileImportMsg && (
                <p className="text-xs text-[#0B4A7D] dark:text-sky-300 bg-[#EBF4FB] dark:bg-[#0B4A7D]/20 px-3 py-2 rounded-lg">
                  {fileImportMsg}
                </p>
              )}

              <SiteMapView
                zone={previewZone}
                interactiveMode={shape === 'POLYGON' ? 'draw' : 'view'}
                drawPoints={shape === 'POLYGON' ? drawPoints : undefined}
                onMapClick={(lat, lng) => {
                  if (shape === 'POLYGON') {
                    setDrawPoints((prev) => [...prev, [lng, lat]]);
                  }
                }}
                heightClassName="h-[300px]"
                dataTestId="wizard-step3-map"
              />

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                {shape === 'CIRCLE' ? (
                  <div>
                    <label htmlFor="wiz-radius" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Bán kính vùng (m)
                    </label>
                    <input
                      id="wiz-radius"
                      type="number"
                      min={20}
                      max={10000}
                      value={radiusM}
                      onChange={(e) => setRadiusM(Number(e.target.value) || 150)}
                      className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-xs"
                    />
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDrawPoints((prev) => prev.slice(0, -1))}
                      disabled={drawPoints.length === 0}
                      className="min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1 disabled:opacity-40"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      <span>Bỏ đỉnh cuối</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDrawPoints([])}
                      disabled={drawPoints.length === 0}
                      className="min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-red-600 inline-flex items-center gap-1 disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Xóa</span>
                    </button>
                  </div>
                )}

                <div>
                  <label htmlFor="wiz-tol" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Sai số mép vùng (±m)
                  </label>
                  <input
                    id="wiz-tol"
                    type="number"
                    min={0}
                    max={200}
                    value={toleranceM}
                    onChange={(e) => setToleranceM(Number(e.target.value) || 0)}
                    className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-xs"
                  />
                </div>

                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Diện tích vùng</p>
                  <p className="font-mono tabular-nums text-sm font-bold text-slate-900 dark:text-white">
                    {metrics.areaM2.toLocaleString('vi-VN')} m²
                  </p>
                </div>

                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Chu vi {shape === 'POLYGON' ? `(${drawPoints.length} đỉnh)` : '(Hình tròn)'}
                  </p>
                  <p className="font-mono tabular-nums text-sm font-bold text-slate-900 dark:text-white">
                    {metrics.perimeterM.toLocaleString('vi-VN')} m
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: 4-SLOT SHIFT TEMPLATE CONFIG */}
          {step === 4 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <Clock className="w-4 h-4 text-[#0B4A7D] dark:text-sky-400" />
                <span>Cấu hình 4 mốc chấm công &amp; dung sai áp dụng cho công trình</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="sh-amin" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Vào sáng
                  </label>
                  <input
                    id="sh-amin"
                    type="time"
                    value={shiftDraft.amIn}
                    onChange={(e) => setShiftDraft({ ...shiftDraft, amIn: e.target.value })}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="sh-amout" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Ra trưa
                  </label>
                  <input
                    id="sh-amout"
                    type="time"
                    value={shiftDraft.amOut}
                    onChange={(e) => setShiftDraft({ ...shiftDraft, amOut: e.target.value })}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="sh-pmin" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Vào chiều
                  </label>
                  <input
                    id="sh-pmin"
                    type="time"
                    value={shiftDraft.pmIn}
                    onChange={(e) => setShiftDraft({ ...shiftDraft, pmIn: e.target.value })}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="sh-pmout" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Ra chiều
                  </label>
                  <input
                    id="sh-pmout"
                    type="time"
                    value={shiftDraft.pmOut}
                    onChange={(e) => setShiftDraft({ ...shiftDraft, pmOut: e.target.value })}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="sh-late" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Dung sai đi muộn (phút)
                  </label>
                  <input
                    id="sh-late"
                    type="number"
                    min={0}
                    max={60}
                    value={shiftDraft.lateToleranceMin}
                    onChange={(e) =>
                      setShiftDraft({ ...shiftDraft, lateToleranceMin: Number(e.target.value) || 0 })
                    }
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="sh-early" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Dung sai về sớm (phút)
                  </label>
                  <input
                    id="sh-early"
                    type="number"
                    min={0}
                    max={60}
                    value={shiftDraft.earlyToleranceMin}
                    onChange={(e) =>
                      setShiftDraft({ ...shiftDraft, earlyToleranceMin: Number(e.target.value) || 0 })
                    }
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="sh-ot" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Bắt đầu tăng ca
                  </label>
                  <input
                    id="sh-ot"
                    type="time"
                    value={shiftDraft.otStart}
                    onChange={(e) => setShiftDraft({ ...shiftDraft, otStart: e.target.value })}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                  />
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Nhắc công nhân rời vị trí:</span>{' '}
                  <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                    {shiftDraft.absenceWarnWorkerMin} phút
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Cảnh báo Tổ trưởng &amp; Chỉ huy:</span>{' '}
                  <strong className="font-mono tabular-nums text-amber-700 dark:text-amber-400">
                    {shiftDraft.absenceAlertCommanderMin} phút
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Ngưỡng buộc giải trình:</span>{' '}
                  <strong className="font-mono tabular-nums text-red-600 dark:text-red-400">
                    {shiftDraft.absenceExplainThresholdMin} phút
                  </strong>
                </div>
              </div>
            </div>
          )}

          {/* STEP 5: INTERACTIVE GEOFENCE TEST & ACTIVATION */}
          {step === 5 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-slate-900 dark:text-white inline-flex items-center gap-2">
                  <Crosshair className="w-4 h-4 text-[#0B4A7D] dark:text-sky-400" />
                  <span>Kiểm thử điểm GPS trên bản đồ trước khi kích hoạt</span>
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setTestPoint({ lat: previewZone.centerLat, lng: previewZone.centerLng })
                    }
                    className="min-h-[32px] px-2.5 rounded-lg border border-emerald-300 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                  >
                    Thử điểm giữa vùng
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const offsetDist = shape === 'CIRCLE' ? radiusM + Math.max(5, Math.floor(toleranceM / 2)) : 135;
                      const pt = offsetLatLngMeters(previewZone.centerLat, previewZone.centerLng, offsetDist, 0);
                      setTestPoint(pt);
                    }}
                    className="min-h-[32px] px-2.5 rounded-lg border border-amber-300 dark:border-amber-800 text-xs font-semibold text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                  >
                    Thử điểm mép sai số
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const pt = offsetLatLngMeters(previewZone.centerLat, previewZone.centerLng, radiusM + 260, 0);
                      setTestPoint(pt);
                    }}
                    className="min-h-[32px] px-2.5 rounded-lg border border-red-300 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                  >
                    Thử điểm ngoài vùng
                  </button>
                </div>
              </div>

              <SiteMapView
                zone={previewZone}
                markers={testMarkers}
                interactiveMode="pick-point"
                onMapClick={(lat, lng) => setTestPoint({ lat, lng })}
                heightClassName="h-[260px]"
                dataTestId="wizard-step5-map"
              />

              <div
                className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                  testResult.zoneStatus === 'INSIDE'
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900'
                    : testResult.zoneStatus === 'TOLERANCE'
                    ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900'
                    : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {testResult.zoneStatus === 'INSIDE' ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle
                      className={`w-5 h-5 shrink-0 mt-0.5 ${
                        testResult.zoneStatus === 'TOLERANCE' ? 'text-amber-600' : 'text-red-600'
                      }`}
                    />
                  )}
                  <div className="text-xs">
                    <p className="font-bold text-slate-900 dark:text-white">
                      {testResult.zoneStatus === 'INSIDE'
                        ? 'HỢP LỆ — Điểm nằm hoàn toàn trong ranh giới công trường'
                        : testResult.zoneStatus === 'TOLERANCE'
                        ? `CHẤP NHẬN TRONG DUNG SAI — Ngoài mép ${testResult.distanceToEdgeM} m (≤ ±${toleranceM} m)`
                        : `NGOÀI VÙNG — Cách mép công trường ${testResult.distanceToEdgeM} m (cần giải trình nếu chấm công)`}
                    </p>
                    <p className="mt-0.5 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      Tọa độ thử: {testPoint.lat.toFixed(6)}, {testPoint.lng.toFixed(6)} · Cách tâm {testResult.distanceToCenterM} m · Diện tích {metrics.areaM2.toLocaleString('vi-VN')} m²
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {stepError && (
            <p role="alert" className="text-sm rounded-lg px-3.5 py-2.5 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400">
              {stepError}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-white dark:bg-slate-900">
          <button
            type="button"
            onClick={() => (step > 1 ? setStep((s) => s - 1) : onClose())}
            className="min-h-[40px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{step > 1 ? 'Bước trước' : 'Hủy'}</span>
          </button>

          {step < 5 ? (
            <button
              type="button"
              onClick={validateAndNext}
              className="min-h-[40px] px-5 rounded-lg bg-[#0B4A7D] text-white text-sm font-semibold hover:bg-[#083861] inline-flex items-center gap-1.5"
            >
              <span>Tiếp tục</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleActivate}
              className="min-h-[40px] px-5 rounded-lg bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 inline-flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{mode === 'edit' ? 'Lưu & Kích hoạt phiên bản mới' : 'Kích hoạt công trường'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
