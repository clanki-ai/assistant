import type { z } from "zod";

import { AppError, isAppError } from "@clanki/contracts/errors";
import { getSessionFromRequest } from "#/lib/auth-session.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

const JSON_HEADERS = { "Content-Type": "application/json" };

/** Holds its data, so that the compiler can compare it with the contract of the route. */
export class ApiResponse<Data> extends Response {
  readonly data: Data;

  constructor(data: Data, body: string | null, init: ResponseInit) {
    super(body, init);
    this.data = data;
  }
}

export class ApiErrorResponse extends Response {
  readonly error: { code: string; message: string };

  constructor(error: { code: string; message: string }, status: number) {
    super(JSON.stringify({ error }), { status, headers: JSON_HEADERS });
    this.error = error;
  }
}

export function apiSuccess<const Data>(data: Data, status = 200): ApiResponse<Data> {
  return new ApiResponse(data, JSON.stringify({ data }), { status, headers: JSON_HEADERS });
}

export function apiNoContent(headers: Record<string, string>): ApiResponse<undefined> {
  return new ApiResponse(undefined, null, { status: 204, headers });
}

export function apiError(code: string, message: string, status: number): ApiErrorResponse {
  return new ApiErrorResponse({ code, message }, status);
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

function throwValidationError({ error }: z.ZodSafeParseError<unknown>): never {
  throw new AppError(error.issues[0]?.message ?? "Invalid request", "validation_error", 400);
}

export async function parseApiBody<T>(
  request: Request,
  schema: z.ZodType<T>,
  maxBytes?: number,
): Promise<T> {
  const body = await parseJsonBody(request, maxBytes);
  const parsed = schema.safeParse(body);

  if (!parsed.success) {
    throwValidationError(parsed);
  }

  return parsed.data;
}

/** Of a name that is there more than once, the first counts. */
export function parseApiQuery<T>(schema: z.ZodType<T>, query: URLSearchParams): T {
  const parsed = schema.safeParse(Object.fromEntries([...query].toReversed()));

  if (!parsed.success) {
    throwValidationError(parsed);
  }

  return parsed.data;
}

export async function runApiHandler<Answer extends Response>(
  fn: () => Promise<Answer>,
): Promise<Answer | ApiErrorResponse> {
  try {
    return await fn();
  } catch (error) {
    return handleApiError(error);
  }
}

export function handleApiError(error: unknown): ApiErrorResponse {
  if (isAppError(error)) {
    return apiError(error.code, error.message, error.status);
  }

  captureUnexpectedError(error);
  return apiError("internal_error", "An unexpected error occurred", 500);
}
