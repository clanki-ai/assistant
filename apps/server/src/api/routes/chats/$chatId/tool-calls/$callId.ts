import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { toolCallApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { decideToolCall } from "#/lib/chats/turns.ts";
import { attempt } from "@clanki/contracts/effect";

export const toolCallRoute = defineRoute(toolCallApi, {
  /** Approves or declines a call. What runs is the recorded call, so there is no input here. */
  POST: async ({ request, params, readBody }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const { approved } = yield* attempt(() => readBody());
        yield* decideToolCall(params.chatId, userId, params.callId, approved);
        return apiSuccess({ approved });
      }),
    ),
});
