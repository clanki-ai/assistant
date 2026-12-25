import { describe, expect, it } from "vite-plus/test";

import { decodeGmailPushNotification } from "./push-message.ts";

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
