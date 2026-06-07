/// <reference types="@cloudflare/workers-types" />
/// <reference path="./worker-configuration.d.ts" />

interface Env {
  primary: D1Database;
  AI: Ai;
}
