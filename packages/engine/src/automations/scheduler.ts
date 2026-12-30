import { and, eq, lte } from "drizzle-orm";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";

import type { ForEach, ScheduleTrigger, ScheduleEvent } from "@clanki/contracts/automations/types";
import type { ReportError } from "@clanki/contracts/errors";
import type { RowValues } from "@clanki/contracts/ontology/types";
import { log } from "@clanki/contracts/log";
import { topics } from "@clanki/contracts/topics";
import { type Db, query } from "@clanki/db/service";
import { announce } from "@clanki/db/changes";
import type { EntityQueries } from "@clanki/db/entity-queries";
import { automations } from "@clanki/db/schema";
import { getEntityColumns } from "@clanki/ontology/introspect";
import { listRows, readStoredRows } from "@clanki/ontology/rows";

import { matchesFilter } from "./filters.ts";
import { toAutomationRecord } from "./registry.ts";
import {
  automationRunStatements,
  findLatestAutomationRun,
  findLatestScheduledRunOfRow,
  isTerminalRunStatus,
  scheduledRowEventId,
} from "./runs.ts";
import { latestRunTime, nextRunTime } from "./schedule.ts";
import { findToday, type Today } from "./today.ts";

const POLL_INTERVAL = "1 second";

type SavedRow = Effect.Success<ReturnType<typeof listRows>>[number];

const PAGE_SIZE = 100;

/** In pages, because the texts of all rows together can be more than one answer may hold. */
const listMatchingRows = Effect.fnUntraced(
  function* ({ entity, filter }: ForEach, today: Today) {
    const columns = yield* getEntityColumns(entity);
    const matching: Array<{ rowId: number; row: RowValues }> = [];
    let page: SavedRow[] = [];
    do {
      const last = page.at(-1);
      page = yield* listRows(entity, {
        order: "desc",
        limit: PAGE_SIZE,
        ...(last && { beforeId: last.id }),
      });
      const rows = yield* readStoredRows(entity, page);
      matching.push(
        ...Arr.zipWith(page, rows, ({ id }, row) => ({ rowId: id, row })).filter(({ row }) =>
          matchesFilter(filter, row, columns, today),
        ),
      );
    } while (page.length === PAGE_SIZE);
    return matching;
  },
  // The entity may still have to be made, as for the automations that a row starts.
  Effect.catchTag("EntityNotFound", () => Effect.succeed([])),
  // The schedule stays due, so the next poll tries again.
  Effect.orDie,
);

type LatestRun = Effect.Success<ReturnType<typeof findLatestAutomationRun>>;

const isUnfinished = (run: LatestRun) => run !== null && !isTerminalRunStatus(run.status);

const getScheduledAt = (run: LatestRun) =>
  run?.triggerSnapshot.type === "schedule" ? run.triggerSnapshot.scheduledAt : null;

const logSkipped = (automationId: number, count: number) =>
  log.info("Skipping scheduled runs, because the previous ones have not finished", {
    automationId,
    count,
  });

/** One for the time itself, or one for each row. Leaves out what is still busy with an earlier time. */
const findDueEvents = Effect.fnUntraced(function* (
  automationId: number,
  trigger: ScheduleTrigger,
  forEach: ForEach | undefined,
  scheduledAt: string,
) {
  const type = "schedule" as const;
  if (!forEach) {
    const latest = yield* findLatestAutomationRun(automationId);
    if (isUnfinished(latest)) {
      logSkipped(automationId, 1);
      return [];
    }
    const previousAt = getScheduledAt(latest);
    return [{ id: `schedule:${scheduledAt}`, type, scheduledAt, previousAt }];
  }

  const { entity } = forEach;
  const rows = yield* listMatchingRows(forEach, findToday(trigger, scheduledAt));
  const events: ScheduleEvent[] = [];
  for (const { rowId, row } of rows) {
    const latest = yield* findLatestScheduledRunOfRow(automationId, entity, rowId);
    if (!isUnfinished(latest)) {
      const id = scheduledRowEventId(entity, rowId, scheduledAt);
      const previousAt = getScheduledAt(latest);
      events.push({ id, type, scheduledAt, previousAt, each: { entity, rowId, row } });
    }
  }
  if (events.length < rows.length) {
    logSkipped(automationId, rows.length - events.length);
  }
  return events;
});

const startDueRuns = Effect.fnUntraced(function* (row: typeof automations.$inferSelect, now: Date) {
  const automation = toAutomationRecord(row);
  const { definition, nextRunAt } = automation;
  const { trigger, forEach } = definition;
  if (trigger.type !== "schedule" || nextRunAt === null) {
    return;
  }

  // One time for all those that passed while the server was not running.
  const scheduledAt = latestRunTime(trigger, now).toISOString();
  const events = yield* findDueEvents(automation.id, trigger, forEach, scheduledAt);

  // An edit in the meantime has set another time, and then none of this may happen.
  const isStillDue = and(eq(automations.id, automation.id), eq(automations.nextRunAt, nextRunAt));
  yield* query(async (db) => {
    const runs = events.flatMap((event) =>
      automationRunStatements(db, automation, event, isStillDue),
    );
    const moveOn = db
      .update(automations)
      .set({ nextRunAt: nextRunTime(definition, now) })
      .where(isStillDue);
    // The runs first, because they look at the time that `moveOn` changes.
    await db.batch(Arr.append(runs, moveOn));
    announce([
      topics.automations,
      ...(events.length > 0 ? [topics.automationRuns(automation.id)] : []),
    ]);
  });
});

/** Only saves the runs that are due. The job runner does them. */
export const makeScheduler = Effect.fnUntraced(function* (onError: ReportError) {
  const polling = yield* FiberHandle.make();
  const runPolling = yield* FiberHandle.runtime(polling)<Db | EntityQueries>();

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
      yield* startDueRuns(row, now).pipe(reportCause({ automationId: row.id }));
    }
  }).pipe(reportCause({}), Effect.andThen(Effect.sleep(POLL_INTERVAL)), Effect.forever);

  return {
    start: Effect.sync(() => {
      runPolling(poll);
    }),
    stop: FiberHandle.clear(polling),
  };
});
