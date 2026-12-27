import { captureException } from "@sentry/react";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { makeClient } from "@clanki/client/client";
import { Refused } from "@clanki/client/errors";
import { type Connection, Platform } from "@clanki/client/platform";
import { log } from "@clanki/contracts/log";

/** The session is in a cookie that no script can read, so there is nothing to do here. */
const platform = Layer.succeed(Platform, {
  connection: Effect.succeed<Connection>({ type: "cookie" }),
  keep: () => Effect.void,
  forget: () => Effect.void,
  timeout: null,
  unreachable: () => "The server did not answer. Check that Clanki is running.",
  relay: null,
  reportError: (error) => {
    log.error(error);
    captureException(error);
  },
});

export const client = makeClient(platform);

export const ignoreApiError = (code: string) => (error: unknown) => {
  if (!(error instanceof Refused && error.code === code)) {
    throw error;
  }
};
