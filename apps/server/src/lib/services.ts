import * as Cause from "effect/Cause";
import type * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";

import { AppError } from "@clanki/contracts/errors";
import { EntityQueries } from "@clanki/db/entity-queries";
import { Db } from "@clanki/db/service";
import { Scheduler } from "@clanki/engine/automations/scheduler";
import { IcloudSync } from "@clanki/integrations/icloud/icloud-sync";
import { icloudStepTools } from "@clanki/integrations/icloud/tools";
import { MailServer } from "@clanki/integrations/mail/connection";
import { LoginLimit } from "@clanki/integrations/mail/login-limit";
import { MailSync } from "@clanki/integrations/mail/mail-sync";
import { McpServers } from "@clanki/mcp/servers";
import { McpSignIns } from "@clanki/mcp/sign-in";
import { AiRequests } from "#/lib/ai/requests.ts";
import { SignIns } from "#/lib/ai/sign-in.ts";
import { FailureLimiter } from "#/lib/auth/limiter.ts";
import { PhoneAddress } from "#/lib/auth/phone-address.ts";
import { SessionEnds } from "#/lib/auth/session-end.ts";
import { Tailscale } from "#/lib/auth/tailscale.ts";
import { Turns } from "#/lib/chats/turns.ts";
import { icloudSettings } from "#/lib/icloud.ts";
import { Connect } from "#/lib/connect/service.ts";
import { jobRunnerLayer } from "#/lib/jobs.ts";
import { mailSettings } from "#/lib/mail.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";
import { mcpSettings } from "#/lib/mcp.ts";

const layer = jobRunnerLayer.pipe(
  // What the jobs use, so it stops after them.
  Layer.provideMerge(
    Layer.mergeAll(
      AiRequests.layer,
      Connect.layer,
      FailureLimiter.layer,
      PhoneAddress.layer,
      Scheduler.layer(captureUnexpectedError),
      SessionEnds.layer,
      SignIns.layer,
      Tailscale.layer,
      Turns.layer,
      LoginLimit.layer,
      MailServer.layer,
      MailSync.layer,
      mailSettings,
      IcloudSync.layer,
      icloudSettings,
      icloudStepTools,
      McpServers.layer,
      McpSignIns.layer,
      mcpSettings,
    ),
  ),
  Layer.provideMerge(Layer.merge(Db.layer, EntityQueries.layer)),
);

export type Services = Layer.Success<typeof layer>;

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

class Interrupted extends AppError {
  readonly _tag = "Interrupted";

  constructor() {
    super("Clanki stopped before this was finished.", "interrupted", 503);
  }
}

/** When the services stop, only work that is `uninterruptible` still finishes. */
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

export async function startServices(): Promise<void> {
  const previous = holder.clankiReplaceServices;
  holder.clankiReplaceServices = replace;
  if (previous !== replace) {
    await previous?.();
  }
  await runtime.context();
}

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
