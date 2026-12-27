import { and, eq, lte } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";
import * as Layer from "effect/Layer";

import type { ScheduleEvent } from "@clanki/contracts/automations/types";
import type { ReportError } from "@clanki/contracts/errors";
import { log } from "@clanki/contracts/log";
import { topics } from "@clanki/contracts/topics";
import type { Database } from "@clanki/db";
import { announce } from "@clanki/db/changes";
import { automations } from "@clanki/db/schema";
import { query, type Db } from "@clanki/db/service";

import { toAutomationRecord } from "./registry.ts";
import { automationRunStatements, findLatestAutomationRun, isTerminalRunStatus } from "./runs.ts";
import { latestRunTime, nextRunTime } from "./schedule.ts";

const POLL_INTERVAL = "1 second";

/** Only saves the runs that are due. The job runner does them. */
export class Scheduler extends Context.Service<
  Scheduler,
  {
    /** Not part of the layer, because the server first cleans up at startup. */
    readonly start: Effect.Effect<void>;
    readonly stop: Effect.Effect<void>;
  }
>()("@clanki/engine/automations/Scheduler") {
  static readonly layer = (onError: ReportError) => Layer.effect(this, makeScheduler(onError));
}

const startDueRun = Effect.fnUntraced(function* (row: typeof automations.$inferSelect, now: Date) {
  const automation = toAutomationRecord(row);
  const { definition, nextRunAt } = automation;
  const { trigger } = definition;
  if (trigger.type !== "schedule" || nextRunAt === null) {
    return;
  }

  // An edit in the meantime has set another time, and then none of this may happen.
  const isStillDue = and(eq(automations.id, automation.id), eq(automations.nextRunAt, nextRunAt));
  const moveOn = (db: Database) =>
    db
      .update(automations)
      .set({ nextRunAt: nextRunTime(definition, now) })
      .where(isStillDue);

  const latest = yield* findLatestAutomationRun(automation.id);
  if (latest !== null && !isTerminalRunStatus(latest.status)) {
    log.info("Skipping a scheduled run, because the previous one has not finished", {
      automationId: automation.id,
    });
    yield* query(async (db) => {
      await moveOn(db);
      announce([topics.automations]);
    });
    return;
  }

  // One run for all the times that passed while the server was not running.
  const scheduledAt = latestRunTime(trigger, now).toISOString();
  const previous = latest?.triggerSnapshot;
  const event: ScheduleEvent = {
    id: `schedule:${scheduledAt}`,
    type: "schedule",
    scheduledAt,
    previousAt: previous?.type === "schedule" ? previous.scheduledAt : null,
  };
  // The run first, because it looks at the time that `moveOn` changes.
  yield* query(async (db) => {
    await db.batch([...automationRunStatements(db, automation, event, isStillDue), moveOn(db)]);
    announce([topics.automations, topics.automationRuns(automation.id)]);
  });
});

const makeScheduler = Effect.fnUntraced(function* (onError: ReportError) {
  const polling = yield* FiberHandle.make();
  const runPolling = yield* FiberHandle.runtime(polling)<Db>();

  const reportCause = (context: Record<string, unknown>) =>
    Effect.catchDefect((error: unknown) =>
      Effect.sync(() => onError(error, { source: "scheduler", ...context })),
    );

  const poll = Effect.gen(function* () {
    const now = new Date(yield* Clock.currentTimeMillis);
    const due = yield* query((db) =>
      db
        .select()
        .from(automations)
        .where(and(eq(automations.enabled, true), lte(automations.nextRunAt, now))),
    );
    for (const row of due) {
      yield* startDueRun(row, now).pipe(reportCause({ automationId: row.id }));
    }
  }).pipe(reportCause({}), Effect.andThen(Effect.sleep(POLL_INTERVAL)), Effect.forever);

  return {
    start: Effect.sync(() => {
      runPolling(poll);
    }),
    stop: FiberHandle.clear(polling),
  };
});
