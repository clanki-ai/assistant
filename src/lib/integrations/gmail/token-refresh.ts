import { AppError } from "#/lib/errors.ts";

export type GoogleTokenErrorPayload = {
  error?: string;
  error_description?: string;
};

export function integrationErrorFromGoogleTokenRefresh(
  responseStatus: number,
  payload: GoogleTokenErrorPayload = {},
): AppError {
  const oauthError = payload.error ?? "";

  if (oauthError === "invalid_grant" || oauthError === "invalid_scope") {
    return new AppError(
      payload.error_description ??
        "Google refresh token is no longer valid. Re-authorize Gmail access.",
      "gmail_not_authorized",
      409,
    );
  }

  if (oauthError === "invalid_client" || oauthError === "unauthorized_client") {
    return new AppError(
      payload.error_description ?? "Google OAuth client configuration is invalid.",
      "gmail_not_configured",
      500,
    );
  }

  if (responseStatus === 429 || responseStatus >= 500) {
    return new AppError(
      payload.error_description ?? "Failed to refresh Google access token",
      "gmail_token_refresh_failed",
      502,
    );
  }

  return new AppError(
    payload.error_description ?? "Failed to refresh Google access token",
    "gmail_not_authorized",
    409,
  );
}
