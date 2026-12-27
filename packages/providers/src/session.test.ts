import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

import { createSession } from "./session.ts";
import { MemoryToolCallStore } from "./testing/memory-tool-call-store.ts";

it.effect("takes the next message after an adapter that threw", () =>
  Effect.gen(function* () {
    const error = new Error("No JSON Schema for this tool");
    const session = createSession({
      id: "session",
      vendor: "Claude",
      options: { tools: [], toolCalls: new MemoryToolCallStore() },
      exists: Effect.succeed(false),
      runTurn: () => {
        throw error;
      },
    });
    const send = session
      .send({ text: "Hi" })
      .pipe(Effect.flatMap(Stream.runDrain), Effect.scoped, Effect.catchDefect(Effect.succeed));

    expect(yield* send).toBe(error);
    expect(yield* send).toBe(error);
  }),
);
