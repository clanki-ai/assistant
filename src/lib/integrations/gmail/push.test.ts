import { afterEach, describe, expect, it, vi } from "vitest";

import { decodeGmailPushNotification } from "./push-message.ts";
import { verifyGmailPushToken } from "./push.ts";

const mockEnv = vi.hoisted(() => ({
  GMAIL_PUBSUB_TOPIC: "",
  GMAIL_PUSH_VERIFICATION_TOKEN: undefined as string | undefined,
}));

vi.mock("cloudflare:workers", () => ({
  env: mockEnv,
}));

describe("verifyGmailPushToken", () => {
  afterEach(() => {
    mockEnv.GMAIL_PUBSUB_TOPIC = "";
    mockEnv.GMAIL_PUSH_VERIFICATION_TOKEN = undefined;
    vi.unstubAllEnvs();
  });

  it("rejects requests when push is configured without a verification token", () => {
    mockEnv.GMAIL_PUBSUB_TOPIC = "projects/example/topics/gmail-push";

    expect(
      verifyGmailPushToken(new Request("https://example.com/api/integrations/gmail/push")),
    ).toBe(false);
  });

  it("accepts matching token query params when push is configured", () => {
    mockEnv.GMAIL_PUBSUB_TOPIC = "projects/example/topics/gmail-push";
    mockEnv.GMAIL_PUSH_VERIFICATION_TOKEN = "secret-token";

    expect(
      verifyGmailPushToken(
        new Request("https://example.com/api/integrations/gmail/push?token=secret-token"),
      ),
    ).toBe(true);
    expect(
      verifyGmailPushToken(
        new Request("https://example.com/api/integrations/gmail/push?token=wrong-token"),
      ),
    ).toBe(false);
  });

  it("treats spaces in the token query param as plus signs", () => {
    mockEnv.GMAIL_PUBSUB_TOPIC = "projects/example/topics/gmail-push";
    mockEnv.GMAIL_PUSH_VERIFICATION_TOKEN = "abc+def/ghi=";

    expect(
      verifyGmailPushToken(
        new Request("https://example.com/api/integrations/gmail/push?token=abc+def/ghi="),
      ),
    ).toBe(true);
    expect(
      verifyGmailPushToken(
        new Request("https://example.com/api/integrations/gmail/push?token=abc def/ghi="),
      ),
    ).toBe(true);
  });

  it("allows requests when push is not configured", () => {
    expect(
      verifyGmailPushToken(new Request("https://example.com/api/integrations/gmail/push")),
    ).toBe(true);
  });
});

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
