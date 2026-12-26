import { and, asc, eq } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { query } from "@clanki/db/service";
import { getEntityColumns } from "@clanki/ontology/introspect";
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
import { InvalidAutomation } from "./errors.ts";
import { validateAutomationDefinition } from "./validation.ts";

class AutomationNotFound extends AppError {
  readonly _tag = "AutomationNotFound";

  constructor(id: number) {
    super(`Automation ${id} not found`, "automation_not_found", 404);
  }
}

function parseDefinition(value: string): AutomationDefinition {
  const parsed: unknown = JSON.parse(value);
  return parseUnknown(automationDefinitionSchema, parsed, "Invalid automation definition");
}

function toAutomationRecord(row: typeof automations.$inferSelect): AutomationRecord {
  return { ...row, definition: parseDefinition(row.definition) };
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

const checkDefinition = Effect.fnUntraced(function* (definition: AutomationDefinition) {
  yield* validateAutomationDefinition(definition);

  const { entity, filter } = definition.trigger;
  const columns = yield* getEntityColumns(entity);
  // The entity may still have to be made, such as that of mail before a mailbox is connected.
  const unknown = filter?.all?.find(({ field }) => !columns.some(({ name }) => name === field));
  if (columns.length > 0 && unknown) {
    return yield* Effect.fail(
      new InvalidAutomation(`Unknown column "${unknown.field}" in the filter on "${entity}"`),
    );
  }
});

export const createAutomation = Effect.fnUntraced(function* (
  userId: string,
  input: CreateAutomationInput,
) {
  yield* checkDefinition(input.definition);

  const now = new Date();
  const rows = yield* query((db) =>
    db
      .insert(automations)
      .values({
        userId,
        name: input.name,
        description: input.description ?? null,
        enabled: input.enabled,
        definition: JSON.stringify(input.definition),
        createdAt: now,
        updatedAt: now,
      })
      .returning(),
  );

  return toAutomationRecord(
    rows.at(0) ?? (yield* Effect.die(new Error("The database did not return the automation"))),
  );
});

export const updateAutomation = Effect.fnUntraced(function* (
  id: number,
  userId: string,
  input: UpdateAutomationInput,
) {
  yield* requireAutomation(id, userId);

  const { definition } = input;
  if (definition) {
    yield* checkDefinition(definition);
  }

  const rows = yield* query((db) =>
    db
      .update(automations)
      .set({
        ...(input.name === undefined ? {} : { name: input.name }),
        ...(input.description === undefined ? {} : { description: input.description }),
        ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
        ...(definition === undefined ? {} : { definition: JSON.stringify(definition) }),
        updatedAt: new Date(),
      })
      .where(and(eq(automations.id, id), eq(automations.userId, userId)))
      .returning(),
  );

  return toAutomationRecord(rows.at(0) ?? (yield* Effect.fail(new AutomationNotFound(id))));
});

export const deleteAutomation = Effect.fnUntraced(function* (id: number, userId: string) {
  const rows = yield* query((db) =>
    db
      .delete(automations)
      .where(and(eq(automations.id, id), eq(automations.userId, userId)))
      .returning(),
  );

  if (!rows.at(0)) {
    return yield* Effect.fail(new AutomationNotFound(id));
  }
});

export const listEnabledAutomationsForTrigger = Effect.fnUntraced(function* (
  userId: string,
  entity: string,
  triggerType: AutomationRecord["definition"]["trigger"]["type"],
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
      (automation) =>
        automation.definition.trigger.entity === entity &&
        automation.definition.trigger.type === triggerType,
    );
});
