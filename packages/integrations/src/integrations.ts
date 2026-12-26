import { and, asc, eq, isNotNull, type SQL } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { imapMailboxes, imapMessages, integrations } from "@clanki/db/schema";
import { query } from "@clanki/db/service";
import { AppError } from "@clanki/contracts/errors";

import {
  integrationStatusSchema,
  integrationTypeSchema,
  type IntegrationRecord,
} from "@clanki/contracts/integrations/types";
import { parseUnknown } from "@clanki/contracts/parse";

class IntegrationNotFound extends AppError {
  readonly _tag = "IntegrationNotFound";

  constructor(id: number) {
    super(`Integration ${id} not found`, "integration_not_found", 404);
  }
}

const findIntegrations = Effect.fnUntraced(function* (where: SQL | undefined) {
  const rows = yield* query((db) =>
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
  return rows.map((row): IntegrationRecord => ({
    ...row,
    type: parseUnknown(integrationTypeSchema, row.type, "Invalid integration type"),
    status: parseUnknown(integrationStatusSchema, row.status, "Invalid integration status"),
  }));
});

export const listIntegrations = (userId: string) =>
  findIntegrations(eq(integrations.userId, userId));

export const requireIntegration = Effect.fnUntraced(function* (id: number, userId: string) {
  const found = yield* findIntegrations(
    and(eq(integrations.id, id), eq(integrations.userId, userId)),
  );
  return found.at(0) ?? (yield* Effect.fail(new IntegrationNotFound(id)));
});
