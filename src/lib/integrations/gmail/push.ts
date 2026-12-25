import { getConfig } from "#/config/index.ts";

export function isGmailPushConfigured(): boolean {
  const { pubsubTopic, verificationToken } = getConfig().gmailPush;
  return pubsubTopic !== undefined && verificationToken !== undefined;
}

export function verifyGmailPushToken(request: Request): boolean {
  const { verificationToken } = getConfig().gmailPush;
  if (!verificationToken) {
    return false;
  }

  const url = new URL(request.url);
  return url.searchParams.get("token") === verificationToken;
}

export type { GmailPushNotification, PubSubPushBody } from "./push-message.ts";
export { decodeGmailPushNotification } from "./push-message.ts";
export { parsePubSubPushBody } from "./push-message.ts";
