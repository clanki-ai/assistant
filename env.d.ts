/// <reference types="@cloudflare/workers-types" />
/// <reference path="./worker-configuration.d.ts" />

interface Env {
  primary: D1Database;
  AI: Ai;
  GMAIL_PUBSUB_TOPIC: string;
  GMAIL_PUSH_VERIFICATION_TOKEN?: string;
}
