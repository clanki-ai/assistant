import type { Serializable } from "node:child_process";

import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import type * as Schema from "effect/Schema";

import { AppError } from "@clanki/contracts/errors";
import { parseOrNull } from "@clanki/contracts/parse";

class DesktopAppGone extends AppError {
  readonly _tag = "DesktopAppGone";

  constructor() {
    super("The desktop app is gone", "unavailable", 503);
  }
}

class DesktopAppSilent extends AppError {
  readonly _tag = "DesktopAppSilent";

  constructor() {
    super("The desktop app did not answer", "timeout", 504);
  }
}

export type DesktopAppError = DesktopAppGone | DesktopAppSilent;

let lastId = 0;

/** Asks the desktop app that started this server, and waits for the reply with the same `type`. */
export function askDesktopApp<State>(
  replySchema: Schema.Codec<{ readonly id: number; readonly state: State }, unknown>,
  makeRequest: (id: number) => Serializable,
  timeout: Duration.Input,
): Effect.Effect<State, DesktopAppError> {
  return Effect.suspend(() => {
    if (!process.connected) {
      // Sending would end this process.
      return Effect.fail(new DesktopAppGone());
    }
    lastId += 1;
    const id = lastId;
    return Effect.callback<State>((resume) => {
      const receive = (message: unknown) => {
        const reply = parseOrNull(replySchema, message);
        if (reply?.id === id) {
          process.off("message", receive);
          resume(Effect.succeed(reply.state));
        }
      };
      process.on("message", receive);
      process.send?.(makeRequest(id));
      return Effect.sync(() => process.off("message", receive));
    });
  }).pipe(
    Effect.timeoutOrElse({
      duration: timeout,
      orElse: () => Effect.fail(new DesktopAppSilent()),
    }),
  );
}
