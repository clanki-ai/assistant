import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { chatEventsApi } from "@clanki/contracts/api/endpoints";

import { streamEvents } from "#/lib/api/event-stream.ts";
import { whileSessionLasts } from "#/lib/auth/sessions.ts";
import { findChatRow } from "#/lib/chats/store.ts";
import { followChat } from "#/lib/chats/turns.ts";

export const chatEventsRoute = defineRoute(chatEventsApi, {
  GET: ({ userId, session: { id: sessionId }, params }) =>
    Effect.map(findChatRow(params.chatId, userId), ({ id }) =>
      streamEvents("chat_events", (send) =>
        whileSessionLasts(sessionId, followChat(id, userId, send)),
      ),
    ),
});
