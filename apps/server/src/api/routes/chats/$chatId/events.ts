import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { chatEventsApi } from "@clanki/contracts/api/endpoints";

import { streamEvents } from "#/lib/api/event-stream.ts";
import { whileSessionLasts } from "#/lib/auth/index.ts";
import { followChat } from "#/lib/chats/index.ts";

export const chatEventsRoute = defineRoute(chatEventsApi, {
  GET: ({ userId, session: { id: sessionId }, params, readQuery }) =>
    Effect.gen(function* () {
      const { after } = yield* readQuery();
      const follow = yield* followChat(params.chatId, userId, after);
      return streamEvents("chat_events", (send) => whileSessionLasts(sessionId, follow(send)));
    }),
});
