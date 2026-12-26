import type * as Schema from "effect/Schema";

import {
  type ApiContract,
  buildRequest,
  type EndpointTypes,
  type InputArgument,
  type Method,
} from "@clanki/contracts/api/contract";
import { apiFailureSchema, apiSuccessSchema } from "@clanki/contracts/api/schemas";
import { parseOrNull } from "@clanki/contracts/parse";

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
  /** For what takes the server longer than usual. */
  timeoutMs?: number;
};

type RequestOptions = Omit<RequestInit, "headers"> & { headers?: Record<string, string> };

function send({ origin, token }: Server, path: string, init: RequestOptions) {
  return fetch(`${origin}${path}`, {
    ...init,
    // Keeps the token with this server, and iOS from storing cookies of it.
    redirect: "error",
    credentials: "omit",
    headers: {
      ...init.headers,
      ...(token === null ? {} : { authorization: `Bearer ${token}` }),
    },
  });
}

function unreachable(cause: unknown) {
  return new ApiError(
    "unreachable",
    "Check that Tailscale is connected on this phone, and that the computer with Clanki is on.",
    { cause },
  );
}

export function unreadable() {
  return new ApiError("unreadable", "The server gave an answer that this app cannot read.");
}

/** A signal that aborts with the one of the caller, or after waiting for too long. */
function limitWait(signal?: AbortSignal | null) {
  const gone = new AbortController();
  const stop = () => gone.abort();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  signal?.addEventListener("abort", stop);
  if (signal?.aborted) {
    stop();
  }
  return {
    signal: gone.signal,
    /** Starts the wait, or starts it again. */
    wait: (milliseconds: number) => {
      clearTimeout(timeout);
      timeout = setTimeout(stop, milliseconds);
    },
    /** Also closes the connection, if there still is one. */
    end: () => {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", stop);
      stop();
    },
  };
}

async function sendAndRead(server: Server, path: string, init: RequestOptions) {
  const limit = limitWait(init.signal);
  limit.wait(server.timeoutMs ?? TIMEOUT_MS);
  try {
    const response = await send(server, path, { ...init, signal: limit.signal });
    return { ok: response.ok, text: await response.text() };
  } catch (error) {
    throw unreachable(error);
  } finally {
    limit.end();
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function toFailure(body: unknown): ApiError {
  const failure = parseOrNull(apiFailureSchema, body);
  return failure ? new ApiError(failure.error.code, failure.error.message) : unreadable();
}

/** Calls an endpoint through its contract, and explains every failure in the same way. */
export async function apiRequest<
  Path extends string,
  Types extends Record<keyof Types, EndpointTypes>,
  M extends keyof Types & Method,
>(
  server: Server,
  contract: ApiContract<Path, Types>,
  method: M,
  ...input: InputArgument<Path, Types[M]>
): Promise<Types[M]["data"]> {
  const { path, init } = buildRequest(contract, method, ...input);
  const { [method]: endpoint } = contract.endpoints;
  const { ok, text } = await sendAndRead(server, path, init);
  // Such as 204, when there is nothing to tell.
  const body = ok && text === "" ? { data: undefined } : parseJson(text);
  const success = parseOrNull(apiSuccessSchema(endpoint.data), body);
  if (!ok || !success) {
    throw toFailure(body);
  }
  return success.data;
}

function parseEvent<T>(eventSchema: Schema.Decoder<T>, text: string): T {
  const event = parseOrNull(eventSchema, parseJson(text));
  if (event === null) {
    throw unreadable();
  }
  return event;
}

/** The server sends something every 20 seconds, so a longer silence means that it is gone. */
const SILENCE_MS = 45_000;

/** Follows server-sent events until the server ends them. Fails when it goes away. */
export async function* apiEvents<T>(
  server: Server,
  path: string,
  eventSchema: Schema.Decoder<T>,
  signal: AbortSignal,
): AsyncGenerator<T, void> {
  if (signal.aborted) {
    return;
  }
  const limit = limitWait(signal);
  limit.wait(TIMEOUT_MS);
  try {
    const response = await send(server, path, { signal: limit.signal });
    if (!response.ok || !response.body) {
      throw toFailure(parseJson(await response.text()));
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    for (;;) {
      limit.wait(SILENCE_MS);
      const { done, value } = await reader.read();
      if (done) {
        return;
      }
      text += decoder.decode(value, { stream: true });
      const blocks = text.split("\n\n");
      text = blocks.pop() ?? "";
      for (const block of blocks) {
        // The other ones only show that the server is there.
        if (block.startsWith("data: ")) {
          yield parseEvent(eventSchema, block.slice("data: ".length));
        }
      }
    }
  } catch (error) {
    throw error instanceof ApiError ? error : unreachable(error);
  } finally {
    limit.end();
  }
}
