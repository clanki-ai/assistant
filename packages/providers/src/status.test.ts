import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";
import { vi } from "vite-plus/test";

import { checkStatus } from "./status.ts";

it.effect("answers in time when the vendor's program hangs", () =>
  Effect.gen(function* () {
    const checking = yield* Effect.forkChild(
      checkStatus({ displayName: "Claude", check: Effect.never }),
    );
    yield* TestClock.adjust("4 seconds");

    expect(yield* Fiber.join(checking)).toStrictEqual({
      state: "unknown",
      message: "Could not check Claude: it did not answer on the server in time.",
    });
  }),
);

it.effect(
  "reports an unexpected error to the app, and only says to the user that there was one",
  () =>
    Effect.gen(function* () {
      const error = new Error("EACCES: /home/ada/.claude");
      const onError = vi.fn<(error: unknown) => void>();

      const status = yield* checkStatus({
        displayName: "Claude",
        check: Effect.die(error),
        onError,
      });

      expect(status).toStrictEqual({
        state: "unknown",
        message: "Could not check Claude: something went wrong on the server.",
      });
      expect(onError).toHaveBeenCalledExactlyOnceWith(error);
    }),
);
