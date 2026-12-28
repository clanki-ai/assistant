import * as Schema from "effect/Schema";

const integrationStatusSchema = Schema.Literals(["connected", "disconnected", "error", "syncing"]);

const integrationTypeSchema = Schema.Literals(["gmail", "icloud"]);

export const integrationRecordSchema = Schema.Struct({
  id: Schema.Finite,
  type: integrationTypeSchema,
  status: integrationStatusSchema,
  address: Schema.NullOr(Schema.String),
  lastSyncAt: Schema.NullOr(Schema.DateFromString),
  lastSyncError: Schema.NullOr(Schema.String),
  failedMessages: Schema.Finite,
});

export type IntegrationType = typeof integrationTypeSchema.Type;
export type IntegrationRecord = typeof integrationRecordSchema.Type;
