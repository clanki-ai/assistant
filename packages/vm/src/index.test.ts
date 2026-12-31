import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";

import { VmFailed } from "./errors.ts";
import { Vm } from "./index.ts";

/** The program `crash` takes the VM down. */
function fakeVm() {
  const seen = { started: 0, stopped: 0 };
  const start = Effect.gen(function* () {
    yield* Effect.acquireRelease(
      Effect.sync(() => (seen.started += 1)),
      () => Effect.sync(() => (seen.stopped += 1)),
    );
    yield* Effect.sleep("2 seconds");
    return {
      run: (program: string) =>
        program === "crash"
          ? Effect.fail(new VmFailed("The virtual machine stopped working."))
          : Effect.succeed({ exitCode: 0, stdout: program, stderr: "" }),
      open: () => Effect.die(new Error("Not part of this test")),
    };
  });
  return { seen, layer: Vm.layerOf(start) };
}

const run = (program: string) => Vm.use((vm) => vm.run(program, []));

it.effect("starts one VM for everything that needs it, and stops it once idle", () => {
  const { seen, layer } = fakeVm();
  return Effect.gen(function* () {
    expect(seen.started).toBe(0);
    const both = yield* Effect.forkChild(
      Effect.all([run("a"), run("b")], { concurrency: "unbounded" }),
    );
    yield* TestClock.adjust("2 seconds");
    yield* Fiber.join(both);
    yield* TestClock.adjust("20 seconds");
    yield* run("c");
    yield* TestClock.adjust("20 seconds");
    expect(seen).toStrictEqual({ started: 1, stopped: 0 });

    yield* TestClock.adjust("10 seconds");
    expect(seen).toStrictEqual({ started: 1, stopped: 1 });
  }).pipe(Effect.provide(layer));
});

it.effect("starts a new VM after one that crashed", () => {
  const { seen, layer } = fakeVm();
  return Effect.gen(function* () {
    const programs = yield* Effect.forkChild(
      Effect.gen(function* () {
        const crash = yield* Effect.flip(run("crash"));
        return [crash.code, (yield* run("a")).stdout];
      }),
    );
    yield* TestClock.adjust("2 seconds");
    yield* TestClock.adjust("2 seconds");
    expect(yield* Fiber.join(programs)).toStrictEqual(["vm_failed", "a"]);
    expect(seen).toStrictEqual({ started: 2, stopped: 1 });
  }).pipe(Effect.provide(layer));
});
