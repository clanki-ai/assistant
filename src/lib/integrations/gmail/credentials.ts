import { and, eq } from "drizzle-orm";
import { env } from "cloudflare:workers";

import { account } from "#/db/auth-schema.ts";
import { getDb } from "#/db/index.ts";

import { IntegrationError } from "../errors.ts";
import { accountHasGmailScope } from "./scopes.ts";
import { integrationErrorFromGoogleTokenRefresh } from "./token-refresh.ts";

type GoogleAuthBindings = {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
};

type GoogleAccountRow = typeof account.$inferSelect;

function readEnvVar(name: string): string | undefined {
  return process.env[name];
}

function readGoogleOAuthConfig() {
  const bindings = env as typeof env & GoogleAuthBindings;
  return {
    clientId: readEnvVar("GOOGLE_CLIENT_ID") ?? bindings.GOOGLE_CLIENT_ID,
    clientSecret: readEnvVar("GOOGLE_CLIENT_SECRET") ?? bindings.GOOGLE_CLIENT_SECRET ?? "",
  };
}

export async function getUserGoogleAccount(userId: string): Promise<GoogleAccountRow | null> {
  const db = getDb();
  const rows = await db
    .select()
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, "google")))
    .limit(1);

  return rows.at(0) ?? null;
}

export async function getConnectedGoogleAccount(userId: string): Promise<GoogleAccountRow | null> {
  const googleAccount = await getUserGoogleAccount(userId);
  if (!googleAccount || !accountHasGmailScope(googleAccount.scope)) {
    return null;
  }

  return googleAccount;
}

async function refreshGoogleAccessToken(googleAccount: GoogleAccountRow): Promise<string> {
  const { clientId, clientSecret } = readGoogleOAuthConfig();
  if (clientSecret === "") {
    throw new IntegrationError(
      "Google OAuth is not configured on the server",
      "gmail_not_configured",
      500,
    );
  }

  if (!googleAccount.refreshToken) {
    throw new IntegrationError(
      "Google account is missing a refresh token. Re-authorize Gmail access.",
      "gmail_not_authorized",
      409,
    );
  }

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: googleAccount.refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!response.ok) {
    let payload = {};
    try {
      payload = await response.json();
    } catch {
      // Google may return a non-JSON error body.
    }

    throw integrationErrorFromGoogleTokenRefresh(response.status, payload);
  }

  const payload: { access_token?: string; expires_in?: number } = await response.json();
  if (!payload.access_token) {
    throw new IntegrationError(
      "Google token refresh returned no access token",
      "gmail_token_refresh_failed",
      502,
    );
  }

  const db = getDb();
  const expiresAt =
    typeof payload.expires_in === "number"
      ? new Date(Date.now() + payload.expires_in * 1000)
      : null;

  await db
    .update(account)
    .set({
      accessToken: payload.access_token,
      accessTokenExpiresAt: expiresAt,
    })
    .where(eq(account.id, googleAccount.id));

  return payload.access_token;
}

export type GoogleTokenHealth = { ok: true } | { ok: false; message: string; code: string };

export async function probeGoogleTokenHealth(userId: string): Promise<GoogleTokenHealth> {
  const googleAccount = await getConnectedGoogleAccount(userId);
  if (!googleAccount) {
    return {
      ok: false,
      message: "Gmail is not authorized. Grant Gmail access with Google and try again.",
      code: "gmail_not_authorized",
    };
  }

  try {
    await getGoogleAccessToken(userId);
    return { ok: true };
  } catch (error) {
    if (error instanceof IntegrationError) {
      return { ok: false, message: error.message, code: error.code };
    }

    throw error;
  }
}

export async function getGoogleAccessToken(userId: string): Promise<string> {
  const googleAccount = await getConnectedGoogleAccount(userId);
  if (!googleAccount) {
    throw new IntegrationError(
      "Gmail is not authorized. Grant Gmail access with Google and try again.",
      "gmail_not_authorized",
      409,
    );
  }

  const expiresAt = googleAccount.accessTokenExpiresAt;
  const isExpired = expiresAt ? expiresAt.getTime() <= Date.now() + 60_000 : false;

  if (googleAccount.accessToken && !isExpired) {
    return googleAccount.accessToken;
  }

  return refreshGoogleAccessToken(googleAccount);
}
