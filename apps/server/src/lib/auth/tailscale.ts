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
import { AppError } from "@clanki/contracts/errors";
import { parseOrNull } from "@clanki/contracts/parse";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

import { PhoneAddresses } from "./phone-address.ts";

/** Longer than the desktop app gives the programs that it starts for one request. */
const TIMEOUT = "90 seconds";

const FIRST_PAUSE_MS = 5_000;
const LONGEST_PAUSE_MS = 5 * 60_000;

/** The questions to the desktop app about its Tailscale switch. */
export class Tailscale extends Context.Service<
  Tailscale,
  {
    /** One question after the other. */
    readonly turn: Semaphore.Semaphore;
    /** The pause before the next check. */
    readonly pause: FiberHandle.FiberHandle;
    /** The checks after a pause. */
    readonly checks: FiberSet.FiberSet;
    readonly state: { lastId: number; turnedOff: number; pauseMs: number };
  }
>()("@clanki/server/auth/Tailscale") {
  static readonly layer = Layer.effect(
    this,
    Effect.all({
      turn: Semaphore.make(1),
      pause: FiberHandle.make(),
      checks: FiberSet.make(),
      state: Effect.sync(() => ({ lastId: 0, turnedOff: 0, pauseMs: FIRST_PAUSE_MS })),
    }),
  );
}

class DesktopAppGone extends AppError {
  readonly _tag = "DesktopAppGone";

  constructor() {
    super("The desktop app is gone", "unavailable", 503);
  }
}

class DesktopAppSilent extends AppError {
  readonly _tag = "DesktopAppSilent";

  constructor() {
    super("The desktop app did not answer", "timeout", 504);
  }
}

type Action = TailscaleRequest["action"];
type Ask = (
  action: Action,
) => Effect.Effect<TailscaleState, DesktopAppGone | DesktopAppSilent, Tailscale>;

/** Only the desktop app starts programs. It is the parent of this process. */
const askDesktopApp: Ask = Effect.fn("askDesktopApp")(
  function* (action) {
    if (!process.connected) {
      // Sending would end this process.
      return yield* Effect.fail(new DesktopAppGone());
    }
    const { state } = yield* Tailscale;
    state.lastId += 1;
    const id = state.lastId;
    return yield* Effect.callback<TailscaleState>((resume) => {
      const receive = (message: unknown) => {
        const reply = parseOrNull(tailscaleReplySchema, message);
        if (reply?.id === id) {
          process.off("message", receive);
          resume(Effect.succeed(reply.state));
        }
      };
      process.on("message", receive);
      process.send?.({ type: "tailscale", id, action } satisfies TailscaleRequest);
      return Effect.sync(() => process.off("message", receive));
    });
  },
  Effect.timeoutOrElse({
    duration: TIMEOUT,
    orElse: () => Effect.fail(new DesktopAppSilent()),
  }),
);

export const stopTailscaleRetries = Effect.gen(function* () {
  const { pause, state } = yield* Tailscale;
  state.pauseMs = FIRST_PAUSE_MS;
  yield* FiberHandle.clear(pause);
});

/** Tailscale can start later than Clanki, such as after the computer has started. */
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

/**
 * Asks the desktop app about its Tailscale switch, or turns it, one request after the other. Phones
 * may use the address of the switch only after an answer that it works, until any other answer or
 * none. Null when no desktop app started this server.
 */
export const runTailscale: (
  action: Action,
  ask?: Ask,
) => Effect.Effect<
  TailscaleState | null,
  DesktopAppGone | DesktopAppSilent,
  Tailscale | PhoneAddresses
> = Effect.fnUntraced(function* (action, ask = askDesktopApp) {
  if (!getConfig().isDesktopApp) {
    return null;
  }
  const { turn, state } = yield* Tailscale;
  const addresses = yield* PhoneAddresses;
  if (action === "off") {
    // First, so that phones are refused whatever Tailscale does.
    state.turnedOff += 1;
    addresses.tailscale = null;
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
      addresses.tailscale = address;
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
