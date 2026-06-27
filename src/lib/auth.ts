import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { env } from "cloudflare:workers";

import * as authSchema from "#/db/auth-schema.ts";
import { getDb } from "#/db/index.ts";
import {
  CROSS_SUBDOMAIN_COOKIE_DOMAIN,
  LOCAL_AUTH_URL,
  PRODUCTION_AUTH_URL,
  getAuthBaseUrlFromEnv,
  shouldEnableCrossSubdomainCookies,
} from "#/lib/auth-config.ts";
import { isDevAuthEnabled } from "#/lib/dev-auth.ts";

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
    // Local-only password sign-in so contributors can log in without Google
    // OAuth credentials. Stripped from production builds via isDevAuthEnabled().
    ...(isDevAuthEnabled() ? { emailAndPassword: { enabled: true } } : {}),
    socialProviders: {
      google: {
        clientId: config.googleClientId,
        clientSecret: config.googleClientSecret,
        prompt: "select_account",
        accessType: "offline",
      },
    },
    // Cross-subdomain cookies are required for preview hosts but break on
    // localhost (the Domain attribute is rejected), so only enable them when the
    // auth base URL is an actual workers.dev host.
    ...(shouldEnableCrossSubdomainCookies(config.baseURL)
      ? {
          advanced: {
            crossSubDomainCookies: {
              enabled: true,
              domain: CROSS_SUBDOMAIN_COOKIE_DOMAIN,
            },
          },
        }
      : {}),
    plugins: [tanstackStartCookies()],
  });
}
