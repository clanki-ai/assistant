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

function readEnvVar(name: string): string | undefined {
  return process.env[name];
}

function readAuthConfig() {
  const bindings = env as typeof env & AuthBindings;

  return {
    secret: readEnvVar("BETTER_AUTH_SECRET") ?? bindings.BETTER_AUTH_SECRET ?? "",
    baseURL: getAuthBaseUrlFromEnv(readEnvVar("BETTER_AUTH_URL") ?? bindings.BETTER_AUTH_URL),
    googleClientId: readEnvVar("GOOGLE_CLIENT_ID") ?? bindings.GOOGLE_CLIENT_ID,
    googleClientSecret: readEnvVar("GOOGLE_CLIENT_SECRET") ?? bindings.GOOGLE_CLIENT_SECRET ?? "",
  };
}

function createAuthInstance() {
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
    advanced: {
      crossSubDomainCookies: {
        enabled: true,
        domain: "ruud-andriessen.workers.dev",
      },
    },
    plugins: [tanstackStartCookies()],
  });
}

let authInstance: ReturnType<typeof createAuthInstance> | undefined;

export function getAuth() {
  authInstance ??= createAuthInstance();
  return authInstance;
}
