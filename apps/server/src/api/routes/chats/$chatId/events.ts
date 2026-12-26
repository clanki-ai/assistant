import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { chatEventsApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { whileSessionLasts } from "#/lib/auth/sessions.ts";
import { findChatRow } from "#/lib/chats/store.ts";
import { followChat } from "#/lib/chats/turns.ts";
import { runEffect, type Services } from "#/lib/services.ts";
import type { ChatStreamEvent } from "@clanki/contracts/chats/types";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

/** Shows a connection that is gone, and keeps proxies from ending a quiet one. */
const HEARTBEAT_MS = 20_000;
/** How much may wait for a browser that does not keep up. */
const MAX_WAITING_BYTES = 4_000_000;

/** What `follow` sends, as server-sent events. Ends with `follow`, which stops when the reader leaves. */
function streamEvents<E>(
  follow: (send: (event: ChatStreamEvent) => void) => Effect.Effect<void, E, Services>,
): ReadableStream<Uint8Array> {
  const gone = new AbortController();
  const encoder = new TextEncoder();

  const source: UnderlyingDefaultSource<Uint8Array> = {
    start(controller) {
      const end = () => {
        if (!gone.signal.aborted) {
          gone.abort();
          controller.close();
        }
      };
      const write = (text: string) => {
        if (gone.signal.aborted) {
          return;
        }
        if ((controller.desiredSize ?? 0) <= 0) {
          // The browser connects again by itself, and then gets the whole chat.
          end();
          return;
        }
        controller.enqueue(encoder.encode(text));
      };
      const heartbeat = setInterval(() => write(":\n\n"), HEARTBEAT_MS);
      const events = follow((event) => write(`data: ${JSON.stringify(event)}\n\n`));
      void runEffect(events, { signal: gone.signal })
        .catch((error: unknown) => captureUnexpectedError(error, { source: "chat_events" }))
        .finally(() => {
          clearInterval(heartbeat);
          end();
        });
    },
    cancel: () => gone.abort(),
  };
  return new ReadableStream(
    source,
    new ByteLengthQueuingStrategy({ highWaterMark: MAX_WAITING_BYTES }),
  );
}

export const chatEventsRoute = defineRoute(chatEventsApi, {
  /** The running answer as server-sent events. Ends with the answer, or with the session. */
  GET: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, (userId, { id: sessionId }) =>
      Effect.map(findChatRow(params.chatId, userId), ({ id }) => {
        const stream = streamEvents((send) =>
          whileSessionLasts(sessionId, followChat(id, userId, send)),
        );
        return new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
      }),
    ),
});
