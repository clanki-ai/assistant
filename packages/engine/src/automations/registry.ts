import { and, asc, eq } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { getDb } from "@clanki/db";
import { query } from "@clanki/db/service";
import { automations } from "@clanki/db/schema";
import { parseUnknown } from "@clanki/contracts/zod/json";

import { attempt } from "@clanki/contracts/effect";
import { AppError } from "@clanki/contracts/errors";
import type {
  AutomationDefinition,
  AutomationRecord,
  CreateAutomationInput,
  UpdateAutomationInput,
} from "@clanki/contracts/automations/types";
import { automationDefinitionSchema } from "@clanki/contracts/automations/types";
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

export async function listAutomations(userId: string): Promise<AutomationRecord[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(automations)
    .where(eq(automations.userId, userId))
    .orderBy(asc(automations.createdAt));

  return rows.map((row) => toAutomationRecord(row));
}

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

export async function getAutomationByIdForExecution(id: number): Promise<AutomationRecord | null> {
  const db = getDb();
  const rows = await db.select().from(automations).where(eq(automations.id, id)).limit(1);
  const row = rows.at(0);
  return row ? toAutomationRecord(row) : null;
}

export async function createAutomation(
  userId: string,
  input: CreateAutomationInput,
): Promise<AutomationRecord> {
  validateAutomationDefinition(input.definition);

  const db = getDb();
  const now = new Date();
  const rows = await db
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
    .returning();

  const row = rows.at(0);
  if (!row) {
    throw new AppError("Automation could not be created", "internal_error", 500);
  }

  return toAutomationRecord(row);
}

export const updateAutomation = Effect.fnUntraced(function* (
  id: number,
  userId: string,
  input: UpdateAutomationInput,
) {
  yield* requireAutomation(id, userId);

  const { definition } = input;
  if (definition) {
    yield* attempt(() => validateAutomationDefinition(definition));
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

export async function listEnabledAutomationsForTrigger(
  userId: string,
  entity: string,
  triggerType: AutomationRecord["definition"]["trigger"]["type"],
): Promise<AutomationRecord[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(automations)
    .where(and(eq(automations.userId, userId), eq(automations.enabled, true)));

  return rows
    .map((row) => toAutomationRecord(row))
    .filter(
      (automation) =>
        automation.definition.trigger.entity === entity &&
        automation.definition.trigger.type === triggerType,
    );
}
