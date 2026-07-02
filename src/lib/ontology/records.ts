import { z } from "zod";

import { entityColumnSchema, rowValueSchema } from "#/lib/ontology/types.ts";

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

/** Record form of row data for tool output schemas (same values as rowRecordSchema). */
export const rowToolRecordSchema = z.record(z.string(), rowValueSchema);
