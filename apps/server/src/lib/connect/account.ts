import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import {
  accountChallengeSchema,
  accountEmailSchema,
  accountPath,
  accountProofText,
  accountRequestSchema,
  CHALLENGE_PATH,
  type AccountAction,
} from "@clanki/contracts/connect/account";
import { AppError } from "@clanki/contracts/errors";

import { getConfig } from "#/config/index.ts";

import { getConnectKeys } from "./keys.ts";

class AccountUnavailable extends AppError {
  readonly _tag = "AccountUnavailable";

  constructor(cause: unknown) {
    super(
      `${new URL(getConfig().connectAccount).host} did not answer as expected. Check the internet connection of this computer, or try again later.`,
      "account_unavailable",
      502,
      { cause },
    );
  }
}

/** Gives the text of the answer. */
const post = (path: string, body?: object) =>
  Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(`${getConfig().connectAccount}${path}`, {
        method: "POST",
        signal,
        ...(body && { body: JSON.stringify(body) }),
      });
      if (!response.ok) {
        throw new Error(`The account service answered ${response.status}`);
      }
      return response.text();
    },
    catch: (cause) => new AccountUnavailable(cause),
  });

const parse = <T>(schema: Schema.Decoder<T>, text: string) =>
  Schema.decodeEffect(Schema.fromJsonString(schema))(text).pipe(
    Effect.mapError((cause) => new AccountUnavailable(cause)),
  );

/** Proves that this server has its key, which is all that the account service learns about it. */
const ask = (action: AccountAction) =>
  Effect.gen(function* () {
    const { nonce } = yield* parse(accountChallengeSchema, yield* post(CHALLENGE_PATH));
    const proof = getConnectKeys().identity.sign(accountProofText(action, nonce));
    return yield* post(accountPath(action), { nonce, ...proof });
  }).pipe(
    Effect.timeoutOrElse({
      duration: "15 seconds",
      orElse: () => Effect.fail(new AccountUnavailable(null)),
    }),
  );

const askFor = <T>(action: AccountAction, schema: Schema.Decoder<T>) =>
  Effect.flatMap(ask(action), (text) => parse(schema, text));

/** Waits at the account service until someone who signed in there confirms it. */
export const requestAccount = askFor("request", accountRequestSchema);

export const readAccountEmail = askFor("email", accountEmailSchema);

export const disconnectAccount = Effect.asVoid(ask("disconnect"));
