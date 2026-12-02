import React, { useEffect, useMemo, useState } from 'react';
import {
  MapPin,
  Search,
  Users,
  AlertTriangle,
  WifiOff,
  CheckCircle2,
  Clock,
  X,
  Phone,
  Battery,
  Navigation,
  Building2,
  SlidersHorizontal,
  ArrowUpRight,
  Flame,
  Route,
  Play,
  Pause,
  ShieldCheck,
} from 'lucide-react';
import {
  ATTENDANCE_SLOT_LABELS,
  LIVE_PRESENCE_LABELS,
  ROLE_LABELS,
  type AttendanceEvent,
  type AttendanceSlot,
  type ExplanationRequest,
  type HolidayRecord,
  type LeaveRequest,
  type LivePresenceState,
  type LocationHistoryPoint,
  type OtOrder,
  type SecurityFlagRecord,
  type ShiftTemplate,
  type Site,
  type SiteZone,
  type Team,
  type WorkerLocationPin,
  type WorkerProfile,
} from '../shared/types';
import {
  buildEffectiveSiteLivePins,
  evaluateAttendanceDayWithWorkflow,
  summarizeLivePresence,
} from '../shared/workflowEngine';
import { analyzeTrailAnomalies } from '../shared/securityEngine';
import { offsetLatLngMeters, siteToDefaultZone } from '../shared/geo';
import { SiteMapView, type MapMarkerPoint } from './SiteMapView';

interface LiveSiteMapPanelProps {
  sites: Site[];
  activeSite: Site;
  siteZones: SiteZone[];
  teams: Team[];
  workers: WorkerProfile[];
  workerLocations: WorkerLocationPin[];
  attendanceEvents: AttendanceEvent[];
  shift: ShiftTemplate;
  holidays: HolidayRecord[];
  explanations: ExplanationRequest[];
  leaveRequests: LeaveRequest[];
  otOrders: OtOrder[];
  confirmedDayKeys: Set<string>;
  todayDateStr: string;
  canViewPii: boolean;
  locationHistory?: LocationHistoryPoint[];
  securityFlags?: SecurityFlagRecord[];
  onAuditLocationReplay?: (worker: WorkerProfile, dateStr: string, pointsCount: number) => void;
  onSelectSiteId: (siteId: string) => void;
  onSimulateMoveWorker: (workerId: string, lat: number, lng: number, minutesSinceUpdate?: number, note?: string) => void;
  onJumpToApprovals: () => void;
}

const SLOTS_ORDER: AttendanceSlot[] = ['AM_IN', 'AM_OUT', 'PM_IN', 'PM_OUT'];

function shortName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  return parts.length >= 2 ? parts.slice(-2).join(' ') : fullName;
}

function presenceToMarkerStatus(state: LivePresenceState): MapMarkerPoint['status'] {
  if (state === 'IN_ZONE') return 'INSIDE';
  if (state === 'TOLERANCE') return 'TOLERANCE';
  if (state === 'OUT_OF_ZONE') return 'OUTSIDE';
  if (state === 'GPS_LOST') return 'GPS_LOST';
  return 'INFO';
}

export const LiveSiteMapPanel: React.FC<LiveSiteMapPanelProps> = ({
  sites,
  activeSite,
  siteZones,
  teams,
  workers,
  workerLocations,
  attendanceEvents,
  shift,
  holidays,
  explanations,
  leaveRequests,
  otOrders,
  confirmedDayKeys,
  todayDateStr,
  canViewPii,
  locationHistory = [],
  securityFlags = [],
  onAuditLocationReplay,
  onSelectSiteId,
  onSimulateMoveWorker,
  onJumpToApprovals,
}) => {
  const [mapScope, setMapScope] = useState<'SINGLE_SITE' | 'ALL_SITES'>('SINGLE_SITE');
  const [stateFilter, setStateFilter] = useState<'ALL' | LivePresenceState>('ALL');
  const [teamFilter, setTeamFilter] = useState<string>('ALL');
  const [tradeFilter, setTradeFilter] = useState<string>('ALL');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);

  // Sprint 4 (W-19 & W-20): Heatmap / Outside punches & Audit-logged 1-Day Trail Replay
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [replayOpen, setReplayOpen] = useState(false);
  const [replayWorkerId, setReplayWorkerId] = useState<string>('usr-wrk-04');
  const [replayUnlockedForKey, setReplayUnlockedForKey] = useState<string | null>(null);
  const [replayStepIdx, setReplayStepIdx] = useState(0);
  const [replayPlaying, setReplayPlaying] = useState(false);

  const getZoneForSite = (site: Site): SiteZone => {
    const found = siteZones.find((z) => z.siteId === site.id && z.status === 'ACTIVE');
    return found || siteToDefaultZone(site);
  };

  const activeZone = useMemo(() => getZoneForSite(activeSite), [siteZones, activeSite]);
  const allZones = useMemo(() => sites.map((s) => getZoneForSite(s)), [sites, siteZones]);

  const activeSiteWorkers = useMemo(
    () => workers.filter((w) => w.siteId === activeSite.id && w.status === 'ACTIVE'),
    [workers, activeSite.id]
  );
  const activeSiteTeams = useMemo(
    () => teams.filter((t) => t.siteId === activeSite.id),
    [teams, activeSite.id]
  );

  const todaySiteEvents = useMemo(
    () => attendanceEvents.filter((e) => e.siteId === activeSite.id && e.date === todayDateStr),
    [attendanceEvents, activeSite.id, todayDateStr]
  );

  const effectivePins = useMemo(
    () =>
      buildEffectiveSiteLivePins({
        siteWorkers: activeSiteWorkers,
        storedLocations: workerLocations.filter((l) => l.siteId === activeSite.id),
        zone: activeZone,
        todayEvents: todaySiteEvents,
      }),
    [activeSiteWorkers, workerLocations, activeSite.id, activeZone, todaySiteEvents]
  );

  const presenceSummary = useMemo(() => summarizeLivePresence(effectivePins), [effectivePins]);

  const uniqueTrades = useMemo(() => {
    const set = new Set<string>();
    for (const p of effectivePins) {
      if (p.trade) set.add(p.trade);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [effectivePins]);

  const filteredPins = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return effectivePins.filter((p) => {
      if (stateFilter !== 'ALL' && p.presenceState !== stateFilter) return false;
      if (teamFilter !== 'ALL' && p.teamId !== teamFilter) return false;
      if (tradeFilter !== 'ALL' && p.trade !== tradeFilter) return false;
      if (roleFilter !== 'ALL' && p.role !== roleFilter) return false;
      if (
        q &&
        !p.workerName.toLowerCase().includes(q) &&
        !p.employeeCode.toLowerCase().includes(q) &&
        !p.trade.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [effectivePins, stateFilter, teamFilter, tradeFilter, roleFilter, searchQuery]);

  // All-sites overview summaries (W-15)
  const allSiteSummaries = useMemo(() => {
    return sites.map((site) => {
      const z = getZoneForSite(site);
      const sw = workers.filter((w) => w.siteId === site.id && w.status === 'ACTIVE');
      const te = attendanceEvents.filter((e) => e.siteId === site.id && e.date === todayDateStr);
      const pins = buildEffectiveSiteLivePins({
        siteWorkers: sw,
        storedLocations: workerLocations.filter((l) => l.siteId === site.id),
        zone: z,
        todayEvents: te,
      });
      const stats = summarizeLivePresence(pins);
      return { site, zone: z, stats };
    });
  }, [sites, siteZones, workers, workerLocations, attendanceEvents, todayDateStr]);

  // W-19 Heatmap data: site attendance punches + recorded history points (highlighting outside points)
  const heatmapPoints = useMemo(() => {
    const pts: Array<{ lat: number; lng: number; weight?: number; isOutside?: boolean }> = [];
    for (const evt of attendanceEvents) {
      if (evt.siteId !== activeSite.id) continue;
      pts.push({
        lat: evt.lat,
        lng: evt.lng,
        weight: evt.insideZone ? 1 : 1.8,
        isOutside: !evt.insideZone && !evt.insideTolerance,
      });
    }
    for (const hp of locationHistory) {
      if (hp.siteId !== activeSite.id) continue;
      pts.push({
        lat: hp.lat,
        lng: hp.lng,
        weight: hp.insideZone ? 0.9 : 2.0,
        isOutside: !hp.insideZone && !hp.insideTolerance,
      });
    }
    return pts;
  }, [attendanceEvents, locationHistory, activeSite.id]);

  const outsidePointsCount = useMemo(
    () => heatmapPoints.filter((p) => p.isOutside).length,
    [heatmapPoints]
  );

  // W-20 Trail Replay data
  const workersWithTrails = useMemo(() => {
    const ids = new Set(
      locationHistory.filter((p) => p.siteId === activeSite.id).map((p) => p.workerId)
    );
    return activeSiteWorkers.filter((w) => ids.has(w.id));
  }, [locationHistory, activeSite.id, activeSiteWorkers]);

  const effectiveReplayWorkerId = workersWithTrails.some((w) => w.id === replayWorkerId)
    ? replayWorkerId
    : workersWithTrails[0]?.id || activeSiteWorkers[0]?.id || '';

  const replayWorker = useMemo(
    () => workers.find((w) => w.id === effectiveReplayWorkerId) || null,
    [workers, effectiveReplayWorkerId]
  );

  const replayPoints = useMemo(() => {
    return locationHistory
      .filter((p) => p.siteId === activeSite.id && p.workerId === effectiveReplayWorkerId)
      .sort((a, b) => a.capturedAtMs - b.capturedAtMs);
  }, [locationHistory, activeSite.id, effectiveReplayWorkerId]);

  const replayDateStr = replayPoints[0]?.date || todayDateStr;
  const replayKey = `${effectiveReplayWorkerId}:${replayDateStr}`;
  const isReplayUnlocked = replayOpen && replayUnlockedForKey === replayKey && replayPoints.length > 0;

  const replayAnomalies = useMemo(() => analyzeTrailAnomalies(replayPoints), [replayPoints]);

  const activeReplayPoint = isReplayUnlocked
    ? replayPoints[Math.min(replayStepIdx, replayPoints.length - 1)] || null
    : null;

  useEffect(() => {
    if (!replayPlaying || !isReplayUnlocked) return;
    const timer = window.setInterval(() => {
      setReplayStepIdx((prev) => {
        if (prev >= replayPoints.length - 1) {
          setReplayPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 850);
    return () => window.clearInterval(timer);
  }, [replayPlaying, isReplayUnlocked, replayPoints.length]);

  const replayTrailCoords = useMemo<Array<[number, number]>>(() => {
    if (!isReplayUnlocked) return [];
    const slice = replayPoints.slice(0, Math.max(1, replayStepIdx + 1));
    return slice.map((p) => [p.lng, p.lat]);
  }, [isReplayUnlocked, replayPoints, replayStepIdx]);

  const replayAnomalyCoords = useMemo<Array<[number, number]>>(() => {
    if (!isReplayUnlocked) return [];
    return replayPoints
      .filter((p) => p.isMocked || p.speedKmh > 150 || (!p.insideZone && !p.insideTolerance))
      .map((p) => [p.lng, p.lat]);
  }, [isReplayUnlocked, replayPoints]);

  const mapMarkers = useMemo<MapMarkerPoint[]>(() => {
    if (mapScope === 'ALL_SITES') {
      return allSiteSummaries.map(({ site, zone, stats }) => ({
        id: `site-pin:${site.id}`,
        lat: zone.centerLat,
        lng: zone.centerLng,
        label: `${site.code} · ${stats.presentTotal}/${stats.total} có mặt${stats.outOfZone > 0 ? ` · ${stats.outOfZone} ngoài vùng` : ''}`,
        status: stats.outOfZone > 0 ? 'OUTSIDE' : stats.gpsLost > 0 ? 'GPS_LOST' : 'INSIDE',
      }));
    }
    if (isReplayUnlocked && activeReplayPoint && replayWorker) {
      const isAnom =
        activeReplayPoint.isMocked ||
        activeReplayPoint.speedKmh > 150 ||
        (!activeReplayPoint.insideZone && !activeReplayPoint.insideTolerance);
      return [
        {
          id: `replay:${activeReplayPoint.id}`,
          lat: activeReplayPoint.lat,
          lng: activeReplayPoint.lng,
          label: `${shortName(replayWorker.fullName)} · ${activeReplayPoint.timeStr}${
            activeReplayPoint.speedKmh > 150 ? ` (${activeReplayPoint.speedKmh} km/h!)` : ''
          }`,
          status: isAnom ? 'OUTSIDE' : activeReplayPoint.insideZone ? 'INSIDE' : 'TOLERANCE',
        },
      ];
    }
    return filteredPins
      .filter((p) => p.presenceState !== 'NOT_ARRIVED')
      .map((p) => ({
        id: p.workerId,
        lat: p.lat,
        lng: p.lng,
        label:
          p.presenceState === 'OUT_OF_ZONE'
            ? `${shortName(p.workerName)} (+${p.distanceToEdgeM}m)`
            : p.presenceState === 'GPS_LOST'
            ? `${shortName(p.workerName)} (Mất GPS ${p.minutesSinceUpdate}p)`
            : shortName(p.workerName),
        status: presenceToMarkerStatus(p.presenceState),
      }));
  }, [mapScope, allSiteSummaries, filteredPins, isReplayUnlocked, activeReplayPoint, replayWorker]);

  const selectedPin = useMemo(
    () => effectivePins.find((p) => p.workerId === selectedWorkerId) || null,
    [effectivePins, selectedWorkerId]
  );

  const selectedWorker = useMemo(
    () => workers.find((w) => w.id === selectedWorkerId) || null,
    [workers, selectedWorkerId]
  );

  const selectedWorkerTodayEval = useMemo(() => {
    if (!selectedWorker) return null;
    return evaluateAttendanceDayWithWorkflow({
      date: todayDateStr,
      workerId: selectedWorker.id,
      events: attendanceEvents,
      shift,
      holidays,
      approvedExplanations: explanations,
      approvedLeaves: leaveRequests,
      approvedOtOrders: otOrders,
      confirmedDayKeys,
    });
  }, [
    selectedWorker,
    todayDateStr,
    attendanceEvents,
    shift,
    holidays,
    explanations,
    leaveRequests,
    otOrders,
    confirmedDayKeys,
  ]);

  const selectedWorkerPendingCount = useMemo(() => {
    if (!selectedWorker) return 0;
    const expCnt = explanations.filter(
      (e) => e.workerId === selectedWorker.id && (e.status === 'PENDING_L1' || e.status === 'APPROVED_L1')
    ).length;
    const lvCnt = leaveRequests.filter(
      (l) => l.workerId === selectedWorker.id && (l.status === 'PENDING_L1' || l.status === 'APPROVED_L1')
    ).length;
    return expCnt + lvCnt;
  }, [selectedWorker, explanations, leaveRequests]);

  const handleMarkerClick = (markerId: string) => {
    if (markerId.startsWith('site-pin:')) {
      const targetSiteId = markerId.replace('site-pin:', '');
      onSelectSiteId(targetSiteId);
      setMapScope('SINGLE_SITE');
      setSelectedWorkerId(null);
      return;
    }
    setSelectedWorkerId(markerId);
  };

  const resetFilters = () => {
    setStateFilter('ALL');
    setTeamFilter('ALL');
    setTradeFilter('ALL');
    setRoleFilter('ALL');
    setSearchQuery('');
  };

  return (
    <div className="space-y-5">
      {/* Header & Mode Switch (W-15 vs W-16) */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            {mapScope === 'ALL_SITES'
              ? `Bản đồ toàn bộ công trường (${sites.length} công trình)`
              : `Bản đồ trực tiếp · ${activeSite.code}`}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {mapScope === 'ALL_SITES'
              ? 'Quan sát đồng thời ranh giới và quân số tất cả công trường — bấm ghim công trường để phóng to chi tiết.'
              : `${activeSite.name} · Cập nhật vị trí thời gian thực trong giờ làm (bấm ghim công nhân để mở thẻ chi tiết).`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          {mapScope === 'SINGLE_SITE' && (
            <>
              <button
                type="button"
                data-testid="toggle-heatmap-btn"
                onClick={() => setShowHeatmap((v) => !v)}
                className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  showHeatmap
                    ? 'bg-red-600 text-white border-red-600'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Flame className="w-3.5 h-3.5" />
                <span>Lớp nhiệt &amp; Ngoài vùng ({outsidePointsCount})</span>
              </button>

              <button
                type="button"
                data-testid="open-replay-btn"
                onClick={() => {
                  setReplayOpen((v) => !v);
                  setReplayPlaying(false);
                }}
                className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  replayOpen
                    ? 'bg-[#0B4A7D] text-white border-[#0B4A7D]'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Route className="w-3.5 h-3.5" />
                <span>Hành trình 1 ngày (W-20)</span>
              </button>
            </>
          )}

          <div className="inline-flex shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
            <button
              type="button"
              onClick={() => setMapScope('SINGLE_SITE')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                mapScope === 'SINGLE_SITE'
                  ? 'bg-[#0B4A7D] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <MapPin className="w-3.5 h-3.5 shrink-0" />
              1 công trường ({activeSite.code})
            </button>
            <button
              type="button"
              onClick={() => {
                setMapScope('ALL_SITES');
                setReplayOpen(false);
                setShowHeatmap(false);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                mapScope === 'ALL_SITES'
                  ? 'bg-[#0B4A7D] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Building2 className="w-3.5 h-3.5 shrink-0" />
              Toàn bộ công trường ({sites.length})
            </button>
          </div>
        </div>
      </div>

      {/* W-17 Interactive Presence Stat Cards */}
      {mapScope === 'SINGLE_SITE' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <button
            type="button"
            onClick={() => setStateFilter('ALL')}
            className={`text-left rounded-xl border p-3.5 transition-colors ${
              stateFilter === 'ALL'
                ? 'border-[#0B4A7D] bg-[#0B4A7D]/5 dark:bg-sky-900/20'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Tổng quân số</span>
              <Users className="w-4 h-4 text-[#0B4A7D]" />
            </div>
            <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {presenceSummary.total}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Có mặt: {presenceSummary.presentTotal} người
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStateFilter(stateFilter === 'IN_ZONE' ? 'ALL' : 'IN_ZONE')}
            className={`text-left rounded-xl border p-3.5 transition-colors ${
              stateFilter === 'IN_ZONE'
                ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-emerald-700 dark:text-emerald-400">
              <span>Trong vùng</span>
              <CheckCircle2 className="w-4 h-4" />
            </div>
            <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {presenceSummary.inZone}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              +{presenceSummary.tolerance} mép sai số
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStateFilter(stateFilter === 'OUT_OF_ZONE' ? 'ALL' : 'OUT_OF_ZONE')}
            className={`text-left rounded-xl border p-3.5 transition-colors ${
              stateFilter === 'OUT_OF_ZONE'
                ? 'border-red-600 bg-red-50/70 dark:bg-red-950/30'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-red-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-red-700 dark:text-red-400">
              <span>Ngoài vùng / Rời CT</span>
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-red-700 dark:text-red-400">
              {presenceSummary.outOfZone}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">Cần theo dõi rời vị trí</div>
          </button>

          <button
            type="button"
            onClick={() => setStateFilter(stateFilter === 'GPS_LOST' ? 'ALL' : 'GPS_LOST')}
            className={`text-left rounded-xl border p-3.5 transition-colors ${
              stateFilter === 'GPS_LOST'
                ? 'border-violet-600 bg-violet-50/70 dark:bg-violet-950/30'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-violet-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-violet-700 dark:text-violet-400">
              <span>Mất GPS &gt; 30 phút</span>
              <WifiOff className="w-4 h-4" />
            </div>
            <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-violet-700 dark:text-violet-400">
              {presenceSummary.gpsLost}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">Khu kín / tắt định vị</div>
          </button>

          <button
            type="button"
            onClick={() => setStateFilter(stateFilter === 'NOT_ARRIVED' ? 'ALL' : 'NOT_ARRIVED')}
            className={`text-left rounded-xl border p-3.5 transition-colors ${
              stateFilter === 'NOT_ARRIVED'
                ? 'border-slate-600 bg-slate-100 dark:bg-slate-800'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
              <span>Chưa chấm công</span>
              <Clock className="w-4 h-4" />
            </div>
            <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-700 dark:text-slate-200">
              {presenceSummary.notArrived}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">Chưa có mốc hôm nay</div>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {allSiteSummaries.map(({ site, zone, stats }) => (
            <button
              key={site.id}
              type="button"
              onClick={() => {
                onSelectSiteId(site.id);
                setMapScope('SINGLE_SITE');
              }}
              className={`text-left rounded-xl border p-4 bg-white dark:bg-slate-900 hover:border-[#0B4A7D] transition-colors ${
                site.id === activeSite.id
                  ? 'border-[#0B4A7D]'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-[#0B4A7D] dark:text-sky-400">
                  {site.code}
                </span>
                <span className="text-xs text-slate-500 font-mono tabular-nums">
                  {zone.areaM2.toLocaleString('vi-VN')} m²
                </span>
              </div>
              <div className="mt-1 font-semibold text-sm text-slate-900 dark:text-white line-clamp-1">
                {site.name}
              </div>
              <div className="mt-2.5 flex items-center gap-3 text-xs font-mono tabular-nums">
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                  {stats.presentTotal}/{stats.total} có mặt
                </span>
                {stats.outOfZone > 0 && (
                  <span className="text-red-600 dark:text-red-400 font-semibold">
                    {stats.outOfZone} ngoài vùng
                  </span>
                )}
                {stats.gpsLost > 0 && (
                  <span className="text-violet-700 dark:text-violet-400 font-semibold">
                    {stats.gpsLost} mất GPS
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Main Split: MapLibre Canvas + Live Roster / W-18 Detail Drawer */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-8 space-y-3">
          <SiteMapView
            zone={activeZone}
            additionalZones={
              mapScope === 'ALL_SITES'
                ? allZones.filter((z) => z.siteId !== activeSite.id)
                : []
            }
            fitAllZones={mapScope === 'ALL_SITES'}
            markers={mapMarkers}
            selectedMarkerId={selectedWorkerId}
            onMarkerClick={handleMarkerClick}
            showHeatmap={mapScope === 'SINGLE_SITE' && showHeatmap}
            heatmapPoints={heatmapPoints}
            replayTrailCoords={replayTrailCoords}
            replayAnomalyCoords={replayAnomalyCoords}
            heightClassName="h-[460px]"
            dataTestId="live-site-map-canvas"
          />

          {/* W-20 1-Day Trail Replay Bar (with Mandatory Audit Log Gate & >150 km/h Anomaly Alert) */}
          {replayOpen && mapScope === 'SINGLE_SITE' && (
            <div
              data-testid="trail-replay-panel"
              className="rounded-xl border border-[#0B4A7D]/30 bg-white dark:bg-slate-900 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
                    <Route className="w-4 h-4 text-[#0B4A7D] dark:text-sky-400" />
                    Xem lại hành trình 1 ngày (W-20 · Tự động ghi nhật ký VIEW_LOCATION_HISTORY)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Truy vết điểm GPS trong giờ làm, phát hiện rời vùng, Mock GPS và di chuyển bất thường &gt; 150 km/h.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setReplayOpen(false);
                    setReplayPlaying(false);
                  }}
                  aria-label="Đóng bảng xem lại hành trình"
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <select
                  aria-label="Chọn công nhân xem hành trình"
                  data-testid="replay-worker-select"
                  value={effectiveReplayWorkerId}
                  onChange={(e) => {
                    setReplayWorkerId(e.target.value);
                    setReplayStepIdx(0);
                    setReplayPlaying(false);
                  }}
                  className="min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
                >
                  {workersWithTrails.length > 0 ? (
                    workersWithTrails.map((w) => {
                      const hasFlag = securityFlags.some((f) => f.workerId === w.id && !f.resolved);
                      return (
                        <option key={w.id} value={w.id}>
                          {w.employeeCode} · {w.fullName}
                          {hasFlag ? ' ⚠ Có cảnh báo GPS' : ''}
                        </option>
                      );
                    })
                  ) : (
                    <option value="">Chưa có dữ liệu hành trình cho công trình này</option>
                  )}
                </select>

                {!isReplayUnlocked ? (
                  <button
                    type="button"
                    data-testid="confirm-replay-audit-btn"
                    disabled={!replayWorker || replayPoints.length === 0}
                    onClick={() => {
                      if (!replayWorker || replayPoints.length === 0) return;
                      setReplayUnlockedForKey(replayKey);
                      setReplayStepIdx(replayPoints.length - 1);
                      onAuditLocationReplay?.(replayWorker, replayDateStr, replayPoints.length);
                    }}
                    className="min-h-[38px] px-4 rounded-lg bg-[#0B4A7D] text-white text-xs font-semibold hover:bg-[#083861] disabled:opacity-50 inline-flex items-center gap-1.5"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>Mở hành trình (Ghi nhật ký truy cập)</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (replayStepIdx >= replayPoints.length - 1) setReplayStepIdx(0);
                        setReplayPlaying((p) => !p);
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-[#0B4A7D] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      {replayPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      <span>{replayPlaying ? 'Tạm dừng' : 'Phát lại'}</span>
                    </button>
                    <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Đã ghi nhật ký truy cập ({replayDateStr})
                    </span>
                  </div>
                )}
              </div>

              {isReplayUnlocked && activeReplayPoint && (
                <div className="space-y-3 pt-1">
                  {/* Anomaly Summary Strip */}
                  {(replayAnomalies.teleportSegments.length > 0 ||
                    replayAnomalies.mockCount > 0 ||
                    replayAnomalies.outsideCount > 0) && (
                    <div
                      data-testid="replay-anomaly-alert"
                      className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50/80 dark:bg-red-950/30 p-3 text-xs text-red-800 dark:text-red-300 space-y-1"
                    >
                      <div className="font-bold flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>
                          Phát hiện bất thường chống giả lập GPS: Vận tốc cực đại{' '}
                          <span className="font-mono tabular-nums">{replayAnomalies.maxSpeedKmh} km/h</span>
                          {replayAnomalies.mockCount > 0 && ` · ${replayAnomalies.mockCount} điểm Mock GPS`}
                          {replayAnomalies.outsideCount > 0 && ` · ${replayAnomalies.outsideCount} điểm ngoài vùng`}
                        </span>
                      </div>
                      {replayAnomalies.teleportSegments.map((seg, i) => (
                        <p key={i} className="font-mono tabular-nums text-[11px]">
                          • Đoạn {seg.fromTime} → {seg.toTime}: nhảy tọa độ bất thường {seg.speedKmh} km/h (vượt ngưỡng 150 km/h)
                        </p>
                      ))}
                    </div>
                  )}

                  {/* Scrubber */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                      <span className="font-bold text-[#0B4A7D] dark:text-sky-300">
                        Mốc {replayStepIdx + 1}/{replayPoints.length} · {activeReplayPoint.timeStr}
                      </span>
                      <span className="text-slate-600 dark:text-slate-300">
                        {activeReplayPoint.lat.toFixed(5)}, {activeReplayPoint.lng.toFixed(5)} · {activeReplayPoint.speedKmh} km/h
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="Thanh trượt thời gian hành trình"
                      min={0}
                      max={Math.max(0, replayPoints.length - 1)}
                      value={replayStepIdx}
                      onChange={(e) => {
                        setReplayPlaying(false);
                        setReplayStepIdx(Number(e.target.value));
                      }}
                      className="w-full accent-[#0B4A7D]"
                    />
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>{activeReplayPoint.note || (activeReplayPoint.insideZone ? 'Trong vùng thi công' : `Ngoài ranh giới +${activeReplayPoint.distanceToEdgeM}m`)}</span>
                      <span className="font-mono">
                        {activeReplayPoint.isMocked ? '⚠ CỜ MOCK GPS' : `Sai số ±${activeReplayPoint.accuracyM}m`}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Compact color legend bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-300">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                Trong vùng
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-600" />
                Mép sai số (±{activeZone.toleranceM}m)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-red-600" />
                Rời vùng / Ngoài ranh giới
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-violet-600" />
                Mất GPS &gt; 30 phút
              </span>
            </div>
            <span className="font-mono tabular-nums text-[11px] text-slate-500">
              Hiển thị {mapMarkers.length} ghim trên bản đồ
            </span>
          </div>
        </div>

        {/* Right Panel: W-18 Worker Detail Drawer OR W-17 Filterable Roster */}
        <div className="xl:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          {selectedPin && selectedWorker && selectedWorkerTodayEval ? (
            <div className="p-4 space-y-4" data-testid="worker-detail-drawer">
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#0B4A7D] dark:text-sky-400">
                      {selectedWorker.employeeCode}
                    </span>
                    <span className="text-xs text-slate-500">
                      {ROLE_LABELS[selectedWorker.role]}
                    </span>
                  </div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                    {selectedWorker.fullName}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {selectedWorker.trade} ·{' '}
                    {teams.find((t) => t.id === selectedWorker.teamId)?.name || 'Ban chỉ huy'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedWorkerId(null)}
                  aria-label="Đóng thẻ chi tiết"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Presence telemetry */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 bg-slate-50 dark:bg-slate-950/60 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Trạng thái hiện diện</span>
                  <span
                    className={`font-semibold ${
                      selectedPin.presenceState === 'IN_ZONE'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : selectedPin.presenceState === 'TOLERANCE'
                        ? 'text-amber-700 dark:text-amber-400'
                        : selectedPin.presenceState === 'OUT_OF_ZONE'
                        ? 'text-red-700 dark:text-red-400'
                        : selectedPin.presenceState === 'GPS_LOST'
                        ? 'text-violet-700 dark:text-violet-400'
                        : 'text-slate-600'
                    }`}
                  >
                    {LIVE_PRESENCE_LABELS[selectedPin.presenceState]}
                  </span>
                </div>
                <div className="flex items-center justify-between font-mono tabular-nums">
                  <span className="text-slate-500 font-sans">Tọa độ GPS</span>
                  <span className="text-slate-800 dark:text-slate-200">
                    {selectedPin.lat.toFixed(5)}, {selectedPin.lng.toFixed(5)}
                  </span>
                </div>
                <div className="flex items-center justify-between font-mono tabular-nums">
                  <span className="text-slate-500 font-sans">Khoảng cách mép vùng</span>
                  <span className="text-slate-800 dark:text-slate-200">
                    {selectedPin.distanceToEdgeM === 0
                      ? 'Trong ranh giới (0 m)'
                      : `Ngoài biên +${selectedPin.distanceToEdgeM} m`}
                  </span>
                </div>
                <div className="flex items-center justify-between font-mono tabular-nums">
                  <span className="text-slate-500 font-sans">Cập nhật gần nhất</span>
                  <span className="text-slate-800 dark:text-slate-200 inline-flex items-center gap-2">
                    {selectedPin.minutesSinceUpdate < 999
                      ? `${selectedPin.minutesSinceUpdate} phút trước`
                      : 'Chưa có tín hiệu'}
                    {selectedPin.batteryPct !== undefined && (
                      <span className="inline-flex items-center gap-0.5 text-slate-500">
                        <Battery className="w-3.5 h-3.5" />
                        {selectedPin.batteryPct}%
                      </span>
                    )}
                  </span>
                </div>
                {selectedPin.note && (
                  <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 rounded px-2 py-1.5">
                    {selectedPin.note}
                  </p>
                )}
              </div>

              {/* Today's 4-slot attendance ticks */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    4 mốc chấm công hôm nay ({todayDateStr})
                  </span>
                  <span className="text-xs font-mono font-bold text-[#0B4A7D] dark:text-sky-400">
                    {selectedWorkerTodayEval.symbol} · {selectedWorkerTodayEval.workUnits} công
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {SLOTS_ORDER.map((slot) => {
                    const ev = selectedWorkerTodayEval.slots[slot];
                    return (
                      <div
                        key={slot}
                        className={`rounded-lg border px-2.5 py-2 text-xs ${
                          ev
                            ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40'
                        }`}
                      >
                        <div className="text-[11px] text-slate-500">
                          {ATTENDANCE_SLOT_LABELS[slot]}
                        </div>
                        <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                          {ev ? ev.timeStr : 'Chưa chấm'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Contact & Quick actions */}
              <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 inline-flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5" />
                    Số điện thoại
                  </span>
                  <span className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                    {canViewPii && selectedWorker.phone ? selectedWorker.phone : '090****' + (selectedWorker.phone?.slice(-3) || '000')}
                  </span>
                </div>

                {selectedWorkerPendingCount > 0 && (
                  <button
                    type="button"
                    onClick={onJumpToApprovals}
                    className="w-full py-2 px-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center justify-between hover:bg-amber-100 dark:hover:bg-amber-950/60"
                  >
                    <span>Có {selectedWorkerPendingCount} đơn chờ duyệt</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                )}

                {/* Live test movement shortcuts for Admin */}
                <div className="pt-2">
                  <div className="text-[11px] font-semibold text-slate-500 mb-1.5 inline-flex items-center gap-1">
                    <Navigation className="w-3 h-3" />
                    Kiểm thử cập nhật vị trí trực tiếp
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onSimulateMoveWorker(
                          selectedWorker.id,
                          activeZone.centerLat,
                          activeZone.centerLng,
                          0,
                          'Đã quay lại trong ranh giới thi công'
                        )
                      }
                      className="px-2 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100"
                    >
                      Vào tâm CT
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const outPt = offsetLatLngMeters(
                          activeZone.centerLat,
                          activeZone.centerLng,
                          240,
                          180
                        );
                        onSimulateMoveWorker(
                          selectedWorker.id,
                          outPt.lat,
                          outPt.lng,
                          2,
                          'Cảnh báo vừa rời khỏi vùng công trường'
                        );
                      }}
                      className="px-2 py-1.5 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-[11px] font-semibold text-red-700 dark:text-red-300 hover:bg-red-100"
                    >
                      Rời vùng +240m
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onSimulateMoveWorker(
                          selectedWorker.id,
                          selectedPin.lat,
                          selectedPin.lng,
                          45,
                          'Mất tín hiệu GPS 45 phút'
                        )
                      }
                      className="px-2 py-1.5 rounded-lg border border-violet-200 dark:border-violet-800 bg-violet-50 dark:bg-violet-950/30 text-[11px] font-semibold text-violet-700 dark:text-violet-300 hover:bg-violet-100"
                    >
                      Mất GPS 45p
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col h-[512px]">
              {/* W-17 Filter bar */}
              <div className="p-3 border-b border-slate-100 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#0B4A7D]" />
                    Quân số trực tiếp ({filteredPins.length}/{effectivePins.length})
                  </span>
                  {(stateFilter !== 'ALL' ||
                    teamFilter !== 'ALL' ||
                    tradeFilter !== 'ALL' ||
                    roleFilter !== 'ALL' ||
                    searchQuery) && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="text-[11px] font-medium text-[#0B4A7D] hover:underline"
                    >
                      Xóa lọc
                    </button>
                  )}
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm tên, mã NV, bậc thợ..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B4A7D]"
                  />
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <select
                    aria-label="Lọc theo tổ đội"
                    value={teamFilter}
                    onChange={(e) => setTeamFilter(e.target.value)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px] text-slate-700 dark:text-slate-200"
                  >
                    <option value="ALL">Mọi tổ</option>
                    {activeSiteTeams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Lọc theo nghề hoặc bậc thợ"
                    value={tradeFilter}
                    onChange={(e) => setTradeFilter(e.target.value)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px] text-slate-700 dark:text-slate-200"
                  >
                    <option value="ALL">Mọi nghề</option>
                    {uniqueTrades.map((tr) => (
                      <option key={tr} value={tr}>
                        {tr}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Lọc theo vai trò"
                    value={roleFilter}
                    onChange={(e) => setRoleFilter(e.target.value)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px] text-slate-700 dark:text-slate-200"
                  >
                    <option value="ALL">Mọi vai trò</option>
                    <option value="WORKER">Công nhân</option>
                    <option value="TEAM_LEADER">Tổ trưởng</option>
                    <option value="ENGINEER">Kỹ sư</option>
                    <option value="COMMANDER">Chỉ huy</option>
                  </select>
                </div>
              </div>

              {/* Scrollable roster list */}
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {filteredPins.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    Không có nhân sự khớp bộ lọc hiện tại.
                  </div>
                ) : (
                  filteredPins.map((pin) => {
                    const dotColor =
                      pin.presenceState === 'IN_ZONE'
                        ? 'bg-emerald-600'
                        : pin.presenceState === 'TOLERANCE'
                        ? 'bg-amber-600'
                        : pin.presenceState === 'OUT_OF_ZONE'
                        ? 'bg-red-600'
                        : pin.presenceState === 'GPS_LOST'
                        ? 'bg-violet-600'
                        : 'bg-slate-400';

                    return (
                      <button
                        key={pin.workerId}
                        type="button"
                        onClick={() => setSelectedWorkerId(pin.workerId)}
                        className="w-full text-left px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className={`w-2 h-2 rounded-full shrink-0 ${dotColor}`} />
                            <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                              {pin.workerName}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              {pin.employeeCode}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">
                            {pin.trade} · {LIVE_PRESENCE_LABELS[pin.presenceState]}
                          </div>
                        </div>
                        <div className="text-right shrink-0 font-mono tabular-nums text-[11px]">
                          {pin.presenceState === 'OUT_OF_ZONE' ? (
                            <span className="text-red-600 dark:text-red-400 font-semibold">
                              +{pin.distanceToEdgeM}m
                            </span>
                          ) : pin.presenceState === 'GPS_LOST' ? (
                            <span className="text-violet-700 dark:text-violet-400 font-semibold">
                              {pin.minutesSinceUpdate}p
                            </span>
                          ) : pin.presenceState === 'NOT_ARRIVED' ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            <span className="text-emerald-700 dark:text-emerald-400">
                              {pin.minutesSinceUpdate}p trước
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
