import { z } from "zod";

import { automationDefinitionSchema } from "#/lib/automations/types.ts";
import { entityRecordSchema, linkRecordSchema, rowValueSchema } from "#/lib/ontology/types.ts";

export const toolErrorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
});

export const entitySchema = entityRecordSchema.extend({ createdAt: z.string() });
export const linkSchema = linkRecordSchema.extend({ createdAt: z.string() });
export const rowSchema = z.record(z.string(), rowValueSchema);

export function apiDataResponseSchema<T extends z.ZodType>(dataSchema: T) {
  return z.union([z.object({ data: dataSchema }), toolErrorBodySchema]);
}

export const listEntitiesOutputSchema = apiDataResponseSchema(z.array(entitySchema));

export const createEntityOutputSchema = apiDataResponseSchema(entitySchema);

export const updateEntityOutputSchema = apiDataResponseSchema(entitySchema);

export const listLinksOutputSchema = apiDataResponseSchema(z.array(linkSchema));

export const createLinkOutputSchema = apiDataResponseSchema(linkSchema);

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
