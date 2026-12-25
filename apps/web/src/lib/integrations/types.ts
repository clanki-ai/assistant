import { z } from "zod";

import { jsonRecordSchema } from "#/lib/zod/json.ts";

export const integrationStatusSchema = z.enum(["connected", "disconnected", "error", "syncing"]);

export const syncRunStatusSchema = z.enum(["running", "success", "partial", "failed"]);

export const integrationTypeSchema = z.enum(["gmail"]);

export const createIntegrationSchema = z.object({
  type: integrationTypeSchema,
  displayName: z.string().trim().min(1).max(120),
  config: z.record(z.string(), z.unknown()).optional().default({}),
});

export const syncStatsSchema = z.object({
  fetched: z.number().int().nonnegative(),
  inserted: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  deleted: z.number().int().nonnegative().optional().default(0),
  skipped: z.number().int().nonnegative(),
  errors: z.number().int().nonnegative().optional().default(0),
});

export const integrationRecordSchema = z.object({
  id: z.number(),
  userId: z.string(),
  type: integrationTypeSchema,
  displayName: z.string(),
  status: integrationStatusSchema,
  config: jsonRecordSchema,
  credentialRef: z.string().nullable(),
  contractVersion: z.number(),
  lastSyncAt: z.coerce.date().nullable(),
  lastSyncError: z.string().nullable(),
  gmailAddress: z.string().nullable(),
  watchExpiration: z.coerce.date().nullable(),
  createdAt: z.coerce.date(),
});

export const integrationSyncRunRecordSchema = z.object({
  id: z.number(),
  integrationId: z.number(),
  status: syncRunStatusSchema,
  startedAt: z.coerce.date(),
  finishedAt: z.coerce.date().nullable(),
  stats: syncStatsSchema,
  cursorBefore: z.string().nullable(),
  cursorAfter: z.string().nullable(),
});

export const gmailAuthStateSchema = z.object({
  hasGoogleAccount: z.boolean(),
  hasGmailScope: z.boolean(),
  tokenHealthy: z.boolean(),
  tokenError: z.string().nullable(),
});

export type IntegrationStatus = z.infer<typeof integrationStatusSchema>;
export type IntegrationType = z.infer<typeof integrationTypeSchema>;
export type CreateIntegrationInput = z.infer<typeof createIntegrationSchema>;
export type SyncStats = z.infer<typeof syncStatsSchema>;
export type IntegrationRecord = z.infer<typeof integrationRecordSchema>;
export type IntegrationSyncRunRecord = z.infer<typeof integrationSyncRunRecordSchema>;

export type GmailAuthState = z.infer<typeof gmailAuthStateSchema>;

export type IntegrationTypeInfo = {
  type: IntegrationType;
  displayName: string;
  description: string;
  requiresAuth: boolean;
  contractVersion: number;
};
