import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePointInGeofence,
  computeZoneMetrics,
  convertVn2000ToWgs84,
  convertWgs84ToVn2000,
  offsetLatLngMeters,
  computeTravelSpeedKmh,
  parseGeofenceFileText,
} from './geo';

const CT01_POLYGON: Array<[number, number]> = [
  [106.8344, 10.8422],
  [106.8372, 10.8422],
  [106.8372, 10.8400],
  [106.8344, 10.8400],
  [106.8344, 10.8422],
];

test('evaluatePointInGeofence classifies INSIDE, TOLERANCE, and OUTSIDE for polygons', () => {
  const zone = {
    shape: 'POLYGON' as const,
    centerLat: 10.8411,
    centerLng: 106.8358,
    radiusM: 150,
    toleranceM: 30,
    polygonCoords: CT01_POLYGON,
  };

  const inside = evaluatePointInGeofence(10.8411, 106.8358, zone);
  assert.equal(inside.zoneStatus, 'INSIDE');
  assert.equal(inside.insideCore, true);
  assert.equal(inside.distanceToEdgeM, 0);

  // ~18m north of top edge (10.8422) -> TOLERANCE
  const nearEdge = offsetLatLngMeters(10.8422, 106.8358, 18, 0);
  const tol = evaluatePointInGeofence(nearEdge.lat, nearEdge.lng, zone);
  assert.equal(tol.zoneStatus, 'TOLERANCE');
  assert.equal(tol.insideCore, false);
  assert.equal(tol.insideWithTolerance, true);
  assert.ok(tol.distanceToEdgeM >= 14 && tol.distanceToEdgeM <= 24);

  // ~250m north of top edge -> OUTSIDE
  const far = offsetLatLngMeters(10.8422, 106.8358, 250, 0);
  const out = evaluatePointInGeofence(far.lat, far.lng, zone);
  assert.equal(out.zoneStatus, 'OUTSIDE');
  assert.equal(out.insideWithTolerance, false);
  assert.ok(out.distanceToEdgeM >= 230);
});

test('evaluatePointInGeofence works accurately for circle geofences', () => {
  const zone = {
    shape: 'CIRCLE' as const,
    centerLat: 10.788912,
    centerLng: 106.753418,
    radiusM: 200,
    toleranceM: 30,
  };

  assert.equal(evaluatePointInGeofence(10.788912, 106.753418, zone).zoneStatus, 'INSIDE');

  const tolPt = offsetLatLngMeters(10.788912, 106.753418, 215, 0);
  assert.equal(evaluatePointInGeofence(tolPt.lat, tolPt.lng, zone).zoneStatus, 'TOLERANCE');

  const outPt = offsetLatLngMeters(10.788912, 106.753418, 350, 0);
  assert.equal(evaluatePointInGeofence(outPt.lat, outPt.lng, zone).zoneStatus, 'OUTSIDE');
});

test('computeZoneMetrics computes realistic area and perimeter for CT-01 polygon', () => {
  const m = computeZoneMetrics('POLYGON', 10.8411, 106.8358, 150, CT01_POLYGON);
  assert.ok(m.areaM2 > 60000 && m.areaM2 < 90000, `Unexpected area: ${m.areaM2}`);
  assert.ok(m.perimeterM > 1000 && m.perimeterM < 1300, `Unexpected perimeter: ${m.perimeterM}`);
});

test('VN-2000 <-> WGS84 roundtrip stays within sub-meter surveying tolerance', () => {
  const origLat = 10.841127;
  const origLng = 106.835821;
  const vn = convertWgs84ToVn2000(origLat, origLng, 105.75, 3);
  assert.ok(vn.northingX > 1190000 && vn.northingX < 1210000);
  assert.ok(vn.eastingY > 600000 && vn.eastingY < 630000);

  const back = convertVn2000ToWgs84(vn.northingX, vn.eastingY, 105.75, 3);
  assert.ok(Math.abs(back.lat - origLat) < 0.00005);
  assert.ok(Math.abs(back.lng - origLng) < 0.00005);
});

test('computeTravelSpeedKmh catches impossible teleport speed > 150 km/h', () => {
  const p1 = { lat: 10.8411, lng: 106.8358, capturedAtMs: 1_700_000_000_000 };
  // Jump ~5 km in 30 seconds => ~600 km/h
  const p2 = { ...offsetLatLngMeters(p1.lat, p1.lng, 5000, 0), capturedAtMs: p1.capturedAtMs + 30_000 };
  const speed = computeTravelSpeedKmh(p1, p2);
  assert.ok(speed > 500, `Expected >500 km/h, got ${speed}`);
});

test('parseGeofenceFileText parses both GeoJSON FeatureCollection and KML polygons', () => {
  const geoJson = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [CT01_POLYGON] },
        properties: {},
      },
    ],
  });
  const resGeo = parseGeofenceFileText(geoJson, 'site.geojson');
  assert.ok(!('error' in resGeo));
  assert.equal(resGeo.format, 'GEOJSON');
  assert.equal(resGeo.polygonCoords.length, 5);

  const kml = `<?xml version="1.0"?><kml><Document><Placemark><Polygon><outerBoundaryIs><LinearRing><coordinates>
    106.8344,10.8422,0 106.8372,10.8422,0 106.8372,10.8400,0 106.8344,10.8400,0
  </coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>`;
  const resKml = parseGeofenceFileText(kml, 'boundary.kml');
  assert.ok(!('error' in resKml));
  assert.equal(resKml.format, 'KML');
  assert.equal(resKml.polygonCoords.length, 5);
});
