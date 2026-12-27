import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { threadApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { endThread, getThread, sendToThread } from "#/lib/chats/turns.ts";

export const threadRoute = defineRoute(threadApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.map(getThread(userId), (thread) => apiSuccess(thread)),
    ),
  POST: async ({ request, readBody }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const input = yield* readBody();
        return apiSuccess(yield* sendToThread(userId, input), 201);
      }),
    ),
  DELETE: async ({ request }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.as(endThread(userId), apiSuccess({ ended: true })),
    ),
});
