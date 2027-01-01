import { and, asc, eq } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { announce } from "@clanki/db/changes";
import { query } from "@clanki/db/service";
import { requireEntityByName } from "@clanki/ontology/entities";
import { getEntityColumns } from "@clanki/ontology/introspect";
import { checkColumnsUnmanaged, checkRowsUnmanaged } from "@clanki/ontology/rows";
import { automations } from "@clanki/db/schema";
import { parseUnknown } from "@clanki/contracts/parse";

import { AppError } from "@clanki/contracts/errors";
import type {
  AutomationDefinition,
  AutomationRecord,
  CreateAutomationInput,
  UpdateAutomationInput,
} from "@clanki/contracts/automations/types";
import { automationDefinitionSchema } from "@clanki/contracts/automations/types";
import type { OntologyEventType } from "@clanki/contracts/ontology/types";
import { topics } from "@clanki/contracts/topics";
import { findStepTools } from "./connected-tools.ts";
import { InvalidAutomation } from "./errors.ts";
import { findFilterProblem } from "./filters.ts";
import { nextRunTime, validateSchedule } from "./schedule.ts";
import { findToday } from "./today.ts";
import { validateToolInput } from "./tool-input-validation.ts";
import { validateAutomationDefinition } from "./validation.ts";

class AutomationNotFound extends AppError {
  readonly _tag = "AutomationNotFound";

  constructor(id: number) {
    super(`Automation ${id} not found`, "automation_not_found", 404);
  }
}

export function toAutomationRecord({
  provider,
  model,
  ...row
}: typeof automations.$inferSelect): AutomationRecord {
  const definition = parseUnknown(
    Schema.fromJsonString(automationDefinitionSchema),
    row.definition,
    "Invalid automation definition",
  );
  return { ...row, definition, modelChoice: { provider, model } };
}

export const listAutomations = Effect.fnUntraced(function* (userId: string) {
  const rows = yield* query((db) =>
    db
      .select()
      .from(automations)
      .where(eq(automations.userId, userId))
      .orderBy(asc(automations.createdAt)),
  );

  return rows.map((row) => toAutomationRecord(row));
});

/**
 * Rather one too many than one too few, because only a filter can be checked: what a step or a
 * condition does with the column has to be read. `problem` is null when nothing is known to be wrong.
 */
export const listAutomationsWithColumn = Effect.fnUntraced(function* (
  userId: string,
  entity: string,
  column: string,
) {
  const mention = new RegExp(String.raw`(?<![a-z0-9_])${column}(?![a-z0-9_])`, "u");
  const using = (yield* listAutomations(userId)).filter(({ definition }) => {
    const text = JSON.stringify(definition);
    const isLookedUp = definition.steps.some(
      (step) => step.type === "run_agent" && step.tables?.includes(entity),
    );
    return (
      isLookedUp || (text.includes(`"entity":${JSON.stringify(entity)}`) && mention.test(text))
    );
  });
  return yield* Effect.forEach(using, ({ id, name, definition }) =>
    checkRowFilter(definition).pipe(
      Effect.match({ onSuccess: () => null, onFailure: ({ message }) => message }),
      Effect.map((problem) => ({ id, name, problem })),
    ),
  );
});

export const requireAutomation = Effect.fnUntraced(function* (id: number, userId: string) {
  const rows = yield* query((db) =>
    db
      .select()
      .from(automations)
      .where(and(eq(automations.id, id), eq(automations.userId, userId)))
      .limit(1),
  );

  return toAutomationRecord(rows.at(0) ?? (yield* Effect.fail(new AutomationNotFound(id))));
});

export const getAutomationByIdForExecution = Effect.fnUntraced(function* (id: number) {
  const rows = yield* query((db) =>
    db.select().from(automations).where(eq(automations.id, id)).limit(1),
  );
  const row = rows.at(0);
  return row ? toAutomationRecord(row) : null;
});

/** The only check that depends on the types of the columns. */
const checkRowFilter = Effect.fnUntraced(function* ({ trigger, forEach }: AutomationDefinition) {
  const rows = trigger.type === "schedule" ? forEach : trigger;
  if (!rows) {
    return;
  }

  const { entity, filter } = rows;
  const columns = yield* getEntityColumns(entity);
  // The entity may still have to be made, such as that of mail before a mailbox is connected.
  const unknown = filter?.all?.find(({ field }) => !columns.some(({ name }) => name === field));
  if (columns.length > 0 && unknown) {
    return yield* Effect.fail(
      new InvalidAutomation(`Unknown column "${unknown.field}" in the filter on "${entity}"`),
    );
  }
  const today = findToday(trigger, new Date().toISOString());
  const problem = findFilterProblem(filter, columns, today);
  if (problem !== null) {
    return yield* Effect.fail(new InvalidAutomation(`${problem}, in the filter on "${entity}"`));
  }
});

const checkDefinition = Effect.fnUntraced(function* (
  userId: string,
  definition: AutomationDefinition,
) {
  const tools = yield* findStepTools(userId, definition);
  const { trigger, forEach } = definition;
  const eachColumns = forEach ? yield* getEntityColumns(forEach.entity) : [];
  yield* validateAutomationDefinition(
    definition,
    tools,
    eachColumns.map(({ name }) => name),
  );
  for (const step of definition.steps) {
    // Each run would refuse these too, but then it is too late to tell who writes the automation.
    switch (step.type) {
      case "run_agent":
        for (const table of step.tables ?? []) {
          yield* requireEntityByName(table);
        }
        break;
      case "call_tool":
        yield* validateToolInput(step, definition, tools);
        break;
      case "insert_row":
      case "upsert_row":
        yield* checkRowsUnmanaged(step.entity);
        break;
      case "update_row":
        yield* checkColumnsUnmanaged(step.entity, Object.keys(step.values));
        break;
      default:
    }
  }

  if (trigger.type === "schedule") {
    yield* validateSchedule(trigger);
  }
  yield* checkRowFilter(definition);
});

export const createAutomation = Effect.fnUntraced(function* (
  userId: string,
  input: CreateAutomationInput,
) {
  yield* checkDefinition(userId, input.definition);

  const now = new Date();
  const rows = yield* query(async (db) => {
    const created = await db
      .insert(automations)
      .values({
        userId,
        name: input.name,
        description: input.description ?? null,
        enabled: input.enabled,
        definition: JSON.stringify(input.definition),
        ...input.modelChoice,
        nextRunAt: input.enabled ? nextRunTime(input.definition, now) : null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    announce([topics.automations]);
    return created;
  });

  return toAutomationRecord(
    rows.at(0) ?? (yield* Effect.die(new Error("The database did not return the automation"))),
  );
});

export const updateAutomation = Effect.fnUntraced(function* (
  id: number,
  userId: string,
  input: UpdateAutomationInput,
) {
  const current = yield* requireAutomation(id, userId);

  const { definition } = input;
  if (definition) {
    yield* checkDefinition(userId, definition);
  }

  const now = new Date();
  // Counted from now, so that enabling an automation does not catch up on the time before.
  const changesSchedule = definition !== undefined || input.enabled !== undefined;
  const isEnabled = input.enabled ?? current.enabled;
  const nextRunAt = isEnabled ? nextRunTime(definition ?? current.definition, now) : null;

  const rows = yield* query(async (db) => {
    const updated = await db
      .update(automations)
      .set({
        ...(input.name === undefined ? {} : { name: input.name }),
        ...(input.description === undefined ? {} : { description: input.description }),
        ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
        ...(definition === undefined ? {} : { definition: JSON.stringify(definition) }),
        ...input.modelChoice,
        ...(changesSchedule ? { nextRunAt } : {}),
        updatedAt: now,
      })
      .where(and(eq(automations.id, id), eq(automations.userId, userId)))
      .returning();
    announce([topics.automations]);
    return updated;
  });

  return toAutomationRecord(rows.at(0) ?? (yield* Effect.fail(new AutomationNotFound(id))));
});

export const deleteAutomation = Effect.fnUntraced(function* (id: number, userId: string) {
  const rows = yield* query(async (db) => {
    const deleted = await db
      .delete(automations)
      .where(and(eq(automations.id, id), eq(automations.userId, userId)))
      .returning();
    if (deleted.length > 0) {
      announce([topics.automations, topics.automationRuns(id)]);
    }
    return deleted;
  });

  if (!rows.at(0)) {
    return yield* Effect.fail(new AutomationNotFound(id));
  }
});

export const listEnabledAutomationsForTrigger = Effect.fnUntraced(function* (
  userId: string,
  entity: string,
  triggerType: OntologyEventType,
) {
  const rows = yield* query((db) =>
    db
      .select()
      .from(automations)
      .where(and(eq(automations.userId, userId), eq(automations.enabled, true))),
  );

  return rows
    .map((row) => toAutomationRecord(row))
    .filter(
      ({ definition: { trigger } }) => trigger.type === triggerType && trigger.entity === entity,
    );
});
