import { setImmediate } from "node:timers/promises";

import * as Effect from "effect/Effect";

import type { LocalAgentStore } from "./sdk.ts";

/**
 * A store for one turn, that can be closed. The SDK goes on writing for a moment after it said that
 * it was done, mostly when a turn is stopped. That would bring back deleted files, or mix with the
 * writes of the next turn.
 */
export class TurnStore {
  private readonly pending = new Set<Promise<unknown>>();
  private closed = false;
  readonly store: LocalAgentStore;

  constructor({ agents, checkpoints, runs, runEvents }: LocalAgentStore) {
    this.store = {
      agents: {
        get: this.track((input) => agents.get(input)),
        create: this.track((input) => agents.create(input)),
        update: this.track((input) => agents.update(input)),
        delete: this.track((input) => agents.delete(input)),
        list: this.track((input) => agents.list(input)),
      },
      checkpoints: {
        get: this.track((input) => checkpoints.get(input)),
        create: this.track((input) => checkpoints.create(input)),
        update: this.track((input) => checkpoints.update(input)),
        delete: this.track((input) => checkpoints.delete(input)),
        list: this.track((input) => checkpoints.list(input)),
      },
      runs: {
        get: this.track((input) => runs.get(input)),
        create: this.track((input) => runs.create(input)),
        update: this.track((input) => runs.update(input)),
        delete: this.track((input) => runs.delete(input)),
        list: this.track((input) => runs.list(input)),
      },
      runEvents: {
        append: this.track((input) => runEvents.append(input)),
        list: this.track((input) => runEvents.list(input)),
        delete: this.track((input) => runEvents.delete(input)),
      },
    };
  }

  /**
   * Waits for the work that is going on, including what follows from it, and refuses the rest. Does
   * not wait forever, for an SDK that goes on with a turn that was stopped.
   */
  readonly close = Effect.promise(async (signal) => {
    while (this.pending.size > 0 && !signal.aborted) {
      await Promise.allSettled(this.pending);
      await setImmediate();
    }
  }).pipe(
    Effect.timeoutOption("2 seconds"),
    Effect.andThen(
      Effect.sync(() => {
        this.closed = true;
      }),
    ),
  );

  private track<Input, Result>(
    operation: (input: Input) => Promise<Result>,
  ): (input: Input) => Promise<Result> {
    return (input) => {
      if (this.closed) {
        // Nobody waits for this any more, and an error would have nobody to catch it.
        return new Promise(() => {});
      }
      const running = operation(input);
      this.pending.add(running);
      const forget = () => this.pending.delete(running);
      running.then(forget, forget);
      return running;
    };
  }
}
