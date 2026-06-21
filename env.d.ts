/// <reference types="@cloudflare/workers-types" />
/// <reference path="./worker-configuration.d.ts" />

interface ImportMetaEnv {
  readonly VITE_SENTRY_DSN?: string;
  readonly VITE_SENTRY_TRACES_SAMPLE_RATE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Env {
  primary: D1Database;
  AI: Ai;
  GMAIL_PUBSUB_TOPIC: string;
  GMAIL_PUSH_VERIFICATION_TOKEN?: string;
  SENTRY_DSN?: string;
  SENTRY_TRACES_SAMPLE_RATE?: string;
  VITE_SENTRY_DSN?: string;
  VITE_SENTRY_TRACES_SAMPLE_RATE?: string;
}
