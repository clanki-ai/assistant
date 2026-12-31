import { icloudAccounts, icloudCalendars, integrations } from "@clanki/db/schema";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";
import * as Effect from "effect/Effect";
import { afterEach, expect, it } from "vite-plus/test";

import { credentials } from "#/lib/credentials.ts";
import { runEffect, stopServices } from "#/lib/services.ts";
import { setUpTestHome } from "#/test/home.ts";

import { createAgentTools } from "./server.ts";
import { createTaskTools } from "./tasks.ts";

/** Claude Code cuts off the rest. It does not cut the descriptions in an input schema. */
const MAX_LENGTH = 4_096;

setUpTestHome();
const database = setUpTestDatabase();
afterEach(stopServices);

const notUsed = () => Effect.void;

it("describes no tool of Clanki itself in more text than reaches the AI", async () => {
  const userId = await createTestUser(database.db);
  // Without a calendar, the AI does not get the tools of iCloud.
  const credential = credentials.create("icloud", "abcd-efgh-ijkl-mnop");
  const account = { integrationId: 1, address: "ada@icloud.com", credentialId: credential.id };
  const calendar = { integrationId: 1, url: "https://caldav.icloud.com/home/", name: "Home" };
  await database.db.batch([
    credential.insert(database.db),
    database.db.insert(integrations).values({ id: 1, userId, type: "icloud", status: "connected" }),
    database.db.insert(icloudAccounts).values(account),
    database.db.insert(icloudCalendars).values(calendar),
  ]);
  const modelChoice = { provider: "claude", model: null };
  const tools = [
    ...(await runEffect(createAgentTools({ id: "chat", userId }, modelChoice, { notes: null }))),
    ...createTaskTools({
      start: notUsed,
      list: notUsed,
      read: notUsed,
      message: notUsed,
      stop: notUsed,
      staySilent: notUsed,
    }),
  ];

  const names = tools.map(({ name }) => name);
  expect(names).toContain("icloud__add_event");
  const tooLong = tools.filter(({ description }) => description.length > MAX_LENGTH);
  expect(tooLong.map(({ name }) => name)).toStrictEqual([]);
});
