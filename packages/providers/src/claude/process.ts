import type { ChildProcess } from "node:child_process";

import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { ProviderUnavailable } from "../errors.ts";

export const DOES_NOT_START = "Claude Code does not start on the computer that runs Clanki.";

const EXIT_LIMIT = "2 seconds";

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

export const endsInTime = (child: ChildProcess) =>
  processEnd(child).pipe(Effect.timeoutOption(EXIT_LIMIT), Effect.map(Option.isSome));

export const endProcess = Effect.fnUntraced(function* (child: ChildProcess) {
  child.kill();
  if (!(yield* endsInTime(child))) {
    child.kill("SIGKILL");
    yield* processEnd(child);
  }
});

/** For a process that was started as `detached`. */
export const endProcessGroup = Effect.fnUntraced(function* (child: ChildProcess) {
  const { pid } = child;
  if (pid === undefined || child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  process.kill(-pid);
  if (!(yield* endsInTime(child))) {
    process.kill(-pid, "SIGKILL");
    yield* processEnd(child);
  }
});

export const startProcess = <Child extends ChildProcess>(start: () => Child) =>
  Effect.acquireRelease(
    Effect.try({
      // Node throws some errors here, such as for a damaged program.
      try: () => {
        const child = start();
        // Others come later, and would end the server without a listener. Then there is no pid.
        child.on("error", () => {});
        return child;
      },
      catch: (cause) => new ProviderUnavailable(DOES_NOT_START, { cause }),
    }),
    endProcess,
  );
