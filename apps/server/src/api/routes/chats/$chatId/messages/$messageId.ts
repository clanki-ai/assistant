import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { chatMessageApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { takeMessageBack } from "#/lib/chats/turns.ts";

export const chatMessageRoute = defineRoute(chatMessageApi, {
  DELETE: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const messageId = yield* requirePositiveIntParam(params.messageId, "message id");
        yield* takeMessageBack(params.chatId, userId, messageId);
        return apiSuccess({ removed: true });
      }),
    ),
});
