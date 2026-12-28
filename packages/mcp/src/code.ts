import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { parseJsonRecord, parseOrNull } from "@clanki/contracts/parse";

import { type Access, type Grant, tokensSchema } from "./access.ts";
import { openWeb, SIGN_IN_TIME } from "./connection.ts";
import { McpSignInFailed } from "./errors.ts";

// A sign-in with a code (RFC 8628). The service never has to reach Clanki for it, so it works
// however the user reaches Clanki, and without anything of ours.

const DEFAULT_INTERVAL_SECONDS = 5;

const codeSchema = Schema.Struct({
  device_code: Schema.String,
  user_code: Schema.String,
  verification_uri: Schema.String,
  interval: Schema.optional(Schema.Number),
});
const refusalSchema = Schema.Struct({ error: Schema.String });

export type SignInCode = {
  readonly clientId: string;
  readonly tokenUrl: string;
  /** Whoever has this gets the access, so it never leaves the server. */
  readonly deviceCode: string;
  readonly userCode: string;
  readonly url: string;
  /** Between two questions. */
  readonly interval: Duration.Duration;
};

/** GitHub refuses with status 200, so the status says nothing. */
const post = Effect.fnUntraced(function* (
  server: string,
  url: string,
  fields: Record<string, string>,
) {
  const web = yield* openWeb(server);
  const text = yield* web.ask(async () => {
    const response = await web.fetch(url, {
      method: "POST",
      headers: { accept: "application/json" },
      body: new URLSearchParams(fields),
    });
    return response.text();
  }, SIGN_IN_TIME);
  return parseJsonRecord(text);
}, Effect.scoped);

/** `access` must have been refused already, which is how it knows where to ask. */
export const requestCode = Effect.fnUntraced(function* (
  server: string,
  access: Access,
  clientId: string,
) {
  const endpoints = access.getCodeEndpoints();
  const answer =
    endpoints &&
    parseOrNull(
      codeSchema,
      yield* post(server, endpoints.device_authorization_endpoint, { client_id: clientId }),
    );
  if (!answer) {
    return yield* Effect.fail(new McpSignInFailed("The service gave no code to sign in with."));
  }
  const code: SignInCode = {
    clientId,
    tokenUrl: endpoints.token_endpoint,
    deviceCode: answer.device_code,
    userCode: answer.user_code,
    url: answer.verification_uri,
    interval: Duration.seconds(answer.interval ?? DEFAULT_INTERVAL_SECONDS),
  };
  return code;
});

type CodeAnswer = { type: "tokens"; tokens: Grant["tokens"] } | { type: "waiting" | "slower" };

/** Without a usable answer it also waits, because the connection can be gone for a moment. */
export const askForAccess = (
  server: string,
  { clientId, tokenUrl, deviceCode }: SignInCode,
): Effect.Effect<CodeAnswer, McpSignInFailed> =>
  post(server, tokenUrl, {
    client_id: clientId,
    device_code: deviceCode,
    grant_type: "urn:ietf:params:oauth:grant-type:device_code",
  }).pipe(
    Effect.catchTag(["McpUnavailable", "McpSignInFailed", "McpSignInNeeded"], () =>
      Effect.succeed({}),
    ),
    Effect.flatMap((answer): Effect.Effect<CodeAnswer, McpSignInFailed> => {
      const tokens = parseOrNull(tokensSchema, answer);
      if (tokens) {
        return Effect.succeed({ type: "tokens", tokens });
      }
      switch (parseOrNull(refusalSchema, answer)?.error) {
        case undefined:
        case "authorization_pending":
          return Effect.succeed({ type: "waiting" });
        case "slow_down":
          return Effect.succeed({ type: "slower" });
        case "access_denied":
          return Effect.fail(new McpSignInFailed("The service did not let Clanki in."));
        case "expired_token":
          return Effect.fail(new McpSignInFailed("The code does not work any more. Try again."));
        default:
          return Effect.fail(new McpSignInFailed());
      }
    }),
  );
