import type { IntegrationSettings } from "../settings.ts";

type GmailPushSettings = Pick<IntegrationSettings, "gmailPush">;

export function isGmailPushConfigured({ gmailPush }: GmailPushSettings): boolean {
  const { pubsubTopic, verificationToken } = gmailPush;
  return pubsubTopic !== undefined && verificationToken !== undefined;
}

export function verifyGmailPushToken(request: Request, { gmailPush }: GmailPushSettings): boolean {
  const { verificationToken } = gmailPush;
  if (!verificationToken) {
    return false;
  }

  const url = new URL(request.url);
  return url.searchParams.get("token") === verificationToken;
}

export type { GmailPushNotification, PubSubPushBody } from "./push-message.ts";
export { decodeGmailPushNotification } from "./push-message.ts";
export { parsePubSubPushBody } from "./push-message.ts";
