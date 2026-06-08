/// <reference types="@cloudflare/workers-types" />
/// <reference path="./worker-configuration.d.ts" />

interface Env {
  primary: D1Database;
  AI: Ai;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  SESSION_SECRET?: string;
  APP_ORIGIN?: string;
  AUTH_ORIGIN?: string;
  ALLOWED_RETURN_ORIGIN_SUFFIXES?: string;
}
