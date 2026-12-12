import { afterEach, describe, expect, it, vi } from "vitest";
import { createRateLimiter, InMemoryStore, llmLimit, UpstashStore } from "@/lib/rate-limit";

const from = (ip: string) =>
  new Request("http://localhost/api", { headers: { "x-forwarded-for": ip } });
const LIMITS = { perMinute: 2, perDay: 3 };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("llmLimit", () => {
  it("blocks one person by minute, then by day, without touching others", async () => {
    vi.useFakeTimers();
    const store = new InMemoryStore();
    const call = (ip: string) => llmLimit(from(ip), "chat", LIMITS, store);
    expect(await call("1.1.1.1")).toBeNull();
    expect(await call("1.1.1.1")).toBeNull();
    const blocked = await call("1.1.1.1");
    expect(blocked?.status).toBe(429);
    expect(Number(blocked?.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(await call("2.2.2.2")).toBeNull();

    vi.advanceTimersByTime(61_000);
    expect(await call("1.1.1.1")).toBeNull();
    expect((await call("1.1.1.1"))?.status).toBe(429);
  });

  it("pauses the LLM for everybody at the daily ceiling", async () => {
    vi.stubEnv("LLM_DAILY_CALLS", "2");
    const store = new InMemoryStore();
    const call = (ip: string) => llmLimit(from(ip), "habits", LIMITS, store);
    expect(await call("1.1.1.1")).toBeNull();
    expect(await call("2.2.2.2")).toBeNull();
    expect((await call("3.3.3.3"))?.status).toBe(503);
  });
});

describe("UpstashStore", () => {
  it("counts in Redis and never sends the IP", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json([{ result: 3 }, { result: 0 }, { result: 30_000 }])
    );
    vi.stubGlobal("fetch", fetchMock);
    const limiter = createRateLimiter({
      windowMs: 60_000,
      max: 2,
      keyPrefix: "x",
      store: new UpstashStore("https://redis.test", "token"),
    });
    expect(await limiter.check(from("9.8.7.6"))).toEqual({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 30,
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://redis.test/multi-exec");
    expect(String(init.body)).not.toContain("9.8.7.6");
  });

  it("keeps limiting in memory when Redis is down", async () => {
    vi.stubGlobal("fetch", async () => new Response(null, { status: 500 }));
    const store = new UpstashStore("https://redis.test", "token");
    expect((await store.hit("k", 60_000, 1)).allowed).toBe(true);
    expect((await store.hit("k", 60_000, 1)).allowed).toBe(false);
  });
});
