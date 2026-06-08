import { int, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: int().primaryKey({ autoIncrement: true }),
  googleSub: text("google_sub").notNull().unique(),
  email: text().notNull(),
  name: text(),
  avatarUrl: text("avatar_url"),
  createdAt: int("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const authHandoffs = sqliteTable("auth_handoffs", {
  id: int().primaryKey({ autoIncrement: true }),
  tokenHash: text("token_hash").notNull().unique(),
  userId: int("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: int("expires_at", { mode: "timestamp" }).notNull(),
  createdAt: int("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const sessions = sqliteTable("sessions", {
  id: int().primaryKey({ autoIncrement: true }),
  tokenHash: text("token_hash").notNull().unique(),
  userId: int("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: int("expires_at", { mode: "timestamp" }).notNull(),
  createdAt: int("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const ontologyEntities = sqliteTable("ontology_entities", {
  id: int().primaryKey({ autoIncrement: true }),
  name: text().notNull().unique(),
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
