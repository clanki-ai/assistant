import * as Schema from "effect/Schema";

import { jsonRecordSchema } from "../parse.ts";
import {
  nonEmptyStringSchema,
  positiveIntSchema,
  recordOf,
  recordWith,
  strictStruct,
  withDefault,
} from "../schema.ts";

export const identifierSchema = Schema.String.check(
  Schema.isPattern(/^[a-z][a-z0-9_]*$/u, {
    message:
      "Must start with a lowercase letter and contain only lowercase letters, numbers, and underscores",
  }),
);

/**
 * Entities the app defines itself. Users and automations cannot create them or change
 * their rows. See `docs/design/core-types.md` for the types that will replace these two.
 */
const coreTypeNameSchema = Schema.Literals(["email", "person"]);

export type CoreTypeName = typeof coreTypeNameSchema.Type;

export const isCoreTypeName: (name: string) => boolean = Schema.is(coreTypeNameSchema);

const columnTypeSchema = Schema.Literals(["text", "integer", "real", "boolean"]);

const entityColumnSchema = Schema.Struct({
  name: identifierSchema,
  type: columnTypeSchema,
  required: withDefault(Schema.Boolean, false),
});

export const entityRecordSchema = Schema.Struct({
  id: Schema.Finite,
  name: Schema.String,
  managedBy: Schema.NullOr(Schema.String),
  contractVersion: Schema.NullOr(Schema.Finite),
  createdAt: Schema.DateFromString,
  columns: Schema.Array(entityColumnSchema),
});

export const linkRecordSchema = Schema.Struct({
  id: Schema.Finite,
  source: Schema.NullOr(Schema.String),
  target: Schema.NullOr(Schema.String),
  linkName: Schema.String,
  columnName: Schema.String,
  createdAt: Schema.DateFromString,
});

export const createEntitySchema = Schema.Struct({
  name: identifierSchema.check(
    Schema.makeFilter(
      (name) => !isCoreTypeName(name) || "Entity name is reserved for integrations",
    ),
  ),
  columns: withDefault(Schema.Array(entityColumnSchema), []),
});

export const updateEntitySchema = strictStruct({
  name: identifierSchema,
  addColumns: Schema.Array(entityColumnSchema).check(
    Schema.isMinLength(1, { message: "At least one column is required" }),
  ),
});

export const createLinkSchema = Schema.Struct({
  source: identifierSchema,
  target: identifierSchema,
  linkName: identifierSchema,
  required: withDefault(Schema.Boolean, false),
});

export const rowValueSchema = Schema.Union([
  Schema.String,
  Schema.Finite,
  Schema.Boolean,
  Schema.Null,
]);

const rowValuesSchema = recordOf(rowValueSchema);

export const rowRecordSchema = recordWith({ id: Schema.Finite }, rowValueSchema);

/** @internal Exported for its tests. */
export const MAX_INSERT_ROWS = 100;

const nonEmptyRowValuesSchema = rowValuesSchema.check(
  Schema.makeFilter((values) => Object.keys(values).length > 0 || "At least one value is required"),
);

const mutableEntitySchema = identifierSchema.check(
  Schema.makeFilter(
    (name) => !isCoreTypeName(name) || "Cannot modify rows in integration-managed entities",
  ),
);

export const insertRowsBodySchema = Schema.Struct({
  rows: Schema.Array(rowValuesSchema).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(MAX_INSERT_ROWS),
  ),
});

export const insertRowsSchema = Schema.Struct({
  entity: mutableEntitySchema,
  ...insertRowsBodySchema.fields,
});

export const updateRowBodySchema = Schema.Struct({ values: nonEmptyRowValuesSchema });

export const updateRowSchema = Schema.Struct({
  entity: mutableEntitySchema,
  rowId: positiveIntSchema,
  ...updateRowBodySchema.fields,
});

export const deleteRowSchema = Schema.Struct({
  entity: mutableEntitySchema,
  rowId: positiveIntSchema,
});

const listRowsOrderSchema = Schema.Literals(["asc", "desc"]);
const isListRowsLimit = Schema.isBetween({ minimum: 1, maximum: 1000 });

export const listRowsSchema = Schema.Struct({
  entity: identifierSchema,
  sort: Schema.optionalKey(identifierSchema),
  order: withDefault(listRowsOrderSchema, "asc"),
  limit: withDefault(Schema.Int.check(isListRowsLimit), 100),
  filters: withDefault(rowValuesSchema, {}),
});

export const listRowsQuerySchema = Schema.Struct({
  sort: Schema.optionalKey(identifierSchema),
  order: withDefault(listRowsOrderSchema, "asc"),
  limit: withDefault(Schema.FiniteFromString.check(Schema.isInt(), isListRowsLimit), "100"),
  /** The columns to return, with commas between them. The ID always comes with them. */
  columns: Schema.optionalKey(Schema.String),
  /** Only rows with a lower ID. With `order=desc` and the default sort, this gives the page after that row. */
  beforeId: Schema.optionalKey(Schema.FiniteFromString.check(Schema.isInt())),
  /** A filter like that on any other column, but the only one that every entity has. */
  id: Schema.optionalKey(Schema.String),
});

export type ColumnType = typeof columnTypeSchema.Type;
export type EntityColumn = typeof entityColumnSchema.Type;
export type CreateEntityInput = typeof createEntitySchema.Type;
export type UpdateEntityInput = typeof updateEntitySchema.Type;
export type CreateLinkInput = typeof createLinkSchema.Type;
export type ListRowsOptions = Omit<typeof listRowsSchema.Encoded, "entity">;
export type ListRowsQuery = typeof listRowsQuerySchema.Type;
export type RowValues = typeof rowValuesSchema.Type;

/** The column on the source entity that holds a link. */
export function linkColumnName(linkName: string): string {
  return `${linkName}_id`;
}

export const ontologyEventTypeSchema = Schema.Literals([
  "row.created",
  "row.updated",
  "row.deleted",
]);

const ontologyEventSourceSchema = Schema.Union([
  Schema.Struct({ type: Schema.Literal("api"), userId: Schema.String }),
  Schema.Struct({ type: Schema.Literal("chat"), userId: Schema.String }),
  Schema.Struct({
    type: Schema.Literal("integration"),
    userId: Schema.String,
    integrationId: positiveIntSchema,
    syncRunId: Schema.optionalKey(positiveIntSchema),
  }),
  Schema.Struct({
    type: Schema.Literal("automation"),
    userId: Schema.String,
    automationRunId: positiveIntSchema,
  }),
  Schema.Struct({ type: Schema.Literal("system") }),
]);

/** What an integration calls the item that a row was made from. */
const externalKeySchema = Schema.Struct({
  integrationId: positiveIntSchema,
  externalKind: nonEmptyStringSchema,
  externalId: nonEmptyStringSchema,
});

export const ontologyEventSchema = Schema.Struct({
  id: nonEmptyStringSchema,
  type: ontologyEventTypeSchema,
  entity: identifierSchema,
  rowId: positiveIntSchema,
  row: jsonRecordSchema,
  external: Schema.optionalKey(externalKeySchema),
  source: ontologyEventSourceSchema,
  occurredAt: nonEmptyStringSchema,
});

export type OntologyEventType = typeof ontologyEventTypeSchema.Type;
export type OntologyEventSource = typeof ontologyEventSourceSchema.Type;
export type ExternalKey = typeof externalKeySchema.Type;
export type OntologyEvent = typeof ontologyEventSchema.Type;
