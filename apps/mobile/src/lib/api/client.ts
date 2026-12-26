import type { z } from "zod";

import { apiFailureSchema, apiSuccessSchema } from "@clanki/contracts/api/schemas";

/** The `fetch` of Expo, which is the global one, waits forever by itself. */
const TIMEOUT_MS = 10_000;

/** A request that failed. The message is for the user. */
class ApiError extends Error {
  override readonly name = "ApiError";
  readonly code: string;

  constructor(code: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}

export function hasErrorCode(error: unknown, code: string): boolean {
  return error instanceof ApiError && error.code === code;
}

export function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error("Something went wrong.");
}

type Server = {
  origin: string;
  /** Null for the request that gets one. */
  token: string | null;
};
type ApiRequest = { method?: "GET" | "POST" | "DELETE"; body?: unknown };

async function send({ origin, token }: Server, path: string, { method, body }: ApiRequest) {
  const gone = new AbortController();
  const timeout = setTimeout(() => gone.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${origin}${path}`, {
      method: method ?? "GET",
      signal: gone.signal,
      // Keeps the token with this server, and iOS from storing cookies of it.
      redirect: "error",
      credentials: "omit",
      headers: {
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { ok: response.ok, text: await response.text() };
  } catch (error) {
    throw new ApiError(
      "unreachable",
      "Check that Tailscale is connected on this phone, and that the computer with Clanki is on.",
      { cause: error },
    );
  } finally {
    clearTimeout(timeout);
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Asks the server for something, checks the answer, and explains every failure in the same way. */
export async function apiRequest<T>(
  server: Server,
  path: string,
  dataSchema: z.ZodType<T>,
  request: ApiRequest = {},
): Promise<T> {
  const { ok, text } = await send(server, path, request);
  // Such as 204, when there is nothing to tell.
  const body = ok && text === "" ? { data: null } : parseJson(text);
  const failure = apiFailureSchema.safeParse(body);
  if (failure.success) {
    throw new ApiError(failure.data.error.code, failure.data.error.message);
  }
  const success = apiSuccessSchema(dataSchema).safeParse(body);
  if (!ok || !success.success) {
    throw new ApiError("unreadable", "The server gave an answer that this app cannot read.");
  }
  return success.data.data;
}
