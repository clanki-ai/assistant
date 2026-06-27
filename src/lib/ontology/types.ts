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

export const DESCRIPTION_MAX_LENGTH = 500;

export const descriptionSchema = z
  .string()
  .trim()
  .min(1, "Description cannot be empty")
  .max(DESCRIPTION_MAX_LENGTH, `Description must be ${DESCRIPTION_MAX_LENGTH} characters or fewer`);

export const entityColumnSchema = z.object({
  name: identifierSchema,
  type: columnTypeSchema,
  required: z.boolean().optional().default(false),
  description: descriptionSchema.optional(),
});

export const createEntitySchema = z.object({
  name: identifierSchema.refine(
    (name) => !isIntegrationReservedEntityName(name),
    "Entity name is reserved for integrations",
  ),
  description: descriptionSchema.optional(),
  columns: z.array(entityColumnSchema).default([]),
});

export const columnDescriptionSchema = z.object({
  name: identifierSchema,
  description: descriptionSchema.nullable(),
});

export const updateEntitySchema = z
  .object({
    name: identifierSchema,
    description: descriptionSchema.nullish(),
    addColumns: z.array(entityColumnSchema).optional(),
    setColumnDescriptions: z.array(columnDescriptionSchema).optional(),
  })
  .strict()
  .refine(
    (input) =>
      input.description !== undefined ||
      (input.addColumns !== undefined && input.addColumns.length > 0) ||
      (input.setColumnDescriptions !== undefined && input.setColumnDescriptions.length > 0),
    "Provide a description, columns to add, or column descriptions to update",
  );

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

export type ColumnType = z.infer<typeof columnTypeSchema>;
export type EntityColumn = z.infer<typeof entityColumnSchema>;
export type ColumnDescription = z.infer<typeof columnDescriptionSchema>;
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
