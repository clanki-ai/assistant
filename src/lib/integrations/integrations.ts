import { and, asc, eq, inArray } from "drizzle-orm";

import { getDb } from "#/db/index.ts";
import { integrations } from "#/db/schema.ts";

import { IntegrationError } from "./errors.ts";
import { getConnectedGoogleAccount, probeGoogleTokenHealth } from "./gmail/credentials.ts";
import { stopGmailWatch } from "./gmail/watch.ts";
import { getIntegrationTypeInfo, requireIntegrationContract } from "./registry.ts";
import { ensureIntegrationSchema } from "./schema.ts";
import { parseJsonRecord, stringifyJson } from "./serialize.ts";
import {
  integrationStatusSchema,
  integrationTypeSchema,
  type CreateIntegrationInput,
  type IntegrationRecord,
  type IntegrationStatus,
} from "./types.ts";

function toIntegrationRecord(row: typeof integrations.$inferSelect): IntegrationRecord {
  const type = integrationTypeSchema.parse(row.type);
  const status = integrationStatusSchema.parse(row.status);

  return {
    id: row.id,
    userId: row.userId,
    type,
    displayName: row.displayName,
    status,
    config: parseJsonRecord(row.config),
    credentialRef: row.credentialRef,
    contractVersion: row.contractVersion,
    lastSyncAt: row.lastSyncAt,
    lastSyncError: row.lastSyncError,
    gmailAddress: row.gmailAddress,
    watchExpiration: row.watchExpiration,
    createdAt: row.createdAt,
  };
}

async function resolveGmailConnection(userId: string): Promise<{
  status: IntegrationStatus;
  credentialRef: string | null;
  lastSyncError: string | null;
}> {
  const googleAccount = await getConnectedGoogleAccount(userId);
  if (!googleAccount) {
    return { status: "disconnected", credentialRef: null, lastSyncError: null };
  }

  const tokenHealth = await probeGoogleTokenHealth(userId);
  if (!tokenHealth.ok) {
    return {
      status: tokenHealth.code === "gmail_not_authorized" ? "error" : "connected",
      credentialRef: googleAccount.id,
      lastSyncError: tokenHealth.message,
    };
  }

  return { status: "connected", credentialRef: googleAccount.id, lastSyncError: null };
}

export async function refreshIntegrationStatus(
  integrationId: number,
  userId: string,
): Promise<IntegrationRecord> {
  const integration = await requireIntegration(integrationId, userId);

  const connection = await resolveGmailConnection(userId);
  const db = getDb();

  const rows = await db
    .update(integrations)
    .set({
      status: connection.status,
      credentialRef: connection.credentialRef,
      lastSyncError:
        connection.lastSyncError ??
        (connection.status === "connected" ? null : integration.lastSyncError),
    })
    .where(and(eq(integrations.id, integrationId), eq(integrations.userId, userId)))
    .returning();

  const row = rows.at(0);
  if (!row) {
    throw new IntegrationError(
      `Integration ${integrationId} not found`,
      "integration_not_found",
      404,
    );
  }

  return toIntegrationRecord(row);
}

export async function listIntegrations(userId: string): Promise<IntegrationRecord[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(integrations)
    .where(eq(integrations.userId, userId))
    .orderBy(asc(integrations.createdAt));

  return rows.map(toIntegrationRecord);
}

export async function getIntegrationById(
  id: number,
  userId: string,
): Promise<IntegrationRecord | null> {
  const db = getDb();
  const rows = await db
    .select()
    .from(integrations)
    .where(and(eq(integrations.id, id), eq(integrations.userId, userId)))
    .limit(1);

  const row = rows.at(0);
  return row ? toIntegrationRecord(row) : null;
}

export async function requireIntegration(id: number, userId: string): Promise<IntegrationRecord> {
  const integration = await getIntegrationById(id, userId);
  if (!integration) {
    throw new IntegrationError(`Integration ${id} not found`, "integration_not_found", 404);
  }
  return integration;
}

export async function createIntegration(
  userId: string,
  input: CreateIntegrationInput,
): Promise<IntegrationRecord> {
  const typeInfo = getIntegrationTypeInfo(input.type);
  if (!typeInfo) {
    throw new IntegrationError(
      `Unknown integration type "${input.type}"`,
      "unknown_integration_type",
      400,
    );
  }

  const contract = requireIntegrationContract(input.type);

  const db = getDb();
  const existingRows = await db
    .select()
    .from(integrations)
    .where(and(eq(integrations.userId, userId), eq(integrations.type, input.type)))
    .limit(1);

  const existing = existingRows.at(0);
  if (existing) {
    throw new IntegrationError(
      `Integration "${input.type}" already exists for this user`,
      "integration_exists",
      409,
    );
  }

  await ensureIntegrationSchema(contract);

  const connection = await resolveGmailConnection(userId);

  const insertedRows = await db
    .insert(integrations)
    .values({
      userId,
      type: input.type,
      displayName: input.displayName,
      status: connection.status,
      config: stringifyJson(input.config),
      credentialRef: connection.credentialRef,
      contractVersion: contract.version,
    })
    .returning();

  const row = insertedRows.at(0);
  if (!row) {
    throw new IntegrationError(
      "Integration was created but could not be loaded",
      "internal_error",
      500,
    );
  }

  return toIntegrationRecord(row);
}

export async function findGmailIntegrationByAddress(
  gmailAddress: string,
): Promise<IntegrationRecord | null> {
  const db = getDb();
  const normalized = gmailAddress.trim().toLowerCase();
  const rows = await db
    .select()
    .from(integrations)
    .where(and(eq(integrations.type, "gmail"), eq(integrations.gmailAddress, normalized)))
    .limit(1);

  const row = rows.at(0);
  return row ? toIntegrationRecord(row) : null;
}

export async function listGmailIntegrationsNeedingWatchRenewal(
  renewBefore: Date,
): Promise<IntegrationRecord[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(integrations)
    .where(
      and(eq(integrations.type, "gmail"), inArray(integrations.status, ["connected", "error"])),
    )
    .orderBy(asc(integrations.createdAt));

  return rows
    .map(toIntegrationRecord)
    .filter(
      (integration) =>
        !integration.watchExpiration ||
        integration.watchExpiration.getTime() <= renewBefore.getTime(),
    );
}

export async function deleteIntegration(id: number, userId: string): Promise<IntegrationRecord> {
  const integration = await requireIntegration(id, userId);

  if (integration.status !== "disconnected") {
    await stopGmailWatch(id, userId);
  }

  const db = getDb();

  await db
    .delete(integrations)
    .where(and(eq(integrations.id, id), eq(integrations.userId, userId)));

  return integration;
}
