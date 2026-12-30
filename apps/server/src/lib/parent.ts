import type { Serializable } from "node:child_process";

import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import type * as Schema from "effect/Schema";

import { getConfig } from "#/config/index.ts";
import type { LookForUpdate } from "@clanki/contracts/api/desktop-update";
import { AppError } from "@clanki/contracts/errors";
import { parseOrNull } from "@clanki/contracts/parse";

class ParentGone extends AppError {
  readonly _tag = "ParentGone";

  constructor() {
    super("The program that started Clanki is gone", "unavailable", 503);
  }
}

class ParentSilent extends AppError {
  readonly _tag = "ParentSilent";

  constructor() {
    super("The program that started Clanki did not answer", "timeout", 504);
  }
}

export type ParentError = ParentGone | ParentSilent;

/** `@clanki/server-process` reads these. */
export function tellParent(message: "migrating" | "migrated" | LookForUpdate): void {
  if (getConfig().hasUpdates && process.connected) {
    process.send?.(message);
  }
}

let lastId = 0;

/** Asks the desktop app or launcher that started this server, and waits for the reply with the same `type`. */
export function askParent<State>(
  replySchema: Schema.Codec<{ readonly id: number; readonly state: State }, unknown>,
  makeRequest: (id: number) => Serializable,
  timeout: Duration.Input,
): Effect.Effect<State, ParentError> {
  return Effect.suspend(() => {
    if (!process.connected) {
      // Sending would end this process.
      return Effect.fail(new ParentGone());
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
      orElse: () => Effect.fail(new ParentSilent()),
    }),
  );
}
