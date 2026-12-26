import { createFileRoute } from "@tanstack/react-router";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { findChatRow } from "#/lib/chats/store.ts";
import { followChat } from "#/lib/chats/turns.ts";
import type { ChatStreamEvent } from "@clanki/contracts/chats/types";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

/** Shows a connection that is gone, and keeps proxies from ending a quiet one. */
const HEARTBEAT_MS = 20_000;
/** How much may wait for a browser that does not keep up. */
const MAX_WAITING_BYTES = 4_000_000;

export const Route = createFileRoute("/api/chats/$chatId/events")({
  server: {
    handlers: {
      /** The running answer as server-sent events. Ends with the answer. */
      GET: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async (userId) => {
          await findChatRow(params.chatId, userId);
          const gone = new AbortController();
          const encoder = new TextEncoder();

          const source: UnderlyingDefaultSource<Uint8Array> = {
            start(controller) {
              const write = (text: string) => {
                if (gone.signal.aborted) {
                  return;
                }
                if ((controller.desiredSize ?? 0) <= 0) {
                  // The browser connects again by itself, and then gets the whole chat.
                  gone.abort();
                  controller.close();
                  return;
                }
                controller.enqueue(encoder.encode(text));
              };
              const heartbeat = setInterval(() => write(":\n\n"), HEARTBEAT_MS);
              const send = (event: ChatStreamEvent) => write(`data: ${JSON.stringify(event)}\n\n`);
              void followChat(params.chatId, userId, gone.signal, send)
                .catch((error: unknown) => captureUnexpectedError(error, { source: "chat_events" }))
                .finally(() => {
                  clearInterval(heartbeat);
                  if (!gone.signal.aborted) {
                    controller.close();
                  }
                });
            },
            cancel: () => gone.abort(),
          };
          const stream = new ReadableStream(
            source,
            new ByteLengthQueuingStrategy({ highWaterMark: MAX_WAITING_BYTES }),
          );
          return new Response(stream, {
            headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" },
          });
        }),
    },
  },
});
