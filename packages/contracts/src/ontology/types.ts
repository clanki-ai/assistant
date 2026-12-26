import { z } from "zod";

import { jsonRecordSchema } from "../zod/json.ts";

export const identifierSchema = z
  .string()
  .regex(
    /^[a-z][a-z0-9_]*$/,
    "Must start with a lowercase letter and contain only lowercase letters, numbers, and underscores",
  );

/**
 * Entities the app defines itself. Users and automations cannot create them or change
 * their rows. See `docs/design/core-types.md` for the types that will replace these two.
 */
const coreTypeNameSchema = z.enum(["email", "person"]);

export type CoreTypeName = z.infer<typeof coreTypeNameSchema>;

export function isCoreTypeName(name: string): boolean {
  return coreTypeNameSchema.safeParse(name).success;
}

const columnTypeSchema = z.enum(["text", "integer", "real", "boolean"]);

const entityColumnSchema = z.object({
  name: identifierSchema,
  type: columnTypeSchema,
  required: z.boolean().default(false),
});

export const entityRecordSchema = z.object({
  id: z.number(),
  name: z.string(),
  managedBy: z.string().nullable(),
  contractVersion: z.number().nullable(),
  createdAt: z.coerce.date(),
  columns: z.array(entityColumnSchema),
});

export const linkRecordSchema = z.object({
  id: z.number(),
  source: z.string().nullable(),
  target: z.string().nullable(),
  linkName: z.string(),
  columnName: z.string(),
  createdAt: z.coerce.date(),
});

export const createEntitySchema = z.object({
  name: identifierSchema.refine(
    (name) => !isCoreTypeName(name),
    "Entity name is reserved for integrations",
  ),
  columns: z.array(entityColumnSchema).default([]),
});

export const updateEntitySchema = z
  .object({
    name: identifierSchema,
    addColumns: z.array(entityColumnSchema).min(1, "At least one column is required"),
  })
  .strict();

export const createLinkSchema = z.object({
  source: identifierSchema,
  target: identifierSchema,
  linkName: identifierSchema,
  required: z.boolean().default(false),
});

export const rowValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export const rowRecordSchema = z.object({ id: z.number() }).catchall(rowValueSchema);

const rowValuesSchema = z.record(z.string(), rowValueSchema);

/** @internal Exported for its tests. */
export const MAX_INSERT_ROWS = 100;

const nonEmptyRowValuesSchema = rowValuesSchema.refine(
  (values) => Object.keys(values).length > 0,
  "At least one value is required",
);

const mutableEntitySchema = identifierSchema.refine(
  (name) => !isCoreTypeName(name),
  "Cannot modify rows in integration-managed entities",
);

export const insertRowsSchema = z.object({
  entity: mutableEntitySchema,
  rows: z.array(rowValuesSchema).min(1).max(MAX_INSERT_ROWS),
});

export const insertRowsBodySchema = insertRowsSchema.omit({ entity: true });

export const updateRowSchema = z.object({
  entity: mutableEntitySchema,
  rowId: z.number().int().positive(),
  values: nonEmptyRowValuesSchema,
});

export const updateRowBodySchema = updateRowSchema.pick({ values: true });

export const deleteRowSchema = z.object({
  entity: mutableEntitySchema,
  rowId: z.number().int().positive(),
});

const listRowsOrderSchema = z.enum(["asc", "desc"]);

export const listRowsSchema = z.object({
  entity: identifierSchema,
  sort: identifierSchema.optional(),
  order: listRowsOrderSchema.default("asc"),
  limit: z.number().int().min(1).max(1000).default(100),
  filters: rowValuesSchema.default({}),
});

export const listRowsQuerySchema = z.object({
  sort: identifierSchema.optional(),
  order: listRowsOrderSchema.default("asc"),
  limit: z.coerce.number<number>().int().min(1).max(1000).default(100),
});

export type ColumnType = z.infer<typeof columnTypeSchema>;
export type EntityColumn = z.infer<typeof entityColumnSchema>;
export type CreateEntityInput = z.infer<typeof createEntitySchema>;
export type UpdateEntityInput = z.infer<typeof updateEntitySchema>;
export type CreateLinkInput = z.infer<typeof createLinkSchema>;
export type ListRowsOptions = Omit<z.input<typeof listRowsSchema>, "entity">;
export type ListRowsQuery = z.infer<typeof listRowsQuerySchema>;
export type RowValues = z.infer<typeof rowValuesSchema>;

/** The column on the source entity that holds a link. */
export function linkColumnName(linkName: string): string {
  return `${linkName}_id`;
}

export const ontologyEventTypeSchema = z.enum(["row.created", "row.updated", "row.deleted"]);

const ontologyEventSourceSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("api"), userId: z.string() }),
  z.object({ type: z.literal("chat"), userId: z.string() }),
  z.object({
    type: z.literal("integration"),
    userId: z.string(),
    integrationId: z.number().int().positive(),
    syncRunId: z.number().int().positive().optional(),
  }),
  z.object({
    type: z.literal("automation"),
    userId: z.string(),
    automationRunId: z.number().int().positive(),
  }),
  z.object({ type: z.literal("system") }),
]);

/** What an integration calls the item that a row was made from. */
const externalKeySchema = z.object({
  integrationId: z.number().int().positive(),
  externalKind: z.string().min(1),
  externalId: z.string().min(1),
});

export const ontologyEventSchema = z.object({
  id: z.string().min(1),
  type: ontologyEventTypeSchema,
  entity: identifierSchema,
  rowId: z.number().int().positive(),
  row: jsonRecordSchema,
  external: externalKeySchema.optional(),
  source: ontologyEventSourceSchema,
  occurredAt: z.string().min(1),
});

export type OntologyEventType = z.infer<typeof ontologyEventTypeSchema>;
export type OntologyEventSource = z.infer<typeof ontologyEventSourceSchema>;
export type ExternalKey = z.infer<typeof externalKeySchema>;
export type OntologyEvent = z.infer<typeof ontologyEventSchema>;
