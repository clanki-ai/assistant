import { describe, expect, it } from "vitest";

import { shouldBootstrapGmailSync } from "./sync-policy.ts";

describe("shouldBootstrapGmailSync", () => {
  it("bootstraps only when no sync cursor exists", () => {
    expect(shouldBootstrapGmailSync(null)).toBe(true);
    expect(shouldBootstrapGmailSync("7199106")).toBe(false);
  });
});
