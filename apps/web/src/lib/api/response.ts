import type { z } from "zod";

import { AppError, isAppError } from "@clanki/contracts/errors";
import { getSessionFromRequest } from "#/lib/auth-session.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

export function apiSuccess(data: unknown, status = 200) {
  return Response.json({ data }, { status });
}

export function apiError(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

export async function readSmallBody(request: Request, maxBytes: number): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > maxBytes) {
      throw new AppError("The request is too large", "too_large", 413);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * For routes that need a session. It can end while the sender holds back the rest of the body.
 * @internal Exported for its tests.
 */
export async function parseJsonBody(request: Request, maxBytes?: number): Promise<unknown> {
  const body =
    maxBytes === undefined ? await request.text() : await readSmallBody(request, maxBytes);
  if (!(await getSessionFromRequest(request))) {
    throw new AppError("Sign in required", "unauthorized", 401);
  }

  try {
    return JSON.parse(body);
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new AppError("Request body must be valid JSON", "invalid_json", 400, { cause: error });
    }

    throw error;
  }
}

function validationErrorMessage(
  result: z.ZodSafeParseError<unknown>,
  fallbackMessage: string,
): string {
  return result.error.issues[0]?.message ?? fallbackMessage;
}

function throwValidationError(
  result: z.ZodSafeParseError<unknown>,
  fallbackMessage: string,
): never {
  throw new AppError(validationErrorMessage(result, fallbackMessage), "validation_error", 400);
}

export async function parseApiBody<T>(
  request: Request,
  schema: z.ZodType<T>,
  fallbackMessage = "Invalid request body",
  maxBytes?: number,
): Promise<T> {
  const body = await parseJsonBody(request, maxBytes);
  const parsed = schema.safeParse(body);

  if (!parsed.success) {
    throwValidationError(parsed, fallbackMessage);
  }

  return parsed.data;
}

export function parseApiQuery<T>(
  schema: z.ZodType<T>,
  query: unknown,
  fallbackMessage = "Invalid query parameters",
): T {
  const parsed = schema.safeParse(query);

  if (!parsed.success) {
    throwValidationError(parsed, fallbackMessage);
  }

  return parsed.data;
}

export async function runApiHandler(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof Response) {
      return error;
    }

    return handleApiError(error);
  }
}

export function handleApiError(error: unknown) {
  if (isAppError(error)) {
    return apiError(error.code, error.message, error.status);
  }

  captureUnexpectedError(error);
  return apiError("internal_error", "An unexpected error occurred", 500);
}
