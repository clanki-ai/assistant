export * from "./auth-schema.ts";

import { int, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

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
