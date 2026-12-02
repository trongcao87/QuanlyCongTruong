import { computeTravelSpeedKmh } from './geo';
import type {
  AuditLogRecord,
  BroadcastTargetScope,
  DeviceBindingRecord,
  DocumentExpiryState,
  LocationHistoryPoint,
  SecurityFlagRecord,
  WorkerDocumentRecord,
  WorkerProfile,
} from './types';

export interface DocumentExpiryAssessment {
  state: DocumentExpiryState;
  daysRemaining: number | null;
  label: string;
}

/**
 * Classifies document/contract expiration relative to todayDateStr (YYYY-MM-DD).
 * - EXPIRED: expiryDate < todayDateStr
 * - EXPIRING_SOON: 0 <= daysRemaining <= warningDays (default 30)
 * - VALID: daysRemaining > warningDays
 * - NO_EXPIRY: no expiryDate set
 */
export function classifyDocumentExpiry(
  expiryDate: string | undefined,
  todayDateStr: string,
  warningDays = 30
): DocumentExpiryAssessment {
  if (!expiryDate || !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
    return { state: 'NO_EXPIRY', daysRemaining: null, label: 'Không thời hạn' };
  }
  const expMs = Date.parse(`${expiryDate}T00:00:00Z`);
  const todayMs = Date.parse(`${todayDateStr}T00:00:00Z`);
  if (!Number.isFinite(expMs) || !Number.isFinite(todayMs)) {
    return { state: 'NO_EXPIRY', daysRemaining: null, label: 'Không xác định' };
  }
  const daysRemaining = Math.round((expMs - todayMs) / (24 * 60 * 60 * 1000));
  if (daysRemaining < 0) {
    return {
      state: 'EXPIRED',
      daysRemaining,
      label: `Đã hết hạn ${Math.abs(daysRemaining)} ngày`,
    };
  }
  if (daysRemaining <= warningDays) {
    return {
      state: 'EXPIRING_SOON',
      daysRemaining,
      label: daysRemaining === 0 ? 'Hết hạn hôm nay' : `Còn ${daysRemaining} ngày`,
    };
  }
  return {
    state: 'VALID',
    daysRemaining,
    label: `Hiệu lực (${daysRemaining} ngày)`,
  };
}

/**
 * Masks sensitive Vietnamese CCCD (12 digits) or bank account numbers for default UI display.
 */
export function maskSensitiveNumber(raw: string, visibleEnd = 4, visibleStart = 3): string {
  const clean = raw.replace(/\s+/g, '');
  if (clean.length <= visibleStart + visibleEnd) {
    return '*'.repeat(Math.max(4, clean.length));
  }
  const start = clean.slice(0, visibleStart);
  const end = clean.slice(-visibleEnd);
  const mid = '*'.repeat(Math.max(4, clean.length - visibleStart - visibleEnd));
  return `${start}${mid}${end}`;
}

/**
 * Summarizes document compliance and expiry alerts for a site (W-05 KPI cards).
 */
export function summarizeSiteDocuments(
  docs: WorkerDocumentRecord[],
  workers: WorkerProfile[],
  todayDateStr: string
): {
  totalDocs: number;
  expiringSoonCount: number;
  expiredCount: number;
  compliantWorkersCount: number;
  totalActiveWorkers: number;
} {
  let expiringSoonCount = 0;
  let expiredCount = 0;

  for (const d of docs) {
    const assessment = classifyDocumentExpiry(d.expiryDate, todayDateStr, 30);
    if (assessment.state === 'EXPIRED') expiredCount += 1;
    else if (assessment.state === 'EXPIRING_SOON') expiringSoonCount += 1;
  }

  const activeWorkers = workers.filter((w) => w.status === 'ACTIVE');
  let compliantWorkersCount = 0;
  for (const w of activeWorkers) {
    const wDocs = docs.filter((d) => d.workerId === w.id);
    const hasFront = wDocs.some((d) => d.docType === 'CCCD_FRONT');
    const hasBack = wDocs.some((d) => d.docType === 'CCCD_BACK');
    const hasContract = wDocs.some((d) => d.docType === 'LABOR_CONTRACT');
    if (hasFront && hasBack && hasContract) compliantWorkersCount += 1;
  }

  return {
    totalDocs: docs.length,
    expiringSoonCount,
    expiredCount,
    compliantWorkersCount,
    totalActiveWorkers: activeWorkers.length,
  };
}

/**
 * Resolves exact recipient worker IDs for a broadcast notification (W-11).
 */
export function resolveBroadcastRecipients(params: {
  siteId: string;
  targetScope: BroadcastTargetScope;
  targetTeamId?: string;
  targetWorkerId?: string;
  workers: WorkerProfile[];
}): WorkerProfile[] {
  const siteActive = params.workers.filter(
    (w) => w.siteId === params.siteId && w.status === 'ACTIVE'
  );
  if (params.targetScope === 'SITE') return siteActive;
  if (params.targetScope === 'TEAM') {
    return siteActive.filter((w) => w.teamId === params.targetTeamId);
  }
  return siteActive.filter((w) => w.id === params.targetWorkerId);
}

/**
 * Analyzes a worker's chronological GPS trail for anti-spoofing anomalies
 * (Mock GPS flags or impossible teleport jump > 150 km/h) for W-20 Replay & W-12 Security.
 */
export function analyzeTrailAnomalies(points: LocationHistoryPoint[]): {
  maxSpeedKmh: number;
  outsideCount: number;
  mockCount: number;
  teleportSegments: Array<{ fromTime: string; toTime: string; speedKmh: number }>;
} {
  const sorted = [...points].sort((a, b) => a.capturedAtMs - b.capturedAtMs);
  let maxSpeedKmh = 0;
  let outsideCount = 0;
  let mockCount = 0;
  const teleportSegments: Array<{ fromTime: string; toTime: string; speedKmh: number }> = [];

  for (let i = 0; i < sorted.length; i += 1) {
    const p = sorted[i];
    if (!p.insideZone && !p.insideTolerance) outsideCount += 1;
    if (p.isMocked) mockCount += 1;
    if (p.speedKmh > maxSpeedKmh) maxSpeedKmh = p.speedKmh;

    if (i > 0) {
      const prev = sorted[i - 1];
      const computedSpeed = computeTravelSpeedKmh(
        { lat: prev.lat, lng: prev.lng, capturedAtMs: prev.capturedAtMs },
        { lat: p.lat, lng: p.lng, capturedAtMs: p.capturedAtMs }
      );
      if (computedSpeed > maxSpeedKmh) maxSpeedKmh = computedSpeed;
      if (computedSpeed > 150) {
        teleportSegments.push({
          fromTime: prev.timeStr,
          toTime: p.timeStr,
          speedKmh: computedSpeed,
        });
      }
    }
  }

  return {
    maxSpeedKmh: Number(maxSpeedKmh.toFixed(1)),
    outsideCount,
    mockCount,
    teleportSegments,
  };
}

/**
 * Validates whether a device login is permitted under the 1-device-per-account lock rule.
 */
export function evaluateDeviceBindingCheck(
  binding: DeviceBindingRecord,
  incomingDeviceId: string
): { allowed: boolean; code: 'OK' | 'NEW_BIND' | 'DEVICE_MISMATCH'; message: string } {
  if (!binding.deviceBound || !binding.deviceId) {
    return {
      allowed: true,
      code: 'NEW_BIND',
      message: 'Thiết bị mới được gắn kết tự động vào tài khoản (1 tài khoản / 1 thiết bị).',
    };
  }
  if (binding.deviceId === incomingDeviceId) {
    return {
      allowed: true,
      code: 'OK',
      message: 'Thiết bị trùng khớp định danh đã gắn kết.',
    };
  }
  return {
    allowed: false,
    code: 'DEVICE_MISMATCH',
    message: `Tài khoản đang khóa vào thiết bị ${binding.deviceLabel}. Yêu cầu Admin mở khóa thiết bị để đổi máy.`,
  };
}

export type AuditLogCategory =
  | 'ALL'
  | 'ATTENDANCE'
  | 'APPROVAL'
  | 'PAYROLL'
  | 'DOCUMENTS_PII'
  | 'MAP_REPLAY'
  | 'BROADCAST'
  | 'SECURITY';

/**
 * Classifies an AuditLogRecord into a human-friendly Sprint 4 filter category (W-12).
 */
export function classifyAuditCategory(log: AuditLogRecord): Exclude<AuditLogCategory, 'ALL'> {
  const act = log.action.toUpperCase();
  const ent = log.entity.toLowerCase();

  if (act.includes('DOCUMENT') || act.includes('PII') || ent.includes('document')) {
    return 'DOCUMENTS_PII';
  }
  if (
    act.includes('LOCATION_HISTORY') ||
    act.includes('FIELD_WALK') ||
    act.includes('DXF') ||
    act.includes('SITE_ZONE') ||
    act.includes('SITE_WIZARD') ||
    ent.includes('site_zone')
  ) {
    return 'MAP_REPLAY';
  }
  if (act.includes('BROADCAST') || ent.includes('broadcast')) {
    return 'BROADCAST';
  }
  if (
    act.includes('PIN') ||
    act.includes('DEVICE') ||
    act.includes('ACCOUNT') ||
    act.includes('CONSENT') ||
    act.includes('LOGIN') ||
    act.includes('SECURITY') ||
    act.includes('SPOOF')
  ) {
    return 'SECURITY';
  }
  if (
    act.includes('PAYROLL') ||
    act.includes('WAGE') ||
    act.includes('TIMESHEET') ||
    act.includes('OT_') ||
    ent.includes('payroll')
  ) {
    return 'PAYROLL';
  }
  if (
    act.includes('APPROV') ||
    act.includes('REJECT') ||
    act.includes('EXPLAIN') ||
    act.includes('LEAVE')
  ) {
    return 'APPROVAL';
  }
  return 'ATTENDANCE';
}

/**
 * Exports filtered audit logs to UTF-8 BOM CSV string for compliance inspection (W-12).
 */
export function buildAuditLogsCsv(logs: AuditLogRecord[]): string {
  const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;
  const header = ['Thời gian (ISO)', 'Người thực hiện', 'Vai trò', 'Hành động', 'Đối tượng', 'Mã đối tượng', 'Công trình', 'Nội dung chi tiết'];
  const rows = logs.map((l) =>
    [
      l.atIso,
      l.actorName,
      l.actorRole,
      l.action,
      l.entity,
      l.entityId,
      l.siteId || '',
      l.summary,
    ]
      .map(escapeCsv)
      .join(',')
  );
  return `\uFEFF${header.map(escapeCsv).join(',')}\n${rows.join('\n')}`;
}

/**
 * Counts unresolved high/medium anti-spoofing security flags for a site.
 */
export function summarizeSecurityFlags(flags: SecurityFlagRecord[]): {
  total: number;
  unresolved: number;
  highSeverityUnresolved: number;
} {
  let unresolved = 0;
  let highSeverityUnresolved = 0;
  for (const f of flags) {
    if (!f.resolved) {
      unresolved += 1;
      if (f.severity === 'HIGH') highSeverityUnresolved += 1;
    }
  }
  return { total: flags.length, unresolved, highSeverityUnresolved };
}
