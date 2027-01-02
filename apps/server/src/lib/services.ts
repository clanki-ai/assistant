import * as Cause from "effect/Cause";
import type * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";

import { AppError } from "@clanki/contracts/errors";
import { EntityQueries } from "@clanki/db/entity-queries";
import { Db } from "@clanki/db/service";
import { getVmFolder } from "@clanki/home";
import { integrationsLayer } from "@clanki/integrations";
import { McpServers } from "@clanki/mcp/servers";
import { McpSignIns } from "@clanki/mcp/sign-in";
import { Vm, type VmSettings } from "@clanki/vm";
import { Browsers } from "@clanki/vm/browser";
import { getConfig } from "#/config/index.ts";
import { AiRequests } from "#/lib/ai/requests.ts";
import { Installs } from "#/lib/ai/install.ts";
import { SignIns } from "#/lib/ai/sign-in.ts";
import { authLayer } from "#/lib/auth/index.ts";
import { PhoneAddress } from "#/lib/phone-address.ts";
import { Tailscale } from "#/lib/tailscale.ts";
import { automationsLayer } from "#/lib/automations.ts";
import { AutomaticUpdates } from "#/lib/automatic-updates.ts";
import { chatsLayer } from "#/lib/chats/index.ts";
import { connectedToolsLayer } from "#/lib/connected-tools/index.ts";
import { Connect } from "#/lib/connect/service.ts";
import { integrationSettings } from "#/lib/integrations.ts";
import { jobRunnerLayer, workflowsLayer } from "#/lib/jobs.ts";
import { mcpSettings } from "#/lib/mcp.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

const vmSettings: VmSettings = {
  getFolder: () => getVmFolder(getConfig().clankiHome),
  onError: captureUnexpectedError,
};

const layer = Layer.merge(jobRunnerLayer, workflowsLayer).pipe(
  Layer.provideMerge(automationsLayer),
  Layer.provideMerge(connectedToolsLayer),
  // What the jobs use, so it stops after them.
  Layer.provideMerge(
    Layer.mergeAll(
      AiRequests.layer,
      AutomaticUpdates.layer,
      Connect.layer,
      PhoneAddress.layer,
      Installs.layer,
      SignIns.layer,
      Tailscale.layer,
      authLayer,
      chatsLayer,
      integrationsLayer,
      integrationSettings,
      McpServers.layer,
      McpSignIns.layer,
      mcpSettings,
      Vm.layer(vmSettings),
      Browsers.layer(vmSettings),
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
