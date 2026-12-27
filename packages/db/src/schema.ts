import { sql } from "drizzle-orm";
import {
  blob,
  index,
  int,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import type { AutomationRunStatus } from "@clanki/contracts/automations/types";
import type { IntegrationRecord, IntegrationType } from "@clanki/contracts/integrations/types";

/**
 * The person whose data this is. Everything belongs to them, and entity data does not even say so,
 * which is why a trigger allows only one. Not named after what it holds: `person` is an entity.
 */
export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
});

/** A browser, desktop window or phone app that may use the server. It holds `<id>.<secret>`. */
export const sessions = sqliteTable("sessions", {
  id: text().primaryKey(),
  secretHash: text("secret_hash").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  kind: text({ enum: ["desktop", "browser", "app"] }).notNull(),
  /** What kind of device it is on, such as `iPhone`. Null when the browser did not say. */
  device: text(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  /** Moves forward while the session is used. */
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});

/** Links that open one session each. The row goes when its link is used. */
export const oneTimeLinks = sqliteTable("one_time_links", {
  id: text().primaryKey(),
  secretHash: text("secret_hash").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});

export const jobs = sqliteTable(
  "jobs",
  {
    id: text().primaryKey(),
    type: text().notNull(),
    payload: text().notNull(),
    /** `pending` (waiting or running) or `failed`. Finished jobs are deleted. */
    status: text({ enum: ["pending", "failed"] })
      .notNull()
      .default("pending"),
    runAt: int("run_at", { mode: "timestamp_ms" }).notNull(),
    attempts: int().notNull().default(0),
    lockedBy: text("locked_by"),
    lockedUntil: int("locked_until", { mode: "timestamp_ms" }),
    lastError: text("last_error"),
    createdAt: int("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: int("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date()),
  },
  (table) => [index("jobs_status_run_at").on(table.status, table.runAt)],
);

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

/** Read and written only by the store in `credentials.ts`. `sealed` is encrypted. */
export const storedCredentials = sqliteTable("stored_credentials", {
  id: text().primaryKey(),
  /** What it gives access to. */
  kind: text().notNull(),
  sealed: blob({ mode: "buffer" }).notNull(),
  createdAt: int("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const integrations = sqliteTable(
  "integrations",
  {
    id: int().primaryKey({ autoIncrement: true }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    type: text().$type<IntegrationType>().notNull(),
    displayName: text("display_name").notNull(),
    status: text().$type<IntegrationRecord["status"]>().notNull(),
    config: text().notNull(),
    contractVersion: int("contract_version").notNull(),
    lastSyncAt: int("last_sync_at", { mode: "timestamp" }),
    lastSyncError: text("last_sync_error"),
    /** The mailbox of the imported mail. Kept after a disconnect, to recognise the mailbox again. */
    lastAddress: text("last_address"),
    createdAt: int("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex("integrations_user_type_unique").on(table.userId, table.type)],
);

export const integrationSyncRuns = sqliteTable(
  "integration_sync_runs",
  {
    id: int().primaryKey({ autoIncrement: true }),
    integrationId: int("integration_id")
      .notNull()
      .references(() => integrations.id, { onDelete: "cascade" }),
    status: text({ enum: ["running", "success", "partial", "failed"] }).notNull(),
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

/** How far the mailbox of an integration has been read. Deleted when it is disconnected. */
export const imapMailboxes = sqliteTable("imap_mailboxes", {
  integrationId: int("integration_id")
    .primaryKey()
    .references(() => integrations.id, { onDelete: "cascade" }),
  address: text().notNull(),
  credentialId: text("credential_id")
    .notNull()
    .references(() => storedCredentials.id),
  /** The numbering that `nextUid` and the UIDs of the messages belong to. Null before the first sync. */
  uidValidity: text("uid_validity"),
  /** Everything from this UID on is new. */
  nextUid: int("next_uid").notNull().default(1),
  /** How many messages the server had below `nextUid`. Fewer means that some are gone. */
  messageCount: int("message_count").notNull().default(0),
  /** While the first import has not finished, it goes on after a restart. */
  isImporting: integer("is_importing", { mode: "boolean" }).notNull().default(false),
  /** The day, in UTC, that `receivedBytes` is about. */
  receivedOn: text("received_on"),
  receivedBytes: int("received_bytes").notNull().default(0),
  /** The part of it that was for messages that could not be read before. */
  retriedBytes: int("retried_bytes").notNull().default(0),
});

/** The messages that the server still has, and that were imported or should have been. */
export const imapMessages = sqliteTable(
  "imap_messages",
  {
    integrationId: int("integration_id")
      .notNull()
      .references(() => imapMailboxes.integrationId, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    /** Null for a message in the bin or in spam. */
    uid: int(),
    /** When it last could not be read. Null for a message that was imported. */
    failedAt: int("failed_at", { mode: "timestamp_ms" }),
    /** The version of the reader that can never read it. See `READER_VERSION`. */
    refusedBy: int("refused_by"),
  },
  (table) => [
    primaryKey({ columns: [table.integrationId, table.externalId] }),
    index("imap_messages_uid").on(table.integrationId, table.uid),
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
    status: text().$type<AutomationRunStatus>().notNull(),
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

/** A conversation with the assistant. The vendor keeps its own copy, under the same id. */
export const chats = sqliteTable(
  "assistant_chats",
  {
    id: text().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The AI provider that has the conversation. It cannot move to another one. */
    provider: text().notNull(),
    title: text().notNull(),
    /** Whether the provider saved the conversation. If so, losing it is an error. */
    isSaved: integer("is_saved", { mode: "boolean" }).notNull().default(false),
    createdAt: int("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: int("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [index("assistant_chats_user_updated_at").on(table.userId, table.updatedAt)],
);

export const chatMessages = sqliteTable(
  "assistant_messages",
  {
    id: int().primaryKey({ autoIncrement: true }),
    chatId: text("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    role: text({ enum: ["user", "assistant"] }).notNull(),
    /** JSON. Tool calls and images are only mentioned here, and have a table of their own. */
    parts: text().notNull(),
    status: text({ enum: ["running", "done", "stopped", "failed"] }).notNull(),
    errorCode: text("error_code"),
    error: text(),
    createdAt: int("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("assistant_messages_chat").on(table.chatId),
    uniqueIndex("assistant_messages_one_running")
      .on(table.chatId)
      .where(sql`${table.status} = 'running'`),
  ],
);

export const chatImages = sqliteTable(
  "assistant_images",
  {
    id: text().primaryKey(),
    chatId: text("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    mimeType: text("mime_type").notNull(),
    data: blob({ mode: "buffer" }).notNull(),
  },
  (table) => [index("assistant_images_chat").on(table.chatId)],
);

/** Every tool call of the assistant. Each one runs at most once: see `ToolCallState`. */
export const chatToolCalls = sqliteTable(
  "assistant_tool_calls",
  {
    chatId: text("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    callId: text("call_id").notNull(),
    name: text().notNull(),
    /** JSON of exactly what runs, and what the user approves. */
    input: text().notNull(),
    state: text({
      enum: ["waiting", "ready", "running", "finished", "failed", "denied", "cancelled"],
    }).notNull(),
    result: text(),
    createdAt: int("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [primaryKey({ columns: [table.chatId, table.callId] })],
);

/** Choices of the user that apply to the whole app, as JSON. */
export const appSettings = sqliteTable("clanki_settings", {
  name: text().primaryKey(),
  value: text().notNull(),
});
