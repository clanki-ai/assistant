import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { tanstackStartCookies } from "better-auth/tanstack-start";

import { getConfig, resolveAuthSecret, type AppConfig } from "#/config/index.ts";
import * as authSchema from "#/db/auth-schema.ts";
import { getDb, type Database } from "#/db/index.ts";
import { CLIENT_IP_HEADER } from "#/lib/request-guard.ts";

type AuthOptions = {
  db: Database;
  secret: string;
  baseUrl: string;
  trustedOrigins: string[];
  google: AppConfig["google"];
};

export async function hasAccount(db: Database): Promise<boolean> {
  const users = await db.select({ id: authSchema.user.id }).from(authSchema.user).limit(1);
  return users.length > 0;
}

export function createAuth({ db, secret, baseUrl, trustedOrigins, google }: AuthOptions) {
  return betterAuth({
    secret,
    baseURL: baseUrl,
    trustedOrigins,
    database: drizzleAdapter(db, { provider: "sqlite", schema: authSchema }),
    emailAndPassword: { enabled: true },
    socialProviders: google
      ? {
          google: {
            clientId: google.clientId,
            clientSecret: google.clientSecret,
            prompt: "select_account",
            accessType: "offline",
          },
        }
      : {},
    // Pages check the session at every navigation. The limit only resets after a pause of ten seconds,
    // so ordinary use would reach it.
    rateLimit: { customRules: { "/get-session": false } },
    advanced: { ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] } },
    account: {
      // The Gmail account being connected may differ from the sign-in email.
      // This only affects linking started by the signed-in user.
      accountLinking: { allowDifferentEmails: true },
    },
    databaseHooks: {
      user: {
        create: {
          // Every account can see all entity data, so only the first person to open
          // the app gets one, whichever way they sign up. A trigger in the database
          // enforces the same rule for simultaneous sign-ups.
          before: async () => {
            if (await hasAccount(db)) {
              throw new APIError("FORBIDDEN", {
                code: "SIGN_UP_CLOSED",
                message: "This app already has an account. Sign in instead.",
              });
            }
          },
        },
      },
    },
    plugins: [tanstackStartCookies()],
  });
}

let auth: ReturnType<typeof createAuth> | undefined;

export function getAuth() {
  if (!auth) {
    const config = getConfig();
    auth = createAuth({
      db: getDb(),
      secret: resolveAuthSecret(config),
      baseUrl: config.auth.baseUrl,
      trustedOrigins: config.auth.trustedOrigins,
      google: config.google,
    });
  }
  return auth;
}
