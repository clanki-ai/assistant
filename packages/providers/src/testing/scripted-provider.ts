import { randomUUID } from "node:crypto";

import * as Effect from "effect/Effect";

import { SessionLost } from "../errors.ts";
import { createSession, type Turn } from "../session.ts";
import type { AiProvider, GenerateOptions, SignInOptions } from "../types.ts";

export type { Turn } from "../session.ts";

/**
 * A provider for tests of an app: a script takes the place of the vendor, on the real session and
 * tool gate. Tool calls of the script go through `turn.gate.run()`, as those of a vendor do.
 */
export function createScriptedProvider(script: {
  /** Interruption of the turn aborts `signal`. */
  runTurn?: (turn: Turn, signal: AbortSignal) => Promise<void>;
  generate?: (options: GenerateOptions) => Promise<unknown>;
  signIn?: (options: SignInOptions) => Promise<void>;
}): AiProvider {
  const saved = new Set<string>();

  return {
    displayName: "Scripted",
    sharesSignIn: false,
    needsSignInCode: true,
    status: Effect.succeed({ state: "ready" }),
    signIn: (options) => Effect.promise(async () => script.signIn?.(options)),
    signOut: Effect.void,
    models: Effect.succeed([]),
    openSession(options) {
      const id = options.id ?? randomUUID();
      return createSession({
        id,
        vendor: "Scripted",
        options,
        exists: Effect.sync(() => saved.has(id)),
        runTurn: Effect.fnUntraced(function* (turn) {
          if (turn.mustExist && !saved.has(id)) {
            return yield* Effect.fail(new SessionLost("This conversation is gone."));
          }
          saved.add(id);
          yield* Effect.promise(async (signal) => script.runTurn?.(turn, signal));
        }),
      });
    },
    deleteSession: (id) =>
      Effect.sync(() => {
        saved.delete(id);
      }),
    generate: (options) => Effect.promise(async () => script.generate?.(options)),
  };
}
