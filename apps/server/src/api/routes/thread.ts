import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { threadApi } from "@clanki/contracts/api/endpoints";

import { apiSuccess } from "#/lib/api/response.ts";
import { endThread, getThread, sendToThread } from "#/lib/chats/turns.ts";

export const threadRoute = defineRoute(threadApi, {
  GET: ({ userId }) => getThread(userId),
  POST: ({ userId, readBody }) =>
    Effect.gen(function* () {
      const input = yield* readBody();
      return apiSuccess(yield* sendToThread(userId, input), 201);
    }),
  DELETE: ({ userId }) => Effect.as(endThread(userId), { ended: true }),
});
