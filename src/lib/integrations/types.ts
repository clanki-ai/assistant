import { z } from "zod";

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

export type IntegrationStatus = z.infer<typeof integrationStatusSchema>;
export type SyncRunStatus = z.infer<typeof syncRunStatusSchema>;
export type IntegrationType = z.infer<typeof integrationTypeSchema>;
export type CreateIntegrationInput = z.infer<typeof createIntegrationSchema>;
export type SyncStats = z.infer<typeof syncStatsSchema>;

export type IntegrationRecord = {
  id: number;
  userId: string;
  type: IntegrationType;
  displayName: string;
  status: IntegrationStatus;
  config: Record<string, unknown>;
  credentialRef: string | null;
  contractVersion: number;
  lastSyncAt: Date | null;
  lastSyncError: string | null;
  gmailAddress: string | null;
  watchExpiration: Date | null;
  createdAt: Date;
};

export type IntegrationSyncRunRecord = {
  id: number;
  integrationId: number;
  status: SyncRunStatus;
  startedAt: Date;
  finishedAt: Date | null;
  stats: SyncStats;
  cursorBefore: string | null;
  cursorAfter: string | null;
};

export type IntegrationTypeInfo = {
  type: IntegrationType;
  displayName: string;
  description: string;
  requiresAuth: boolean;
  contractVersion: number;
};
