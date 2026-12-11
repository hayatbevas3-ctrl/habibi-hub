export const STORY_TTL_MS = 24 * 60 * 60 * 1000;

export interface ExpirableStoryLike {
  createdAt?: unknown;
  expiresAt?: unknown;
}

/**
 * Normalizes Firestore Timestamps, serialized timestamps, Date objects,
 * epoch milliseconds/seconds, or ISO date strings into epoch milliseconds.
 * Returns 0 when absent or unparseable (e.g. optimistic serverTimestamp()).
 */
export function getStoryTimestampMs(val: unknown): number {
  if (val == null) return 0;
  if (typeof val === 'number') {
    if (!Number.isFinite(val) || val <= 0) return 0;
    return val < 1e12 ? Math.round(val * 1000) : val;
  }
  if (val instanceof Date) {
    const ms = val.getTime();
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return 0;
    if (/^\d+$/.test(trimmed)) {
      return getStoryTimestampMs(Number(trimmed));
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  if (typeof val === 'object') {
    const obj = val as {
      toMillis?: () => number;
      toDate?: () => Date;
      seconds?: number;
      _seconds?: number;
      nanoseconds?: number;
      _nanoseconds?: number;
    };
    if (typeof obj.toMillis === 'function') {
      try {
        const ms = obj.toMillis();
        return Number.isFinite(ms) && ms > 0 ? ms : 0;
      } catch {
        return 0;
      }
    }
    if (typeof obj.toDate === 'function') {
      try {
        const ms = obj.toDate().getTime();
        return Number.isFinite(ms) && ms > 0 ? ms : 0;
      } catch {
        return 0;
      }
    }
    const secs = typeof obj.seconds === 'number' ? obj.seconds : obj._seconds;
    if (typeof secs === 'number' && Number.isFinite(secs) && secs > 0) {
      const nanos = typeof obj.nanoseconds === 'number' ? obj.nanoseconds : (obj._nanoseconds ?? 0);
      return Math.round(secs * 1000 + (Number.isFinite(nanos) ? nanos / 1e6 : 0));
    }
  }
  return 0;
}

export function getStoryCreatedMs(val: unknown): number {
  return getStoryTimestampMs(val);
}

/**
 * Returns the expiration timestamp in epoch milliseconds.
 * Stories with neither expiresAt nor createdAt resolved yet (local optimistic
 * Firestore serverTimestamp writes) are treated as freshly posted (+24h).
 */
export function getStoryExpiresMs(
  story: ExpirableStoryLike | null | undefined,
  fallbackNowMs: number = Date.now()
): number {
  if (!story) return 0;
  const explicitExpiry = getStoryTimestampMs(story.expiresAt);
  if (explicitExpiry > 0) return explicitExpiry;
  const createdMs = getStoryTimestampMs(story.createdAt);
  if (createdMs > 0) return createdMs + STORY_TTL_MS;
  return fallbackNowMs + STORY_TTL_MS;
}

export function isStoryExpired(
  story: ExpirableStoryLike | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!story) return true;
  const expiresMs = getStoryExpiresMs(story, nowMs);
  return expiresMs > 0 && nowMs >= expiresMs;
}

export function formatStoryTimeRemaining(
  story: ExpirableStoryLike | null | undefined,
  nowMs: number = Date.now()
): string {
  const remainingMs = getStoryExpiresMs(story, nowMs) - nowMs;
  if (remainingMs <= 0) return 'Expired';
  if (remainingMs < 60_000) return '<1m left';
  if (remainingMs < 60 * 60 * 1000) {
    return `${Math.ceil(remainingMs / 60_000)}m left`;
  }
  const hours = Math.max(1, Math.min(24, Math.ceil(remainingMs / (60 * 60 * 1000))));
  return `${hours}h left`;
}
