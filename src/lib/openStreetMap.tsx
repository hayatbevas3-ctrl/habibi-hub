import { useEffect, useId, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import maplibreWorkerCode from 'virtual:maplibre-worker-es2020';
import { Capacitor } from '@capacitor/core';
import { LayerType, MapLibre, MarkerIconAnchor } from '@capawesome/capacitor-maplibre';
import { NativeAudioBridge } from '../services/nativeAudioService.ts';
import { getApiBaseUrl } from './api.ts';

if (typeof window !== 'undefined' && maplibreWorkerCode) {
  const workerBlob = new Blob([maplibreWorkerCode], { type: 'text/javascript' });
  const blobWorkerUrl = URL.createObjectURL(workerBlob);
  maplibregl.setWorkerUrl(blobWorkerUrl);
}

export type OsmMapStyle = 'roadmap' | 'terrain' | 'satellite' | 'dark';

export interface OsmMarkerItem {
  id: string;
  lat: number;
  lng: number;
  title: string;
  html: string;
  iconSize: [number, number];
  iconAnchor?: [number, number];
  zIndexOffset?: number;
  popupHtml?: string;
  popupMaxWidth?: number;
  onClick?: () => void;
}

export interface OsmPolylineItem {
  points: Array<{ lat: number; lng: number }>;
  color?: string;
  weight?: number;
  opacity?: number;
  dashArray?: string;
}

export interface OsmCircleItem {
  center: { lat: number; lng: number };
  radiusMeters: number;
  color?: string;
  fillColor?: string;
  fillOpacity?: number;
  weight?: number;
}

export interface OsmPopupOpenEvent {
  popup: {
    getElement: () => HTMLElement | null;
  };
}

export interface OsmMapController {
  getZoom: () => number;
  setZoom: (zoom: number) => void;
  flyTo: (center: { lat: number; lng: number }, zoom?: number) => void;
  invalidateSize: () => void;
  on: (event: 'popupopen', handler: (e: OsmPopupOpenEvent) => void) => void;
  off: (event: 'popupopen', handler: (e: OsmPopupOpenEvent) => void) => void;
}

const NATIVE_TILE_SOURCES: Record<
  OsmMapStyle,
  { tiles: string[]; attribution: string; maxzoom: number }
> = {
  roadmap: {
    tiles: ['https://services.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Tiles &copy; Esri, OpenStreetMap contributors · MapLibre',
    maxzoom: 19,
  },
  dark: {
    tiles: ['https://services.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Tiles &copy; Esri, OpenStreetMap contributors · MapLibre',
    maxzoom: 19,
  },
  terrain: {
    tiles: ['https://tile.opentopomap.org/{z}/{x}/{y}.png'],
    attribution: '&copy; OpenStreetMap contributors, SRTM &copy; OpenTopoMap · MapLibre',
    maxzoom: 17,
  },
  satellite: {
    tiles: [
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    ],
    attribution: 'Satellite Imagery &copy; Esri, Maxar, Earthstar Geographics · MapLibre',
    maxzoom: 17,
  },
};

const NATIVE_SATELLITE_LABELS_TILES = [
  'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
];

function resolveTileOrigin(): string {
  const apiBase = getApiBaseUrl();
  if (apiBase && apiBase.startsWith('http')) return apiBase;
  if (typeof window !== 'undefined' && window.location.origin.startsWith('http')) {
    return window.location.origin;
  }
  return '';
}

function createMapLibreStyle(
  style: OsmMapStyle,
  useNativeCap = false
): maplibregl.StyleSpecification {
  const nativeSpec = NATIVE_TILE_SOURCES[style] || NATIVE_TILE_SOURCES.roadmap;
  const origin = !useNativeCap ? resolveTileOrigin() : '';
  const usingProxy = !useNativeCap && Boolean(origin);
  const tiles = usingProxy
    ? [`${origin}/api/proxy/map-tiles/${style}/{z}/{x}/{y}.png?v=4`]
    : nativeSpec.tiles;
  const sourceId = `sanctuary-basemap-${style}`;
  const layerId = `sanctuary-basemap-layer-${style}`;
  const sourceMaxZoom = usingProxy && style === 'satellite' ? 19 : nativeSpec.maxzoom;
  const darkPaint =
    style === 'dark'
      ? {
          'raster-brightness-min': 0.04,
          'raster-brightness-max': 0.5,
          'raster-saturation': -0.45,
          'raster-contrast': 0.22,
        }
      : undefined;

  const sources: maplibregl.StyleSpecification['sources'] = {
    [sourceId]: {
      type: 'raster',
      tiles,
      tileSize: 256,
      maxzoom: sourceMaxZoom,
      attribution: nativeSpec.attribution,
    },
  };

  const layers: maplibregl.StyleSpecification['layers'] = [
    {
      id: layerId,
      type: 'raster',
      source: sourceId,
      minzoom: 0,
      maxzoom: 22,
      ...(darkPaint ? { paint: darkPaint } : {}),
    },
  ];

  // Overlay crisp place/road reference labels directly over native Esri imagery
  if (style === 'satellite' && !usingProxy) {
    const labelSourceId = 'sanctuary-satellite-labels';
    sources[labelSourceId] = {
      type: 'raster',
      tiles: NATIVE_SATELLITE_LABELS_TILES,
      tileSize: 256,
      maxzoom: 17,
    };
    layers.push({
      id: 'sanctuary-satellite-labels-layer',
      type: 'raster',
      source: labelSourceId,
      minzoom: 2,
      maxzoom: 22,
    });
  }

  return {
    version: 8,
    sources,
    layers,
  };
}

function buildCircleRingGeoJson(
  center: { lat: number; lng: number },
  radiusMeters: number,
  steps = 64
): number[][] {
  const coords: number[][] = [];
  const earthRadius = 6378137;
  const latRad = (center.lat * Math.PI) / 180;
  const lngRad = (center.lng * Math.PI) / 180;
  const angularDistance = radiusMeters / earthRadius;

  for (let i = 0; i <= steps; i++) {
    const bearing = (i / steps) * 2 * Math.PI;
    const pLat = Math.asin(
      Math.sin(latRad) * Math.cos(angularDistance) +
        Math.cos(latRad) * Math.sin(angularDistance) * Math.cos(bearing)
    );
    const pLng =
      lngRad +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(latRad),
        Math.cos(angularDistance) - Math.sin(latRad) * Math.sin(pLat)
      );
    coords.push([(pLng * 180) / Math.PI, (pLat * 180) / Math.PI]);
  }
  return coords;
}

function buildShapesFeatureCollection(
  polylines: OsmPolylineItem[],
  circles: OsmCircleItem[]
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];

  for (const circle of circles) {
    if (circle.radiusMeters <= 0) continue;
    const ring = buildCircleRingGeoJson(circle.center, circle.radiusMeters);
    features.push({
      type: 'Feature',
      properties: {
        kind: 'circle',
        color: circle.color || '#047857',
        fillColor: circle.fillColor || '#10b981',
        fillOpacity: circle.fillOpacity ?? 0.08,
        weight: circle.weight ?? 1.5,
      },
      geometry: {
        type: 'Polygon',
        coordinates: [ring],
      },
    });
  }

  for (const line of polylines) {
    if (line.points.length < 2) continue;
    const isDashed = Boolean(line.dashArray && line.dashArray.trim().length > 0);
    features.push({
      type: 'Feature',
      properties: {
        kind: isDashed ? 'line-dashed' : 'line-solid',
        color: line.color || '#10b981',
        weight: line.weight ?? 4,
        opacity: line.opacity ?? 0.9,
      },
      geometry: {
        type: 'LineString',
        coordinates: line.points.map((pt) => [pt.lng, pt.lat]),
      },
    });
  }

  return {
    type: 'FeatureCollection',
    features,
  };
}

// Offscreen PNG badge generator for Android MapLibre Native MarkerIconLoader (which decodes PNG bitmaps)
const markerPngCache = new Map<string, string>();

function parseVisualFromMarkerHtml(item: OsmMarkerItem): {
  emoji: string;
  bgColor: string;
  borderColor: string;
  isRound: boolean;
  isUserDot: boolean;
} {
  const isUserDot =
    item.id === '__user__' ||
    item.id === '__user_gps__' ||
    item.id === '__user_loc__' ||
    item.id === 'user';
  if (isUserDot) {
    return {
      emoji: '',
      bgColor: '#047857',
      borderColor: '#f8fafc',
      isRound: true,
      isUserDot: true,
    };
  }

  const bgMatch = item.html.match(/background:\s*([^;"']+)/i);
  const bgColor = bgMatch ? bgMatch[1].trim() : '#10b981';
  const radiusMatch = item.html.match(/border-radius:\s*([^;"']+)/i);
  const isRound = !radiusMatch || radiusMatch[1].includes('50%');
  const textContent = item.html.replace(/<[^>]+>/g, '').trim();

  return {
    emoji: textContent || '🕌',
    bgColor,
    borderColor: '#f8fafc',
    isRound,
    isUserDot: false,
  };
}

function getMarkerBadgePngUrl(item: OsmMarkerItem): string {
  const visual = parseVisualFromMarkerHtml(item);
  const w = Math.max(20, Math.round(item.iconSize[0] || 34));
  const h = Math.max(20, Math.round(item.iconSize[1] || 34));
  const key = `${w}x${h}_${visual.bgColor}_${visual.emoji}_${visual.isRound ? 'r' : 's'}_${visual.isUserDot ? 'u' : 'p'}`;
  const cached = markerPngCache.get(key);
  if (cached) return cached;

  if (typeof document === 'undefined') return '';
  const scale = 2;
  const pad = 6;
  const canvas = document.createElement('canvas');
  canvas.width = (w + pad * 2) * scale;
  canvas.height = (h + pad * 2) * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.scale(scale, scale);
  const cx = pad + w / 2;
  const cy = pad + h / 2;

  ctx.save();
  ctx.shadowColor = 'rgba(2, 6, 23, 0.45)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = visual.bgColor.startsWith('linear-gradient') ? '#047857' : visual.bgColor;

  if (visual.isRound) {
    ctx.beginPath();
    ctx.arc(cx, cy, w / 2 - 1, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const r = Math.min(10, w * 0.28);
    const x = pad + 1;
    const y = pad + 1;
    const rw = w - 2;
    const rh = h - 2;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + rw - r, y);
    ctx.quadraticCurveTo(x + rw, y, x + rw, y + r);
    ctx.lineTo(x + rw, y + rh - r);
    ctx.quadraticCurveTo(x + rw, y + rh, x + rw - r, y + rh);
    ctx.lineTo(x + r, y + rh);
    ctx.quadraticCurveTo(x, y + rh, x, y + rh - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  ctx.strokeStyle = visual.borderColor;
  ctx.lineWidth = visual.isUserDot ? 3 : 2;
  ctx.stroke();

  if (visual.isUserDot) {
    ctx.beginPath();
    ctx.arc(cx, cy, w * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
  } else if (visual.emoji) {
    ctx.font = `${Math.round(w * 0.52)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(visual.emoji, cx, cy + 1);
  }

  const dataUrl = canvas.toDataURL('image/png');
  markerPngCache.set(key, dataUrl);
  return dataUrl;
}

let activeNativeMapCount = 0;

function syncNativeMapBodyTransparency(delta: number) {
  activeNativeMapCount = Math.max(0, activeNativeMapCount + delta);
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (activeNativeMapCount > 0) {
    root.classList.add('cap-maplibre-native-active');
    const isLight = root.classList.contains('light');
    NativeAudioBridge.setNativeWindowBackground?.(isLight ? '#ffffff' : '#0b1a28');
  } else {
    root.classList.remove('cap-maplibre-native-active');
  }
}

export function getOsmDirectionsUrl(
  destLat: number,
  destLng: number,
  origin?: { lat: number; lng: number } | null
): string {
  if (origin && Number.isFinite(origin.lat) && Number.isFinite(origin.lng)) {
    return `https://www.openstreetmap.org/directions?engine=fossgis_osrm_foot&route=${origin.lat}%2C${origin.lng}%3B${destLat}%2C${destLng}`;
  }
  return `https://www.openstreetmap.org/directions?to=${destLat}%2C${destLng}`;
}

export function getOsmPinUrl(lat: number, lng: number): string {
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`;
}

export function escapeOsmHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getNativeGeoUri(lat: number, lng: number, label?: string): string {
  const safeLabel = encodeURIComponent(label || 'Destination');
  return `geo:${lat},${lng}?q=${lat},${lng}(${safeLabel})`;
}

export async function geocodePlaceOsm(
  searchText: string
): Promise<{ lat: number; lng: number; displayName: string } | null> {
  const trimmed = searchText.trim();
  if (!trimmed) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(trimmed)}`,
      {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
        },
      }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    if (Array.isArray(data) && data.length > 0) {
      const lat = parseFloat(data[0].lat);
      const lng = parseFloat(data[0].lon);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        return {
          lat,
          lng,
          displayName: data[0].display_name || trimmed,
        };
      }
    }
  } catch {
    // Fallback to Photon geocoder
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(
      `https://photon.komoot.io/api/?limit=1&q=${encodeURIComponent(trimmed)}`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (res.ok) {
      const json = await res.json();
      const first = json?.features?.[0];
      const coords = first?.geometry?.coordinates;
      if (Array.isArray(coords) && coords.length >= 2) {
        const lng = Number(coords[0]);
        const lat = Number(coords[1]);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          const props = first.properties || {};
          return {
            lat,
            lng,
            displayName: [props.name, props.city, props.country].filter(Boolean).join(', ') || trimmed,
          };
        }
      }
    }
  } catch {
    // Offline or blocked network
  }
  return null;
}

const SHAPES_SOURCE_ID = 'sanctuary-shapes-src';
const CIRCLE_FILL_LAYER_ID = 'sanctuary-circle-fill';
const CIRCLE_LINE_LAYER_ID = 'sanctuary-circle-line';
const LINE_SOLID_LAYER_ID = 'sanctuary-line-solid';
const LINE_DASHED_LAYER_ID = 'sanctuary-line-dashed';

function wireAnchorClicksInsideElement(el: HTMLElement) {
  const links = el.querySelectorAll<HTMLAnchorElement>('a[href]');
  links.forEach((anchor) => {
    const href = anchor.getAttribute('href') || '';
    if (!href) return;
    if (
      NativeAudioBridge.isAndroidNative() &&
      (href.startsWith('http://') || href.startsWith('https://') || href.startsWith('geo:'))
    ) {
      anchor.onclick = (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        NativeAudioBridge.openExternalUrl(href);
      };
    }
  });
}

function attachWebShapeLayers(map: maplibregl.Map, data: GeoJSON.FeatureCollection) {
  try {
    const existing = map.getSource(SHAPES_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (existing) {
      existing.setData(data);
      return;
    }

    map.addSource(SHAPES_SOURCE_ID, {
      type: 'geojson',
      data,
    });

  map.addLayer({
    id: CIRCLE_FILL_LAYER_ID,
    type: 'fill',
    source: SHAPES_SOURCE_ID,
    filter: ['==', ['get', 'kind'], 'circle'],
    paint: {
      'fill-color': ['coalesce', ['get', 'fillColor'], '#10b981'],
      'fill-opacity': ['coalesce', ['get', 'fillOpacity'], 0.08],
    },
  });

  map.addLayer({
    id: CIRCLE_LINE_LAYER_ID,
    type: 'line',
    source: SHAPES_SOURCE_ID,
    filter: ['==', ['get', 'kind'], 'circle'],
    paint: {
      'line-color': ['coalesce', ['get', 'color'], '#047857'],
      'line-width': ['coalesce', ['get', 'weight'], 1.5],
      'line-opacity': 0.75,
    },
  });

  map.addLayer({
    id: LINE_SOLID_LAYER_ID,
    type: 'line',
    source: SHAPES_SOURCE_ID,
    filter: ['==', ['get', 'kind'], 'line-solid'],
    layout: {
      'line-cap': 'round',
      'line-join': 'round',
    },
    paint: {
      'line-color': ['coalesce', ['get', 'color'], '#10b981'],
      'line-width': ['coalesce', ['get', 'weight'], 4],
      'line-opacity': ['coalesce', ['get', 'opacity'], 0.9],
    },
  });

  map.addLayer({
    id: LINE_DASHED_LAYER_ID,
    type: 'line',
    source: SHAPES_SOURCE_ID,
    filter: ['==', ['get', 'kind'], 'line-dashed'],
    layout: {
      'line-cap': 'round',
      'line-join': 'round',
    },
    paint: {
      'line-color': ['coalesce', ['get', 'color'], '#10b981'],
      'line-width': ['coalesce', ['get', 'weight'], 3],
      'line-opacity': ['coalesce', ['get', 'opacity'], 0.85],
      'line-dasharray': [2, 2],
    },
  });
  } catch {
    // Ignore transient errors if style is mid-reload
  }
}

export function OpenStreetMapView({
  center,
  zoom,
  flyNonce = 0,
  tileStyle = 'roadmap',
  markers,
  polylines = [],
  circles = [],
  activePopupId = null,
  onMapReady,
  onCameraChanged,
  onMapClick,
  className = 'w-full h-full',
}: {
  center: { lat: number; lng: number };
  zoom: number;
  flyNonce?: number;
  tileStyle?: OsmMapStyle;
  markers: OsmMarkerItem[];
  polylines?: OsmPolylineItem[];
  circles?: OsmCircleItem[];
  activePopupId?: string | null;
  onMapReady?: (map: OsmMapController) => void;
  onCameraChanged?: (center: { lat: number; lng: number }, zoom: number) => void;
  onMapClick?: () => void;
  className?: string;
}) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const mapElementId = useMemo(() => `sanctuary_maplibre_el_${reactId}`, [reactId]);
  const nativeMapId = useMemo(() => `sanctuary_maplibre_id_${reactId}`, [reactId]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const nativePopupRef = useRef<HTMLDivElement | null>(null);
  const webMapRef = useRef<maplibregl.Map | null>(null);
  const webMarkersRef = useRef<Map<string, { marker: maplibregl.Marker; popup?: maplibregl.Popup; item: OsmMarkerItem }>>(
    new Map()
  );
  const activeWebPopupRef = useRef<maplibregl.Popup | null>(null);
  const popupOpenListenersRef = useRef<Set<(e: OsmPopupOpenEvent) => void>>(new Set());

  const [useNativeCapPlugin, setUseNativeCapPlugin] = useState<boolean>(() => Capacitor.isNativePlatform());
  const nativeReadyRef = useRef<boolean>(false);
  const nativeZoomRef = useRef<number>(zoom);
  const nativeCenterRef = useRef<{ lat: number; lng: number }>(center);
  const prevNativeStyleRef = useRef<OsmMapStyle>(tileStyle);
  const prevWebStyleRef = useRef<OsmMapStyle>(tileStyle);
  const latestTileStyleRef = useRef<OsmMapStyle>(tileStyle);

  const onCameraChangedRef = useRef(onCameraChanged);
  const onMapClickRef = useRef(onMapClick);
  const onMapReadyRef = useRef(onMapReady);
  const markersRef = useRef(markers);
  const polylinesRef = useRef(polylines);
  const circlesRef = useRef(circles);
  const activePopupIdRef = useRef(activePopupId);

  useEffect(() => {
    latestTileStyleRef.current = tileStyle;
    onCameraChangedRef.current = onCameraChanged;
    onMapClickRef.current = onMapClick;
    onMapReadyRef.current = onMapReady;
    markersRef.current = markers;
    polylinesRef.current = polylines;
    circlesRef.current = circles;
    activePopupIdRef.current = activePopupId;
  }, [tileStyle, onCameraChanged, onMapClick, onMapReady, markers, polylines, circles, activePopupId]);

  const emitPopupOpen = (el: HTMLElement | null) => {
    if (!el) return;
    wireAnchorClicksInsideElement(el);
    const ev: OsmPopupOpenEvent = {
      popup: { getElement: () => el },
    };
    popupOpenListenersRef.current.forEach((fn) => {
      try {
        fn(ev);
      } catch {
        // Ignore handler errors
      }
    });
  };

  // =========================================================================
  // 1. NATIVE ANDROID / IOS MAPLIBRE NATIVE SDK (@capawesome/capacitor-maplibre)
  // =========================================================================
  const syncNativeMarkersAndShapes = async () => {
    if (!nativeReadyRef.current || !useNativeCapPlugin) return;
    try {
      await MapLibre.removeAllMarkers({ mapId: nativeMapId });
      const currentMarkers = markersRef.current;
      if (currentMarkers.length > 0) {
        const capMarkers = currentMarkers.map((item) => ({
          id: item.id,
          coordinates: { latitude: item.lat, longitude: item.lng },
          iconUrl: getMarkerBadgePngUrl(item),
          iconSize: {
            width: Math.max(20, Math.round(item.iconSize[0] || 34)),
            height: Math.max(20, Math.round(item.iconSize[1] || 34)),
          },
          iconAnchor: MarkerIconAnchor.Center,
        }));
        await MapLibre.addMarkers({ mapId: nativeMapId, markers: capMarkers });
      }
    } catch {
      // Map may have been destroyed during unmount
    }

    try {
      await MapLibre.removeAllPolylines({ mapId: nativeMapId });
      const currentPolylines = polylinesRef.current;
      if (currentPolylines.length > 0) {
        const nativeLines = currentPolylines
          .filter((l) => l.points.length >= 2)
          .map((l, idx) => ({
            id: `line_${idx}`,
            coordinates: l.points.map((pt) => ({ latitude: pt.lat, longitude: pt.lng })),
            color: l.color || '#10b981',
            width: l.weight ?? 4,
            opacity: l.opacity ?? 0.9,
          }));
        if (nativeLines.length > 0) {
          await MapLibre.addPolylines({ mapId: nativeMapId, polylines: nativeLines });
        }
      }
    } catch {
      // Ignore during unmount/style reload
    }

    try {
      const circleFeatures: GeoJSON.Feature[] = [];
      for (const circle of circlesRef.current) {
        if (circle.radiusMeters <= 0) continue;
        circleFeatures.push({
          type: 'Feature',
          properties: {
            kind: 'circle',
            color: circle.color || '#047857',
            fillColor: circle.fillColor || '#10b981',
            fillOpacity: circle.fillOpacity ?? 0.08,
          },
          geometry: {
            type: 'Polygon',
            coordinates: [buildCircleRingGeoJson(circle.center, circle.radiusMeters)],
          },
        });
      }
      const fc = { type: 'FeatureCollection', features: circleFeatures } as unknown as Record<string, unknown>;
      try {
        await MapLibre.updateGeoJsonSourceById({
          mapId: nativeMapId,
          sourceId: SHAPES_SOURCE_ID,
          data: fc,
        });
      } catch {
        await MapLibre.addGeoJsonSource({
          mapId: nativeMapId,
          sourceId: SHAPES_SOURCE_ID,
          data: fc,
        });
        await MapLibre.addLayer({
          mapId: nativeMapId,
          layerId: CIRCLE_FILL_LAYER_ID,
          sourceId: SHAPES_SOURCE_ID,
          type: LayerType.Fill,
          paint: {
            fillColor: ['coalesce', ['get', 'fillColor'], '#10b981'],
            fillOpacity: ['coalesce', ['get', 'fillOpacity'], 0.08],
          },
        });
        await MapLibre.addLayer({
          mapId: nativeMapId,
          layerId: CIRCLE_LINE_LAYER_ID,
          sourceId: SHAPES_SOURCE_ID,
          type: LayerType.Line,
          paint: {
            lineColor: ['coalesce', ['get', 'color'], '#047857'],
            lineWidth: 1.5,
          },
        });
      }
    } catch {
      // GeoJSON layer update optional if style is reloading
    }
  };

  useEffect(() => {
    if (!useNativeCapPlugin) return;
    let cancelled = false;
    let frameTimer: ReturnType<typeof setTimeout> | null = null;
    let rafFrameId = 0;
    const listenerHandles: Array<{ remove: () => Promise<void> }> = [];
    syncNativeMapBodyTransparency(1);

    const bootNative = async () => {
      try {
        const initialStyle = latestTileStyleRef.current;
        const styleSpec = createMapLibreStyle(initialStyle, true);
        await MapLibre.createMap({
          mapId: nativeMapId,
          elementId: mapElementId,
          center: { latitude: center.lat, longitude: center.lng },
          zoom,
          minZoom: 1,
          maxZoom: 19,
          styleJson: JSON.stringify(styleSpec),
          gestures: { pan: true, zoom: true, rotate: true, tilt: true },
        });
        if (cancelled) {
          await MapLibre.destroyMap({ mapId: nativeMapId }).catch(() => {});
          return;
        }
        nativeReadyRef.current = true;
        prevNativeStyleRef.current = initialStyle;
        nativeCenterRef.current = center;
        nativeZoomRef.current = zoom;

        if (latestTileStyleRef.current !== initialStyle) {
          const desiredStyle = latestTileStyleRef.current;
          prevNativeStyleRef.current = desiredStyle;
          await MapLibre.setStyle({
            mapId: nativeMapId,
            json: JSON.stringify(createMapLibreStyle(desiredStyle, true)),
          }).catch(() => {
            prevNativeStyleRef.current = initialStyle;
          });
        }

        const hIdle = await MapLibre.addListener('cameraIdle', (ev) => {
          if (ev.mapId !== nativeMapId) return;
          nativeCenterRef.current = {
            lat: ev.camera.center.latitude,
            lng: ev.camera.center.longitude,
          };
          nativeZoomRef.current = ev.camera.zoom;
          onCameraChangedRef.current?.(nativeCenterRef.current, ev.camera.zoom);
        });
        listenerHandles.push(hIdle);

        const hClick = await MapLibre.addListener('mapClick', (ev) => {
          if (ev.mapId !== nativeMapId) return;
          onMapClickRef.current?.();
        });
        listenerHandles.push(hClick);

        const hMarker = await MapLibre.addListener('markerClick', (ev) => {
          if (ev.mapId !== nativeMapId) return;
          const match = markersRef.current.find((m) => m.id === ev.markerId);
          match?.onClick?.();
        });
        listenerHandles.push(hMarker);

        const controller: OsmMapController = {
          getZoom: () => nativeZoomRef.current,
          setZoom: (nextZoom: number) => {
            nativeZoomRef.current = nextZoom;
            void MapLibre.setCamera({
              mapId: nativeMapId,
              zoom: nextZoom,
              animate: true,
              animationDuration: 140,
            }).catch(() => {});
          },
          flyTo: (target, nextZoom) => {
            nativeCenterRef.current = target;
            if (typeof nextZoom === 'number') nativeZoomRef.current = nextZoom;
            void MapLibre.setCamera({
              mapId: nativeMapId,
              center: { latitude: target.lat, longitude: target.lng },
              zoom: nextZoom ?? nativeZoomRef.current,
              animate: true,
              animationDuration: 300,
            }).catch(() => {});
          },
          invalidateSize: () => {
            const el = containerRef.current;
            if (!el) return;
            const rect = el.getBoundingClientRect();
            void MapLibre.setFrame({
              mapId: nativeMapId,
              frame: { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
              contentSize: { width: el.scrollWidth, height: el.scrollHeight },
            }).catch(() => {});
          },
          on: (event, handler) => {
            if (event === 'popupopen') popupOpenListenersRef.current.add(handler);
          },
          off: (event, handler) => {
            if (event === 'popupopen') popupOpenListenersRef.current.delete(handler);
          },
        };

        onMapReadyRef.current?.(controller);
        rafFrameId = requestAnimationFrame(() => controller.invalidateSize());
        frameTimer = setTimeout(() => controller.invalidateSize(), 250);
        await syncNativeMarkersAndShapes();
      } catch (err) {
        console.warn('MapLibre Native fallback to WebGL:', err);
        if (!cancelled) {
          nativeReadyRef.current = false;
          setUseNativeCapPlugin(false);
        }
      }
    };

    void bootNative();

    return () => {
      cancelled = true;
      if (rafFrameId) cancelAnimationFrame(rafFrameId);
      if (frameTimer) clearTimeout(frameTimer);
      nativeReadyRef.current = false;
      syncNativeMapBodyTransparency(-1);
      listenerHandles.forEach((h) => void h.remove().catch(() => {}));
      void MapLibre.destroyMap({ mapId: nativeMapId }).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useNativeCapPlugin]);

  useEffect(() => {
    if (!useNativeCapPlugin || !nativeReadyRef.current) return;
    if (prevNativeStyleRef.current === tileStyle) return;
    const previousStyle = prevNativeStyleRef.current;
    prevNativeStyleRef.current = tileStyle;
    let active = true;
    const applyStyle = async () => {
      try {
        await MapLibre.setStyle({
          mapId: nativeMapId,
          json: JSON.stringify(createMapLibreStyle(tileStyle, true)),
        });
        if (active) {
          await syncNativeMarkersAndShapes();
        }
      } catch {
        if (active) {
          prevNativeStyleRef.current = previousStyle;
        }
      }
    };
    void applyStyle();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tileStyle, useNativeCapPlugin]);

  useEffect(() => {
    if (!useNativeCapPlugin || !nativeReadyRef.current || flyNonce <= 0) return;
    nativeCenterRef.current = center;
    nativeZoomRef.current = zoom;
    void MapLibre.setCamera({
      mapId: nativeMapId,
      center: { latitude: center.lat, longitude: center.lng },
      zoom,
      animate: true,
      animationDuration: 300,
    }).catch(() => {});
  }, [center.lat, center.lng, zoom, flyNonce, useNativeCapPlugin, nativeMapId]);

  useEffect(() => {
    if (!useNativeCapPlugin || !nativeReadyRef.current) return;
    void syncNativeMarkersAndShapes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markers, polylines, circles, useNativeCapPlugin]);

  const activeNativeMarker = useMemo(() => {
    if (!useNativeCapPlugin || !activePopupId) return null;
    return markers.find((m) => m.id === activePopupId && Boolean(m.popupHtml)) || null;
  }, [useNativeCapPlugin, activePopupId, markers]);

  useEffect(() => {
    if (activeNativeMarker && nativePopupRef.current) {
      emitPopupOpen(nativePopupRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeNativeMarker]);

  // =========================================================================
  // 2. WEB / FALLBACK MAPLIBRE GL JS ENGINE (maplibre-gl)
  // =========================================================================
  useEffect(() => {
    if (useNativeCapPlugin) return;
    const el = containerRef.current;
    if (!el || webMapRef.current) return;

    const map = new maplibregl.Map({
      container: el,
      style: createMapLibreStyle(tileStyle),
      center: [center.lng, center.lat],
      zoom,
      minZoom: 1,
      maxZoom: 19,
      fadeDuration: 80,
      maxTileCacheSize: 400,
      refreshExpiredTiles: false,
      attributionControl: false,
    });

    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

    const applyShapes = () => {
      map.resize();
      const fc = buildShapesFeatureCollection(polylinesRef.current, circlesRef.current);
      if (map.isStyleLoaded()) {
        attachWebShapeLayers(map, fc);
      }
    };

    map.on('load', applyShapes);
    map.on('style.load', applyShapes);

    map.on('moveend', () => {
      const c = map.getCenter();
      const z = map.getZoom();
      onCameraChangedRef.current?.({ lat: c.lat, lng: c.lng }, z);
    });

    map.on('click', () => {
      onMapClickRef.current?.();
    });

    map.on('error', (ev: any) => {
      const msg = String(ev?.error?.message || ev?.message || '');
      if (
        msg.includes('Failed to fetch') ||
        msg.includes('AJAXError') ||
        msg.includes('signal is aborted')
      ) {
        return;
      }
      console.warn('MapLibre non-fatal warning:', ev?.error || ev);
    });

    prevWebStyleRef.current = tileStyle;
    webMapRef.current = map;

    const controller: OsmMapController = {
      getZoom: () => map.getZoom(),
      setZoom: (nextZoom: number) => map.easeTo({ zoom: nextZoom, duration: 140, essential: true }),
      flyTo: (target, nextZoom) => {
        if (!Number.isFinite(target?.lat) || !Number.isFinite(target?.lng)) return;
        map.flyTo({
          center: [target.lng, target.lat],
          zoom: nextZoom ?? map.getZoom(),
          duration: 300,
          essential: true,
        });
      },
      invalidateSize: () => map.resize(),
      on: (event, handler) => {
        if (event === 'popupopen') popupOpenListenersRef.current.add(handler);
      },
      off: (event, handler) => {
        if (event === 'popupopen') popupOpenListenersRef.current.delete(handler);
      },
    };
    onMapReadyRef.current?.(controller);

    const rafId = requestAnimationFrame(() => map.resize());
    const transitionTimer = setTimeout(() => map.resize(), 350);
    const settleTimer = setTimeout(() => map.resize(), 900);
    const onOrientationResize = () => map.resize();
    window.addEventListener('orientationchange', onOrientationResize);
    window.addEventListener('resize', onOrientationResize);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => map.resize());
      ro.observe(el);
    }

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(transitionTimer);
      clearTimeout(settleTimer);
      window.removeEventListener('orientationchange', onOrientationResize);
      window.removeEventListener('resize', onOrientationResize);
      ro?.disconnect();
      activeWebPopupRef.current?.remove();
      activeWebPopupRef.current = null;
      webMarkersRef.current.forEach(({ marker }) => marker.remove());
      webMarkersRef.current.clear();
      map.remove();
      webMapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useNativeCapPlugin]);

  useEffect(() => {
    if (useNativeCapPlugin) return;
    const map = webMapRef.current;
    if (!map || prevWebStyleRef.current === tileStyle) return;
    prevWebStyleRef.current = tileStyle;
    map.setStyle(createMapLibreStyle(tileStyle), { diff: false });
  }, [tileStyle, useNativeCapPlugin]);

  useEffect(() => {
    if (useNativeCapPlugin) return;
    const map = webMapRef.current;
    if (!map || flyNonce <= 0) return;
    if (!Number.isFinite(center?.lat) || !Number.isFinite(center?.lng)) return;
    map.flyTo({
      center: [center.lng, center.lat],
      zoom,
      duration: 300,
      essential: true,
    });
  }, [center.lat, center.lng, zoom, flyNonce, useNativeCapPlugin]);

  useEffect(() => {
    if (useNativeCapPlugin) return;
    const map = webMapRef.current;
    if (!map) return;
    const fc = buildShapesFeatureCollection(polylines, circles);
    if (map.isStyleLoaded()) {
      attachWebShapeLayers(map, fc);
    } else {
      map.once('style.load', () => attachWebShapeLayers(map, fc));
    }
  }, [polylines, circles, useNativeCapPlugin]);

  const openWebPopupForMarker = (map: maplibregl.Map, item: OsmMarkerItem) => {
    if (!item.popupHtml) return;
    activeWebPopupRef.current?.remove();
    const popup = new maplibregl.Popup({
      maxWidth: `${item.popupMaxWidth ?? 270}px`,
      offset: Math.round((item.iconSize[1] || 34) / 2) + 6,
      className: 'sanctuary-osm-popup',
      closeOnClick: true,
    })
      .setLngLat([item.lng, item.lat])
      .setHTML(item.popupHtml)
      .addTo(map);
    activeWebPopupRef.current = popup;
    emitPopupOpen(popup.getElement());
  };

  useEffect(() => {
    if (useNativeCapPlugin) return;
    const map = webMapRef.current;
    if (!map) return;

    webMarkersRef.current.forEach(({ marker }) => marker.remove());
    webMarkersRef.current.clear();

    for (const item of markers) {
      const wrapper = document.createElement('div');
      wrapper.className = 'sanctuary-osm-marker';
      wrapper.style.width = `${item.iconSize[0]}px`;
      wrapper.style.height = `${item.iconSize[1]}px`;
      wrapper.style.zIndex = String(item.zIndexOffset ?? 1);
      wrapper.title = item.title;
      wrapper.innerHTML = item.html;

      wrapper.addEventListener('click', (e) => {
        e.stopPropagation();
        if (item.popupHtml) {
          openWebPopupForMarker(map, item);
        }
        item.onClick?.();
      });

      const marker = new maplibregl.Marker({
        element: wrapper,
        anchor: 'center',
      })
        .setLngLat([item.lng, item.lat])
        .addTo(map);

      webMarkersRef.current.set(item.id, { marker, item });
    }

    const currentId = activePopupIdRef.current;
    if (currentId) {
      const target = webMarkersRef.current.get(currentId);
      if (target) {
        openWebPopupForMarker(map, target.item);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markers, useNativeCapPlugin]);

  useEffect(() => {
    if (useNativeCapPlugin) return;
    const map = webMapRef.current;
    if (!map) return;
    if (!activePopupId) {
      activeWebPopupRef.current?.remove();
      activeWebPopupRef.current = null;
      return;
    }
    const target = webMarkersRef.current.get(activePopupId);
    if (target) {
      openWebPopupForMarker(map, target.item);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePopupId, useNativeCapPlugin]);

  return (
    <div className="relative w-full h-full">
      <div
        ref={containerRef}
        id={mapElementId}
        data-maplibre-host={useNativeCapPlugin ? 'true' : 'false'}
        className={className}
        style={useNativeCapPlugin ? { background: 'transparent' } : undefined}
      />

      {useNativeCapPlugin && activeNativeMarker?.popupHtml && (
        <div
          ref={nativePopupRef}
          data-maplibre-overlay="true"
          className="absolute top-14 right-3 z-20 max-w-[270px] rounded-2xl bg-white/95 dark:bg-slate-900/95 border border-emerald-700/25 dark:border-emerald-400/25 shadow-2xl p-2.5 text-xs text-slate-900 dark:text-[#bae6fd]"
        >
          <button
            type="button"
            aria-label="Close popup"
            onClick={() => onMapClickRef.current?.()}
            className="float-right ml-2 px-1.5 py-0.5 rounded-md text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-white/10 font-bold text-xs cursor-pointer"
          >
            ×
          </button>
          <div dangerouslySetInnerHTML={{ __html: activeNativeMarker.popupHtml }} />
        </div>
      )}
    </div>
  );
}
