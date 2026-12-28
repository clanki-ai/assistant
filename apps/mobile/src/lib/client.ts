import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { makeClient } from "@clanki/client/client";
import { SessionEnded } from "@clanki/client/errors";
import { type Connection, getSpace, Platform } from "@clanki/client/platform";
import { makeRelay } from "@clanki/client/relay";
import { SavedAnswers } from "@clanki/client/saved";
import { log } from "@clanki/contracts/log";
import { openRelaySocket } from "#/lib/relay-socket.ts";
import { savedAnswers } from "#/lib/saved-answers.ts";
import { forgetSession, getSession, keepSession, readSession } from "#/lib/session.ts";

readSession();

const platform = Layer.succeed(Platform, {
  connection: Effect.suspend(() => {
    const session = getSession();
    return session ? Effect.succeed<Connection>(session) : Effect.fail(new SessionEnded());
  }),
  keep: keepSession,
  forget: forgetSession,
  // The `fetch` of Expo waits forever by itself.
  timeout: "10 seconds",
  unreachable: (connection) => {
    if (getSpace(connection) !== null) {
      return "The computer that shares this with you is asleep or off, or this phone is not online. Try again later.";
    }
    return connection.type === "relay"
      ? "Check that this phone is online, and that the computer with Clanki is on and online."
      : "Check that Tailscale is connected on this phone, and that the computer with Clanki is on.";
  },
  relay: makeRelay(openRelaySocket),
  reportError: (error) => log.error(error),
});

export const client = makeClient(Layer.merge(platform, Layer.succeed(SavedAnswers, savedAnswers)));
