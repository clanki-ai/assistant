import { describe, expect, it } from "vitest";

import { verifyGmailPushToken } from "./push.ts";

describe("verifyGmailPushToken", () => {
  it("accepts requests when no verification token is configured", () => {
    const previous = process.env.GMAIL_PUSH_VERIFICATION_TOKEN;
    delete process.env.GMAIL_PUSH_VERIFICATION_TOKEN;

    expect(
      verifyGmailPushToken(new Request("https://example.com/api/integrations/gmail/push")),
    ).toBe(true);

    if (previous) {
      process.env.GMAIL_PUSH_VERIFICATION_TOKEN = previous;
    }
  });

  it("requires a matching token when configured", () => {
    const previous = process.env.GMAIL_PUSH_VERIFICATION_TOKEN;
    process.env.GMAIL_PUSH_VERIFICATION_TOKEN = "secret-token";

    expect(
      verifyGmailPushToken(
        new Request("https://example.com/api/integrations/gmail/push?token=secret-token"),
      ),
    ).toBe(true);
    expect(
      verifyGmailPushToken(
        new Request("https://example.com/api/integrations/gmail/push?token=wrong"),
      ),
    ).toBe(false);

    if (previous) {
      process.env.GMAIL_PUSH_VERIFICATION_TOKEN = previous;
    } else {
      delete process.env.GMAIL_PUSH_VERIFICATION_TOKEN;
    }
  });
});
