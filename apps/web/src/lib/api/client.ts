import type { z } from "zod";

import { apiFailureSchema, apiSuccessSchema } from "@clanki/contracts/api/schemas";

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

/** Also explains that there was no answer. The message of the browser for that is not for users. */
export async function fetchApi(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(path, init);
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

export async function readApiResponse<T>(response: Response, dataSchema: z.ZodType<T>): Promise<T> {
  const body: unknown = await response.json().catch(() => null);
  const failure = apiFailureSchema.safeParse(body);
  if (failure.success) {
    throw new ApiError(failure.data.error.code, failure.data.error.message);
  }

  const success = apiSuccessSchema(dataSchema).safeParse(body);
  if (!response.ok || !success.success) {
    throw new ApiError("unreadable", "The server gave an answer that Clanki cannot read.");
  }

  return success.data.data;
}

export async function apiRequest<T>(
  path: string,
  dataSchema: z.ZodType<T>,
  init?: RequestInit,
): Promise<T> {
  const headers = new Headers(init?.headers);
  if (Boolean(init?.body) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetchApi(path, {
    ...init,
    headers,
    credentials: "include",
  });

  return readApiResponse(response, dataSchema);
}
