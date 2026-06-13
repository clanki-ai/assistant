import { describe, expect, it } from "vitest";

import { accountHasGmailScope, GMAIL_READONLY_SCOPE } from "./scopes.ts";

describe("accountHasGmailScope", () => {
  it("detects gmail.readonly in stored scope strings", () => {
    expect(accountHasGmailScope(`openid,email,profile,${GMAIL_READONLY_SCOPE}`)).toBe(true);
    expect(accountHasGmailScope("openid,email,profile")).toBe(false);
  });
});
