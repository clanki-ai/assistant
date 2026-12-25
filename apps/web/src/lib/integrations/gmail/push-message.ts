import { parseUnknownOrNull } from "#/lib/zod/json.ts";

import { gmailPushPayloadSchema, pubSubPushBodySchema, type PubSubPushBody } from "./schemas.ts";

export type GmailPushNotification = {
  emailAddress: string;
  historyId: string;
};

export type { PubSubPushBody } from "./schemas.ts";

export function decodeGmailPushNotification(body: PubSubPushBody): GmailPushNotification | null {
  const encoded = body.message?.data;
  if (!encoded) {
    return null;
  }

  try {
    const decoded = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
    const payload: unknown = JSON.parse(decoded);
    const parsed = parseUnknownOrNull(gmailPushPayloadSchema, payload);
    if (!parsed) {
      return null;
    }

    return {
      emailAddress: parsed.emailAddress.trim().toLowerCase(),
      historyId: String(parsed.historyId),
    };
  } catch {
    return null;
  }
}

export function parsePubSubPushBody(value: unknown): PubSubPushBody | null {
  return parseUnknownOrNull(pubSubPushBodySchema, value);
}
