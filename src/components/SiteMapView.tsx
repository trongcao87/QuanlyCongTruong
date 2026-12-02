import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import * as turf from '@turf/turf';
import { Crosshair, Maximize2 } from 'lucide-react';
import { createCircleRing, ensureClosedRing } from '../shared/geo';
import type { SiteZone } from '../shared/types';

maplibregl.setWorkerUrl(maplibreWorkerUrl);

export interface MapMarkerPoint {
  id: string;
  lat: number;
  lng: number;
  label: string;
  status: 'INSIDE' | 'TOLERANCE' | 'OUTSIDE' | 'GPS_LOST' | 'INFO';
}

type ZoneShapeInput = Pick<
  SiteZone,
  'shape' | 'centerLat' | 'centerLng' | 'radiusM' | 'toleranceM' | 'polygonCoords'
>;

interface SiteMapViewProps {
  zone: ZoneShapeInput;
  additionalZones?: ZoneShapeInput[];
  fitAllZones?: boolean;
  markers?: MapMarkerPoint[];
  selectedMarkerId?: string | null;
  onMarkerClick?: (markerId: string) => void;
  interactiveMode?: 'view' | 'draw' | 'pick-point';
  drawPoints?: Array<[number, number]>;
  onMapClick?: (lat: number, lng: number) => void;
  showHeatmap?: boolean;
  heatmapPoints?: Array<{ lat: number; lng: number; weight?: number; isOutside?: boolean }>;
  replayTrailCoords?: Array<[number, number]>;
  replayAnomalyCoords?: Array<[number, number]>;
  heightClassName?: string;
  darkMode?: boolean;
  dataTestId?: string;
}

const OSM_RASTER_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [
    {
      id: 'osm-tiles',
      type: 'raster',
      source: 'osm',
      minzoom: 0,
      maxzoom: 19,
    },
  ],
};

function getRingsForZone(zone: ZoneShapeInput, drawPoints?: Array<[number, number]>) {
  let coreRing: Array<[number, number]> = [];
  let toleranceRing: Array<[number, number]> = [];

  if (zone.shape === 'POLYGON') {
    const pts = drawPoints && drawPoints.length > 0 ? drawPoints : zone.polygonCoords || [];
    if (pts.length >= 3) {
      coreRing = ensureClosedRing(pts);
      try {
        const poly = turf.polygon([coreRing]);
        const buffered = turf.buffer(poly, Math.max(1, zone.toleranceM) / 1000, {
          units: 'kilometers',
        });
        if (buffered?.geometry.type === 'Polygon') {
          toleranceRing = buffered.geometry.coordinates[0] as Array<[number, number]>;
        }
      } catch {
        toleranceRing = coreRing;
      }
    }
  } else {
    coreRing = createCircleRing(zone.centerLat, zone.centerLng, zone.radiusM);
    toleranceRing = createCircleRing(
      zone.centerLat,
      zone.centerLng,
      zone.radiusM + zone.toleranceM
    );
  }
  return { coreRing, toleranceRing };
}

function buildZoneFeatureCollections(
  zone: ZoneShapeInput,
  drawPoints?: Array<[number, number]>,
  additionalZones: ZoneShapeInput[] = []
) {
  const allZones = [zone, ...additionalZones];
  const coreFeatures: GeoJSON.Feature[] = [];
  const toleranceFeatures: GeoJSON.Feature[] = [];

  allZones.forEach((z, zIdx) => {
    const { coreRing, toleranceRing } = getRingsForZone(z, zIdx === 0 ? drawPoints : undefined);
    if (coreRing.length >= 4) {
      coreFeatures.push({
        type: 'Feature',
        properties: { role: 'core', idx: zIdx },
        geometry: { type: 'Polygon', coordinates: [coreRing] },
      });
    }
    if (toleranceRing.length >= 4) {
      toleranceFeatures.push({
        type: 'Feature',
        properties: { role: 'tolerance', idx: zIdx },
        geometry: { type: 'Polygon', coordinates: [toleranceRing] },
      });
    }
  });

  const coreGeoJson: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: coreFeatures,
  };

  const toleranceGeoJson: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: toleranceFeatures,
  };

  const vertexList =
    additionalZones.length === 0 && zone.shape === 'POLYGON'
      ? (drawPoints && drawPoints.length > 0 ? drawPoints : zone.polygonCoords || []).slice(
          0,
          drawPoints ? drawPoints.length : Math.max(0, (zone.polygonCoords?.length || 1) - 1)
        )
      : [];

  const verticesGeoJson: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: vertexList.map(([lng, lat], idx) => ({
      type: 'Feature',
      properties: { idx: idx + 1 },
      geometry: { type: 'Point', coordinates: [lng, lat] },
    })),
  };

  return { coreGeoJson, toleranceGeoJson, verticesGeoJson };
}

export const SiteMapView: React.FC<SiteMapViewProps> = ({
  zone,
  additionalZones = [],
  fitAllZones = false,
  markers = [],
  selectedMarkerId = null,
  onMarkerClick,
  interactiveMode = 'view',
  drawPoints,
  onMapClick,
  showHeatmap = false,
  heatmapPoints = [],
  replayTrailCoords = [],
  replayAnomalyCoords = [],
  heightClassName = 'h-[320px]',
  dataTestId = 'site-maplibre-canvas',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const domMarkersRef = useRef<maplibregl.Marker[]>([]);
  const onMapClickRef = useRef(onMapClick);
  const onMarkerClickRef = useRef(onMarkerClick);
  const interactiveModeRef = useRef(interactiveMode);
  const [mapReady, setMapReady] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);

  onMapClickRef.current = onMapClick;
  onMarkerClickRef.current = onMarkerClick;
  interactiveModeRef.current = interactiveMode;

  const fitMapToAll = (map: maplibregl.Map) => {
    const allZones = [zone, ...additionalZones];
    if (fitAllZones && allZones.length > 1) {
      const bounds = new maplibregl.LngLatBounds();
      for (const z of allZones) {
        bounds.extend([z.centerLng, z.centerLat]);
        if (z.polygonCoords) {
          for (const [lng, lat] of z.polygonCoords) bounds.extend([lng, lat]);
        }
      }
      for (const m of markers) {
        bounds.extend([m.lng, m.lat]);
      }
      map.fitBounds(bounds, { padding: 72, maxZoom: 14.5, duration: 450 });
      return;
    }
    map.flyTo({ center: [zone.centerLng, zone.centerLat], zoom: 15.8, duration: 400 });
  };

  // Mount MapLibre GL JS once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: el,
        style: OSM_RASTER_STYLE,
        center: [zone.centerLng, zone.centerLat],
        zoom: 15.6,
        attributionControl: false,
      });
    } catch {
      setMapFailed(true);
      return;
    }

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

    map.on('load', () => {
      const { coreGeoJson, toleranceGeoJson, verticesGeoJson } = buildZoneFeatureCollections(
        zone,
        drawPoints,
        additionalZones
      );

      map.addSource('zone-tolerance', { type: 'geojson', data: toleranceGeoJson });
      map.addLayer({
        id: 'zone-tolerance-fill',
        type: 'fill',
        source: 'zone-tolerance',
        paint: { 'fill-color': '#D97706', 'fill-opacity': 0.08 },
      });
      map.addLayer({
        id: 'zone-tolerance-line',
        type: 'line',
        source: 'zone-tolerance',
        paint: {
          'line-color': '#D97706',
          'line-width': 1.5,
          'line-dasharray': [4, 3],
        },
      });

      map.addSource('zone-core', { type: 'geojson', data: coreGeoJson });
      map.addLayer({
        id: 'zone-core-fill',
        type: 'fill',
        source: 'zone-core',
        paint: { 'fill-color': '#0B4A7D', 'fill-opacity': 0.18 },
      });
      map.addLayer({
        id: 'zone-core-line',
        type: 'line',
        source: 'zone-core',
        paint: { 'line-color': '#0B4A7D', 'line-width': 2.5 },
      });

      map.addSource('zone-vertices', { type: 'geojson', data: verticesGeoJson });
      map.addLayer({
        id: 'zone-vertices-circle',
        type: 'circle',
        source: 'zone-vertices',
        paint: {
          'circle-radius': 5,
          'circle-color': '#FFFFFF',
          'circle-stroke-color': '#0B4A7D',
          'circle-stroke-width': 2.5,
        },
      });

      // Sprint 4 (W-19): Attendance Heatmap & Out-of-zone punch overlay
      map.addSource('attendance-heatmap', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'attendance-heatmap-layer',
        type: 'heatmap',
        source: 'attendance-heatmap',
        layout: { visibility: showHeatmap ? 'visible' : 'none' },
        paint: {
          'heatmap-weight': ['coalesce', ['get', 'weight'], 1],
          'heatmap-intensity': 1.25,
          'heatmap-radius': 28,
          'heatmap-opacity': 0.72,
          'heatmap-color': [
            'interpolate',
            ['linear'],
            ['heatmap-density'],
            0,
            'rgba(11, 74, 125, 0)',
            0.25,
            'rgba(14, 165, 233, 0.55)',
            0.55,
            'rgba(217, 119, 6, 0.75)',
            0.85,
            'rgba(220, 38, 38, 0.9)',
          ],
        },
      });
      map.addLayer({
        id: 'attendance-outside-points',
        type: 'circle',
        source: 'attendance-heatmap',
        filter: ['==', ['get', 'isOutside'], true],
        layout: { visibility: showHeatmap ? 'visible' : 'none' },
        paint: {
          'circle-radius': 7,
          'circle-color': '#DC2626',
          'circle-stroke-color': '#FFFFFF',
          'circle-stroke-width': 2,
          'circle-opacity': 0.95,
        },
      });

      // Sprint 4 (W-20): 1-Day Worker Trail Replay polyline + anomaly nodes
      map.addSource('replay-trail', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'replay-trail-line',
        type: 'line',
        source: 'replay-trail',
        filter: ['==', ['geometry-type'], 'LineString'],
        paint: {
          'line-color': '#0B4A7D',
          'line-width': 3.5,
          'line-dasharray': [2, 1.5],
        },
      });
      map.addLayer({
        id: 'replay-trail-anomalies',
        type: 'circle',
        source: 'replay-trail',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-radius': 6.5,
          'circle-color': '#DC2626',
          'circle-stroke-color': '#FFFFFF',
          'circle-stroke-width': 2,
        },
      });

      setMapReady(true);
    });

    map.on('click', (e: maplibregl.MapMouseEvent) => {
      if (interactiveModeRef.current !== 'view' && onMapClickRef.current) {
        onMapClickRef.current(
          Number(e.lngLat.lat.toFixed(6)),
          Number(e.lngLat.lng.toFixed(6))
        );
      }
    });

    mapRef.current = map;

    return () => {
      for (const m of domMarkersRef.current) m.remove();
      domMarkersRef.current = [];
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update cursor styling when mode changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = interactiveMode === 'view' ? '' : 'crosshair';
  }, [interactiveMode]);

  // Update GeoJSON zone layers whenever zone, additionalZones, or drawPoints change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const { coreGeoJson, toleranceGeoJson, verticesGeoJson } = buildZoneFeatureCollections(
      zone,
      drawPoints,
      additionalZones
    );
    const coreSrc = map.getSource('zone-core') as maplibregl.GeoJSONSource | undefined;
    const tolSrc = map.getSource('zone-tolerance') as maplibregl.GeoJSONSource | undefined;
    const vertSrc = map.getSource('zone-vertices') as maplibregl.GeoJSONSource | undefined;
    coreSrc?.setData(coreGeoJson);
    tolSrc?.setData(toleranceGeoJson);
    vertSrc?.setData(verticesGeoJson);
  }, [zone, additionalZones, drawPoints, mapReady]);

  // Update W-19 Heatmap & Out-of-zone punch overlay reactively
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const hmSrc = map.getSource('attendance-heatmap') as maplibregl.GeoJSONSource | undefined;
    if (hmSrc) {
      const fc: GeoJSON.FeatureCollection = {
        type: 'FeatureCollection',
        features: heatmapPoints.map((pt) => ({
          type: 'Feature',
          properties: { weight: pt.weight ?? 1, isOutside: Boolean(pt.isOutside) },
          geometry: { type: 'Point', coordinates: [pt.lng, pt.lat] },
        })),
      };
      hmSrc.setData(fc);
    }
    const vis = showHeatmap ? 'visible' : 'none';
    if (map.getLayer('attendance-heatmap-layer')) {
      map.setLayoutProperty('attendance-heatmap-layer', 'visibility', vis);
    }
    if (map.getLayer('attendance-outside-points')) {
      map.setLayoutProperty('attendance-outside-points', 'visibility', vis);
    }
  }, [showHeatmap, heatmapPoints, mapReady]);

  // Update W-20 Trail Replay line & anomaly nodes reactively
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const trailSrc = map.getSource('replay-trail') as maplibregl.GeoJSONSource | undefined;
    if (!trailSrc) return;
    const features: GeoJSON.Feature[] = [];
    if (replayTrailCoords.length >= 2) {
      features.push({
        type: 'Feature',
        properties: { role: 'trail' },
        geometry: { type: 'LineString', coordinates: replayTrailCoords },
      });
    }
    for (const [lng, lat] of replayAnomalyCoords) {
      features.push({
        type: 'Feature',
        properties: { role: 'anomaly' },
        geometry: { type: 'Point', coordinates: [lng, lat] },
      });
    }
    trailSrc.setData({ type: 'FeatureCollection', features });
  }, [replayTrailCoords, replayAnomalyCoords, mapReady]);

  // Smoothly pan or fit bounds when active site or multi-site view changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (fitAllZones && additionalZones.length > 0) {
      fitMapToAll(map);
      return;
    }
    const cur = map.getCenter();
    const dist = Math.hypot(cur.lat - zone.centerLat, cur.lng - zone.centerLng);
    if (dist > 0.004 || map.getZoom() < 13.5) {
      map.flyTo({ center: [zone.centerLng, zone.centerLat], zoom: 15.8, duration: 450 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zone.centerLat, zone.centerLng, fitAllZones, additionalZones.length, mapReady]);

  // Render DOM markers for workers, sites, or test points
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    for (const m of domMarkersRef.current) m.remove();
    domMarkersRef.current = [];

    for (const pt of markers) {
      const color =
        pt.status === 'INSIDE'
          ? '#16A34A'
          : pt.status === 'TOLERANCE'
          ? '#D97706'
          : pt.status === 'OUTSIDE'
          ? '#DC2626'
          : pt.status === 'GPS_LOST'
          ? '#7C3AED'
          : '#0B4A7D';

      const isSelected = selectedMarkerId === pt.id;
      const isInteractive = Boolean(onMarkerClickRef.current);

      const el = document.createElement('div');
      el.className = `flex flex-col items-center ${isInteractive ? 'cursor-pointer' : 'pointer-events-none'}`;
      el.style.zIndex = isSelected ? '30' : '10';
      el.innerHTML = `
        <div style="background:${color};color:#fff;font-size:11px;font-weight:700;padding:2px 7px;border-radius:6px;white-space:nowrap;box-shadow:0 2px 8px rgba(15,23,42,0.32);margin-bottom:3px;border:${isSelected ? '2px solid #0F172A' : '1px solid rgba(255,255,255,0.28)'};transform:${isSelected ? 'scale(1.06)' : 'scale(1)'};transition:transform 140ms ease;">
          ${pt.label.replace(/</g, '&lt;')}
        </div>
        <div style="width:${isSelected ? '16px' : '14px'};height:${isSelected ? '16px' : '14px'};border-radius:9999px;background:${color};border:2.5px solid #fff;box-shadow:0 1px 6px rgba(0,0,0,0.45);"></div>
      `;

      if (isInteractive) {
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          onMarkerClickRef.current?.(pt.id);
        });
      }

      const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([pt.lng, pt.lat])
        .addTo(map);
      domMarkersRef.current.push(marker);
    }
  }, [markers, selectedMarkerId, mapReady]);

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    fitMapToAll(map);
  };

  return (
    <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900">
      {mapFailed ? (
        <div className={`${heightClassName} flex flex-col items-center justify-center p-6 text-center text-sm text-slate-600 dark:text-slate-300`}>
          <p className="font-semibold">Không thể khởi tạo WebGL MapLibre trên thiết bị này.</p>
          <p className="mt-1 font-mono tabular-nums text-xs text-slate-500">
            Tâm: {zone.centerLat.toFixed(6)}, {zone.centerLng.toFixed(6)} · Bán kính {zone.radiusM} m (±{zone.toleranceM} m)
          </p>
        </div>
      ) : (
        <div
          ref={containerRef}
          data-testid={dataTestId}
          data-map-ready={mapReady ? 'true' : 'false'}
          className={`w-full ${heightClassName}`}
        />
      )}

      {/* Compact top-left mode / legend bar */}
      <div className="absolute top-3 left-3 right-12 z-10 flex flex-wrap items-center gap-2 pointer-events-none">
        <div className="px-2.5 py-1.5 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-800 dark:text-slate-100 flex items-center gap-3 shadow-sm">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#0B4A7D]" />
            Ranh giới chính
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs border border-dashed border-amber-600 bg-amber-500/20" />
            Sai số ±{zone.toleranceM}m
          </span>
        </div>

        {showHeatmap && (
          <div className="px-2.5 py-1.5 rounded-lg bg-red-600/95 text-white text-[11px] font-semibold shadow-sm">
            Lớp nhiệt chấm công &amp; Điểm ngoài vùng (W-19)
          </div>
        )}
        {replayTrailCoords.length >= 2 && (
          <div className="px-2.5 py-1.5 rounded-lg bg-[#0B4A7D] text-white text-[11px] font-semibold shadow-sm">
            Đang phát hành trình 1 ngày (W-20)
          </div>
        )}
        {interactiveMode === 'draw' && (
          <div className="px-2.5 py-1.5 rounded-lg bg-[#0B4A7D] text-white text-[11px] font-semibold shadow-sm inline-flex items-center gap-1.5">
            <Crosshair className="w-3.5 h-3.5" />
            Bấm trực tiếp lên bản đồ để chấm đỉnh đa giác
          </div>
        )}
        {interactiveMode === 'pick-point' && (
          <div className="px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white text-[11px] font-semibold shadow-sm inline-flex items-center gap-1.5">
            <Crosshair className="w-3.5 h-3.5" />
            Bấm bất kỳ vị trí nào trên bản đồ để kiểm tra vùng GPS
          </div>
        )}
      </div>

      {/* Bottom-left recenter button */}
      <button
        type="button"
        onClick={handleRecenter}
        title={fitAllZones && additionalZones.length > 0 ? 'Thu vừa tất cả công trường' : 'Về tâm công trường'}
        aria-label={fitAllZones && additionalZones.length > 0 ? 'Thu vừa tất cả công trường' : 'Về tâm công trường'}
        className="absolute bottom-3 left-3 z-10 min-h-[32px] px-2.5 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 shadow-sm"
      >
        <Maximize2 className="w-3.5 h-3.5" />
        <span>{fitAllZones && additionalZones.length > 0 ? 'Toàn cảnh CT' : 'Về tâm CT'}</span>
      </button>
    </div>
  );
};
