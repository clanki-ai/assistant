import { and, asc, eq, isNotNull, ne, sql, type SQL } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { icloudAccounts, imapMailboxes, imapMessages, integrations } from "@clanki/db/schema";
import { query } from "@clanki/db/service";
import { AppError } from "@clanki/contracts/errors";
import type { IntegrationType } from "@clanki/contracts/integrations/types";

class IntegrationNotFound extends AppError {
  readonly _tag = "IntegrationNotFound";

  constructor(id: number) {
    super(`Integration ${id} not found`, "integration_not_found", 404);
  }
}

const findIntegrations = (where: SQL | undefined) =>
  query((db) =>
    db
      .select({
        id: integrations.id,
        type: integrations.type,
        status: integrations.status,
        lastSyncAt: integrations.lastSyncAt,
        lastSyncError: integrations.lastSyncError,
        address: sql<string | null>`coalesce(${imapMailboxes.address}, ${icloudAccounts.address})`,
        failedMessages: db.$count(
          imapMessages,
          and(
            eq(imapMessages.integrationId, integrations.id),
            ne(imapMessages.state, "imported"),
            isNotNull(imapMessages.uid),
          ),
        ),
      })
      .from(integrations)
      .leftJoin(imapMailboxes, eq(imapMailboxes.integrationId, integrations.id))
      .leftJoin(icloudAccounts, eq(icloudAccounts.integrationId, integrations.id))
      .where(where)
      .orderBy(asc(integrations.createdAt)),
  );

export const listIntegrations = (userId: string) =>
  findIntegrations(eq(integrations.userId, userId));

export const requireIntegration = Effect.fnUntraced(function* (id: number, userId: string) {
  const found = yield* findIntegrations(
    and(eq(integrations.id, id), eq(integrations.userId, userId)),
  );
  return found.at(0) ?? (yield* Effect.fail(new IntegrationNotFound(id)));
});

export const findIntegration = Effect.fnUntraced(function* (userId: string, type: IntegrationType) {
  const rows = yield* query((db) =>
    db
      .select({ id: integrations.id, lastAddress: integrations.lastAddress })
      .from(integrations)
      .where(and(eq(integrations.userId, userId), eq(integrations.type, type))),
  );
  return rows.at(0);
});

export const createIntegration = Effect.fnUntraced(function* (
  userId: string,
  type: IntegrationType,
) {
  const rows = yield* query((db) =>
    db
      .insert(integrations)
      .values({ userId, type, status: "disconnected" })
      .returning({ id: integrations.id }),
  );
  return rows.at(0) ?? (yield* Effect.die(new Error("The integration was not saved")));
});
