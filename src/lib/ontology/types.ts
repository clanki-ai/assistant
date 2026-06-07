import { z } from "zod";

import { IDENTIFIER_REGEX } from "./ddl.ts";

const identifierSchema = z
  .string()
  .regex(
    IDENTIFIER_REGEX,
    "Must start with a lowercase letter and contain only lowercase letters, numbers, and underscores",
  );

export const columnTypeSchema = z.enum(["text", "integer", "real", "boolean"]);

export const entityColumnSchema = z.object({
  name: identifierSchema,
  type: columnTypeSchema,
  required: z.boolean().optional().default(false),
});

export const createEntitySchema = z.object({
  name: identifierSchema,
  columns: z.array(entityColumnSchema).default([]),
});

export const createLinkSchema = z.object({
  source: identifierSchema,
  target: identifierSchema,
  linkName: identifierSchema,
  required: z.boolean().optional().default(false),
});

export const rowValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export const rowValuesSchema = z.record(z.string(), rowValueSchema);

export const insertRowSchema = z.object({
  entity: identifierSchema,
  values: rowValuesSchema,
});

export const insertRowBodySchema = z.object({
  values: rowValuesSchema,
});

export type ColumnType = z.infer<typeof columnTypeSchema>;
export type EntityColumn = z.infer<typeof entityColumnSchema>;
export type CreateEntityInput = z.infer<typeof createEntitySchema>;
export type CreateLinkInput = z.infer<typeof createLinkSchema>;
export type InsertRowInput = z.infer<typeof insertRowSchema>;
export type RowValues = z.infer<typeof rowValuesSchema>;
