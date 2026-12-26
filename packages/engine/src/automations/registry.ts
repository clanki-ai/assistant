import { and, asc, eq } from "drizzle-orm";

import { getDb } from "@clanki/db";
import { automations } from "@clanki/db/schema";
import { parseUnknown } from "@clanki/contracts/zod/json";

import { AutomationError } from "./errors.ts";
import type {
  AutomationDefinition,
  AutomationRecord,
  CreateAutomationInput,
  UpdateAutomationInput,
} from "@clanki/contracts/automations/types";
import { automationDefinitionSchema } from "@clanki/contracts/automations/types";
import { validateAutomationDefinition } from "./validation.ts";

function parseDefinition(value: string): AutomationDefinition {
  const parsed: unknown = JSON.parse(value);
  return parseUnknown(automationDefinitionSchema, parsed, "Invalid automation definition");
}

function toAutomationRecord(row: typeof automations.$inferSelect): AutomationRecord {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    description: row.description,
    enabled: row.enabled,
    definition: parseDefinition(row.definition),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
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

export async function getAutomationById(
  id: number,
  userId: string,
): Promise<AutomationRecord | null> {
  const db = getDb();
  const rows = await db
    .select()
    .from(automations)
    .where(and(eq(automations.id, id), eq(automations.userId, userId)))
    .limit(1);

  const row = rows.at(0);
  return row ? toAutomationRecord(row) : null;
}

export async function requireAutomation(id: number, userId: string): Promise<AutomationRecord> {
  const automation = await getAutomationById(id, userId);
  if (!automation) {
    throw new AutomationError(`Automation ${id} not found`, "automation_not_found", 404);
  }
  return automation;
}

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
    throw new AutomationError("Automation could not be created", "internal_error", 500);
  }

  return toAutomationRecord(row);
}

export async function updateAutomation(
  id: number,
  userId: string,
  input: UpdateAutomationInput,
): Promise<AutomationRecord> {
  await requireAutomation(id, userId);

  if (input.definition) {
    validateAutomationDefinition(input.definition);
  }

  const db = getDb();
  const rows = await db
    .update(automations)
    .set({
      ...(input.name === undefined ? {} : { name: input.name }),
      ...(input.description === undefined ? {} : { description: input.description }),
      ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
      ...(input.definition === undefined ? {} : { definition: JSON.stringify(input.definition) }),
      updatedAt: new Date(),
    })
    .where(and(eq(automations.id, id), eq(automations.userId, userId)))
    .returning();

  const row = rows.at(0);
  if (!row) {
    throw new AutomationError(`Automation ${id} not found`, "automation_not_found", 404);
  }

  return toAutomationRecord(row);
}

export async function deleteAutomation(id: number, userId: string): Promise<void> {
  const db = getDb();
  const rows = await db
    .delete(automations)
    .where(and(eq(automations.id, id), eq(automations.userId, userId)))
    .returning();

  if (!rows.at(0)) {
    throw new AutomationError(`Automation ${id} not found`, "automation_not_found", 404);
  }
}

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
