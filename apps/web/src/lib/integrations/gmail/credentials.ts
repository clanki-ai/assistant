import { and, eq } from "drizzle-orm";

import { account } from "#/db/auth-schema.ts";
import { getDb } from "#/db/index.ts";

import { AppError } from "#/lib/errors.ts";
import { parseUnknownOrNull } from "#/lib/zod/json.ts";
import type { IntegrationSettings } from "../settings.ts";
import { googleTokenErrorSchema, googleTokenResponseSchema } from "./schemas.ts";
import { accountHasGmailScope } from "./scopes.ts";
import { integrationErrorFromGoogleTokenRefresh } from "./token-refresh.ts";

type GoogleAccountRow = typeof account.$inferSelect;
type GoogleSettings = Pick<IntegrationSettings, "google">;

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

async function refreshGoogleAccessToken(
  googleAccount: GoogleAccountRow,
  { google }: GoogleSettings,
): Promise<string> {
  if (!google) {
    throw new AppError("Google OAuth is not configured on the server", "gmail_not_configured", 500);
  }

  if (!googleAccount.refreshToken) {
    throw new AppError(
      "Google account is missing a refresh token. Re-authorize Gmail access.",
      "gmail_not_authorized",
      409,
    );
  }

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: google.clientId,
      client_secret: google.clientSecret,
      refresh_token: googleAccount.refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!response.ok) {
    // Google may return a non-JSON error body.
    const body: unknown = await response.json().catch(() => null);
    const payload = parseUnknownOrNull(googleTokenErrorSchema, body);
    throw integrationErrorFromGoogleTokenRefresh(response.status, payload ?? undefined);
  }

  const body: unknown = await response.json().catch(() => null);
  const payload = parseUnknownOrNull(googleTokenResponseSchema, body);
  if (!payload) {
    throw new AppError(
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

export async function probeGoogleTokenHealth(
  userId: string,
  settings: GoogleSettings,
): Promise<GoogleTokenHealth> {
  const googleAccount = await getConnectedGoogleAccount(userId);
  if (!googleAccount) {
    return {
      ok: false,
      message: "Gmail is not authorized. Grant Gmail access with Google and try again.",
      code: "gmail_not_authorized",
    };
  }

  try {
    await getGoogleAccessToken(userId, settings);
    return { ok: true };
  } catch (error) {
    if (error instanceof AppError) {
      return { ok: false, message: error.message, code: error.code };
    }

    throw error;
  }
}

export async function getGoogleAccessToken(
  userId: string,
  settings: GoogleSettings,
): Promise<string> {
  const googleAccount = await getConnectedGoogleAccount(userId);
  if (!googleAccount) {
    throw new AppError(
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

  return refreshGoogleAccessToken(googleAccount, settings);
}
