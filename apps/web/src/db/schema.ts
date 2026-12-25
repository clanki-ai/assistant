export * from "./auth-schema.ts";
export * from "#/jobs/schema.ts";

import { sql } from "drizzle-orm";
import { index, int, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

import { user } from "./auth-schema.ts";

export const ontologyEntities = sqliteTable("ontology_entities", {
  id: int().primaryKey({ autoIncrement: true }),
  name: text().notNull().unique(),
  managedBy: text("managed_by"),
  contractVersion: int("contract_version"),
  createdAt: int("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const ontologyLinks = sqliteTable(
  "ontology_links",
  {
    id: int().primaryKey({ autoIncrement: true }),
    sourceEntityId: int("source_entity_id")
      .notNull()
      .references(() => ontologyEntities.id),
    targetEntityId: int("target_entity_id")
      .notNull()
      .references(() => ontologyEntities.id),
    linkName: text("link_name").notNull(),
    columnName: text("column_name").notNull(),
    createdAt: int("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("ontology_links_source_link_name").on(table.sourceEntityId, table.linkName),
  ],
);

export const integrations = sqliteTable(
  "integrations",
  {
    id: int().primaryKey({ autoIncrement: true }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    type: text().notNull(),
    displayName: text("display_name").notNull(),
    status: text().notNull(),
    config: text().notNull(),
    credentialRef: text("credential_ref"),
    contractVersion: int("contract_version").notNull(),
    lastSyncAt: int("last_sync_at", { mode: "timestamp" }),
    lastSyncError: text("last_sync_error"),
    gmailAddress: text("gmail_address"),
    watchExpiration: int("watch_expiration", { mode: "timestamp" }),
    createdAt: int("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("integrations_user_type_unique").on(table.userId, table.type),
    uniqueIndex("integrations_gmail_address_unique").on(table.gmailAddress),
  ],
);

export const integrationSyncRuns = sqliteTable(
  "integration_sync_runs",
  {
    id: int().primaryKey({ autoIncrement: true }),
    integrationId: int("integration_id")
      .notNull()
      .references(() => integrations.id, { onDelete: "cascade" }),
    status: text().notNull(),
    startedAt: int("started_at", { mode: "timestamp" }).notNull(),
    finishedAt: int("finished_at", { mode: "timestamp" }),
    stats: text().notNull(),
    cursorBefore: text("cursor_before"),
    cursorAfter: text("cursor_after"),
  },
  (table) => [
    uniqueIndex("integration_sync_runs_one_running")
      .on(table.integrationId)
      .where(sql`${table.status} = 'running'`),
  ],
);

export const integrationExternalIds = sqliteTable(
  "integration_external_ids",
  {
    id: int().primaryKey({ autoIncrement: true }),
    integrationId: int("integration_id")
      .notNull()
      .references(() => integrations.id, { onDelete: "cascade" }),
    externalKind: text("external_kind").notNull(),
    externalId: text("external_id").notNull(),
    entityName: text("entity_name").notNull(),
    rowId: int("row_id").notNull(),
  },
  (table) => [
    uniqueIndex("integration_external_ids_unique").on(
      table.integrationId,
      table.externalKind,
      table.externalId,
    ),
  ],
);

export const automations = sqliteTable("automations", {
  id: int().primaryKey({ autoIncrement: true }),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  name: text().notNull(),
  description: text(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  definition: text().notNull(),
  createdAt: int("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: int("updated_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const automationRuns = sqliteTable(
  "automation_runs",
  {
    id: int().primaryKey({ autoIncrement: true }),
    automationId: int("automation_id")
      .notNull()
      .references(() => automations.id, { onDelete: "cascade" }),
    eventId: text("event_id").notNull(),
    workflowInstanceId: text("workflow_instance_id"),
    status: text().notNull(),
    definitionSnapshot: text("definition_snapshot").notNull(),
    triggerSnapshot: text("trigger_snapshot").notNull(),
    stepResults: text("step_results"),
    error: text(),
    startedAt: int("started_at", { mode: "timestamp" }),
    finishedAt: int("finished_at", { mode: "timestamp" }),
  },
  (table) => [
    uniqueIndex("automation_runs_automation_event_unique").on(table.automationId, table.eventId),
  ],
);

/** The tool calls the assistant made in chat. Each one may run once. */
export const chatToolCalls = sqliteTable(
  "chat_tool_calls",
  {
    id: text().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    toolName: text("tool_name").notNull(),
    arguments: text().notNull(),
    status: text({ enum: ["issued", "running", "done", "denied"] })
      .notNull()
      .default("issued"),
    result: text(),
    createdAt: int("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [index("chat_tool_calls_created_at").on(table.createdAt)],
);
