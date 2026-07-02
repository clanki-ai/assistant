import { z } from "zod";

import { apiDataResponseSchema } from "#/lib/api/schemas.ts";
import { automationRecordSchema } from "#/lib/automations/types.ts";
import {
  entityRecordSchema,
  linkRecordSchema,
  rowToolRecordSchema,
} from "#/lib/ontology/records.ts";

const entityToolRecordSchema = entityRecordSchema.extend({
  createdAt: z.string(),
});

const linkToolRecordSchema = linkRecordSchema.extend({
  createdAt: z.string(),
});

const automationToolRecordSchema = automationRecordSchema.extend({
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const listEntitiesOutputSchema = apiDataResponseSchema(z.array(entityToolRecordSchema));

export const createEntityOutputSchema = apiDataResponseSchema(entityToolRecordSchema);

export const updateEntityOutputSchema = apiDataResponseSchema(entityToolRecordSchema);

export const listLinksOutputSchema = apiDataResponseSchema(z.array(linkToolRecordSchema));

export const createLinkOutputSchema = apiDataResponseSchema(linkToolRecordSchema);

export const insertRowsOutputSchema = apiDataResponseSchema(z.array(rowToolRecordSchema));

export const listRowsOutputSchema = apiDataResponseSchema(z.array(rowToolRecordSchema));

export const updateRowOutputSchema = apiDataResponseSchema(rowToolRecordSchema);

export const deleteRowOutputSchema = apiDataResponseSchema(rowToolRecordSchema);

export const automationNameSchema = z.object({
  id: z.number(),
  name: z.string(),
});

export const listAutomationsOutputSchema = apiDataResponseSchema(z.array(automationNameSchema));

export const getAutomationOutputSchema = apiDataResponseSchema(automationToolRecordSchema);

export const createAutomationOutputSchema = apiDataResponseSchema(automationToolRecordSchema);

export const updateAutomationOutputSchema = apiDataResponseSchema(automationToolRecordSchema);

export const deleteAutomationOutputSchema = apiDataResponseSchema(
  z.object({
    id: z.number(),
    deleted: z.literal(true),
  }),
);
