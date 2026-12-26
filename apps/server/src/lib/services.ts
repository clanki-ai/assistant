import * as Cause from "effect/Cause";
import type * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";

import { AppError } from "@clanki/contracts/errors";
import { Db } from "@clanki/db/service";
import { MailServer } from "@clanki/integrations/mail/connection";
import { LoginLimit } from "@clanki/integrations/mail/login-limit";
import { MailSync } from "@clanki/integrations/mail/mail-sync";
import { AiRequests } from "#/lib/ai/requests.ts";
import { AiProviders } from "#/lib/ai/service.ts";
import { SignIns } from "#/lib/ai/sign-in.ts";
import { FailureLimiter } from "#/lib/auth/limiter.ts";
import { PhoneAddresses } from "#/lib/auth/phone-address.ts";
import { SessionEnds } from "#/lib/auth/session-end.ts";
import { Tailscale } from "#/lib/auth/tailscale.ts";
import { Turns } from "#/lib/chats/turns.ts";
import { jobRunnerLayer } from "#/lib/jobs.ts";
import { mailSettings } from "#/lib/mail.ts";

/** Everything that code in Effect can ask for. See `docs/architecture/effect.md`. */
const layer = jobRunnerLayer.pipe(
  // What the jobs use, so it stops after them.
  Layer.provideMerge(
    Layer.mergeAll(
      AiProviders.layer,
      AiRequests.layer,
      FailureLimiter.layer,
      PhoneAddresses.layer,
      SessionEnds.layer,
      SignIns.layer,
      Tailscale.layer,
      Turns.layer,
      LoginLimit.layer,
      MailServer.layer,
      MailSync.layer,
      mailSettings,
    ),
  ),
  Layer.provideMerge(Db.layer),
);

export type Services = Layer.Success<typeof layer>;

/** Starts the services when something first needs them, or in `startServices()`. */
let runtime = ManagedRuntime.make(layer);
let isReplaced = false;

/** On `globalThis`, so that a dev-server reload can stop the services of the previous version. */
const holder = globalThis as typeof globalThis & {
  clankiReplaceServices?: typeof replace | undefined;
};

/** Requests can still hold this version of the code. They must not start its services again. */
async function replace(): Promise<void> {
  isReplaced = true;
  await runtime.dispose();
}

/** Interruption is not a mistake, so nobody reports this. */
class Interrupted extends AppError {
  readonly _tag = "Interrupted";

  constructor() {
    super("Clanki stopped before this was finished.", "interrupted", 503);
  }
}

/**
 * The way from code with promises, such as the start of the server, into code in Effect. Rejects with
 * the typed error, or with what went wrong unexpectedly. `signal` interrupts the work. When the services stop, work that
 * is `uninterruptible` still finishes and gives its result.
 */
export async function runEffect<A, E>(
  effect: Effect.Effect<A, E, Services>,
  options?: { signal?: AbortSignal; uninterruptible?: boolean },
): Promise<A> {
  if (isReplaced) {
    throw new Interrupted();
  }
  const exit = await runtime.runPromiseExit(effect, options);
  if (Exit.isSuccess(exit)) {
    return exit.value;
  }
  throw Cause.hasInterruptsOnly(exit.cause) ? new Interrupted() : Cause.squash(exit.cause);
}

/** Starts all services now, so that one that cannot start stops the server from starting. */
export async function startServices(): Promise<void> {
  const previous = holder.clankiReplaceServices;
  holder.clankiReplaceServices = replace;
  if (previous !== replace) {
    await previous?.();
  }
  try {
    await runtime.context();
  } catch (error) {
    // A runtime keeps its failure, and the next request starts the server again.
    await stopServices();
    throw error;
  }
}

/** Interrupts everything that runs, and waits for its cleanup. */
export async function stopServices(): Promise<void> {
  const running = holder.clankiReplaceServices;
  holder.clankiReplaceServices = undefined;
  if (running !== replace) {
    // This version was loaded after a change, and never started.
    await running?.();
  }
  const stopped = runtime;
  runtime = ManagedRuntime.make(layer);
  await stopped.dispose();
}
