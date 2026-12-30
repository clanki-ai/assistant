import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";
import * as FiberSet from "effect/FiberSet";
import * as Layer from "effect/Layer";
import * as Semaphore from "effect/Semaphore";

import { getConfig } from "#/config/index.ts";
import {
  tailscaleReplySchema,
  type TailscaleRequest,
  type TailscaleState,
} from "@clanki/contracts/api/tailscale";
import { askParent, type ParentError } from "#/lib/parent.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

import { PhoneAddress } from "./phone-address.ts";

/** Longer than the desktop app gives the programs that it starts for one request. */
const TIMEOUT = "90 seconds";

const FIRST_PAUSE_MS = 5_000;
const LONGEST_PAUSE_MS = 5 * 60_000;

export type Tailscale = { readonly _: unique symbol };

export const Tailscale = Context.Service<
  Tailscale,
  {
    readonly turn: Semaphore.Semaphore;
    readonly pause: FiberHandle.FiberHandle;
    readonly checks: FiberSet.FiberSet;
    readonly state: { turnedOff: number; pauseMs: number };
  }
>("@clanki/server/auth/Tailscale");

export const tailscaleLayer = Layer.effect(
  Tailscale,
  Effect.all({
    turn: Semaphore.make(1),
    pause: FiberHandle.make(),
    checks: FiberSet.make(),
    state: Effect.sync(() => ({ turnedOff: 0, pauseMs: FIRST_PAUSE_MS })),
  }),
);

type Action = TailscaleRequest["action"];
type Ask = (action: Action) => Effect.Effect<TailscaleState, ParentError, Tailscale>;

const askForTailscale: Ask = (action) =>
  askParent(
    tailscaleReplySchema,
    (id) => ({ type: "tailscale", id, action }) satisfies TailscaleRequest,
    TIMEOUT,
  );

export const stopTailscaleRetries = Effect.gen(function* () {
  const { pause, state } = yield* Tailscale;
  state.pauseMs = FIRST_PAUSE_MS;
  yield* FiberHandle.clear(pause);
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
  action: Action,
  ask?: Ask,
) => Effect.Effect<TailscaleState | null, ParentError, Tailscale | PhoneAddress> =
  Effect.fnUntraced(function* (action, ask = askForTailscale) {
    if (!getConfig().isDesktopApp) {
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
      yield* stopTailscaleRetries;
    }

    const settle = (address: string | null, shouldRetry: boolean) =>
      Effect.suspend(() => {
        // It was turned off in the meantime. In one go with the change, or that could still happen.
        if (turnedOff !== state.turnedOff) {
          return Effect.void;
        }
        phoneAddress.current = address;
        return shouldRetry ? retryLater(ask) : stopTailscaleRetries;
      });
    return yield* Effect.suspend(() => ask(action)).pipe(
      Effect.tap(({ isOn, address, problem }) =>
        settle(isOn && problem === null ? address : null, problem !== null && isOn),
      ),
      Effect.onError((cause) => settle(null, action !== "off" && !Cause.hasInterruptsOnly(cause))),
      Semaphore.withPermit(turn),
    );
  });
