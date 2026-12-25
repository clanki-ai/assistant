import { randomUUID } from "node:crypto";

import { AiError } from "../errors.ts";
import { type RunTurn, Session } from "../session.ts";
import type { AiProvider } from "../types.ts";

export type { Turn } from "../session.ts";

/**
 * A provider for tests of an app: a script takes the place of the vendor, on the real session and
 * tool gate. Tool calls of the script go through `turn.gate.run()`, as those of a vendor do.
 */
export function createScriptedProvider(script: {
  runTurn?: RunTurn;
  generate?: AiProvider["generate"];
  status?: AiProvider["status"];
  signIn?: AiProvider["signIn"];
}): AiProvider {
  const saved = new Set<string>();

  return {
    displayName: "Scripted",
    sharesSignIn: false,
    needsSignInCode: true,
    status: script.status ?? (() => Promise.resolve({ state: "ready" })),
    signIn: async (options) => script.signIn?.(options),
    signOut: async () => {},
    models: () => Promise.resolve([]),
    openSession(options) {
      const id = options.id ?? randomUUID();
      return new Session({
        id,
        vendor: "Scripted",
        options,
        exists: () => Promise.resolve(saved.has(id)),
        runTurn: async (turn) => {
          if (turn.mustExist && !saved.has(id)) {
            throw new AiError("session-lost", "This conversation is gone.");
          }
          saved.add(id);
          await script.runTurn?.(turn);
        },
      });
    },
    deleteSession: (id) => {
      saved.delete(id);
      return Promise.resolve();
    },
    generate: async (options) => script.generate?.(options),
  };
}
