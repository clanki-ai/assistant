import { sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { account } from "#/db/auth-schema.ts";
import { integrations } from "#/db/schema.ts";
import { subscribeAutomationsToRowEvents } from "#/lib/automations/dispatch.ts";
import { createAutomation } from "#/lib/automations/registry.ts";
import { listAutomationRuns } from "#/lib/automations/runs.ts";
import type { ReportError } from "#/lib/errors.ts";
import { createTestUser, openTestDatabase } from "#/test/database.ts";

import { GMAIL_READONLY_SCOPE } from "./gmail/scopes.ts";
import type { IntegrationSettings } from "./settings.ts";
import { syncIntegration } from "./sync.ts";

const onError = vi.fn<ReportError>();
const settings: IntegrationSettings = {
  google: null,
  gmailPush: { pubsubTopic: undefined, verificationToken: undefined },
  onError,
};
let userId: string;
let database: Awaited<ReturnType<typeof openTestDatabase>>;

/** A mailbox with one message, "m1". */
const gmail = (url: string) => {
  const { pathname } = new URL(url);
  if (pathname.endsWith("/messages")) {
    return { messages: [{ id: "m1", threadId: "t1" }] };
  }
  if (pathname.endsWith("/messages/m1")) {
    const headers = [
      { name: "Subject", value: "Your parcel" },
      { name: "From", value: "shop@example.com" },
    ];
    return { id: "m1", threadId: "t1", internalDate: "1", payload: { headers } };
  }
  return { emailAddress: "ada@example.com", historyId: "7" };
};

beforeEach(async () => {
  onError.mockClear();
  database = await openTestDatabase();
  vi.stubGlobal("fetch", async (url: string) => Response.json(gmail(url)));
  userId = await createTestUser(database.db);
  await database.db.insert(account).values({
    id: "google-1",
    accountId: "google-1",
    providerId: "google",
    userId,
    accessToken: "token",
    scope: GMAIL_READONLY_SCOPE,
  });
  await database.db.insert(integrations).values({
    userId,
    type: "gmail",
    displayName: "Gmail",
    status: "connected",
    config: "{}",
    contractVersion: 1,
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  database.dispose();
});

it("starts automations for new mail, once per message", async () => {
  subscribeAutomationsToRowEvents(vi.fn<ReportError>());
  const automation = await createAutomation(userId, {
    name: "On mail",
    enabled: true,
    definition: {
      version: 1,
      trigger: { type: "row.created", entity: "email" },
      steps: [{ key: "notify", type: "webhook", method: "POST", url: "http://127.0.0.1:1/" }],
    },
  });

  expect(await syncIntegration(1, userId, settings)).toMatchObject({
    stats: { inserted: 1, errors: 0 },
  });
  await syncIntegration(1, userId, settings);

  expect(await listAutomationRuns(automation.id)).toMatchObject([
    {
      triggerSnapshot: {
        row: { subject: "Your parcel" },
        source: { type: "integration", integrationId: 1 },
        external: { externalKind: "message", externalId: "m1" },
      },
    },
  ]);
});

it("reports a message that cannot be saved", async () => {
  await database.db.run(
    sql.raw(`CREATE TRIGGER fail BEFORE INSERT ON integration_external_ids
      BEGIN SELECT RAISE(ABORT, 'interrupted'); END`),
  );

  expect(await syncIntegration(1, userId, settings)).toMatchObject({
    status: "partial",
    stats: { inserted: 0, errors: 1 },
  });

  expect(onError).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ message: "A Gmail message could not be synced" }),
    { source: "gmail_sync", integrationId: 1, messageId: "m1" },
  );
});
