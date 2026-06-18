/// <reference types="@cloudflare/workers-types" />
/// <reference path="./worker-configuration.d.ts" />

interface ImportMetaEnv {
  readonly VITE_POSTHOG_PROJECT_TOKEN?: string;
  readonly VITE_POSTHOG_HOST?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Env {
  primary: D1Database;
  AI: Ai;
  GMAIL_PUBSUB_TOPIC: string;
  GMAIL_PUSH_VERIFICATION_TOKEN?: string;
  VITE_POSTHOG_HOST?: string;
  VITE_POSTHOG_PROJECT_TOKEN?: string;
}
