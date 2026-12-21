import { describe, expect, it, vi } from "vitest";
import { OverpassClient } from "./overpass-client";

function jsonResponse(status: number, body: unknown = {}): Response {
  return new Response(JSON.stringify(body), { status });
}

describe("OverpassClient", () => {
  it("returns parsed JSON on success", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(200, { elements: [] }));
    const client = new OverpassClient({
      endpoint: "https://overpass.example/api",
      userAgent: "test",
      timeoutMs: 1000,
      fetchImpl,
    });

    const result = await client.query("query");
    expect(result).toEqual({ ok: true, value: { elements: [] } });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("retries once on a 429 and succeeds on the second attempt", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(429))
      .mockResolvedValueOnce(jsonResponse(200, { elements: [] }));
    const delayImpl = vi.fn().mockResolvedValue(undefined);
    const client = new OverpassClient({
      endpoint: "https://overpass.example/api",
      userAgent: "test",
      timeoutMs: 1000,
      fetchImpl,
      delayImpl,
    });

    const result = await client.query("query");
    expect(result).toEqual({ ok: true, value: { elements: [] } });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(delayImpl).toHaveBeenCalledTimes(1);
  });

  it("gives up after exhausting retries on repeated 429s", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(429));
    const delayImpl = vi.fn().mockResolvedValue(undefined);
    const client = new OverpassClient({
      endpoint: "https://overpass.example/api",
      userAgent: "test",
      timeoutMs: 1000,
      fetchImpl,
      delayImpl,
    });

    const result = await client.query("query");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.kind).toBe("upstream_rate_limited");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(delayImpl).toHaveBeenCalledTimes(1);
  });

  it("does not retry on a plain 500", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(500));
    const client = new OverpassClient({
      endpoint: "https://overpass.example/api",
      userAgent: "test",
      timeoutMs: 1000,
      fetchImpl,
    });

    const result = await client.query("query");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.kind).toBe("upstream_unavailable");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
