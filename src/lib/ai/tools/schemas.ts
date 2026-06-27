import { z } from "zod";

import { automationDefinitionSchema } from "#/lib/automations/types.ts";
import { columnTypeSchema } from "#/lib/ontology/types.ts";

export const toolErrorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
});

export const entityColumnSchema = z.object({
  name: z.string(),
  type: columnTypeSchema,
  required: z.boolean(),
  description: z.string().nullish(),
});

export const entitySchema = z.object({
  id: z.number(),
  name: z.string(),
  description: z.string().nullable(),
  createdAt: z.string(),
  columns: z.array(entityColumnSchema),
});

export const linkSchema = z.object({
  id: z.number(),
  source: z.string().nullable(),
  target: z.string().nullable(),
  linkName: z.string(),
  columnName: z.string(),
  createdAt: z.string(),
});

export function apiDataResponseSchema<T extends z.ZodType>(dataSchema: T) {
  return z.union([z.object({ data: dataSchema }), toolErrorBodySchema]);
}

export const listEntitiesOutputSchema = apiDataResponseSchema(z.array(entitySchema));

export const createEntityOutputSchema = apiDataResponseSchema(entitySchema);

export const updateEntityOutputSchema = apiDataResponseSchema(entitySchema);

export const listLinksOutputSchema = apiDataResponseSchema(z.array(linkSchema));

export const createLinkOutputSchema = apiDataResponseSchema(linkSchema);

export const rowSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
);

export const insertRowsOutputSchema = apiDataResponseSchema(z.array(rowSchema));

export const listRowsOutputSchema = apiDataResponseSchema(z.array(rowSchema));

export const updateRowOutputSchema = apiDataResponseSchema(rowSchema);

export const deleteRowOutputSchema = apiDataResponseSchema(rowSchema);

export const automationSchema = z.object({
  id: z.number(),
  userId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  enabled: z.boolean(),
  definition: automationDefinitionSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const automationNameSchema = z.object({
  id: z.number(),
  name: z.string(),
});

export const listAutomationsOutputSchema = apiDataResponseSchema(z.array(automationNameSchema));

export const getAutomationOutputSchema = apiDataResponseSchema(automationSchema);

export const createAutomationOutputSchema = apiDataResponseSchema(automationSchema);

export const updateAutomationOutputSchema = apiDataResponseSchema(automationSchema);

export const deleteAutomationOutputSchema = apiDataResponseSchema(
  z.object({
    id: z.number(),
    deleted: z.literal(true),
  }),
);
