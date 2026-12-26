import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { makeClient } from "@clanki/client/client";
import { SessionEnded } from "@clanki/client/errors";
import { type Connection, Platform } from "@clanki/client/platform";
import { SavedAnswers } from "@clanki/client/saved";
import { log } from "@clanki/contracts/log";
import { savedAnswers } from "#/lib/saved-answers.ts";
import { forgetSession, getSession, keepSession, readSession } from "#/lib/session.ts";

readSession();

const platform = Layer.succeed(Platform, {
  connection: Effect.suspend(() => {
    const session = getSession();
    return session
      ? Effect.succeed<Connection>({ type: "token", ...session })
      : Effect.fail(new SessionEnded());
  }),
  keep: keepSession,
  forget: forgetSession,
  // The `fetch` of Expo waits forever by itself.
  timeout: "10 seconds",
  unreachable:
    "Check that Tailscale is connected on this phone, and that the computer with Clanki is on.",
  reportError: (error) => log.error(error),
});

/** For as long as the app runs. */
export const client = makeClient(Layer.merge(platform, Layer.succeed(SavedAnswers, savedAnswers)));
