import { randomUUID } from "node:crypto";

import * as Effect from "effect/Effect";

import { LimitReached, SessionLost } from "../errors.ts";
import { createSession, type Turn } from "../session.ts";
import type { AiProvider, GenerateOptions, SignInOptions } from "../types.ts";

export { LimitReached } from "../errors.ts";
export type { Turn } from "../session.ts";

export function createScriptedProvider(script: {
  runTurn?: (turn: Turn, signal: AbortSignal) => Promise<void>;
  generate?: (options: GenerateOptions) => Promise<unknown>;
  signIn?: (options: SignInOptions) => Promise<void>;
  install?: AiProvider["install"];
  status?: AiProvider["status"];
  limits?: AiProvider["limits"];
}): AiProvider {
  const saved = new Set<string>();

  return {
    displayName: "Scripted",
    sharesSignIn: false,
    fileTypes: ["application/pdf", "text/plain"],
    needsSignInCode: true,
    signInMethods: [
      { id: "plan", name: "Plan" },
      { id: "api", name: "API" },
    ],
    status: script.status ?? Effect.succeed({ state: "ready" }),
    install: script.install ?? null,
    signIn: (options) => Effect.promise(async () => script.signIn?.(options)),
    signOut: Effect.void,
    models: Effect.succeed([]),
    limits: script.limits ?? Effect.succeed([]),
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
          yield* Effect.promise(async (signal) => script.runTurn?.(turn, signal)).pipe(
            Effect.catchDefect((error) =>
              error instanceof LimitReached ? Effect.fail(error) : Effect.die(error),
            ),
          );
        }),
      });
    },
    generate: (options) => Effect.promise(async () => script.generate?.(options)),
  };
}
