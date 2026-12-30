import * as Effect from "effect/Effect";

import { getTrustedOrigins } from "#/lib/phone-address.ts";

import { formatSessionCookie } from "./cookie.ts";
import { getSessionFromRequest } from "./request-session.ts";
import { deleteAllSessions, deleteSession } from "./sessions.ts";

const clearCookie = (request: Request) =>
  Effect.map(getTrustedOrigins, (origins) => formatSessionCookie(request, origins, null));

/** Ends the session of the sender, if they have one. Answers with the cookie that replaces theirs. */
export const signOut = Effect.fnUntraced(function* (request: Request) {
  const session = yield* getSessionFromRequest(request);
  if (session) {
    yield* deleteSession(session.id);
  }
  return yield* clearCookie(request);
});

/** Also ends the links that were not used yet. Answers with the cookie that replaces the sender's. */
export const signOutEverywhere = Effect.fnUntraced(function* (request: Request) {
  yield* deleteAllSessions;
  return yield* clearCookie(request);
});
