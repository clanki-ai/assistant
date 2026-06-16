import { env } from "cloudflare:workers";

type GmailSecretBindings = {
  GMAIL_PUSH_VERIFICATION_TOKEN?: string;
};

export function readGmailPushConfig() {
  const secrets = env as typeof env & GmailSecretBindings;
  return {
    pubsubTopic: env.GMAIL_PUBSUB_TOPIC.trim(),
    verificationToken:
      secrets.GMAIL_PUSH_VERIFICATION_TOKEN?.trim() ??
      process.env.GMAIL_PUSH_VERIFICATION_TOKEN?.trim() ??
      "",
  };
}

export function isGmailPushConfigured(): boolean {
  return readGmailPushConfig().pubsubTopic.length > 0;
}

export function verifyGmailPushToken(request: Request): boolean {
  const { pubsubTopic, verificationToken } = readGmailPushConfig();

  if (pubsubTopic.length > 0 && !verificationToken) {
    return false;
  }

  if (!verificationToken) {
    return true;
  }

  const url = new URL(request.url);
  return url.searchParams.get("token") === verificationToken;
}

export type { GmailPushNotification, PubSubPushBody } from "./push-message.ts";
export { decodeGmailPushNotification } from "./push-message.ts";
export { parsePubSubPushBody } from "./push-message.ts";
