import { eq } from "drizzle-orm";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";
import * as Layer from "effect/Layer";

import { getConfig } from "#/config/index.ts";
import { log } from "@clanki/contracts/log";
import { appSettings } from "@clanki/db/schema";
import { query } from "@clanki/db/service";
import { JobRunner } from "@clanki/engine/jobs";
import { Workflows } from "@clanki/engine/workflows";
import { hasRunningChats } from "#/lib/chats/index.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

import { runDesktopUpdate } from "./desktop-update.ts";

/** Hours in the time zone that the owner chose. */
const NIGHT = { from: 3, to: 5 };
const CHECK_EVERY = "10 minutes";
const LAST_TRY = "automatic-update";

export class AutomaticUpdates extends Context.Service<
  AutomaticUpdates,
  { readonly checking: FiberHandle.FiberHandle }
>()("@clanki/server/AutomaticUpdates") {
  static readonly layer = Layer.effect(
    this,
    Effect.map(FiberHandle.make(), (checking) => ({ checking })),
  );
}

const isNight = Effect.map(Clock.currentTimeMillis, (now) => {
  const hour = new Date(now).getHours();
  return hour >= NIGHT.from && hour < NIGHT.to;
});

const readLastTry = Effect.map(
  query((db) => db.select().from(appSettings).where(eq(appSettings.name, LAST_TRY))),
  (rows) => rows.at(0)?.value,
);

const saveLastTry = (value: string) =>
  query((db) =>
    db
      .insert(appSettings)
      .values({ name: LAST_TRY, value })
      .onConflictDoUpdate({ target: appSettings.name, set: { value } }),
  );

const updateAtNight = Effect.gen(function* () {
  if (!(yield* isNight)) {
    return;
  }
  const update = yield* runDesktopUpdate("check");
  // One that did not start would otherwise stop this server every night.
  if (!update?.version || !update.isAutomatic || update.version === (yield* readLastTry)) {
    return;
  }
  const { hasRunningJobs } = yield* JobRunner;
  const { isRunning } = yield* Workflows;
  if ((yield* hasRunningChats) || (yield* hasRunningJobs) || (yield* isRunning)) {
    return;
  }
  // Before the update, so that the copy of the database that a failed one puts back has it too.
  yield* saveLastTry(update.version);
  log.info(`Updating to version ${update.version}`);
  yield* runDesktopUpdate("install");
}).pipe(
  Effect.catchCause((cause) => Effect.sync(() => captureUnexpectedError(Cause.squash(cause)))),
);

export const startAutomaticUpdates = Effect.gen(function* () {
  if (!getConfig().isInstalled) {
    return;
  }
  const { checking } = yield* AutomaticUpdates;
  yield* FiberHandle.run(
    checking,
    updateAtNight.pipe(Effect.andThen(Effect.sleep(CHECK_EVERY)), Effect.forever),
  );
});
