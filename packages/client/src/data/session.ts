import * as Effect from "effect/Effect";

import { sessionApi, sessionsApi } from "@clanki/contracts/api/endpoints";
import type { Credential } from "@clanki/contracts/api/schemas";

import { defineQuery, reload } from "../cache.ts";
import { type Connection, Platform } from "../platform.ts";
import { endSession, request, requestAt } from "../request.ts";
import { Session } from "../session.ts";

export const checkSession = Effect.gen(function* () {
  const info = yield* request(sessionApi, "GET");
  const session = yield* Session;
  session.setEnded(false);
  return info;
}).pipe(Effect.catchTag("SessionEnded", () => Effect.succeed(null)));

export const sessionQuery = defineQuery(() => ({
  load: request(sessionApi, "GET"),
  staleAfter: 0,
}));

export const reloadSession = reload(sessionQuery());

export const openSession = Effect.fnUntraced(function* (credential: Credential, at?: Connection) {
  const { connection, keep } = yield* Platform;
  const server = at ?? (yield* connection);
  const opened = yield* requestAt(server, sessionApi, "POST", { body: credential });
  if (opened && server.type !== "cookie") {
    yield* keep({ ...server, token: opened.token });
  }
  const session = yield* Session;
  session.setEnded(false);
});

export const leaveSession = endSession("signed-out");

/** The phone of a guest forgets the space also when the owner's computer cannot be told. */
export const leaveSpace = request(sessionApi, "DELETE").pipe(
  Effect.catchTag(["Unreachable", "Refused", "Unreadable", "SessionEnded"], () => Effect.void),
  Effect.andThen(leaveSession),
);

export const signOut = Effect.fnUntraced(
  function* ({ everywhere = false }: { everywhere?: boolean }) {
    yield* everywhere ? request(sessionsApi, "DELETE") : request(sessionApi, "DELETE");
    yield* leaveSession;
  },
  Effect.catchTag("SessionEnded", () => Effect.void),
);
