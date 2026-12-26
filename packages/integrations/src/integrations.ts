import { and, asc, eq, isNotNull, type SQL } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { imapMailboxes, imapMessages, integrations } from "@clanki/db/schema";
import { query } from "@clanki/db/service";
import { AppError } from "@clanki/contracts/errors";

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
        address: imapMailboxes.address,
        failedMessages: db.$count(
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
