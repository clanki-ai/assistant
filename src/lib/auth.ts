import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { env } from "cloudflare:workers";

import * as authSchema from "#/db/auth-schema.ts";
import { getDb } from "#/db/index.ts";

type AuthBindings = {
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
};

function readAuthConfig() {
  const bindings = env as typeof env & AuthBindings;

  return {
    secret: bindings.BETTER_AUTH_SECRET ?? process.env.BETTER_AUTH_SECRET ?? "",
    baseURL: bindings.BETTER_AUTH_URL ?? process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
    googleClientId: bindings.GOOGLE_CLIENT_ID ?? process.env.GOOGLE_CLIENT_ID ?? "",
    googleClientSecret: bindings.GOOGLE_CLIENT_SECRET ?? process.env.GOOGLE_CLIENT_SECRET ?? "",
  };
}

export function getAuth() {
  const config = readAuthConfig();

  return betterAuth({
    secret: config.secret,
    baseURL: config.baseURL,
    database: drizzleAdapter(getDb(), {
      provider: "sqlite",
      schema: authSchema,
    }),
    socialProviders: {
      google: {
        clientId: config.googleClientId,
        clientSecret: config.googleClientSecret,
        prompt: "select_account",
      },
    },
    plugins: [tanstackStartCookies()],
  });
}
