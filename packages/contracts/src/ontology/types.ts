import * as Schema from "effect/Schema";

import { jsonRecordSchema } from "../parse.ts";
import {
  nonEmptyStringSchema,
  positiveIntSchema,
  recordOf,
  recordWith,
  strictStruct,
  trimmed,
  withDefault,
} from "../schema.ts";

export const identifierSchema = Schema.String.check(
  Schema.isPattern(/^[a-z][a-z0-9_]*$/u, {
    message:
      "Must start with a lowercase letter and contain only lowercase letters, numbers, and underscores",
  }),
);

const columnTypeSchema = Schema.Literals(["text", "integer", "real", "boolean"]);

const descriptionSchema = trimmed({ minLength: 1, maxLength: 500 });

const entityColumnSchema = Schema.Struct({
  name: identifierSchema,
  type: columnTypeSchema,
  required: withDefault(Schema.Boolean, false),
  description: Schema.optionalKey(descriptionSchema),
});

const columnRecordSchema = Schema.Struct({
  name: Schema.String,
  type: columnTypeSchema,
  required: Schema.Boolean,
  description: Schema.NullOr(Schema.String),
  /** Only the integration of the table can change it. */
  isManaged: Schema.Boolean,
});

export const entityRecordSchema = Schema.Struct({
  id: Schema.Finite,
  name: Schema.String,
  description: Schema.NullOr(Schema.String),
  /** The integration that fills the table. */
  managedBy: Schema.NullOr(Schema.String),
  createdAt: Schema.DateFromString,
  columns: Schema.Array(columnRecordSchema),
});

export const linkRecordSchema = Schema.Struct({
  id: Schema.Finite,
  source: Schema.String,
  target: Schema.String,
  linkName: Schema.String,
  columnName: Schema.String,
});

export const createEntitySchema = Schema.Struct({
  name: identifierSchema,
  description: Schema.optionalKey(descriptionSchema),
  columns: withDefault(Schema.Array(entityColumnSchema), []),
});

export const updateEntitySchema = strictStruct({
  name: identifierSchema,
  description: Schema.optionalKey(descriptionSchema),
  addColumns: withDefault(Schema.Array(entityColumnSchema), []),
  /** By the name of a column that exists. */
  columnDescriptions: withDefault(recordOf(descriptionSchema), {}),
}).check(
  Schema.makeFilter(
    ({ description, addColumns, columnDescriptions }) =>
      description !== undefined ||
      addColumns.length > 0 ||
      Object.keys(columnDescriptions).length > 0 ||
      "At least one change is required",
  ),
);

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
]).annotate({ identifier: "Value" });

const rowValuesSchema = recordOf(rowValueSchema);

export const rowRecordSchema = recordWith({ id: Schema.Finite }, rowValueSchema);

/** @internal Exported for its tests. */
export const MAX_INSERT_ROWS = 100;

const nonEmptyRowValuesSchema = rowValuesSchema.check(
  Schema.makeFilter((values) => Object.keys(values).length > 0 || "At least one value is required"),
);

export const insertRowsBodySchema = Schema.Struct({
  rows: Schema.Array(rowValuesSchema).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(MAX_INSERT_ROWS),
  ),
});

export const updateRowBodySchema = Schema.Struct({ values: nonEmptyRowValuesSchema });

const listRowsOrderSchema = Schema.Literals(["asc", "desc"]);
const isListRowsLimit = Schema.isBetween({ minimum: 1, maximum: 1000 });

export const listRowsSchema = Schema.Struct({
  entity: identifierSchema,
  columns: Schema.optionalKey(Schema.Array(identifierSchema)),
  sort: Schema.optionalKey(identifierSchema),
  order: withDefault(listRowsOrderSchema, "asc"),
  limit: withDefault(Schema.Int.check(isListRowsLimit), 100),
  offset: withDefault(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)), 0),
  filters: withDefault(rowValuesSchema, {}),
});

export const listRowsQuerySchema = Schema.Struct({
  sort: Schema.optionalKey(identifierSchema),
  order: withDefault(listRowsOrderSchema, "asc"),
  limit: withDefault(Schema.FiniteFromString.check(Schema.isInt(), isListRowsLimit), "100"),
  filters: Schema.optionalKey(Schema.fromJsonString(rowValuesSchema)),
  columns: Schema.optionalKey(Schema.String),
  beforeId: Schema.optionalKey(Schema.FiniteFromString.check(Schema.isInt())),
  id: Schema.optionalKey(Schema.FiniteFromString.check(Schema.isInt())),
});

export type ColumnType = typeof columnTypeSchema.Type;
export type EntityColumn = typeof entityColumnSchema.Type;
export type ColumnShape = Pick<EntityColumn, "name" | "type" | "required">;
export type ColumnRecord = typeof columnRecordSchema.Type;
export type CreateEntityInput = typeof createEntitySchema.Type;
export type UpdateEntityInput = typeof updateEntitySchema.Type;
export type CreateLinkInput = typeof createLinkSchema.Type;
export type ListRowsOptions = Omit<typeof listRowsSchema.Encoded, "entity"> & {
  beforeId?: number;
};
export type RowValues = typeof rowValuesSchema.Type;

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

/** `following` comes first. What changed before that is not told. */
export const rowChangeEventSchema = Schema.Union([
  Schema.Struct({ type: Schema.Literal("following") }),
  Schema.Struct({ type: Schema.Literal("changed"), entities: Schema.Array(Schema.String) }),
]);

export type RowChangeEvent = typeof rowChangeEventSchema.Type;
export type OntologyEventType = typeof ontologyEventTypeSchema.Type;
export type OntologyEventSource = typeof ontologyEventSourceSchema.Type;
export type ExternalKey = typeof externalKeySchema.Type;
export type OntologyEvent = typeof ontologyEventSchema.Type;
