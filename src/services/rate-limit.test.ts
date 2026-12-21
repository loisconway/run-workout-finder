import { describe, expect, it } from "vitest";
import { RateLimiter, clientKeyFromRequest } from "./rate-limit";

describe("RateLimiter", () => {
  it("allows up to max requests per window", () => {
    const limiter = new RateLimiter(2, 60);
    expect(limiter.take("a").allowed).toBe(true);
    expect(limiter.take("a").allowed).toBe(true);
    expect(limiter.take("a").allowed).toBe(false);
  });

  it("tracks keys independently", () => {
    const limiter = new RateLimiter(1, 60);
    expect(limiter.take("a").allowed).toBe(true);
    expect(limiter.take("b").allowed).toBe(true);
    expect(limiter.take("a").allowed).toBe(false);
  });

  it("resets the window using the injected clock", () => {
    let now = 0;
    const limiter = new RateLimiter(1, 60, () => now);
    expect(limiter.take("a").allowed).toBe(true);
    expect(limiter.take("a").allowed).toBe(false);
    now += 60_000;
    expect(limiter.take("a").allowed).toBe(true);
  });

  it("reports seconds until the window resets when blocked", () => {
    let now = 0;
    const limiter = new RateLimiter(1, 60, () => now);
    limiter.take("a");
    now += 10_000;
    expect(limiter.take("a")).toEqual({ allowed: false, retryAfterSeconds: 50 });
  });
});

describe("clientKeyFromRequest", () => {
  it("uses the first x-forwarded-for entry", () => {
    const req = new Request("http://localhost", {
      headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" },
    });
    expect(clientKeyFromRequest(req)).toBe("1.2.3.4");
  });

  it("falls back to x-real-ip, then unknown", () => {
    expect(clientKeyFromRequest(new Request("http://localhost"))).toBe("unknown");
    expect(
      clientKeyFromRequest(
        new Request("http://localhost", { headers: { "x-real-ip": "9.9.9.9" } }),
      ),
    ).toBe("9.9.9.9");
  });
});
