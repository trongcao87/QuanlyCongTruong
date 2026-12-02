import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateSampleVn2000Dxf,
  parseDxfVn2000ToWgs84,
  parseGeofenceFileText,
  computeZoneMetrics,
} from './geo';
import {
  analyzeTrailAnomalies,
  buildAuditLogsCsv,
  classifyAuditCategory,
  classifyDocumentExpiry,
  evaluateDeviceBindingCheck,
  maskSensitiveNumber,
  resolveBroadcastRecipients,
  summarizeSiteDocuments,
} from './securityEngine';
import type {
  AuditLogRecord,
  DeviceBindingRecord,
  LocationHistoryPoint,
  WorkerDocumentRecord,
  WorkerProfile,
} from './types';

describe('Sprint 4 DXF (VN-2000) Parser & Security/Documents Engine', () => {
  it('generates and parses an AutoCAD ASCII DXF (VN-2000) LWPOLYLINE back to accurate WGS84 polygon', () => {
    const centerLat = 10.841127;
    const centerLng = 106.835821;
    const dxf = generateSampleVn2000Dxf(centerLat, centerLng, 105.75, 3);
    assert.ok(dxf.includes('LWPOLYLINE'));
    assert.ok(dxf.includes('RANH_GIOI_CONG_TRUONG_VN2000'));

    const parsed = parseDxfVn2000ToWgs84(dxf, 105.75, 3);
    assert.ok(!('error' in parsed), 'DXF parse should succeed');
    if ('error' in parsed) return;

    assert.equal(parsed.detectedCrs, 'VN2000');
    assert.equal(parsed.vertexCount, 5);
    assert.equal(parsed.polygonCoords.length, 6); // closed ring

    const metrics = computeZoneMetrics('POLYGON', centerLat, centerLng, 150, parsed.polygonCoords);
    assert.ok(metrics.areaM2 > 45000 && metrics.areaM2 < 90000, `Unexpected DXF area: ${metrics.areaM2}`);
    assert.ok(Math.abs(metrics.centerLat - centerLat) < 0.002);
    assert.ok(Math.abs(metrics.centerLng - centerLng) < 0.002);

    // Also passes through unified parseGeofenceFileText
    const unified = parseGeofenceFileText(dxf, 'ranh_gioi_ct01.dxf', { centralMeridian: 105.75, zoneWidth: 3 });
    assert.ok(!('error' in unified));
    if (!('error' in unified)) {
      assert.equal(unified.format, 'DXF');
      assert.equal(unified.polygonCoords.length, 6);
    }
  });

  it('classifies document expiry accurately into EXPIRED, EXPIRING_SOON (<=30d), VALID, and NO_EXPIRY', () => {
    const today = '2026-12-02';
    assert.equal(classifyDocumentExpiry('2026-11-28', today).state, 'EXPIRED');
    assert.equal(classifyDocumentExpiry('2026-12-15', today).state, 'EXPIRING_SOON');
    assert.equal(classifyDocumentExpiry('2027-01-01', today).state, 'EXPIRING_SOON');
    assert.equal(classifyDocumentExpiry('2027-06-01', today).state, 'VALID');
    assert.equal(classifyDocumentExpiry(undefined, today).state, 'NO_EXPIRY');
  });

  it('masks CCCD & bank numbers and computes site document compliance counts', () => {
    assert.equal(maskSensitiveNumber('079092008412'), '079*****8412');
    assert.equal(maskSensitiveNumber('19036544210089', 4, 4), '1903******0089');

    const workers: WorkerProfile[] = [
      {
        id: 'w1',
        employeeCode: 'CN-001',
        fullName: 'A',
        role: 'WORKER',
        siteId: 's1',
        teamId: 't1',
        trade: 'Thợ sắt',
        status: 'ACTIVE',
        dailyRate: 500000,
        dailyAllowance: 30000,
        mustChangePin: false,
        deviceBound: true,
      },
    ];
    const docs: WorkerDocumentRecord[] = [
      {
        id: 'd1', siteId: 's1', workerId: 'w1', workerName: 'A', employeeCode: 'CN-001',
        docType: 'CCCD_FRONT', title: 'CCCD Mặt trước', documentNumberMasked: '079*****8412',
        issuedDate: '2021-01-01', expiryDate: '2031-01-01', uploadedByName: 'Admin', uploadedAtIso: '2026-01-01T00:00:00Z',
      },
      {
        id: 'd2', siteId: 's1', workerId: 'w1', workerName: 'A', employeeCode: 'CN-001',
        docType: 'CCCD_BACK', title: 'CCCD Mặt sau', documentNumberMasked: '079*****8412',
        issuedDate: '2021-01-01', expiryDate: '2031-01-01', uploadedByName: 'Admin', uploadedAtIso: '2026-01-01T00:00:00Z',
      },
      {
        id: 'd3', siteId: 's1', workerId: 'w1', workerName: 'A', employeeCode: 'CN-001',
        docType: 'LABOR_CONTRACT', title: 'HĐLĐ 6 tháng', documentNumberMasked: 'HD-2026-001',
        issuedDate: '2026-06-15', expiryDate: '2026-12-15', uploadedByName: 'Admin', uploadedAtIso: '2026-06-15T00:00:00Z',
      },
    ];

    const summary = summarizeSiteDocuments(docs, workers, '2026-12-02');
    assert.equal(summary.totalDocs, 3);
    assert.equal(summary.expiringSoonCount, 1);
    assert.equal(summary.expiredCount, 0);
    assert.equal(summary.compliantWorkersCount, 1);
  });

  it('resolves broadcast recipients by SITE, TEAM, and WORKER scopes', () => {
    const workers: WorkerProfile[] = [
      { id: 'w1', employeeCode: 'C1', fullName: 'W1', role: 'WORKER', siteId: 's1', teamId: 't1', trade: 'A', status: 'ACTIVE', dailyRate: 400000, dailyAllowance: 0, mustChangePin: false, deviceBound: false },
      { id: 'w2', employeeCode: 'C2', fullName: 'W2', role: 'WORKER', siteId: 's1', teamId: 't2', trade: 'B', status: 'ACTIVE', dailyRate: 400000, dailyAllowance: 0, mustChangePin: false, deviceBound: false },
      { id: 'w3', employeeCode: 'C3', fullName: 'W3', role: 'WORKER', siteId: 's1', teamId: 't1', trade: 'A', status: 'LOCKED', dailyRate: 400000, dailyAllowance: 0, mustChangePin: false, deviceBound: false },
    ];
    assert.equal(resolveBroadcastRecipients({ siteId: 's1', targetScope: 'SITE', workers }).length, 2);
    assert.equal(resolveBroadcastRecipients({ siteId: 's1', targetScope: 'TEAM', targetTeamId: 't1', workers }).length, 1);
    assert.equal(resolveBroadcastRecipients({ siteId: 's1', targetScope: 'WORKER', targetWorkerId: 'w2', workers }).length, 1);
  });

  it('detects > 150 km/h teleportation jumps and mock GPS flags in day trail replay', () => {
    const t0 = Date.parse('2026-12-02T07:00:00+07:00');
    const points: LocationHistoryPoint[] = [
      {
        id: 'p1', workerId: 'w1', siteId: 's1', date: '2026-12-02', timeStr: '07:00',
        capturedAtMs: t0, lat: 10.8411, lng: 106.8358, accuracyM: 8,
        insideZone: true, insideTolerance: true, distanceToEdgeM: 0, speedKmh: 0, isMocked: false,
      },
      {
        id: 'p2', workerId: 'w1', siteId: 's1', date: '2026-12-02', timeStr: '07:02',
        capturedAtMs: t0 + 120_000, lat: 10.9411, lng: 106.8358, accuracyM: 12,
        insideZone: false, insideTolerance: false, distanceToEdgeM: 11000, speedKmh: 333, isMocked: true,
      },
    ];
    const analysis = analyzeTrailAnomalies(points);
    assert.equal(analysis.mockCount, 1);
    assert.equal(analysis.outsideCount, 1);
    assert.equal(analysis.teleportSegments.length, 1);
    assert.ok(analysis.maxSpeedKmh > 150);
  });

  it('enforces 1-device-per-account lock and classifies/exports audit logs to CSV', () => {
    const binding: DeviceBindingRecord = {
      workerId: 'w1', employeeCode: 'CN-006', workerName: 'Nguyễn Văn Tùng', siteId: 's1',
      role: 'WORKER', deviceBound: true, deviceId: 'dev-samsung-a55-001',
      deviceLabel: 'Samsung Galaxy A55', osVersion: 'Android 15', failedPinAttempts: 0, pinLocked: false,
    };
    assert.equal(evaluateDeviceBindingCheck(binding, 'dev-samsung-a55-001').allowed, true);
    assert.equal(evaluateDeviceBindingCheck(binding, 'dev-other-phone-999').allowed, false);
    assert.equal(evaluateDeviceBindingCheck({ ...binding, deviceBound: false, deviceId: null }, 'dev-new').code, 'NEW_BIND');

    const log: AuditLogRecord = {
      id: 'l1', actorUid: 'u1', actorName: 'Admin', actorRole: 'ADMIN',
      action: 'VIEW_SENSITIVE_DOCUMENT', entity: 'worker_document', entityId: 'doc-1',
      summary: 'Mở xem CCCD mặt trước', siteId: 'site-ct01', atIso: '2026-12-02T09:00:00+07:00',
    };
    assert.equal(classifyAuditCategory(log), 'DOCUMENTS_PII');
    const csv = buildAuditLogsCsv([log]);
    assert.ok(csv.startsWith('\uFEFF'));
    assert.ok(csv.includes('VIEW_SENSITIVE_DOCUMENT'));
  });
});
