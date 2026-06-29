import type { EventHint } from "@sentry/react";
import { describe, expect, it } from "vitest";

import { shouldDropSentryEvent } from "#/lib/sentry/before-send.ts";

describe("shouldDropSentryEvent", () => {
  it("drops transient fetch failures", () => {
    expect(
      shouldDropSentryEvent({
        originalException: new TypeError("Failed to fetch"),
      } satisfies EventHint),
    ).toBe(true);
    expect(
      shouldDropSentryEvent({
        originalException: new TypeError("Load failed"),
      } satisfies EventHint),
    ).toBe(true);
  });

  it("keeps other errors", () => {
    const hint = { originalException: new Error("boom") } satisfies EventHint;

    expect(shouldDropSentryEvent(hint)).toBe(false);
  });
});
