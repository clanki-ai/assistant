import { sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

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
