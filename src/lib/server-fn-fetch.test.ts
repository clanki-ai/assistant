import { describe, expect, it, vi } from "vitest";

import { createTransientRetryFetch } from "#/lib/server-fn-fetch.ts";

describe("createTransientRetryFetch", () => {
  it("returns the base fetch unchanged when disabled", () => {
    const baseFetch = vi.fn<typeof fetch>();
    expect(createTransientRetryFetch(baseFetch, { enabled: false })).toBe(baseFetch);
  });

  it("retries transient fetch failures when enabled", async () => {
    const baseFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(new Response("ok"));

    const retryFetch = createTransientRetryFetch(baseFetch, {
      enabled: true,
      delayMs: 0,
    });

    await expect(retryFetch("/_serverFn/test")).resolves.toMatchObject({ status: 200 });
    expect(baseFetch).toHaveBeenCalledTimes(2);
  });

  it("retries Safari Load failed errors", async () => {
    const baseFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("Load failed"))
      .mockResolvedValue(new Response("ok"));

    const retryFetch = createTransientRetryFetch(baseFetch, {
      enabled: true,
      delayMs: 0,
    });

    await expect(retryFetch("/_serverFn/test")).resolves.toMatchObject({ status: 200 });
    expect(baseFetch).toHaveBeenCalledTimes(2);
  });

  it("rethrows non-transient errors immediately", async () => {
    const error = new Error("boom");
    const baseFetch = vi.fn<typeof fetch>().mockRejectedValue(error);
    const retryFetch = createTransientRetryFetch(baseFetch, { enabled: true });

    await expect(retryFetch("/_serverFn/test")).rejects.toBe(error);
    expect(baseFetch).toHaveBeenCalledTimes(1);
  });
});
