import type { ProviderName } from "@clanki/providers";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FiberMap from "effect/FiberMap";
import * as Layer from "effect/Layer";

import type { InstallInfo } from "@clanki/contracts/api/schemas";
import { AppError, isAppError } from "@clanki/contracts/errors";
import { captureError } from "#/lib/sentry/capture.ts";

import { getProvider } from "./service.ts";

class InstallFailed extends AppError {
  readonly _tag = "InstallFailed";

  constructor(message: string) {
    super(message, "install_failed", 502);
  }
}

class NoInstall extends AppError {
  readonly _tag = "NoInstall";

  constructor(message: string) {
    super(message, "no_install", 409);
  }
}

type Install = {
  /** Null once it is done or cancelled. */
  info: InstallInfo | null;
  readonly ended: Deferred.Deferred<void, InstallFailed>;
};

export class Installs extends Context.Service<
  Installs,
  {
    /** The last one can be over before the page asks how it went. */
    readonly last: Map<ProviderName, Install>;
    readonly fibers: FiberMap.FiberMap<ProviderName>;
  }
>()("@clanki/server/ai/Installs") {
  static readonly layer = Layer.effect(
    this,
    Effect.map(FiberMap.make<ProviderName>(), (fibers) => ({ last: new Map(), fibers })),
  );
}

/** Only our own words: the text of other errors can hold anything. */
function describeFailure(cause: Cause.Cause<AppError>): InstallFailed {
  const error = Cause.squash(cause);
  if (isAppError(error) && error.code !== "failed") {
    return new InstallFailed(error.message);
  }
  captureError(error, { source: "ai_install" });
  return new InstallFailed("Something went wrong while installing. Try again.");
}

/** Joins one that already runs, such as from another device. */
export const startInstall = Effect.fnUntraced(function* (name: ProviderName) {
  const { last, fibers } = yield* Installs;
  const { install } = yield* getProvider(name);
  if (!install) {
    return yield* Effect.fail(new NoInstall("This AI needs no program."));
  }
  if (yield* FiberMap.has(fibers, name)) {
    return;
  }
  const running: Install = { info: { state: "running" }, ended: Deferred.makeUnsafe() };
  last.set(name, running);
  const work = install.pipe(
    Effect.timeoutOrElse({
      duration: "15 minutes",
      orElse: () => Effect.fail(new InstallFailed("This took too long. Try again.")),
    }),
    Effect.interruptible,
    Effect.matchCauseEffect({
      onSuccess: () => {
        running.info = null;
        return Deferred.succeed(running.ended, undefined);
      },
      onFailure: (cause) => {
        const isCancelled = Cause.hasInterrupts(cause);
        const failure = isCancelled
          ? new InstallFailed("The installation was cancelled.")
          : describeFailure(cause);
        running.info = isCancelled ? null : { state: "failed", message: failure.message };
        return Deferred.fail(running.ended, failure);
      },
    }),
  );
  yield* FiberMap.run(fibers, name, Effect.uninterruptible(work));
});

export const getInstallInfo = (name: ProviderName) =>
  Installs.useSync(({ last }) => last.get(name)?.info ?? null);

export const waitForInstall = Effect.fnUntraced(function* (name: ProviderName) {
  const { last } = yield* Installs;
  const { ended } =
    last.get(name) ?? (yield* Effect.fail(new NoInstall("Nothing is being installed.")));
  yield* Deferred.await(ended);
});

export const cancelInstall = (name: ProviderName) =>
  Installs.use(({ fibers }) => FiberMap.remove(fibers, name));

export const cancelAllInstalls = Installs.use(({ fibers }) => FiberMap.clear(fibers));
