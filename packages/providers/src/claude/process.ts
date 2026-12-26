import type { ChildProcess } from "node:child_process";

import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { ProviderUnavailable } from "../errors.ts";

export const DOES_NOT_START = "Claude Code does not start on the server.";

/** How long a process gets to end by itself, each time it is asked to. */
const EXIT_LIMIT = "2 seconds";

/** Waits until the process is gone, or finds that it never started. */
export const processEnd = (child: ChildProcess) =>
  Effect.callback((resume: (gone: Effect.Effect<void>) => void) => {
    const done = () => resume(Effect.void);
    if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) {
      done();
      return Effect.void;
    }
    child.once("exit", done);
    return Effect.sync(() => {
      child.off("exit", done);
    });
  });

/** Whether the process ends by itself in time. */
export const endsInTime = (child: ChildProcess) =>
  processEnd(child).pipe(Effect.timeoutOption(EXIT_LIMIT), Effect.map(Option.isSome));

/** Ends the process, also one that ignores being asked to, and waits until it is gone. */
export const endProcess = Effect.fnUntraced(function* (child: ChildProcess) {
  child.kill();
  if (!(yield* endsInTime(child))) {
    child.kill("SIGKILL");
    yield* processEnd(child);
  }
});

/** Starts a process that cannot outlive the scope. */
export const startProcess = <Child extends ChildProcess>(start: () => Child) =>
  Effect.acquireRelease(
    Effect.try({
      // Node throws some errors here, such as for a damaged program.
      try: () => {
        const child = start();
        // Others it reports later. Then there is no pid, which `processEnd()` sees. Without a
        // listener, the error would end the server.
        child.on("error", () => {});
        return child;
      },
      catch: (cause) => new ProviderUnavailable(DOES_NOT_START, { cause }),
    }),
    endProcess,
  );
