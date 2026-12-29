import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { toolCallApi } from "@clanki/contracts/api/endpoints";

import { decideToolCall } from "#/lib/chats/index.ts";

export const toolCallRoute = defineRoute(toolCallApi, {
  POST: ({ userId, params, readBody }) =>
    Effect.gen(function* () {
      const { approved } = yield* readBody();
      yield* decideToolCall(params.chatId, userId, params.callId, approved);
      return { approved };
    }),
});
