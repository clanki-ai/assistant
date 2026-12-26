import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { chatsApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { createChat, listChats } from "#/lib/chats/turns.ts";
import { attempt } from "@clanki/contracts/effect";

export const chatsRoute = defineRoute(chatsApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.map(listChats(userId), (chats) => apiSuccess(chats)),
    ),
  /** Starts a chat with its first message. */
  POST: async ({ request, readBody }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const message = yield* attempt(() => readBody());
        return apiSuccess(yield* createChat(userId, message), 201);
      }),
    ),
});
