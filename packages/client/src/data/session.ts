import * as Effect from "effect/Effect";

import { sessionApi, sessionsApi } from "@clanki/contracts/api/endpoints";
import type { Credential } from "@clanki/contracts/api/schemas";

import { defineQuery, reload } from "../cache.ts";
import { type Connection, Platform } from "../platform.ts";
import { endSession, request, requestAt } from "../request.ts";
import { Session } from "../session.ts";

/** The session of this device, or null without one. */
export const checkSession = Effect.gen(function* () {
  const info = yield* request(sessionApi, "GET");
  const session = yield* Session;
  session.setEnded(false);
  return info;
}).pipe(Effect.catchTag("SessionEnded", () => Effect.succeed(null)));

/** For a screen that tells whether the server can be reached. */
export const sessionQuery = defineQuery(() => ({
  load: request(sessionApi, "GET"),
  staleAfter: 0,
}));

export const reloadSession = reload(sessionQuery());

/** Trades a one-time link for a session, and keeps it. `at` is for a server that is new to the app. */
export const openSession = Effect.fnUntraced(function* (credential: Credential, at?: Connection) {
  const { connection, keep } = yield* Platform;
  const server = at ?? (yield* connection);
  const opened = yield* requestAt(server, sessionApi, "POST", { body: credential });
  // A browser got a cookie instead.
  if (opened && server.type === "token") {
    yield* keep({ origin: server.origin, token: opened.token });
  }
  const session = yield* Session;
  session.setEnded(false);
});

/** Forgets the session here, without telling the server. For when that cannot be reached. */
export const leaveSession = endSession("signed-out");

/** Ends the session of this device, or everything that has access. */
export const signOut = Effect.fnUntraced(
  function* ({ everywhere = false }: { everywhere?: boolean }) {
    yield* everywhere ? request(sessionsApi, "DELETE") : request(sessionApi, "DELETE");
    yield* leaveSession;
  },
  // Then it had ended already.
  Effect.catchTag("SessionEnded", () => Effect.void),
);
