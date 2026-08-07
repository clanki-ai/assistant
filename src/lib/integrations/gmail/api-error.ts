import { z } from "zod";

import { AppError } from "#/lib/errors.ts";

export const gmailApiErrorPayloadSchema = z.object({
  error: z
    .object({
      code: z.number().optional(),
      message: z.string().optional(),
      status: z.string().optional(),
      errors: z
        .array(
          z.object({
            reason: z.string().optional(),
            message: z.string().optional(),
            domain: z.string().optional(),
          }),
        )
        .optional(),
    })
    .optional(),
});

export type GmailApiErrorPayload = z.infer<typeof gmailApiErrorPayloadSchema>;

function readGmailApiErrorMessage(payload: GmailApiErrorPayload, fallback: string): string {
  const primary = payload.error?.message?.trim();
  if (primary) {
    return primary;
  }

  const detail = payload.error?.errors?.find((entry) => entry.message?.trim())?.message?.trim();
  return detail ?? fallback;
}

function readGmailApiErrorReasons(payload: GmailApiErrorPayload): string[] {
  return (payload.error?.errors ?? [])
    .map((entry) => entry.reason?.trim())
    .filter((reason): reason is string => Boolean(reason));
}

function isAuthorizationFailure(
  responseStatus: number,
  message: string,
  reasons: string[],
): boolean {
  if (responseStatus === 401 || responseStatus === 403) {
    return true;
  }

  const normalized = message.toLowerCase();
  if (
    normalized.includes("invalid credentials") ||
    normalized.includes("insufficient permission") ||
    normalized.includes("insufficientpermissions")
  ) {
    return true;
  }

  return reasons.some((reason) =>
    ["authError", "forbidden", "insufficientPermissions"].includes(reason),
  );
}

function isWatchConfigurationFailure(path: string, message: string, reasons: string[]): boolean {
  if (!path.endsWith("/watch")) {
    return false;
  }

  const normalized = message.toLowerCase();
  if (
    normalized.includes("topicname") ||
    normalized.includes("pub/sub") ||
    normalized.includes("pubsub")
  ) {
    return true;
  }

  return reasons.some((reason) => reason === "invalidArgument");
}

export function appErrorFromGmailApiResponse(
  responseStatus: number,
  path: string,
  payload: GmailApiErrorPayload = {},
): AppError {
  const fallback = `Gmail request failed with status ${responseStatus}`;
  const message = readGmailApiErrorMessage(payload, fallback);
  const reasons = readGmailApiErrorReasons(payload);

  if (isAuthorizationFailure(responseStatus, message, reasons)) {
    return new AppError(
      "Gmail is not authorized. Grant Gmail access with Google and try again.",
      "gmail_not_authorized",
      409,
    );
  }

  if (isWatchConfigurationFailure(path, message, reasons)) {
    return new AppError(
      "Gmail push notifications are misconfigured. Verify the Pub/Sub topic and permissions.",
      "gmail_not_configured",
      500,
    );
  }

  if (responseStatus === 429 || responseStatus >= 500) {
    return new AppError(
      message,
      "gmail_api_unavailable",
      responseStatus === 429 ? 502 : responseStatus,
    );
  }

  return new AppError(message, "gmail_api_error", responseStatus);
}
