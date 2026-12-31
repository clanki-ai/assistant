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

/** A program that runs until its scope closes, to talk to while it does. */
export type OpenProgram = {
  write: (text: string) => Effect.Effect<void, VmFailed>;
  /** The next piece of what it writes, or null once it has ended. */
  readonly read: Effect.Effect<Uint8Array | null, VmFailed>;
};

export type RunningVm = {
  run: RunProgram;
  open: (
    program: string,
    args: readonly string[],
  ) => Effect.Effect<OpenProgram, VmFailed, Scope.Scope>;
};

export type StartVm = Effect.Effect<RunningVm, VmFailed | VmUnsupported, Scope.Scope>;

/** Debian with Chromium 160, of which this is the tag `stable` on 2026-12-29. */
const IMAGE =
  "docker.io/chromedp/headless-shell@sha256:4e0b5aa7371da0f37d5aec4287254ee074753ad220a25206332a11459ae2e0b0";
const MEMORY_MIB = 1024;

/** A second VM with the same name replaces the first. */
export const startVm = (settings: VmSettings, name: string): StartVm =>
  Effect.tap(
    startMicrosandbox(settings, { name, image: IMAGE, memoryMib: MEMORY_MIB }),
    ({ run }) =>
      // Its address gets ready 2 seconds after the start, and Chromium then drops what it is loading.
      run("sh", ["-c", "echo 1 > /proc/sys/net/ipv6/conf/all/disable_ipv6"]),
  );

/**
 * An idle VM keeps the memory of every page it read, some 750 MB after four, and starts again in 2
 * seconds. So it stays only for work that opens one page after the other.
 */
const IDLE_TIME: Duration.Input = "30 seconds";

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
    /** Like `run`, and the VM stays for as long as the scope is open. */
    readonly open: (
      ...program: Parameters<RunningVm["open"]>
    ) => Effect.Effect<OpenProgram, VmFailed | VmUnsupported, Scope.Scope>;
  }
>()("@clanki/vm/Vm") {
  static readonly layer = (settings: VmSettings) => Vm.layerOf(startVm(settings, "clanki"));

  /** @internal Exported for its tests. */
  static readonly layerOf = (start: StartVm) =>
    Layer.effect(
      this,
      Effect.gen(function* () {
        const vm = yield* RcRef.make({ acquire: start, idleTimeToLive: IDLE_TIME });
        // It can have crashed, and then the next call needs a new one.
        const replaceAfterFailure = <A, E, R>(work: Effect.Effect<A, E, R>) =>
          Effect.tapError(work, () => RcRef.invalidate(vm));
        return {
          run: (...program) =>
            Effect.gen(function* () {
              const { run } = yield* RcRef.get(vm);
              return yield* replaceAfterFailure(run(...program));
            }).pipe(Effect.scoped),
          open: Effect.fnUntraced(function* (...program) {
            const { open } = yield* RcRef.get(vm);
            const { write, read } = yield* replaceAfterFailure(open(...program));
            return {
              write: (text) => replaceAfterFailure(write(text)),
              read: replaceAfterFailure(read),
            };
          }),
        };
      }),
    );
}
