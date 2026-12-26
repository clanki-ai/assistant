import { captureException } from "@sentry/react";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { makeClient } from "@clanki/client/client";
import { type Connection, Platform } from "@clanki/client/platform";
import { log } from "@clanki/contracts/log";

/** The browser keeps the session, in a cookie that no script can read. So there is nothing to do here. */
const platform = Layer.succeed(Platform, {
  connection: Effect.succeed<Connection>({ type: "cookie" }),
  keep: () => Effect.void,
  forget: () => Effect.void,
  timeout: null,
  unreachable: "The server did not answer. Check that Clanki is running.",
  reportError: (error) => {
    log.error(error);
    captureException(error);
  },
});

/** For this page, until it loads again. */
export const client = makeClient(platform);
