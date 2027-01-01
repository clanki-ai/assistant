import { randomUUID } from "node:crypto";

import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

import type { AiError } from "./errors.ts";
import { MemoryToolCallStore } from "./memory-tool-call-store.ts";
import { createSession, type Turn } from "./session.ts";
import type { GenerateOptions } from "./types.ts";

/** One turn of a session that nothing keeps, so that its tools run through the same gate as in a chat. */
export const answerOnce = Effect.fnUntraced(function* <A>(
  vendor: string,
  { prompt, tools = [] }: Pick<GenerateOptions, "prompt" | "tools">,
  ask: (turn: Turn, sessionId: string) => Effect.Effect<A, AiError>,
) {
  const id = randomUUID();
  const answers: A[] = [];
  const session = createSession({
    id,
    vendor,
    options: { tools, toolCalls: new MemoryToolCallStore() },
    exists: Effect.succeed(false),
    runTurn: (turn) =>
      Effect.map(ask(turn, id), (answer) => {
        answers.push(answer);
      }),
  });
  yield* session.send({ text: prompt }).pipe(
    // Nothing else can send to it.
    Effect.catchTag("SessionBusy", (error) => Effect.die(error)),
    Effect.flatMap(Stream.runDrain),
    Effect.scoped,
  );
  return answers.at(0);
});
