import { getConfig } from "@/config/env";

export interface RateLimitResult {
  allowed: boolean;
  /** Seconds the caller should wait before retrying. 0 when allowed. */
  retryAfterSeconds: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Fixed-window request limiter, keyed by caller (typically IP). Process-local
 * — like `MemoryGeoCache`, it resets on every serverless cold start and is not
 * shared across instances, so it's a floor against accidental hammering and
 * runaway client loops, not a substitute for a shared limiter (CDN/WAF, or a
 * Redis-backed one) in front of a multi-instance deployment.
 */
export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  constructor(
    private readonly max: number,
    private readonly windowSeconds: number,
    private readonly now: () => number = () => Date.now(),
  ) {}

  take(key: string): RateLimitResult {
    const now = this.now();
    const bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + this.windowSeconds * 1000 });
      return { allowed: true, retryAfterSeconds: 0 };
    }
    if (bucket.count >= this.max) {
      return { allowed: false, retryAfterSeconds: Math.ceil((bucket.resetAt - now) / 1000) };
    }
    bucket.count++;
    return { allowed: true, retryAfterSeconds: 0 };
  }

  /** Test / diagnostics helper. */
  size(): number {
    return this.buckets.size;
  }
}

/** Best-effort caller identity from proxy headers. Never throws. */
export function clientKeyFromRequest(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}

let sessionLimiter: RateLimiter | undefined;
let geocodeLimiter: RateLimiter | undefined;
let savedSessionsLimiter: RateLimiter | undefined;

export function getSessionRateLimiter(): RateLimiter {
  if (!sessionLimiter) {
    const cfg = getConfig().rateLimit;
    sessionLimiter = new RateLimiter(cfg.sessionMax, cfg.sessionWindowSeconds);
  }
  return sessionLimiter;
}

export function getGeocodeRateLimiter(): RateLimiter {
  if (!geocodeLimiter) {
    const cfg = getConfig().rateLimit;
    geocodeLimiter = new RateLimiter(cfg.geocodeMax, cfg.geocodeWindowSeconds);
  }
  return geocodeLimiter;
}

export function getSavedSessionsRateLimiter(): RateLimiter {
  if (!savedSessionsLimiter) {
    const cfg = getConfig().rateLimit;
    savedSessionsLimiter = new RateLimiter(cfg.savedSessionsMax, cfg.savedSessionsWindowSeconds);
  }
  return savedSessionsLimiter;
}
