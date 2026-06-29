import { describe, expect, it } from "vitest";

import { isTransientFetchError } from "#/lib/transient-fetch-error.ts";

describe("isTransientFetchError", () => {
  it("matches browser network failures", () => {
    expect(isTransientFetchError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isTransientFetchError(new TypeError("Load failed"))).toBe(true);
  });

  it("ignores other errors", () => {
    expect(isTransientFetchError(new Error("Failed to fetch"))).toBe(false);
    expect(
      isTransientFetchError(new TypeError("NetworkError when attempting to fetch resource.")),
    ).toBe(false);
    expect(isTransientFetchError("Failed to fetch")).toBe(false);
  });
});
