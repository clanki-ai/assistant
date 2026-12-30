import { sql } from "drizzle-orm";
import {
  type AnySQLiteColumn,
  blob,
  check,
  index,
  int,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import type { AutomationRunStatus } from "@clanki/contracts/automations/types";
import type { McpServerRecord } from "@clanki/contracts/integrations/mcp";
import type { IntegrationRecord, IntegrationType } from "@clanki/contracts/integrations/types";

/** A trigger allows only one, because entity data does not say whose it is. */
export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
});

/** What the owner shares with others: whole tables and apps. What is in none is private. */
export const spaces = sqliteTable("spaces", {
  id: text().primaryKey(),
  name: text().notNull(),
  createdAt: int("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

/** Someone whom the owner invited. They can have no session yet, or several. */
export const spaceMembers = sqliteTable(
  "space_members",
  {
    id: text().primaryKey(),
    spaceId: text("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    name: text().notNull(),
    createdAt: int("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [index("space_members_space").on(table.spaceId)],
);

export const sessions = sqliteTable("sessions", {
  id: text().primaryKey(),
  secretHash: text("secret_hash").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  /** Null for the owner. Any other session may only reach the space of its member. */
  memberId: text("member_id").references(() => spaceMembers.id, { onDelete: "cascade" }),
  kind: text({ enum: ["desktop", "browser", "app"] }).notNull(),
  device: text(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  /** Where Expo sends the notifications of a phone. Null when they are off. */
  pushToken: text("push_token").unique(),
  /** The hash of the token with which the relay of Connect lets this device through. */
  relayDevice: text("relay_device"),
});

export const oneTimeLinks = sqliteTable("one_time_links", {
  id: text().primaryKey(),
  secretHash: text("secret_hash").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  // Both go to the session that the link opens.
  memberId: text("member_id").references(() => spaceMembers.id, { onDelete: "cascade" }),
  relayDevice: text("relay_device"),
});

export const jobs = sqliteTable(
  "jobs",
  {
    id: text().primaryKey(),
    type: text().notNull(),
    payload: text().notNull(),
    /** A running job is `pending` too. Finished jobs are deleted. */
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
  /** Holds its rows. Never derive it from the name, or tell anyone: a query knows only the name. */
  tableName: text("table_name").notNull().unique(),
  description: text(),
  /** The integration that fills the table. */
  managedBy: text("managed_by"),
  contractVersion: int("contract_version"),
  createdAt: int("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

/** The key allows a table only one space. */
export const spaceTables = sqliteTable("space_tables", {
  entityId: int("entity_id")
    .primaryKey()
    .references(() => ontologyEntities.id, { onDelete: "cascade" }),
  spaceId: text("space_id")
    .notNull()
    .references(() => spaces.id, { onDelete: "cascade" }),
  /** The app that it came with, and leaves with. Null when the owner turned on the table itself. */
  appSlug: text("app_slug"),
});

/** Not in the `app.json` of the app, because whoever writes an app must not decide who sees it. */
export const spaceApps = sqliteTable("space_apps", {
  slug: text().primaryKey(),
  spaceId: text("space_id")
    .notNull()
    .references(() => spaces.id, { onDelete: "cascade" }),
});

/** What SQLite does not know of a column. Those from before migration 0032 have no row. */
export const ontologyColumns = sqliteTable(
  "ontology_columns",
  {
    entityId: int("entity_id")
      .notNull()
      .references(() => ontologyEntities.id, { onDelete: "cascade" }),
    name: text().notNull(),
    description: text(),
    /** Only the integration of the table writes it. */
    isManaged: int("is_managed", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [primaryKey({ columns: [table.entityId, table.name] })],
);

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

/** Read and written only by the store in `credentials.ts`. */
export const storedCredentials = sqliteTable("stored_credentials", {
  id: text().primaryKey(),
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
    status: text().$type<IntegrationRecord["status"]>().notNull(),
    lastSyncAt: int("last_sync_at", { mode: "timestamp" }),
    lastSyncError: text("last_sync_error"),
    /** Kept after a disconnect, to recognise the mailbox again. */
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
    index("integration_external_ids_row").on(table.entityName, table.rowId),
  ],
);

export const imapMailboxes = sqliteTable("imap_mailboxes", {
  integrationId: int("integration_id")
    .primaryKey()
    .references(() => integrations.id, { onDelete: "cascade" }),
  address: text().notNull(),
  credentialId: text("credential_id")
    .notNull()
    .references(() => storedCredentials.id),
  /** The numbering that all UIDs here belong to. Null before the first sync. */
  uidValidity: text("uid_validity"),
  nextUid: int("next_uid").notNull().default(1),
  /** How many messages the server had below `nextUid`. Fewer means that some are gone. */
  messageCount: int("message_count").notNull().default(0),
  isImporting: integer("is_importing", { mode: "boolean" }).notNull().default(false),
  /** In UTC. */
  receivedOn: text("received_on"),
  receivedBytes: int("received_bytes").notNull().default(0),
  /** The part of `receivedBytes` that was for messages that could not be read before. */
  retriedBytes: int("retried_bytes").notNull().default(0),
});

export const imapMessages = sqliteTable(
  "imap_messages",
  {
    integrationId: int("integration_id")
      .notNull()
      .references(() => imapMailboxes.integrationId, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    /** Null for a message in the bin or in spam. */
    uid: int(),
    /** `MessageState` in the integrations package explains these, and what the others hold in each. */
    state: text({ enum: ["imported", "failed", "lastTry", "refused"] }).notNull(),
    failedAt: int("failed_at", { mode: "timestamp_ms" }),
    refusedBy: int("refused_by"),
  },
  (table) => [
    primaryKey({ columns: [table.integrationId, table.externalId] }),
    index("imap_messages_uid").on(table.integrationId, table.uid),
    check(
      "imap_messages_state",
      sql`case ${table.state}
        when 'imported' then ${table.failedAt} is null and ${table.refusedBy} is null
        when 'failed' then ${table.failedAt} is not null and ${table.refusedBy} is null
        when 'lastTry' then ${table.failedAt} is null and ${table.refusedBy} is null
        when 'refused' then ${table.failedAt} is not null and ${table.refusedBy} is not null
        else false end`,
    ),
  ],
);

export const icloudAccounts = sqliteTable("icloud_accounts", {
  integrationId: int("integration_id")
    .primaryKey()
    .references(() => integrations.id, { onDelete: "cascade" }),
  address: text().notNull(),
  credentialId: text("credential_id")
    .notNull()
    .references(() => storedCredentials.id),
  /** What the user chose to import. */
  syncsCalendars: integer("syncs_calendars", { mode: "boolean" }).notNull().default(true),
  syncsContacts: integer("syncs_contacts", { mode: "boolean" }).notNull().default(false),
});

/** As of the last sync. */
export const icloudCalendars = sqliteTable(
  "icloud_calendars",
  {
    integrationId: int("integration_id")
      .notNull()
      .references(() => icloudAccounts.integrationId, { onDelete: "cascade" }),
    url: text().notNull(),
    name: text().notNull(),
    /** What the user chose. */
    isSynced: integer("is_synced", { mode: "boolean" }).notNull().default(true),
  },
  (table) => [primaryKey({ columns: [table.integrationId, table.url] })],
);

/** The rows that were imported. */
export const icloudEvents = sqliteTable(
  "icloud_events",
  {
    integrationId: int("integration_id")
      .notNull()
      .references(() => integrations.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    /** Of the row, so that only events that changed are written. */
    hash: text().notNull(),
    endsAt: int("ends_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.integrationId, table.externalId] })],
);

/** The contacts that were read. A group of contacts is one too, but has no row. */
export const icloudContacts = sqliteTable(
  "icloud_contacts",
  {
    integrationId: int("integration_id")
      .notNull()
      .references(() => integrations.id, { onDelete: "cascade" }),
    url: text().notNull(),
    /** At Apple, so that only contacts that changed are downloaded. */
    version: text().notNull(),
    /** Of the row, so that only rows that changed are written. */
    hash: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.integrationId, table.url] })],
);

export const mcpServers = sqliteTable("mcp_servers", {
  id: text().primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  url: text().notNull(),
  name: text().notNull(),
  /** Null for a server whose address the user typed. */
  catalogId: text("catalog_id"),
  status: text().$type<McpServerRecord["status"]>().notNull(),
  lastError: text("last_error"),
  /** Null for a server that asks for no sign-in. */
  credentialId: text("credential_id").references(() => storedCredentials.id),
  createdAt: int("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const mcpTools = sqliteTable(
  "mcp_tools",
  {
    serverId: text("server_id")
      .notNull()
      .references(() => mcpServers.id, { onDelete: "cascade" }),
    name: text().notNull(),
    description: text(),
    inputSchema: text("input_schema").notNull(),
    /** Null when the server does not say what the tool answers. */
    outputSchema: text("output_schema"),
    /** What the server says about it. Null until Clanki has read the server again since an update. */
    readOnly: integer("read_only", { mode: "boolean" }),
    approval: text({ enum: ["ask", "allow"] })
      .notNull()
      .default("ask"),
    /** The server changed it while it was on "allow", and the user has not chosen again since. */
    changedSinceAllowed: integer("changed_since_allowed", { mode: "boolean" })
      .notNull()
      .default(false),
  },
  (table) => [primaryKey({ columns: [table.serverId, table.name] })],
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
  provider: text().notNull(),
  /** Null for the default of the provider. */
  model: text(),
  /** Null when the automation is disabled or has no schedule. */
  nextRunAt: int("next_run_at", { mode: "timestamp_ms" }),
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
    // The other one does not have the runs in the order of their ID.
    index("automation_runs_automation").on(table.automationId),
  ],
);

export const chats = sqliteTable(
  "assistant_chats",
  {
    id: text().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The AI provider that has the conversation. */
    provider: text().notNull(),
    /** Null for the default of the provider. */
    model: text(),
    /** What the user chose since, which counts from their next message on. Null when they did not. */
    nextProvider: text("next_provider"),
    nextModel: text("next_model"),
    /** Of the conversation at the provider. Null for the id of the chat, until it moves to another one. */
    sessionId: text("session_id"),
    /** Whether the provider may still miss what was said before it took the chat over. */
    needsHandover: integer("needs_handover", { mode: "boolean" }).notNull().default(false),
    title: text().notNull(),
    /** Whether it is the thread that the user talks to. The others are from before, and stay as they are. */
    isThread: integer("is_thread", { mode: "boolean" }).notNull().default(false),
    /** The chat that started this one as a task. */
    parentId: text("parent_id").references((): AnySQLiteColumn => chats.id, {
      onDelete: "cascade",
    }),
    /** The tool call of that chat that started it. */
    parentCallId: text("parent_call_id"),
    /** Whether the provider saved the conversation. If so, losing it is an error. */
    isSaved: integer("is_saved", { mode: "boolean" }).notNull().default(false),
    /** Of the notes that the conversation has. Null when it may miss some, so they are sent again. */
    notesHash: text("notes_hash"),
    createdAt: int("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: int("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("assistant_chats_user_updated_at").on(table.userId, table.updatedAt),
    index("assistant_chats_parent").on(table.parentId),
    uniqueIndex("assistant_chats_one_thread")
      .on(table.userId)
      .where(sql`${table.isThread}`),
  ],
);

export const chatMessages = sqliteTable(
  "assistant_messages",
  {
    id: int().primaryKey({ autoIncrement: true }),
    chatId: text("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    role: text({ enum: ["user", "assistant", "clanki"] }).notNull(),
    parts: text().notNull(),
    /** Those that are `waiting` go to the AI together, in the order of their ids. */
    status: text({ enum: ["waiting", "running", "done", "stopped", "failed"] }).notNull(),
    errorCode: text("error_code"),
    error: text(),
    errorResetsAt: int("error_resets_at", { mode: "timestamp_ms" }),
    createdAt: int("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("assistant_messages_chat").on(table.chatId),
    index("assistant_messages_waiting")
      .on(table.chatId)
      .where(sql`${table.status} = 'waiting'`),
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

/** Each one runs at most once: see `ToolCallStep`. */
export const chatToolCalls = sqliteTable(
  "assistant_tool_calls",
  {
    chatId: text("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    callId: text("call_id").notNull(),
    name: text().notNull(),
    /** Null for a tool of Clanki itself. */
    origin: text(),
    /** Exactly what runs, and what the user approves. */
    input: text().notNull(),
    state: text({
      // `open` is only for questions, which the user can still answer after the assistant went on.
      enum: ["waiting", "open", "ready", "running", "finished", "failed", "denied", "cancelled"],
    }).notNull(),
    result: text(),
    createdAt: int("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [primaryKey({ columns: [table.chatId, table.callId] })],
);

/** What the AI knows in every chat. Read and written only by `lib/notes.ts` in `apps/server`. */
export const notes = sqliteTable(
  "assistant_notes",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    topic: text().notNull(),
    text: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.topic] })],
);

export const appSettings = sqliteTable("clanki_settings", {
  name: text().primaryKey(),
  value: text().notNull(),
});
