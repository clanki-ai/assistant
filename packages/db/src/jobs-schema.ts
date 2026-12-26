import { index, int, sqliteTable, text } from "drizzle-orm/sqlite-core";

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
