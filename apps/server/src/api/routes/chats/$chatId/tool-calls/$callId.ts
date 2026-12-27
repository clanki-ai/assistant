import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { toolCallApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { decideToolCall } from "#/lib/chats/turns.ts";

export const toolCallRoute = defineRoute(toolCallApi, {
  POST: async ({ request, params, readBody }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const { approved } = yield* readBody();
        yield* decideToolCall(params.chatId, userId, params.callId, approved);
        return apiSuccess({ approved });
      }),
    ),
});
