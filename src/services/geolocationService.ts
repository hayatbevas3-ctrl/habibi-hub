/**
 * Resilient Cross-Platform Geolocation & External Maps Service
 * Handles Android APK/AAB native LocationManager (with runtime permission prompts),
 * Browser/PWA high-accuracy + coarse GPS fallbacks, localStorage caching, and IP geolocation.
 */
import { NativeAudioBridge } from './nativeAudioService.ts';

export interface ResolvedGpsLocation {
  lat: number;
  lng: number;
  accuracy?: number;
  provider?: string;
  city?: string;
  country?: string;
  source: 'native-android' | 'browser-gps' | 'cached' | 'ip' | 'fallback';
}

const GPS_CACHE_KEY = 'sanctuary_last_known_gps_v1';

export function getSavedGpsLocation(): ResolvedGpsLocation | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(GPS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed.lat === 'number' &&
        typeof parsed.lng === 'number' &&
        Number.isFinite(parsed.lat) &&
        Number.isFinite(parsed.lng)
      ) {
        return {
          lat: parsed.lat,
          lng: parsed.lng,
          accuracy: typeof parsed.accuracy === 'number' ? parsed.accuracy : undefined,
          provider: parsed.provider || 'cache',
          city: typeof parsed.city === 'string' ? parsed.city : undefined,
          country: typeof parsed.country === 'string' ? parsed.country : undefined,
          source: 'cached',
        };
      }
    }
    const latStr = localStorage.getItem('prayer-lat');
    const lngStr = localStorage.getItem('prayer-lng');
    if (latStr && lngStr) {
      const lat = parseFloat(latStr);
      const lng = parseFloat(lngStr);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        return {
          lat,
          lng,
          city: localStorage.getItem('prayer-city') || undefined,
          country: localStorage.getItem('prayer-country') || undefined,
          source: 'cached',
        };
      }
    }
  } catch {}
  return null;
}

export function saveGpsLocation(loc: {
  lat: number;
  lng: number;
  accuracy?: number;
  provider?: string;
  city?: string;
  country?: string;
}): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      GPS_CACHE_KEY,
      JSON.stringify({
        lat: loc.lat,
        lng: loc.lng,
        accuracy: loc.accuracy,
        provider: loc.provider || 'gps',
        city: loc.city,
        country: loc.country,
        savedAt: Date.now(),
      })
    );
    localStorage.setItem('prayer-lat', String(loc.lat));
    localStorage.setItem('prayer-lng', String(loc.lng));
    if (loc.city) localStorage.setItem('prayer-city', loc.city);
    if (loc.country) localStorage.setItem('prayer-country', loc.country);
  } catch {}
}

function requestBrowserGeolocation(
  enableHighAccuracy: boolean,
  timeout: number,
  maximumAge: number
): Promise<ResolvedGpsLocation | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const result: ResolvedGpsLocation = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          provider: enableHighAccuracy ? 'browser-gps' : 'browser-network',
          source: 'browser-gps',
        };
        saveGpsLocation(result);
        resolve(result);
      },
      () => resolve(null),
      { enableHighAccuracy, timeout, maximumAge }
    );
  });
}

async function resolveIpGeolocationFallback(): Promise<ResolvedGpsLocation | null> {
  const endpoints = [
    {
      url: 'https://get.geojs.io/v1/ip/geo.json',
      parse: (d: any) => ({
        lat: parseFloat(d?.latitude),
        lng: parseFloat(d?.longitude),
        city: typeof d?.city === 'string' ? d.city : undefined,
        country: typeof d?.country === 'string' ? d.country : undefined,
      }),
    },
    {
      url: 'https://ipwho.is/',
      parse: (d: any) => ({
        lat: Number(d?.latitude),
        lng: Number(d?.longitude),
        city: typeof d?.city === 'string' ? d.city : undefined,
        country: typeof d?.country === 'string' ? d.country : undefined,
      }),
    },
  ];

  const controllers = endpoints.map(() => new AbortController());
  const timers = controllers.map((c) => setTimeout(() => c.abort(), 2800));
  try {
    const winner = await Promise.any(
      endpoints.map(async (ep, idx) => {
        const res = await fetch(ep.url, { signal: controllers[idx].signal });
        if (!res.ok) throw new Error('IP geo HTTP error');
        const data = await res.json();
        const coords = ep.parse(data);
        if (!Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) {
          throw new Error('Invalid IP geo coordinates');
        }
        const result: ResolvedGpsLocation = {
          lat: coords.lat,
          lng: coords.lng,
          city: coords.city,
          country: coords.country,
          provider: 'ip',
          source: 'ip',
        };
        saveGpsLocation(result);
        controllers.forEach((c, i) => {
          if (i !== idx) c.abort();
        });
        return result;
      })
    );
    return winner;
  } catch {
    return null;
  } finally {
    timers.forEach((t) => clearTimeout(t));
  }
}

/**
 * Resolves the user's current GPS coordinates across Android APK/AAB and Web:
 * 1. In Android APK/AAB: requests Android runtime ACCESS_FINE_LOCATION/COARSE_LOCATION if needed,
 *    then queries native Android LocationManager (GPS + Network + Passive).
 * 2. In Browsers: tries high-accuracy GPS, then fast coarse network positioning on timeout.
 * 3. Optional fallbacks: saved localStorage coordinates -> HTTPS IP geolocation -> Makkah.
 */
export async function resolveCurrentLocation(options?: {
  timeoutMs?: number;
  enableHighAccuracy?: boolean;
  allowCachedFallback?: boolean;
  allowIpFallback?: boolean;
  allowMakkahFallback?: boolean;
  promptPermissionIfNeeded?: boolean;
}): Promise<ResolvedGpsLocation | null> {
  const timeoutMs = options?.timeoutMs ?? 5000;
  const enableHighAccuracy = options?.enableHighAccuracy ?? true;
  const allowCachedFallback = options?.allowCachedFallback ?? true;
  const allowIpFallback = options?.allowIpFallback ?? true;
  const allowMakkahFallback = options?.allowMakkahFallback ?? false;
  const promptPermissionIfNeeded = options?.promptPermissionIfNeeded ?? true;

  try {
    if (NativeAudioBridge.isAndroidNative()) {
      let permitted = NativeAudioBridge.hasLocationPermission();
      if (!permitted && promptPermissionIfNeeded) {
        permitted = await NativeAudioBridge.requestLocationPermission();
      }

      if (permitted) {
        const nativeRes = await NativeAudioBridge.getNativeLocation(timeoutMs);
        if (nativeRes?.success && Number.isFinite(nativeRes.lat) && Number.isFinite(nativeRes.lng)) {
          const resolved: ResolvedGpsLocation = {
            lat: nativeRes.lat!,
            lng: nativeRes.lng!,
            accuracy: nativeRes.accuracy,
            provider: nativeRes.provider || 'android-location',
            source: 'native-android',
          };
          saveGpsLocation(resolved);
          return resolved;
        }
      }
    }

    let allowBrowserGpsPrompt = promptPermissionIfNeeded;
    if (!allowBrowserGpsPrompt && typeof navigator !== 'undefined' && navigator.permissions?.query) {
      try {
        const perm = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
        allowBrowserGpsPrompt = perm.state === 'granted';
      } catch {
        allowBrowserGpsPrompt = false;
      }
    }

    if (allowBrowserGpsPrompt) {
      if (enableHighAccuracy) {
        const highAcc = await requestBrowserGeolocation(true, Math.min(timeoutMs, 4500), 120000);
        if (highAcc) return highAcc;
      }

      // Fast coarse / cell / Wi-Fi retry if high accuracy GPS timed out indoors
      const coarse = await requestBrowserGeolocation(false, 2500, 300000);
      if (coarse) return coarse;
    }
  } catch {}

  if (allowIpFallback) {
    const ipLoc = await resolveIpGeolocationFallback();
    if (ipLoc) return ipLoc;
  }

  if (allowCachedFallback) {
    const cached = getSavedGpsLocation();
    if (cached) return cached;
  }

  if (allowMakkahFallback) {
    return {
      lat: 21.4225,
      lng: 39.8262,
      city: 'Makkah',
      country: 'Saudi Arabia',
      provider: 'fallback',
      source: 'fallback',
    };
  }

  return null;
}

/**
 * Opens coordinates or directions in the user's native Maps app on Android APK/AAB
 * (or OpenStreetMap web view fallback in standard browsers) without triggering ERR_UNKNOWN_URL_SCHEME.
 */
export function openMapDirectionsOrPin(
  lat: number,
  lng: number,
  label?: string,
  origin?: { lat: number; lng: number } | null
): void {
  const safeLabel = encodeURIComponent(label || 'Destination');
  const geoUri = `geo:${lat},${lng}?q=${lat},${lng}(${safeLabel})`;
  const webUrl =
    origin && Number.isFinite(origin.lat) && Number.isFinite(origin.lng)
      ? `https://www.openstreetmap.org/directions?engine=fossgis_osrm_foot&route=${origin.lat}%2C${origin.lng}%3B${lat}%2C${lng}`
      : `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`;

  if (NativeAudioBridge.isAndroidNative()) {
    if (NativeAudioBridge.openExternalUrl(geoUri)) return;
    if (NativeAudioBridge.openExternalUrl(webUrl)) return;
  }

  if (typeof window !== 'undefined') {
    window.open(webUrl, '_blank', 'noopener,noreferrer');
  }
}
