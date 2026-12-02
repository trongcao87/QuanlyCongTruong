import * as turf from '@turf/turf';
import proj4 from 'proj4';
import type { Site, SiteZone } from './types';

export interface GeofenceCheckResult {
  insideCore: boolean;
  insideWithTolerance: boolean;
  /** 0 when inside core; positive meters outside core boundary */
  distanceToEdgeM: number;
  distanceToCenterM: number;
  zoneStatus: 'INSIDE' | 'TOLERANCE' | 'OUTSIDE';
}

export interface PolygonMetrics {
  areaM2: number;
  perimeterM: number;
  centerLat: number;
  centerLng: number;
}

export interface Vn2000ProvinceMeridian {
  code: string;
  label: string;
  centralMeridian: number;
  zoneWidth: 3 | 6;
}

export const VN2000_MERIDIANS: Vn2000ProvinceMeridian[] = [
  { code: 'HCM', label: 'TP. Hồ Chí Minh / Bình Dương / Đồng Nai (105°45′ — Múi 3°)', centralMeridian: 105.75, zoneWidth: 3 },
  { code: 'HN', label: 'Hà Nội / Hải Phòng / Bắc Ninh (105°00′ — Múi 3°)', centralMeridian: 105.0, zoneWidth: 3 },
  { code: 'DN', label: 'Đà Nẵng / Quảng Nam (107°45′ — Múi 3°)', centralMeridian: 107.75, zoneWidth: 3 },
  { code: 'CT', label: 'Cần Thơ / Đồng bằng SCL (105°00′ — Múi 3°)', centralMeridian: 105.0, zoneWidth: 3 },
  { code: 'KH', label: 'Khánh Hòa / Lâm Đồng (108°15′ — Múi 3°)', centralMeridian: 108.25, zoneWidth: 3 },
  { code: 'UTM48', label: 'VN-2000 Toàn quốc Múi 6° (Kinh tuyến trục 105°00′)', centralMeridian: 105.0, zoneWidth: 6 },
];

/**
 * Builds standard VN-2000 Transverse Mercator Proj4 string using Vietnam Ministry of Natural Resources
 * & Environment official 7-parameter Helmert transformation (Decision 05/2007/QĐ-BTNMT).
 */
export function buildVn2000ProjString(centralMeridian: number, zoneWidth: 3 | 6 = 3): string {
  const k0 = zoneWidth === 3 ? 0.9999 : 0.9996;
  return `+proj=tmerc +lat_0=0 +lon_0=${centralMeridian} +k=${k0} +x_0=500000 +y_0=0 +ellps=WGS84 +towgs84=-191.90441429,-39.30318279,-111.45032835,-0.00928836,0.01975479,-0.00427372,0.252906278 +units=m +no_defs`;
}

/**
 * Converts VN-2000 planar surveying coordinates (X = Northing/Bắc, Y = Easting/Đông in meters)
 * to WGS84 geographic coordinates (lat, lng).
 * Note: In Vietnamese surveying convention, X is Northing (~1,100,000–2,400,000 m) and Y is Easting (~400,000–700,000 m).
 */
export function convertVn2000ToWgs84(
  northingX: number,
  eastingY: number,
  centralMeridian = 105.75,
  zoneWidth: 3 | 6 = 3
): { lat: number; lng: number } {
  const vnProj = buildVn2000ProjString(centralMeridian, zoneWidth);
  const [lng, lat] = proj4(vnProj, 'WGS84', [eastingY, northingX]);
  return {
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
  };
}

/**
 * Converts WGS84 geographic coordinates (lat, lng) to VN-2000 planar coordinates (X = Northing, Y = Easting).
 */
export function convertWgs84ToVn2000(
  lat: number,
  lng: number,
  centralMeridian = 105.75,
  zoneWidth: 3 | 6 = 3
): { northingX: number; eastingY: number } {
  const vnProj = buildVn2000ProjString(centralMeridian, zoneWidth);
  const [eastingY, northingX] = proj4('WGS84', vnProj, [lng, lat]);
  return {
    northingX: Number(northingX.toFixed(2)),
    eastingY: Number(eastingY.toFixed(2)),
  };
}

/**
 * Ensures a polygon coordinate ring is closed (first vertex === last vertex) and has at least 4 points.
 */
export function ensureClosedRing(coords: Array<[number, number]>): Array<[number, number]> {
  if (coords.length < 3) return coords;
  const first = coords[0];
  const last = coords[coords.length - 1];
  if (first[0] === last[0] && first[1] === last[1]) {
    return coords;
  }
  return [...coords, [first[0], first[1]]];
}

/**
 * Generates a circle polygon ring ([lng, lat][]) for MapLibre rendering or Turf computations.
 */
export function createCircleRing(
  centerLat: number,
  centerLng: number,
  radiusM: number,
  steps = 48
): Array<[number, number]> {
  const poly = turf.circle([centerLng, centerLat], Math.max(10, radiusM) / 1000, {
    steps,
    units: 'kilometers',
  });
  return poly.geometry.coordinates[0].map(([lng, lat]) => [
    Number(lng.toFixed(6)),
    Number(lat.toFixed(6)),
  ]);
}

/**
 * Computes area (m²), perimeter (m), and centroid for a polygon ring or circle fallback.
 */
export function computeZoneMetrics(
  shape: 'POLYGON' | 'CIRCLE',
  centerLat: number,
  centerLng: number,
  radiusM: number,
  polygonCoords?: Array<[number, number]>
): PolygonMetrics {
  if (shape === 'POLYGON' && polygonCoords && polygonCoords.length >= 3) {
    const ring = ensureClosedRing(polygonCoords);
    const poly = turf.polygon([ring]);
    const line = turf.lineString(ring);
    const centroid = turf.centroid(poly);
    const areaM2 = Math.round(turf.area(poly));
    const perimeterM = Math.round(turf.length(line, { units: 'kilometers' }) * 1000);
    return {
      areaM2,
      perimeterM,
      centerLat: Number(centroid.geometry.coordinates[1].toFixed(6)),
      centerLng: Number(centroid.geometry.coordinates[0].toFixed(6)),
    };
  }

  const r = Math.max(10, radiusM);
  return {
    areaM2: Math.round(Math.PI * r * r),
    perimeterM: Math.round(2 * Math.PI * r),
    centerLat: Number(centerLat.toFixed(6)),
    centerLng: Number(centerLng.toFixed(6)),
  };
}

/**
 * Evaluates whether a GPS point (lat, lng) lies inside a construction site geofence (Polygon or Circle)
 * or within its edge tolerance ring (e.g. ±30m).
 */
export function evaluatePointInGeofence(
  lat: number,
  lng: number,
  zone: Pick<SiteZone, 'shape' | 'centerLat' | 'centerLng' | 'radiusM' | 'toleranceM' | 'polygonCoords'>
): GeofenceCheckResult {
  const pt = turf.point([lng, lat]);
  const centerPt = turf.point([zone.centerLng, zone.centerLat]);
  const distanceToCenterM = Math.round(turf.distance(pt, centerPt, { units: 'kilometers' }) * 1000);

  if (zone.shape === 'POLYGON' && zone.polygonCoords && zone.polygonCoords.length >= 3) {
    const ring = ensureClosedRing(zone.polygonCoords);
    const poly = turf.polygon([ring]);
    const insideCore = turf.booleanPointInPolygon(pt, poly);
    if (insideCore) {
      return {
        insideCore: true,
        insideWithTolerance: true,
        distanceToEdgeM: 0,
        distanceToCenterM,
        zoneStatus: 'INSIDE',
      };
    }

    const boundaryLine = turf.lineString(ring);
    const distanceToEdgeM = Math.round(
      turf.pointToLineDistance(pt, boundaryLine, { units: 'kilometers' }) * 1000
    );
    const insideWithTolerance = distanceToEdgeM <= zone.toleranceM;
    return {
      insideCore: false,
      insideWithTolerance,
      distanceToEdgeM,
      distanceToCenterM,
      zoneStatus: insideWithTolerance ? 'TOLERANCE' : 'OUTSIDE',
    };
  }

  // Circle geofence evaluation
  const distanceToEdgeM = Math.max(0, Math.round(distanceToCenterM - zone.radiusM));
  const insideCore = distanceToCenterM <= zone.radiusM;
  const insideWithTolerance = distanceToCenterM <= zone.radiusM + zone.toleranceM;

  return {
    insideCore,
    insideWithTolerance,
    distanceToEdgeM,
    distanceToCenterM,
    zoneStatus: insideCore ? 'INSIDE' : insideWithTolerance ? 'TOLERANCE' : 'OUTSIDE',
  };
}

/**
 * Builds a default SiteZone fallback from a Site record when no explicit SiteZone is present.
 */
export function siteToDefaultZone(site: Site): SiteZone {
  const metrics = computeZoneMetrics('CIRCLE', site.centerLat, site.centerLng, site.radiusM);
  return {
    id: `zone-${site.id}-main`,
    siteId: site.id,
    name: `Khu thi công chính ${site.code}`,
    zoneType: 'WORK',
    shape: 'CIRCLE',
    centerLat: site.centerLat,
    centerLng: site.centerLng,
    radiusM: site.radiusM,
    toleranceM: site.toleranceM,
    areaM2: metrics.areaM2,
    perimeterM: metrics.perimeterM,
    version: 1,
    status: site.status === 'DRAFT' ? 'DRAFT' : 'ACTIVE',
    effectiveFrom: site.startDate,
  };
}

/**
 * Offsets a lat/lng coordinate by meters north and east (useful for GPS simulator & presets).
 */
export function offsetLatLngMeters(
  lat: number,
  lng: number,
  northMeters: number,
  eastMeters: number
): { lat: number; lng: number } {
  const dLat = northMeters / 111320;
  const dLng = eastMeters / (111320 * Math.cos((lat * Math.PI) / 180));
  return {
    lat: Number((lat + dLat).toFixed(6)),
    lng: Number((lng + dLng).toFixed(6)),
  };
}

/**
 * Calculates travel speed in km/h between two GPS points to detect impossible spoofing jumps (> 150 km/h).
 */
export function computeTravelSpeedKmh(
  prev: { lat: number; lng: number; capturedAtMs: number },
  next: { lat: number; lng: number; capturedAtMs: number }
): number {
  const dtSec = Math.abs(next.capturedAtMs - prev.capturedAtMs) / 1000;
  if (dtSec <= 0) return 0;
  const distKm = turf.distance([prev.lng, prev.lat], [next.lng, next.lat], {
    units: 'kilometers',
  });
  return Number(((distKm / dtSec) * 3600).toFixed(1));
}

/**
 * Generates a valid AutoCAD ASCII DXF file (LWPOLYLINE in VN-2000 planar coordinates)
 * around a WGS84 center coordinate so engineers can test/export/import CAD boundaries immediately.
 */
export function generateSampleVn2000Dxf(
  centerLat: number,
  centerLng: number,
  centralMeridian = 105.75,
  zoneWidth: 3 | 6 = 3
): string {
  const offsets: Array<[number, number]> = [
    [135, -125],
    [155, 20],
    [110, 145],
    [-115, 130],
    [-130, -110],
  ];

  const vnVertices = offsets.map(([dNorth, dEast]) => {
    const pt = offsetLatLngMeters(centerLat, centerLng, dNorth, dEast);
    return convertWgs84ToVn2000(pt.lat, pt.lng, centralMeridian, zoneWidth);
  });

  const lines: string[] = [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$ACADVER',
    '1', 'AC1015',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES',
    '0', 'LWPOLYLINE',
    '8', 'RANH_GIOI_CONG_TRUONG_VN2000',
    '90', String(vnVertices.length),
    '70', '1',
  ];

  // AutoCAD CAD convention in VN-2000 surveying: DXF code 10 = Easting (Y), code 20 = Northing (X)
  for (const v of vnVertices) {
    lines.push('10', v.eastingY.toFixed(2));
    lines.push('20', v.northingX.toFixed(2));
  }

  lines.push('0', 'ENDSEC', '0', 'EOF');
  return lines.join('\n');
}

/**
 * Parses an AutoCAD ASCII DXF file containing LWPOLYLINE or POLYLINE/VERTEX entities
 * in VN-2000 planar meters (or WGS84 degrees) and returns a closed WGS84 polygon ring ([lng, lat][]).
 */
export function parseDxfVn2000ToWgs84(
  dxfText: string,
  centralMeridian = 105.75,
  zoneWidth: 3 | 6 = 3
): { polygonCoords: Array<[number, number]>; vertexCount: number; detectedCrs: 'VN2000' | 'WGS84' } | { error: string } {
  const rawLines = dxfText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const pairs: Array<{ code: number; value: string }> = [];

  for (let i = 0; i + 1 < rawLines.length; i += 2) {
    const code = Number(rawLines[i].trim());
    const value = rawLines[i + 1].trim();
    if (Number.isFinite(code)) {
      pairs.push({ code, value });
    }
  }

  const rawPoints: Array<{ x: number; y: number }> = [];
  let inPolylineEntity = false;
  let pendingX: number | null = null;

  for (const p of pairs) {
    if (p.code === 0) {
      if (p.value === 'LWPOLYLINE' || p.value === 'VERTEX') {
        inPolylineEntity = true;
        pendingX = null;
      } else if (p.value === 'SEQEND' || p.value === 'ENDSEC' || p.value === 'EOF') {
        inPolylineEntity = false;
        pendingX = null;
      } else if (p.value !== 'POLYLINE') {
        inPolylineEntity = false;
        pendingX = null;
      }
      continue;
    }

    if (!inPolylineEntity) continue;

    if (p.code === 10) {
      const num = Number(p.value);
      if (Number.isFinite(num)) pendingX = num;
    } else if (p.code === 20 && pendingX !== null) {
      const numY = Number(p.value);
      if (Number.isFinite(numY)) {
        rawPoints.push({ x: pendingX, y: numY });
      }
      pendingX = null;
    }
  }

  if (rawPoints.length < 3) {
    return {
      error: 'File DXF không chứa đa giác LWPOLYLINE hoặc POLYLINE/VERTEX hợp lệ (cần tối thiểu 3 đỉnh).',
    };
  }

  // Auto-detect coordinate system:
  // If values are within WGS84 degree bounds (|x| <= 180 && |y| <= 90), treat as [lng, lat].
  // Otherwise treat as VN-2000 planar meters (auto-detect whether x or y is Northing > 900,000m).
  const first = rawPoints[0];
  const isWgs84 = Math.abs(first.x) <= 180 && Math.abs(first.y) <= 90;

  const wgsCoords: Array<[number, number]> = rawPoints.map((pt) => {
    if (isWgs84) {
      return [Number(pt.x.toFixed(6)), Number(pt.y.toFixed(6))];
    }
    // Vietnam VN-2000 Northing is ~900,000..2,600,000 m; Easting is ~300,000..850,000 m
    const xIsNorthing = pt.x > 900000 && pt.y < 900000;
    const northingX = xIsNorthing ? pt.x : pt.y;
    const eastingY = xIsNorthing ? pt.y : pt.x;
    const wgs = convertVn2000ToWgs84(northingX, eastingY, centralMeridian, zoneWidth);
    return [wgs.lng, wgs.lat];
  });

  return {
    polygonCoords: ensureClosedRing(wgsCoords),
    vertexCount: wgsCoords.length,
    detectedCrs: isWgs84 ? 'WGS84' : 'VN2000',
  };
}

/**
 * Parses uploaded GeoJSON, KML, or AutoCAD DXF (VN-2000) text to extract the first valid polygon ring ([lng, lat][]).
 */
export function parseGeofenceFileText(
  text: string,
  fileName: string,
  options?: { centralMeridian?: number; zoneWidth?: 3 | 6 }
): { polygonCoords: Array<[number, number]>; format: 'GEOJSON' | 'KML' | 'DXF' } | { error: string } {
  const lower = fileName.toLowerCase();
  const trimmed = text.trim();

  if (lower.endsWith('.dxf') || (trimmed.includes('ENTITIES') && trimmed.includes('LWPOLYLINE'))) {
    const dxfRes = parseDxfVn2000ToWgs84(
      trimmed,
      options?.centralMeridian ?? 105.75,
      options?.zoneWidth ?? 3
    );
    if ('error' in dxfRes) return dxfRes;
    return { polygonCoords: dxfRes.polygonCoords, format: 'DXF' };
  }

  if (lower.endsWith('.kml') || trimmed.startsWith('<')) {
    const match = trimmed.match(/<coordinates[^>]*>([\s\S]*?)<\/coordinates>/i);
    if (!match) {
      return { error: 'File KML không chứa thẻ <coordinates> hợp lệ.' };
    }
    const tuples = match[1]
      .trim()
      .split(/\s+/)
      .map((pair) => {
        const parts = pair.split(',').map(Number);
        return parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])
          ? ([Number(parts[0].toFixed(6)), Number(parts[1].toFixed(6))] as [number, number])
          : null;
      })
      .filter((p): p is [number, number] => p !== null);

    if (tuples.length < 3) {
      return { error: 'Đa giác trong file KML cần ít nhất 3 đỉnh tọa độ.' };
    }
    return { polygonCoords: ensureClosedRing(tuples), format: 'KML' };
  }

  try {
    const parsed = JSON.parse(trimmed);
    let rawRing: unknown = null;

    if (parsed?.type === 'Polygon' && Array.isArray(parsed.coordinates?.[0])) {
      rawRing = parsed.coordinates[0];
    } else if (parsed?.type === 'Feature' && parsed.geometry?.type === 'Polygon') {
      rawRing = parsed.geometry.coordinates?.[0];
    } else if (parsed?.type === 'FeatureCollection' && Array.isArray(parsed.features)) {
      const polyFeat = parsed.features.find(
        (f: { geometry?: { type?: string } }) =>
          f?.geometry?.type === 'Polygon' || f?.geometry?.type === 'MultiPolygon'
      );
      if (polyFeat?.geometry?.type === 'Polygon') {
        rawRing = polyFeat.geometry.coordinates?.[0];
      } else if (polyFeat?.geometry?.type === 'MultiPolygon') {
        rawRing = polyFeat.geometry.coordinates?.[0]?.[0];
      }
    }

    if (!Array.isArray(rawRing) || rawRing.length < 3) {
      return { error: 'File GeoJSON không chứa Polygon có tối thiểu 3 đỉnh.' };
    }

    const coords: Array<[number, number]> = [];
    for (const item of rawRing) {
      if (Array.isArray(item) && item.length >= 2 && Number.isFinite(item[0]) && Number.isFinite(item[1])) {
        coords.push([Number(Number(item[0]).toFixed(6)), Number(Number(item[1]).toFixed(6))]);
      }
    }
    if (coords.length < 3) {
      return { error: 'Tọa độ trong file GeoJSON không hợp lệ.' };
    }
    return { polygonCoords: ensureClosedRing(coords), format: 'GEOJSON' };
  } catch {
    return { error: 'Không thể đọc cấu trúc JSON/KML/DXF. Vui lòng kiểm tra lại định dạng tệp.' };
  }
}
