import type { EventHint } from "@sentry/react";
import { describe, expect, it } from "vitest";

import { shouldDropSentryEvent } from "#/lib/sentry/before-send.ts";

describe("shouldDropSentryEvent", () => {
  it("drops transient fetch failures in development", () => {
    const hint = { originalException: new TypeError("Failed to fetch") } satisfies EventHint;

    expect(shouldDropSentryEvent(hint)).toBe(import.meta.env.DEV);
  });

  it("keeps other errors", () => {
    const hint = { originalException: new Error("boom") } satisfies EventHint;

    expect(shouldDropSentryEvent(hint)).toBe(false);
  });
});
