import { env } from "cloudflare:workers";

type GmailPushBindings = {
  GMAIL_PUBSUB_TOPIC?: string;
  GMAIL_PUSH_VERIFICATION_TOKEN?: string;
};

export function readGmailPushConfig() {
  const bindings = env as typeof env & GmailPushBindings;
  return {
    pubsubTopic:
      bindings.GMAIL_PUBSUB_TOPIC?.trim() || process.env.GMAIL_PUBSUB_TOPIC?.trim() || "",
    verificationToken:
      bindings.GMAIL_PUSH_VERIFICATION_TOKEN?.trim() ||
      process.env.GMAIL_PUSH_VERIFICATION_TOKEN?.trim() ||
      "",
  };
}

export function isGmailPushConfigured(): boolean {
  return readGmailPushConfig().pubsubTopic.length > 0;
}

export function verifyGmailPushToken(request: Request): boolean {
  const { verificationToken } = readGmailPushConfig();
  if (!verificationToken) {
    return true;
  }

  const url = new URL(request.url);
  return url.searchParams.get("token") === verificationToken;
}

export type { GmailPushNotification, PubSubPushBody } from "./push-message.ts";
export { decodeGmailPushNotification } from "./push-message.ts";
