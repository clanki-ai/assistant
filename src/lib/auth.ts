import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { env } from "cloudflare:workers";

import * as authSchema from "#/db/auth-schema.ts";
import { getDb } from "#/db/index.ts";
import { LOCAL_AUTH_URL, PRODUCTION_AUTH_URL, getAuthBaseUrlFromEnv } from "#/lib/auth-config.ts";

type AuthBindings = {
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
};

function readAuthConfig() {
  const bindings = env as typeof env & AuthBindings;
  const envUrl = bindings.BETTER_AUTH_URL ?? process.env.BETTER_AUTH_URL;

  return {
    secret: bindings.BETTER_AUTH_SECRET ?? process.env.BETTER_AUTH_SECRET ?? "",
    baseURL: getAuthBaseUrlFromEnv(envUrl),
    googleClientId: bindings.GOOGLE_CLIENT_ID ?? process.env.GOOGLE_CLIENT_ID ?? "",
    googleClientSecret: bindings.GOOGLE_CLIENT_SECRET ?? process.env.GOOGLE_CLIENT_SECRET ?? "",
  };
}

export function getAuth() {
  const config = readAuthConfig();

  return betterAuth({
    secret: config.secret,
    baseURL: config.baseURL,
    trustedOrigins: [LOCAL_AUTH_URL, PRODUCTION_AUTH_URL, "https://*.ruud-andriessen.workers.dev"],
    database: drizzleAdapter(getDb(), {
      provider: "sqlite",
      schema: authSchema,
    }),
    socialProviders: {
      google: {
        clientId: config.googleClientId,
        clientSecret: config.googleClientSecret,
        prompt: "select_account",
        accessType: "offline",
      },
    },
    plugins: [tanstackStartCookies()],
  });
}
