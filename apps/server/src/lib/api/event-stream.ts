import type * as Effect from "effect/Effect";

import { captureUnexpectedError } from "#/lib/sentry/capture.ts";
import { runEffect, type Services } from "#/lib/services.ts";

/** Shows a connection that is gone, and keeps proxies from ending a quiet one. */
const HEARTBEAT_MS = 20_000;
const MAX_WAITING_BYTES = 4_000_000;

/** Sends what `follow` sends, until it ends or the browser leaves. */
export function streamEvents<E>(
  /** For the report of an error. */
  name: string,
  follow: (send: (event: object) => void) => Effect.Effect<void, E, Services>,
): Response {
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
          // The browser connects again by itself, and then gets what it has missed.
          end();
          return;
        }
        controller.enqueue(encoder.encode(text));
      };
      const heartbeat = setInterval(() => write(":\n\n"), HEARTBEAT_MS);
      const events = follow((event) => write(`data: ${JSON.stringify(event)}\n\n`));
      void runEffect(events, { signal: gone.signal })
        .catch((error: unknown) => captureUnexpectedError(error, { source: name }))
        .finally(() => {
          clearInterval(heartbeat);
          end();
        });
    },
    cancel: () => gone.abort(),
  };
  const stream = new ReadableStream(
    source,
    new ByteLengthQueuingStrategy({ highWaterMark: MAX_WAITING_BYTES }),
  );
  return new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
}
