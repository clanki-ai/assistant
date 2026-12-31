import { join } from "node:path";

import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";
import * as FiberSet from "effect/FiberSet";
import * as Layer from "effect/Layer";
import * as Semaphore from "effect/Semaphore";

import { getConfig } from "#/config/index.ts";
import { loadSettings, updateSettings } from "#/config/settings.ts";
import type { TailscaleState } from "@clanki/contracts/api/tailscale";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

import { PhoneAddress } from "./phone-address.ts";
import { createTailscaleSwitch, type TailscaleAction } from "./tailscale-serve.ts";

const FIRST_PAUSE_MS = 5_000;
const LONGEST_PAUSE_MS = 5 * 60_000;

export class Tailscale extends Context.Service<
  Tailscale,
  {
    readonly mapping: Effect.Effect<ReturnType<typeof createTailscaleSwitch>>;
    readonly turn: Semaphore.Semaphore;
    readonly pause: FiberHandle.FiberHandle;
    readonly checks: FiberSet.FiberSet;
    readonly state: { turnedOff: number; pauseMs: number };
  }
>()("@clanki/server/Tailscale") {
  static readonly layer = Layer.effect(
    this,
    Effect.all({
      // Made at the first use, because it needs the settings of a running server.
      mapping: Effect.cached(
        Effect.sync(() => {
          const run = Effect.runPromiseWith(Context.empty());
          const { dataDir, port } = getConfig();
          return createTailscaleSwitch({
            settings: {
              isOn: () => run(Effect.map(loadSettings, ({ tailscale }) => tailscale.isOn ?? false)),
              turn: (isOn) =>
                run(
                  updateSettings((settings) => ({
                    ...settings,
                    tailscale: { isOn: isOn || null },
                  })),
                ),
            },
            file: join(dataDir, "tailscale.json"),
            port,
          });
        }),
      ),
      turn: Semaphore.make(1),
      pause: FiberHandle.make(),
      checks: FiberSet.make(),
      state: Effect.sync(() => ({ turnedOff: 0, pauseMs: FIRST_PAUSE_MS })),
    }),
  );
}

type Ask = (action: TailscaleAction) => Effect.Effect<TailscaleState, never, Tailscale>;

const askForTailscale: Ask = (action) =>
  Tailscale.use(({ mapping }) =>
    Effect.flatMap(mapping, (tailscale) => Effect.promise(() => tailscale.flip(action))),
  );

const stopRetries = Effect.gen(function* () {
  const { pause, state } = yield* Tailscale;
  state.pauseMs = FIRST_PAUSE_MS;
  yield* FiberHandle.clear(pause);
});

/** Call it before the port is free: the next program on it would get the requests of the phone. */
export const releaseTailscale = Effect.gen(function* () {
  yield* stopRetries;
  const { mapping } = yield* Tailscale;
  const tailscale = yield* mapping;
  yield* Effect.promise(() => tailscale.release());
});

const retryLater = Effect.fnUntraced(function* (ask: Ask) {
  const { pause, checks, state } = yield* Tailscale;
  const { pauseMs } = state;
  state.pauseMs = Math.min(pauseMs * 2, LONGEST_PAUSE_MS);
  const check = runTailscale("check", ask).pipe(
    Effect.catchCause((cause) =>
      Effect.sync(() => captureUnexpectedError(Cause.squash(cause), { source: "tailscale" })),
    ),
  );
  // Outside of the pause, which the check can end.
  yield* FiberHandle.run(
    pause,
    Effect.andThen(Effect.sleep(pauseMs), Effect.asVoid(FiberSet.run(checks, check))),
  );
});

/** Phones may use the address of the switch only after an answer that it works. */
export const runTailscale: (
  action: TailscaleAction,
  ask?: Ask,
) => Effect.Effect<TailscaleState | null, never, Tailscale | PhoneAddress> = Effect.fnUntraced(
  function* (action, ask = askForTailscale) {
    if (!getConfig().isInstalled) {
      return null;
    }
    const { turn, state } = yield* Tailscale;
    const phoneAddress = yield* PhoneAddress;
    if (action === "off") {
      // First, so that phones are refused whatever Tailscale does.
      state.turnedOff += 1;
      phoneAddress.current = null;
    }
    const { turnedOff } = state;
    if (action === "off") {
      yield* stopRetries;
    }

    const settle = (address: string | null, shouldRetry: boolean) =>
      Effect.suspend(() => {
        // It was turned off in the meantime. In one go with the change, or that could still happen.
        if (turnedOff !== state.turnedOff) {
          return Effect.void;
        }
        phoneAddress.current = address;
        return shouldRetry ? retryLater(ask) : stopRetries;
      });
    return yield* Effect.suspend(() => ask(action)).pipe(
      Effect.tap(({ isOn, address, problem }) =>
        settle(isOn && problem === null ? address : null, problem !== null && isOn),
      ),
      Effect.onError((cause) => settle(null, action !== "off" && !Cause.hasInterruptsOnly(cause))),
      Semaphore.withPermit(turn),
    );
  },
);
