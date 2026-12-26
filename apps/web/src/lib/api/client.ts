import type * as Schema from "effect/Schema";

import {
  buildRequest,
  type ApiContract,
  type EndpointTypes,
  type InputArgument,
  type Method,
} from "@clanki/contracts/api/contract";
import { apiFailureSchema, apiSuccessSchema } from "@clanki/contracts/api/schemas";
import { parseOrNull } from "@clanki/contracts/parse";

/** A request that failed. The message is for the user. */
export class ApiError extends Error {
  override readonly name = "ApiError";
  readonly code: string;

  constructor(code: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}

/** For `catch`, where the page itself shows that something does not exist. */
export function ignoreApiError(code: string) {
  return (error: unknown) => {
    if (!(error instanceof ApiError && error.code === code)) {
      throw error;
    }
  };
}

async function send(...[path, init]: Parameters<typeof fetch>): Promise<Response> {
  try {
    return await fetch(path, { ...init, credentials: "include" });
  } catch (error) {
    // Anything else, such as an aborted request, was asked for.
    if (error instanceof TypeError) {
      throw new ApiError(
        "unreachable",
        "The server did not answer. Check that Clanki is running.",
        { cause: error },
      );
    }
    throw error;
  }
}

async function readData<T>(response: Response, schema: Schema.Codec<T, unknown>): Promise<T> {
  const body: unknown =
    response.status === 204 ? { data: undefined } : await response.json().catch(() => null);
  const failure = parseOrNull(apiFailureSchema, body);
  if (failure) {
    throw new ApiError(failure.error.code, failure.error.message);
  }

  const success = parseOrNull(apiSuccessSchema(schema), body);
  if (!response.ok || !success) {
    throw new ApiError("unreadable", "The server gave an answer that Clanki cannot read.");
  }

  return success.data;
}

/** Calls an endpoint through its contract, and checks the answer against it. */
export async function apiRequest<
  Path extends string,
  Types extends Record<keyof Types, EndpointTypes>,
  M extends keyof Types & Method,
>(
  contract: ApiContract<Path, Types>,
  method: M,
  ...input: InputArgument<Path, Types[M]>
): Promise<Types[M]["data"]> {
  const { path, init } = buildRequest(contract, method, ...input);
  const { [method]: endpoint } = contract.endpoints;
  return readData(await send(path, init), endpoint.data);
}
