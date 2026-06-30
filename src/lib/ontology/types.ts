import { z } from "zod";

import { isIntegrationReservedEntityName } from "#/lib/integrations/reserved-names.ts";

import { IDENTIFIER_REGEX } from "./ddl.ts";

const identifierSchema = z
  .string()
  .regex(
    IDENTIFIER_REGEX,
    "Must start with a lowercase letter and contain only lowercase letters, numbers, and underscores",
  );

export { identifierSchema };

export const columnTypeSchema = z.enum(["text", "integer", "real", "boolean"]);

export const entityColumnSchema = z.object({
  name: identifierSchema,
  type: columnTypeSchema,
  required: z.boolean().optional().default(false),
});

export const createEntitySchema = z.object({
  name: identifierSchema.refine(
    (name) => !isIntegrationReservedEntityName(name),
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
  (name) => !isIntegrationReservedEntityName(name),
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

export const rowRecordSchema = z.object({ id: z.number() }).catchall(rowValueSchema);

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
export type EntityRecord = z.infer<typeof entityRecordSchema>;
