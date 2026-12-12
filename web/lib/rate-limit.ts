import { createHash } from "node:crypto";
import { logEvent } from "@/lib/log";

/**
 * Request limits for the API routes.
 *
 * With UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN set, counters live in
 * Redis and hold across every serverless instance. Without them, or if Redis
 * doesn't answer, each instance counts on its own: still friction, not a
 * guarantee.
 */

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimitStore {
  hit(key: string, windowMs: number, max: number): Promise<RateLimitDecision>;
}

export class InMemoryStore implements RateLimitStore {
  private buckets = new Map<string, { count: number; resetAt: number }>();

  async hit(key: string, windowMs: number, max: number): Promise<RateLimitDecision> {
    const now = Date.now();
    // Opportunistic pruning keeps the map from growing unbounded.
    if (this.buckets.size > 10_000) {
      for (const [k, bucket] of this.buckets) {
        if (bucket.resetAt <= now) this.buckets.delete(k);
      }
    }
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      this.buckets.set(key, bucket);
    }
    bucket.count += 1;
    return decide(bucket.count, max, bucket.resetAt - now);
  }
}

function decide(count: number, max: number, ttlMs: number): RateLimitDecision {
  const allowed = count <= max;
  return {
    allowed,
    remaining: Math.max(0, max - count),
    retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil(ttlMs / 1000)),
  };
}

/** Upstash Redis over its REST API. Falls back to memory when it fails. */
export class UpstashStore implements RateLimitStore {
  private fallback = new InMemoryStore();

  constructor(
    private url: string,
    private token: string
  ) {}

  async hit(key: string, windowMs: number, max: number): Promise<RateLimitDecision> {
    try {
      const response = await fetch(`${this.url}/multi-exec`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.token}` },
        body: JSON.stringify([
          ["INCR", key],
          ["PEXPIRE", key, windowMs, "NX"],
          ["PTTL", key],
        ]),
        cache: "no-store",
        signal: AbortSignal.timeout(1500),
      });
      if (!response.ok) throw new Error(`upstash status ${response.status}`);
      const [incr, , ttl] = (await response.json()) as { result: number }[];
      return decide(incr.result, max, ttl.result);
    } catch (error) {
      logEvent("rate-limit", { error: error instanceof Error ? error.name : "unknown" });
      return this.fallback.hit(key, windowMs, max);
    }
  }
}

const { UPSTASH_REDIS_REST_URL: url, UPSTASH_REDIS_REST_TOKEN: token } = process.env;
const sharedStore: RateLimitStore =
  url && token ? new UpstashStore(url, token) : new InMemoryStore();

export interface RateLimiter {
  check(req: Request): Promise<RateLimitDecision>;
  limit: number;
}

interface LimiterOptions {
  windowMs: number;
  max: number;
  keyPrefix: string;
  store?: RateLimitStore;
}

export function createRateLimiter({
  windowMs,
  max,
  keyPrefix,
  store = sharedStore,
}: LimiterOptions): RateLimiter {
  return {
    limit: max,
    check: (req) => store.hit(`${keyPrefix}:${clientKey(req)}`, windowMs, max),
  };
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * Checks every call that costs money: per person per minute, per person per
 * day, then everybody per day. Returns the response to send, or null to go on.
 * The daily total is last, so blocked requests don't use it up.
 */
export async function llmLimit(
  req: Request,
  route: string,
  { perMinute, perDay }: { perMinute: number; perDay: number },
  store: RateLimitStore = sharedStore
): Promise<Response | null> {
  const key = clientKey(req);
  const minute = await store.hit(`${route}:min:${key}`, MINUTE_MS, perMinute);
  if (!minute.allowed) return tooManyRequests(minute, perMinute);
  const day = await store.hit(`${route}:day:${key}`, DAY_MS, perDay);
  if (!day.allowed) return tooManyRequests(day, perDay);
  const ceiling = Number(process.env.LLM_DAILY_CALLS ?? 2000);
  const all = await store.hit("llm:day", DAY_MS, ceiling);
  if (!all.allowed) {
    logEvent(route, { blocked: "daily_ceiling" });
    return Response.json(
      { error: "O assistente atingiu o limite de hoje. O ranking continua funcionando." },
      { status: 503, headers: { "Retry-After": String(all.retryAfterSeconds) } }
    );
  }
  return null;
}

export function getClientIp(req: Request): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "unknown"
  );
}

/** Counters are kept under a hash, so no IP address is stored. */
function clientKey(req: Request): string {
  return createHash("sha256").update(getClientIp(req)).digest("hex").slice(0, 24);
}

/** Standard 429 with Retry-After / X-RateLimit headers. */
export function tooManyRequests(decision: RateLimitDecision, limit: number): Response {
  return Response.json(
    { error: "Muitas requisições. Tente novamente em instantes." },
    {
      status: 429,
      headers: {
        "Retry-After": String(Math.max(1, decision.retryAfterSeconds)),
        "X-RateLimit-Limit": String(limit),
        "X-RateLimit-Remaining": String(decision.remaining),
      },
    }
  );
}
