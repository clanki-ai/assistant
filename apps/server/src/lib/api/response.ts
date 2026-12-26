import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";

import { AppError, isAppError } from "@clanki/contracts/errors";
import { requireSession } from "#/lib/api/authenticated.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

const JSON_HEADERS = { "Content-Type": "application/json" };

/**
 * Holds its data, so that the compiler can compare it with the contract of the route. It has no body
 * until `defineRoute()` writes that with `writeAnswer()`.
 */
export class ApiResponse<Data> extends Response {
  readonly data: Data;

  constructor(data: Data, init: ResponseInit) {
    super(null, init);
    this.data = data;
  }
}

/** Sends what the schema makes of the data, such as text of a date, and no other fields. */
export function writeAnswer<Data>(
  { data, status, headers }: ApiResponse<Data>,
  schema: Schema.Codec<Data, unknown>,
): Response {
  if (status === 204) {
    return new Response(null, { status, headers });
  }
  const encoded = Schema.encodeResult(schema)(data);
  return Result.isSuccess(encoded)
    ? Response.json({ data: encoded.success }, { status, headers })
    : handleApiError(new Error(`The answer does not match its schema: ${encoded.failure.message}`));
}

export class ApiErrorResponse extends Response {
  readonly error: { code: string; message: string };

  constructor(error: { code: string; message: string }, status: number) {
    super(JSON.stringify({ error }), { status, headers: JSON_HEADERS });
    this.error = error;
  }
}

export function apiSuccess<const Data>(data: Data, status = 200): ApiResponse<Data> {
  return new ApiResponse(data, { status, headers: JSON_HEADERS });
}

export function apiNoContent(headers: Record<string, string>): ApiResponse<undefined> {
  return new ApiResponse(undefined, { status: 204, headers });
}

export function apiError(code: string, message: string, status: number): ApiErrorResponse {
  return new ApiErrorResponse({ code, message }, status);
}

class RequestTooLarge extends AppError {
  readonly _tag = "RequestTooLarge";

  constructor() {
    super("The request is too large", "too_large", 413);
  }
}

class InvalidJson extends AppError {
  readonly _tag = "InvalidJson";

  constructor(cause: unknown) {
    super("Request body must be valid JSON", "invalid_json", 400, { cause });
  }
}

export class InvalidRequest extends AppError {
  readonly _tag = "InvalidRequest";

  constructor(message: string) {
    super(message, "validation_error", 400);
  }
}

/** Null when it is larger. */
async function readUpTo(request: Request, maxBytes: number): Promise<string | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > maxBytes) {
      return null;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export const readSmallBody = Effect.fnUntraced(function* (request: Request, maxBytes: number) {
  return (
    (yield* Effect.promise(() => readUpTo(request, maxBytes))) ??
    (yield* Effect.fail(new RequestTooLarge()))
  );
});

/**
 * For routes that need a session. It can end while the sender holds back the rest of the body.
 * @internal Exported for its tests.
 */
export const readJson = Effect.fnUntraced(function* (request: Request, maxBytes?: number) {
  const body = yield* maxBytes === undefined
    ? Effect.promise(() => request.text())
    : readSmallBody(request, maxBytes);
  yield* requireSession(request);
  return yield* Effect.try({
    try: (): unknown => JSON.parse(body),
    catch: (cause) => new InvalidJson(cause),
  });
});

/**
 * Says what is wrong first. Our own messages are for the user, who sees them in the app as they are.
 * Those of Effect do not name the field, so they get its place in the request.
 */
function describeIssue(issue: SchemaIssue.Issue): string {
  const ownMessages = new Set<string>();
  const { issues } = SchemaIssue.makeFormatterStandardSchemaV1({
    checkHook: (check) => {
      const message = SchemaIssue.defaultCheckHook(check);
      if (message !== undefined) {
        ownMessages.add(message);
      }
      return message;
    },
    leafHook: (leaf) => {
      const message = SchemaIssue.defaultLeafHook(leaf);
      if ("annotations" in leaf && leaf.annotations?.message === message) {
        ownMessages.add(message);
      }
      return message;
    },
  })(issue);
  const [{ message, path = [] } = { message: "Invalid request" }] = issues;
  return path.length === 0 || ownMessages.has(message)
    ? message
    : `${path.map(String).join(".")}: ${message}`;
}

function parseRequest<T>(schema: Schema.Decoder<T>, value: unknown) {
  return Schema.decodeUnknownEffect(schema)(value).pipe(
    Effect.mapError(({ issue }) => new InvalidRequest(describeIssue(issue))),
  );
}

export const parseBody = Effect.fnUntraced(function* <T>(
  request: Request,
  schema: Schema.Decoder<T>,
  maxBytes?: number,
) {
  return yield* parseRequest(schema, yield* readJson(request, maxBytes));
});

/** Of a name that is there more than once, the first counts. */
export function parseQuery<T>(schema: Schema.Decoder<T>, query: URLSearchParams) {
  return parseRequest(schema, Object.fromEntries([...query].toReversed()));
}

export function handleApiError(error: unknown): ApiErrorResponse {
  if (isAppError(error)) {
    return apiError(error.code, error.message, error.status);
  }

  captureUnexpectedError(error);
  return apiError("internal_error", "An unexpected error occurred", 500);
}
