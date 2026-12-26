import * as Schema from "effect/Schema";

export const integrationStatusSchema = Schema.Literals([
  "connected",
  "disconnected",
  "error",
  "syncing",
]);

const syncRunStatusSchema = Schema.Literals(["running", "success", "partial", "failed"]);

export const integrationTypeSchema = Schema.Literals(["gmail"]);

/** Goes up while a sync runs. */
const countSchema = Schema.mutableKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)));

const syncStatsSchema = Schema.Struct({
  fetched: countSchema,
  inserted: countSchema,
  updated: countSchema,
  deleted: countSchema,
  skipped: countSchema,
  errors: countSchema,
});

export const integrationRecordSchema = Schema.Struct({
  id: Schema.Finite,
  type: integrationTypeSchema,
  status: integrationStatusSchema,
  /** The connected mailbox. */
  address: Schema.NullOr(Schema.String),
  lastSyncAt: Schema.NullOr(Schema.DateFromString),
  lastSyncError: Schema.NullOr(Schema.String),
  /** Messages that could not be read, and that are tried again. */
  failedMessages: Schema.Finite,
});

export const integrationSyncRunRecordSchema = Schema.Struct({
  status: syncRunStatusSchema,
  stats: syncStatsSchema,
});

export type IntegrationType = typeof integrationTypeSchema.Type;
export type SyncStats = typeof syncStatsSchema.Type;
export type IntegrationRecord = typeof integrationRecordSchema.Type;
export type IntegrationSyncRunRecord = typeof integrationSyncRunRecordSchema.Type;
