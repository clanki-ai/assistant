/**
 * A small Linux computer of its own, for work that must not touch the computer of the owner. It is
 * downloaded and started when something first needs it.
 */
import type { ReportError } from "@clanki/contracts/errors";
import * as Context from "effect/Context";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as RcRef from "effect/RcRef";
import type * as Scope from "effect/Scope";

import type { VmFailed, VmUnsupported } from "./errors.ts";
import { startMicrosandbox } from "./microsandbox.ts";

export type VmSettings = {
  /** For the program that runs the VM, and its disk. */
  getFolder: () => string;
  /** For what fails when nobody waits for it any more. */
  onError: ReportError;
};

export type Output = { exitCode: number; stdout: string; stderr: string };

/** Fails only when the VM itself does, and not when the program ends with an error. */
export type RunProgram = (
  program: string,
  args: readonly string[],
) => Effect.Effect<Output, VmFailed>;

type StartVm = Effect.Effect<RunProgram, VmFailed | VmUnsupported, Scope.Scope>;

/** An idle VM keeps some 400 MB of memory once a browser ran in it, and starts again in 2 seconds. */
const IDLE_TIME: Duration.Input = "5 minutes";

export class Vm extends Context.Service<
  Vm,
  {
    /**
     * Everything shares one VM, and the files in it are gone once it stops. Interrupting this ends
     * the program.
     */
    readonly run: (
      ...program: Parameters<RunProgram>
    ) => Effect.Effect<Output, VmFailed | VmUnsupported>;
  }
>()("@clanki/vm/Vm") {
  static readonly layer = (settings: VmSettings) => Vm.layerOf(startMicrosandbox(settings));

  /** @internal Exported for its tests. */
  static readonly layerOf = (start: StartVm) =>
    Layer.effect(
      this,
      Effect.gen(function* () {
        const vm = yield* RcRef.make({ acquire: start, idleTimeToLive: IDLE_TIME });
        return {
          run: (program, args) =>
            Effect.gen(function* () {
              const runProgram = yield* RcRef.get(vm);
              // It can have crashed, and then the next call needs a new one.
              return yield* Effect.tapError(runProgram(program, args), () => RcRef.invalidate(vm));
            }).pipe(Effect.scoped),
        };
      }),
    );
}
