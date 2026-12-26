import { and, asc, eq, isNotNull, type SQL } from "drizzle-orm";

import { getDb } from "@clanki/db";
import { imapMailboxes, imapMessages, integrations } from "@clanki/db/schema";
import { AppError } from "@clanki/contracts/errors";

import {
  integrationStatusSchema,
  integrationTypeSchema,
  type IntegrationRecord,
} from "@clanki/contracts/integrations/types";
import { parseUnknown } from "@clanki/contracts/parse";

async function findIntegrations(where: SQL | undefined): Promise<IntegrationRecord[]> {
  const rows = await getDb()
    .select({
      id: integrations.id,
      type: integrations.type,
      status: integrations.status,
      lastSyncAt: integrations.lastSyncAt,
      lastSyncError: integrations.lastSyncError,
      address: imapMailboxes.address,
      failedMessages: getDb().$count(
        imapMessages,
        and(
          eq(imapMessages.integrationId, integrations.id),
          isNotNull(imapMessages.failedAt),
          isNotNull(imapMessages.uid),
        ),
      ),
    })
    .from(integrations)
    .leftJoin(imapMailboxes, eq(imapMailboxes.integrationId, integrations.id))
    .where(where)
    .orderBy(asc(integrations.createdAt));
  return rows.map((row) => ({
    ...row,
    type: parseUnknown(integrationTypeSchema, row.type, "Invalid integration type"),
    status: parseUnknown(integrationStatusSchema, row.status, "Invalid integration status"),
  }));
}

export function listIntegrations(userId: string): Promise<IntegrationRecord[]> {
  return findIntegrations(eq(integrations.userId, userId));
}

export async function requireIntegration(id: number, userId: string): Promise<IntegrationRecord> {
  const found = await findIntegrations(
    and(eq(integrations.id, id), eq(integrations.userId, userId)),
  );
  const integration = found.at(0);
  if (!integration) {
    throw new AppError(`Integration ${id} not found`, "integration_not_found", 404);
  }
  return integration;
}
