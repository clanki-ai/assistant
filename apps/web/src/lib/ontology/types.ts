import { z } from "zod";

import { jsonRecordSchema } from "#/lib/zod/json.ts";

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

/** @public For the next integration. There is none now. */
export type CoreTypeName = z.infer<typeof coreTypeNameSchema>;

export function isCoreTypeName(name: string): boolean {
  return coreTypeNameSchema.safeParse(name).success;
}

export const columnTypeSchema = z.enum(["text", "integer", "real", "boolean"]);

export const entityColumnSchema = z.object({
  name: identifierSchema,
  type: columnTypeSchema,
  required: z.boolean().optional().default(false),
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
  required: z.boolean().optional().default(false),
});

export const rowValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export const rowValuesSchema = z.record(z.string(), rowValueSchema);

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

export const insertRowsBodySchema = z.object({
  rows: z.array(rowValuesSchema).min(1).max(MAX_INSERT_ROWS),
});

export const updateRowBodySchema = z.object({
  values: nonEmptyRowValuesSchema,
});

export const updateRowSchema = z.object({
  entity: mutableEntitySchema,
  rowId: z.number().int().positive(),
  values: nonEmptyRowValuesSchema,
});

export const deleteRowSchema = z.object({
  entity: mutableEntitySchema,
  rowId: z.number().int().positive(),
});

export const listRowsOrderSchema = z.enum(["asc", "desc"]);

export const listRowsSchema = z.object({
  entity: identifierSchema,
  sort: identifierSchema.optional(),
  order: listRowsOrderSchema.optional().default("asc"),
  limit: z.number().int().min(1).max(1000).optional().default(100),
  filters: rowValuesSchema.optional().default({}),
});

export const listRowsQuerySchema = z.object({
  sort: identifierSchema.optional(),
  order: listRowsOrderSchema.optional().default("asc"),
  limit: z.coerce.number().int().min(1).max(1000).optional().default(100),
});

export type ColumnType = z.infer<typeof columnTypeSchema>;
export type EntityColumn = z.infer<typeof entityColumnSchema>;
export type CreateEntityInput = z.infer<typeof createEntitySchema>;
export type UpdateEntityInput = z.infer<typeof updateEntitySchema>;
export type CreateLinkInput = z.infer<typeof createLinkSchema>;
export type ListRowsOptions = {
  sort?: string;
  order?: z.infer<typeof listRowsOrderSchema>;
  limit?: number;
  filters?: RowValues;
};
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
