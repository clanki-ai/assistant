import { z } from "zod";

export const integrationStatusSchema = z.enum(["connected", "disconnected", "error", "syncing"]);

export const syncRunStatusSchema = z.enum(["running", "success", "partial", "failed"]);

export const integrationTypeSchema = z.enum(["gmail"]);

export const syncStatsSchema = z.object({
  fetched: z.number().int().nonnegative(),
  inserted: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  deleted: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  errors: z.number().int().nonnegative(),
});

export const integrationRecordSchema = z.object({
  id: z.number(),
  type: integrationTypeSchema,
  status: integrationStatusSchema,
  /** The connected mailbox. */
  address: z.string().nullable(),
  lastSyncAt: z.coerce.date().nullable(),
  lastSyncError: z.string().nullable(),
  /** Messages that could not be read, and that are tried again. */
  failedMessages: z.number(),
});

export const integrationSyncRunRecordSchema = z.object({
  status: syncRunStatusSchema,
  stats: syncStatsSchema,
});

export type IntegrationType = z.infer<typeof integrationTypeSchema>;
export type SyncStats = z.infer<typeof syncStatsSchema>;
export type IntegrationRecord = z.infer<typeof integrationRecordSchema>;
export type IntegrationSyncRunRecord = z.infer<typeof integrationSyncRunRecordSchema>;
