/**
 * API Utility for Sanctuary (Habibi)
 * Handles environment-aware URL construction for web, Netlify, Vercel, and native (Capacitor) apps.
 * Automatically falls back to direct third-party APIs for Quran, Audio streaming, and Prayer Times.
 */

const getRawFetch = () => {
  return typeof window !== 'undefined' ? (window as any).__originalFetch || window.fetch : fetch;
};

export const DEFAULT_PRODUCTION_API_URL =
  'https://ais-pre-76pavphwwrsnvxct7fkfit-271069005357.europe-west3.run.app';

export const getProductionApiBaseUrl = () => {
  const customUrl =
    (typeof window !== 'undefined'
      ? localStorage.getItem('custom_api_base_url') || (window as any).__API_BASE_URL__
      : '') || '';
  if (customUrl) {
    return customUrl.endsWith('/') ? customUrl.slice(0, -1) : customUrl;
  }

  const productionUrl =
    import.meta.env.VITE_PRODUCTION_API_URL || import.meta.env.VITE_API_URL || '';
  if (productionUrl) {
    return productionUrl.endsWith('/') ? productionUrl.slice(0, -1) : productionUrl;
  }

  return DEFAULT_PRODUCTION_API_URL;
};

export const isStaticHostingOrigin = (hostname: string): boolean => {
  const h = (hostname || '').toLowerCase();
  return (
    h === 'habibi-hub.netlify.app' ||
    h === 'muslimhabibi.com' ||
    h.endsWith('.muslimhabibi.com') ||
    h.endsWith('.netlify.app') ||
    h.endsWith('.netlify.com') ||
    h.endsWith('.vercel.app') ||
    h.endsWith('.pages.dev') ||
    h.endsWith('.github.io') ||
    h.endsWith('.web.app') ||
    h.endsWith('.firebaseapp.com') ||
    h.endsWith('.surge.sh')
  );
};

export const getApiBaseUrl = () => {
  if (typeof window === 'undefined') return '';

  // Allow explicit runtime or build-time override on any environment
  const customUrl =
    localStorage.getItem('custom_api_base_url') || (window as any).__API_BASE_URL__ || '';
  if (customUrl) {
    return customUrl.endsWith('/') ? customUrl.slice(0, -1) : customUrl;
  }

  const configuredEnvUrl =
    import.meta.env.VITE_PRODUCTION_API_URL || import.meta.env.VITE_API_URL || '';

  // In Capacitor, the app runs on capacitor://localhost or http(s)://localhost without dev port
  const isCapacitor =
    Boolean((window as any).Capacitor?.isNativePlatform?.()) ||
    Boolean((window as any).AndroidAudioBridge) ||
    window.location.href.startsWith('capacitor://') ||
    (window.location.hostname === 'localhost' && !window.location.port) ||
    (window.location.hostname === '127.0.0.1' && !window.location.port);

  if (isCapacitor || isStaticHostingOrigin(window.location.hostname)) {
    return configuredEnvUrl
      ? configuredEnvUrl.endsWith('/')
        ? configuredEnvUrl.slice(0, -1)
        : configuredEnvUrl
      : DEFAULT_PRODUCTION_API_URL;
  }

  if (configuredEnvUrl && !window.location.hostname.includes('run.app') && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
    return configuredEnvUrl.endsWith('/') ? configuredEnvUrl.slice(0, -1) : configuredEnvUrl;
  }

  // Same-origin Express dev server / Cloud Run container
  return '';
};

/**
 * Universal Secure Audio Stream URL Resolver
 * Works everywhere: Netlify, Vercel, Cloud Run, Safari, iOS, Android, and Capacitor.
 * Ensures HTTPS and reliable CDN streams.
 */
export const getAudioStreamUrl = (rawUrl?: string): string => {
  if (!rawUrl) return '';
  
  // Blob or Data URIs can be played immediately
  if (rawUrl.startsWith('blob:') || rawUrl.startsWith('data:')) {
    return rawUrl;
  }

  // Extract from proxy query if present
  if (rawUrl.includes('/api/proxy/audio?url=')) {
    try {
      const match = rawUrl.match(/url=([^&]+)/);
      if (match && match[1]) {
        const decoded = decodeURIComponent(match[1]);
        return decoded.replace(/^http:\/\//i, 'https://');
      }
    } catch (e) {
      // ignore
    }
  }

  // Replace obsolete or broken domains if encountered
  let secureUrl = rawUrl.replace(/^http:\/\//i, 'https://');
  
  return secureUrl;
};

/**
 * Enhanced fetch that automatically handles absolute URLs, proxy bypasses, audio streams, and AI fallbacks.
 */
export const apiFetch = async (path: string, options: RequestInit = {}): Promise<Response> => {
  const originalFetch = getRawFetch();

  // 1. Intercept Audio Proxy Calls
  if (path.startsWith('/api/proxy/audio')) {
    try {
      const parsed = new URL(path, 'https://localhost');
      const targetUrl = parsed.searchParams.get('url');
      if (targetUrl) {
        const secureTarget = getAudioStreamUrl(targetUrl);
        return originalFetch(secureTarget, {
          ...options,
          mode: 'cors'
        });
      }
    } catch (e) {
      console.warn('Audio proxy intercept failed:', e);
    }
  }

  // 2. Intercept Alquran and Aladhan Proxy Calls with upstream fallbacks
  if (path.startsWith('/api/proxy/alquran/')) {
    const subPath = path.replace(/^\/api\/proxy\/alquran\//, '');
    const upstreamUrl = `https://api.alquran.cloud/v1/${subPath}`;
    
    try {
      const baseUrl = getApiBaseUrl();
      const localUrl = `${baseUrl}${path}`;
      const res = await originalFetch(localUrl, options);
      const contentType = res.headers.get('content-type') || '';
      // Only fallback if route didn't match and returned SPA HTML
      if (contentType.includes('text/html')) {
        throw new Error('Local proxy route not matched, falling back to upstream');
      }
      return res;
    } catch (err) {
      console.warn('Local Alquran proxy fallback to direct fetch:', err);
      return originalFetch(upstreamUrl, options);
    }
  }

  if (path.startsWith('/api/proxy/aladhan/')) {
    const subPath = path.replace(/^\/api\/proxy\/aladhan\//, '');
    const upstreamUrl = `https://api.aladhan.com/v1/${subPath}`;

    try {
      const baseUrl = getApiBaseUrl();
      const localUrl = `${baseUrl}${path}`;
      const res = await originalFetch(localUrl, options);
      const contentType = res.headers.get('content-type') || '';
      // Only fallback if route didn't match and returned SPA HTML
      if (contentType.includes('text/html')) {
        throw new Error('Local proxy route not matched, falling back to upstream');
      }
      return res;
    } catch (err) {
      console.warn('Local Aladhan proxy fallback to direct fetch:', err);
      return originalFetch(upstreamUrl, options);
    }
  }

  // 3. Server-Side AI Endpoints (works across Cloud Run, Netlify, muslimhabibi.com, and compiled Android APK/AAB)
  if (path === '/api/ai/chat' || path.startsWith('/api/ai/chat')) {
    const baseUrl = getApiBaseUrl();
    const prodBaseUrl = getProductionApiBaseUrl();
    const hostname = typeof window !== 'undefined' ? (window.location.hostname || '').toLowerCase() : '';
    const isNativeShell =
      typeof window !== 'undefined' &&
      (Boolean((window as any).Capacitor?.isNativePlatform?.()) ||
        Boolean((window as any).AndroidAudioBridge) ||
        window.location.href.startsWith('capacitor://') ||
        (hostname === 'localhost' && !window.location.port) ||
        (hostname === '127.0.0.1' && !window.location.port));
    const isStaticHost = isStaticHostingOrigin(hostname);

    const candidateUrls: string[] = [];
    const pushUnique = (u: string) => {
      if (u && !candidateUrls.includes(u)) candidateUrls.push(u);
    };

    if (isStaticHost && typeof window !== 'undefined') {
      // Prefer same-origin Netlify Function first on Netlify / custom domain, then hosted Cloud Run API
      pushUnique(`${window.location.origin}/.netlify/functions/chat`);
      pushUnique(`${prodBaseUrl}${path}`);
    } else if (isNativeShell) {
      // In compiled APK/AAB, try hosted backend first, then public Netlify / muslimhabibi.com serverless AI endpoints
      pushUnique(`${prodBaseUrl}${path}`);
      pushUnique('https://muslimhabibi.com/.netlify/functions/chat');
      pushUnique('https://habibi-hub.netlify.app/.netlify/functions/chat');
    } else {
      pushUnique(`${baseUrl}${path}`);
      if (prodBaseUrl && !`${baseUrl}${path}`.startsWith(prodBaseUrl)) {
        pushUnique(`${prodBaseUrl}${path}`);
      }
    }

    const LAST_OK_KEY = 'aliyah_last_ok_endpoint';
    try {
      const cachedRaw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(LAST_OK_KEY) : null;
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (cached?.url && typeof cached.ts === 'number' && Date.now() - cached.ts < 5 * 60_000) {
          const idx = candidateUrls.indexOf(cached.url);
          if (idx > 0) {
            candidateUrls.splice(idx, 1);
            candidateUrls.unshift(cached.url);
          }
        }
      }
    } catch {
      // ignore storage errors
    }

    const fetchWithTimeout = async (targetUrl: string): Promise<Response> => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 45000);
      const upstreamSignal = options.signal;
      const onUpstreamAbort = () => controller.abort();
      if (upstreamSignal) {
        if (upstreamSignal.aborted) {
          controller.abort();
        } else {
          upstreamSignal.addEventListener('abort', onUpstreamAbort, { once: true });
        }
      }
      try {
        return await originalFetch(targetUrl, {
          ...options,
          signal: controller.signal
        });
      } finally {
        clearTimeout(timeoutId);
        if (upstreamSignal) {
          upstreamSignal.removeEventListener('abort', onUpstreamAbort);
        }
      }
    };

    let lastResponse: Response | null = null;
    let lastError: unknown = null;

    for (const targetUrl of candidateUrls) {
      try {
        const serverRes = await fetchWithTimeout(targetUrl);
        const contentType = (serverRes.headers.get('content-type') || '').toLowerCase();
        const isJson = contentType.includes('application/json');
        const isNdjson = contentType.includes('application/x-ndjson');

        // Return immediately on successful JSON / NDJSON stream reply or definitive user/quota status
        if ((isNdjson && serverRes.ok) || (isJson && (serverRes.ok || serverRes.status === 400 || serverRes.status === 429))) {
          if (serverRes.ok) {
            try {
              sessionStorage?.setItem(LAST_OK_KEY, JSON.stringify({ url: targetUrl, ts: Date.now() }));
            } catch {
              // ignore storage errors
            }
          }
          return serverRes;
        }

        // Keep track of response in case all candidates fail (e.g. auth wall HTML, 404, 500, 502, 503)
        lastResponse = serverRes;
      } catch (err) {
        lastError = err;
        if (options.signal?.aborted) {
          throw err;
        }
      }
    }

    if (lastResponse) return lastResponse;
    throw lastError || new Error('Could not reach Aliyah AI servers.');
  }

  // 4. Default API / auth / push fetch with automatic production backend fallback
  // (Handles custom domains on Netlify/Vercel where relative /api/* returns SPA HTML or 404/405)
  const baseUrl = getApiBaseUrl();
  const prodBaseUrl = getProductionApiBaseUrl();
  const url = path.startsWith('http') ? path : `${baseUrl}${path}`;

  try {
    const res = await originalFetch(url, options);
    const contentType = res.headers.get('content-type') || '';
    const isApiPath = path.startsWith('/api/');
    const canRetryRemote =
      isApiPath &&
      prodBaseUrl &&
      !url.startsWith(prodBaseUrl) &&
      (contentType.includes('text/html') || res.status === 404 || res.status === 405);

    if (canRetryRemote) {
      return originalFetch(`${prodBaseUrl}${path}`, options);
    }
    return res;
  } catch (err) {
    if (path.startsWith('/api/') && prodBaseUrl && !url.startsWith(prodBaseUrl)) {
      return originalFetch(`${prodBaseUrl}${path}`, options);
    }
    throw err;
  }
};

// 5. Global monkey-patching of window.fetch to capture ALL /api/* calls automatically
if (typeof window !== 'undefined' && !(window as any).__fetchPatched) {
  try {
    const originalFetch = window.fetch;
    (window as any).__originalFetch = originalFetch;
    (window as any).__fetchPatched = true;

    const customFetch = async function (input: RequestInfo | URL, init?: RequestInit) {
      const urlString = typeof input === 'string' 
        ? input 
        : (input instanceof URL ? input.href : (input as Request).url);
        
      let path = urlString;
      let isSameOrigin = true;
      if (urlString.startsWith('http://') || urlString.startsWith('https://') || urlString.startsWith('capacitor://')) {
        try {
          const parsedUrl = new URL(urlString);
          path = parsedUrl.pathname + parsedUrl.search;
          isSameOrigin = parsedUrl.origin === window.location.origin;
        } catch (e) {
          isSameOrigin = false;
        }
      }

      if (isSameOrigin && path.startsWith('/api/')) {
        return apiFetch(path, init);
      }
      return originalFetch(input, init);
    };

    try {
      window.fetch = customFetch;
    } catch (e) {
      Object.defineProperty(window, 'fetch', {
        value: customFetch,
        configurable: true,
        writable: true
      });
    }
  } catch (error) {
    console.warn('Failed to patch global window.fetch, using direct apiFetch instead:', error);
  }
}
