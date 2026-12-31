/** Chromium in a VM, and the DevTools protocol to talk to it. */
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";

import { VmFailed } from "./errors.ts";
import type { OpenProgram } from "./index.ts";

/** Its input and output are those of the browser for DevTools, so nothing listens on a port. */
export const getChromium = (height: number): [program: string, args: string[]] => {
  // Otherwise pages would show their times in UTC, and nothing would say so.
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const command = `exec /headless-shell/headless-shell --no-sandbox --disable-gpu --window-size=1280,${height} --user-data-dir="$(mktemp -d)" --remote-debugging-pipe about:blank 3<&0 4>&1 >/dev/null 2>&1`;
  return ["env", [`TZ=${timeZone}`, "sh", "-c", command]];
};

const messageSchema = Schema.fromJsonString(
  Schema.Struct({
    id: Schema.optionalKey(Schema.Number),
    method: Schema.optionalKey(Schema.String),
    params: Schema.optionalKey(Schema.Unknown),
    sessionId: Schema.optionalKey(Schema.String),
    result: Schema.optionalKey(Schema.Unknown),
  }),
);
type Message = typeof messageSchema.Type;

const dialogSchema = Schema.Struct({ type: Schema.String });

const stopped = (cause?: unknown) =>
  new VmFailed("The browser stopped, and its page is gone. Open the address again.", { cause });

/**
 * Answers go through a queue, because a call that is interrupted while it reads would take a piece of
 * the next answer with it. What a page sends is from a stranger, and `maxBytes` keeps it from filling
 * the memory of the server.
 */
export const connect = Effect.fnUntraced(function* (
  { write, read }: OpenProgram,
  { maxBytes, onEvent }: { maxBytes: number; onEvent?: (event: Message) => void },
) {
  const answers = yield* Queue.unbounded<Message, VmFailed>();
  let lastId = 0;

  const send = (method: string, params: object, sessionId?: string) => {
    lastId += 1;
    const message = JSON.stringify({ id: lastId, method, params, sessionId });
    return Effect.as(Effect.mapError(write(`${message}\0`), stopped), lastId);
  };

  const handle = Effect.fnUntraced(function* (message: Message) {
    const { id, method, params, sessionId } = message;
    if (id !== undefined) {
      yield* Queue.offer(answers, message);
    } else if (method === "Page.javascriptDialogOpening") {
      // A page waits for ever for the answer. "Leave this page?" is not a question of the page itself.
      const { type } = yield* Effect.mapError(
        Schema.decodeUnknownEffect(dialogSchema)(params),
        stopped,
      );
      yield* send("Page.handleJavaScriptDialog", { accept: type === "beforeunload" }, sessionId);
    } else if (method === "Inspector.targetCrashed") {
      return yield* Effect.fail(stopped());
    } else {
      onEvent?.(message);
    }
  });

  const receive = Effect.gen(function* () {
    let pieces: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      let piece = yield* Effect.mapError(read, stopped);
      if (piece === null || size > maxBytes) {
        return yield* Effect.fail(stopped());
      }
      for (let end = piece.indexOf(0); end >= 0; end = piece.indexOf(0)) {
        const text = Buffer.concat([...pieces, piece.subarray(0, end)]).toString();
        piece = piece.subarray(end + 1);
        pieces = [];
        size = 0;
        const message = Schema.decodeUnknownEffect(messageSchema)(text);
        yield* handle(yield* Effect.mapError(message, stopped));
      }
      pieces.push(piece);
      size += piece.length;
    }
  });
  yield* Effect.forkScoped(
    Effect.catchTag(receive, "VmFailed", (error) => Queue.fail(answers, error)),
  );

  return {
    /** Nothing when the browser could not do it, such as with an element that is gone. */
    ask: Effect.fnUntraced(function* (method: string, params: object = {}, sessionId?: string) {
      const id = yield* send(method, params, sessionId);
      for (;;) {
        const answer = yield* Queue.take(answers);
        if (answer.id === id) {
          return answer.result;
        }
      }
    }),
    /** For a browser that does not answer, which is of no use to the calls that wait. */
    end: Effect.suspend(() => {
      const error = stopped();
      return Effect.andThen(Queue.fail(answers, error), Effect.fail(error));
    }),
  };
});
