import { describe, expect, it } from "vitest";

import { decodeGmailPushNotification } from "./push-message.ts";
import { verifyGmailPushTokenWithConfig } from "./push-verification.ts";

describe("decodeGmailPushNotification", () => {
  it("decodes a Pub/Sub push payload into a Gmail notification", () => {
    const payload = JSON.stringify({
      emailAddress: "Ada.Lovelace@example.com",
      historyId: 12345,
    });
    const data = btoa(payload);

    expect(
      decodeGmailPushNotification({
        message: { data },
      }),
    ).toEqual({
      emailAddress: "ada.lovelace@example.com",
      historyId: "12345",
    });
  });

  it("returns null for invalid payloads", () => {
    expect(decodeGmailPushNotification({})).toBeNull();
    expect(
      decodeGmailPushNotification({
        message: { data: btoa(JSON.stringify({ emailAddress: "a@b.com" })) },
      }),
    ).toBeNull();
  });
});

describe("verifyGmailPushTokenWithConfig", () => {
  it("rejects requests when push is configured without a verification token", () => {
    const request = new Request("https://example.com/api/integrations/gmail/push");

    expect(
      verifyGmailPushTokenWithConfig(request, {
        pubsubTopic: "projects/example/topics/gmail-push",
        verificationToken: "",
      }),
    ).toBe(false);
  });

  it("allows requests without a token when push is not configured", () => {
    const request = new Request("https://example.com/api/integrations/gmail/push");

    expect(
      verifyGmailPushTokenWithConfig(request, {
        pubsubTopic: "",
        verificationToken: "",
      }),
    ).toBe(true);
  });

  it("requires the token query param when a verification token is configured", () => {
    const config = {
      pubsubTopic: "projects/example/topics/gmail-push",
      verificationToken: "secret-token",
    };

    expect(
      verifyGmailPushTokenWithConfig(
        new Request("https://example.com/api/integrations/gmail/push"),
        config,
      ),
    ).toBe(false);

    expect(
      verifyGmailPushTokenWithConfig(
        new Request("https://example.com/api/integrations/gmail/push?token=wrong"),
        config,
      ),
    ).toBe(false);

    expect(
      verifyGmailPushTokenWithConfig(
        new Request("https://example.com/api/integrations/gmail/push?token=secret-token"),
        config,
      ),
    ).toBe(true);
  });
});
