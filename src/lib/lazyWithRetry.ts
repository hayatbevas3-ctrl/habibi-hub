import React, { ComponentType, LazyExoticComponent } from 'react';

const CHUNK_RELOAD_STORAGE_KEY = 'sanctuary_chunk_reload_at';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const message =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? `${error.name} ${error.message}`
        : String(error);

  const normalized = message.toLowerCase();
  return (
    normalized.includes('failed to fetch dynamically imported module') ||
    normalized.includes('importing a module script failed') ||
    normalized.includes('error loading dynamically imported module') ||
    normalized.includes('loading chunk') ||
    normalized.includes('chunkloaderror') ||
    normalized.includes('unable to preload css') ||
    normalized.includes('dynamically imported module')
  );
}

/**
 * Triggers a one-time page reload to recover from stale Vite dev hashes or
 * post-deployment chunk rotation, guarded by a 15s sessionStorage cooldown so
 * it can never cause a reload loop.
 */
export function attemptChunkRecoveryReload(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const lastReloadRaw = window.sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY);
    const lastReloadAt = lastReloadRaw ? Number(lastReloadRaw) : 0;
    const now = Date.now();
    if (Number.isFinite(lastReloadAt) && lastReloadAt > 0 && now - lastReloadAt < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

interface LazyRetryOptions {
  retries?: number;
  optional?: boolean;
}

export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  options: LazyRetryOptions = {}
): LazyExoticComponent<T> {
  const { retries = 2, optional = false } = options;

  return React.lazy(async () => {
    let lastError: unknown;
    const delays = [350, 900, 1500];

    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (!isChunkLoadError(err) || attempt === retries) {
          break;
        }
        const waitMs = delays[attempt] ?? 1000;
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
    }

    if (isChunkLoadError(lastError)) {
      const reloaded = attemptChunkRecoveryReload();
      if (reloaded) {
        // Keep Suspense pending while browser reloads so ErrorBoundary never flashes
        return new Promise<{ default: T }>(() => {});
      }
      if (optional) {
        console.warn('Optional lazy module failed to load after retry:', lastError);
        const FallbackNull = (() => null) as unknown as T;
        return { default: FallbackNull };
      }
    }

    throw lastError;
  });
}
