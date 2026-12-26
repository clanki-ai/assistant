import { getConfig } from "#/config/index.ts";
import {
  tailscaleReplySchema,
  type TailscaleRequest,
  type TailscaleState,
} from "@clanki/contracts/api/tailscale";
import { AppError } from "@clanki/contracts/errors";
import { parseOrNull } from "@clanki/contracts/parse";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

import { setTailscaleAddress } from "./phone-address.ts";

/** Longer than the desktop app gives the programs that it starts for one request. */
const TIMEOUT_MS = 90_000;

const FIRST_PAUSE_MS = 5_000;
const LONGEST_PAUSE_MS = 5 * 60_000;

type Action = TailscaleRequest["action"];
let lastId = 0;
const waiting = new Map<number, (state: TailscaleState) => void>();

function receive(message: unknown): void {
  const reply = parseOrNull(tailscaleReplySchema, message);
  if (reply) {
    waiting.get(reply.id)?.(reply.state);
  }
}

/** Only the desktop app starts programs. It is the parent of this process. */
async function askDesktopApp(action: Action): Promise<TailscaleState> {
  if (!process.connected) {
    // Sending would end this process.
    throw new AppError("The desktop app is gone", "unavailable", 503);
  }
  lastId += 1;
  const id = lastId;
  const { promise, resolve, reject } = Promise.withResolvers<TailscaleState>();
  const timeout = setTimeout(() => {
    reject(new AppError("The desktop app did not answer", "timeout", 504));
  }, TIMEOUT_MS);
  waiting.set(id, resolve);
  if (!process.listeners("message").includes(receive)) {
    process.on("message", receive);
  }
  process.send?.({ type: "tailscale", id, action } satisfies TailscaleRequest);
  try {
    return await promise;
  } finally {
    clearTimeout(timeout);
    waiting.delete(id);
  }
}

let retry: ReturnType<typeof setTimeout> | undefined;
let pause = FIRST_PAUSE_MS;

export function stopTailscaleRetries(): void {
  clearTimeout(retry);
  pause = FIRST_PAUSE_MS;
}

/** Tailscale can start later than Clanki, such as after the computer has started. */
function retryLater(ask: typeof askDesktopApp): void {
  clearTimeout(retry);
  retry = setTimeout(() => {
    runTailscale("check", ask).catch((error: unknown) =>
      captureUnexpectedError(error, { source: "tailscale" }),
    );
  }, pause);
  pause = Math.min(pause * 2, LONGEST_PAUSE_MS);
}

let last: Promise<unknown> = Promise.resolve();
let turnedOff = 0;

/**
 * Asks the desktop app about its Tailscale switch, or turns it, one request after the other. Phones
 * may use the address of the switch only after an answer that it works, until any other answer or
 * none. Null when no desktop app started this server.
 */
export async function runTailscale(
  action: Action,
  ask = askDesktopApp,
): Promise<TailscaleState | null> {
  if (!getConfig().isDesktopApp) {
    return null;
  }
  if (action === "off") {
    // First, so that phones are refused whatever Tailscale does.
    turnedOff += 1;
    setTailscaleAddress(null);
    stopTailscaleRetries();
  }
  const turn = turnedOff;
  const work = last.then(() => ask(action));
  last = work.catch(() => {});

  const settle = (address: string | null, shouldRetry: boolean) => {
    // Otherwise it was turned off in the meantime.
    if (turn === turnedOff) {
      setTailscaleAddress(address);
      if (shouldRetry) {
        retryLater(ask);
      } else {
        stopTailscaleRetries();
      }
    }
  };
  try {
    const state = await work;
    settle(
      state.isOn && state.problem === null ? state.address : null,
      state.problem !== null && state.isOn,
    );
    return state;
  } catch (error) {
    settle(null, action !== "off");
    throw error;
  }
}
