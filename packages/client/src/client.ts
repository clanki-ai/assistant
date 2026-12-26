import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import type * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";

import { Cache, type ClientServices } from "./cache.ts";
import { checkSession } from "./data/session.ts";
import type { ClientError } from "./errors.ts";
import { explain, type Platform } from "./platform.ts";
import { makeServices } from "./services.ts";
import { Session } from "./session.ts";

export type Client = {
  /** For code outside of components, such as a route. Rejects with a `ClientError`. */
  readonly run: <A>(effect: Effect.Effect<A, ClientError, ClientServices>) => Promise<A>;
  /** Calls `onExit` when it is done. Returns what interrupts it. */
  readonly start: <A>(
    effect: Effect.Effect<A, ClientError, ClientServices>,
    onExit: (exit: Exit.Exit<A, ClientError>) => void,
  ) => () => void;
  /** For when nobody can see the app any more: it then asks for nothing by itself. */
  readonly pause: () => void;
  /** For when the user or the network is back: checks the session, and loads what is old. */
  readonly resume: () => void;
  readonly cache: Cache["Service"];
  readonly session: Session["Service"];
};

/** An app makes one, and keeps it. The layer of its platform has to be ready at once. */
export function makeClient(platform: Layer.Layer<Platform>): Client {
  const runtime = ManagedRuntime.make(makeServices(platform));
  const { cache, session } = runtime.runSync(Effect.all({ cache: Cache, session: Session }));
  let isChecking = false;

  const start: Client["start"] = (effect, onExit) => {
    const fiber = runtime.runFork(explain(effect));
    fiber.addObserver(onExit);
    return () => fiber.interruptUnsafe();
  };

  return {
    cache,
    session,
    start,
    run: async (effect) => {
      const exit = await runtime.runPromiseExit(explain(effect));
      if (Exit.isSuccess(exit)) {
        return exit.value;
      }
      throw Cause.squash(exit.cause);
    },
    pause: () => {
      cache.isActive.closeUnsafe();
    },
    resume: () => {
      cache.isActive.openUnsafe();
      for (const entry of cache.entries) {
        entry.resume();
      }
      if (!isChecking) {
        isChecking = true;
        // The next request finds out as well when this one fails.
        start(checkSession, () => {
          isChecking = false;
        });
      }
    },
  };
}
