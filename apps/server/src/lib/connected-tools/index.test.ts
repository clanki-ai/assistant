import type { AutomationStep } from "@clanki/contracts/automations/types";
import { ICLOUD_SERVICE } from "@clanki/contracts/integrations/icloud-events";
import {
  icloudAccounts,
  icloudCalendars,
  integrations,
  mcpServers,
  mcpTools,
} from "@clanki/db/schema";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";
import { ConnectedTools } from "@clanki/engine/automations/connected-tools";
import { createAutomation } from "@clanki/engine/automations/registry";
import { NonRetryableJobError } from "@clanki/engine/jobs";
import { startNotesServer } from "@clanki/mcp/testing";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { credentials } from "#/lib/credentials.ts";
import { runEffect, stopServices } from "#/lib/services.ts";
import { setUpTestHome } from "#/test/home.ts";

import { createConnectedTools, describeConnectedTool } from "./index.ts";

setUpTestHome();
const database = setUpTestDatabase();
let userId: string;
let notes: Awaited<ReturnType<typeof startNotesServer>>;

beforeEach(async () => {
  userId = await createTestUser(database.db);
  notes = await startNotesServer({ needsSignIn: false });
  await database.db
    .insert(mcpServers)
    .values({ id: "notes", userId, status: "connected", name: "Notes", url: notes.url });
  await database.db
    .insert(mcpTools)
    .values({ serverId: "notes", name: "create_note", inputSchema: "{}" });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await stopServices();
  await notes.close();
});

async function connectIcloud() {
  const credential = credentials.create("icloud", "abcd-efgh-ijkl-mnop");
  const account = { integrationId: 1, address: "ada@icloud.com", credentialId: credential.id };
  const calendar = { integrationId: 1, url: "https://caldav.icloud.com/home/", name: "Home" };
  await database.db.batch([
    credential.insert(database.db),
    database.db.insert(integrations).values({ id: 1, userId, type: "icloud", status: "connected" }),
    database.db.insert(icloudAccounts).values(account),
    database.db.insert(icloudCalendars).values(calendar),
  ]);
}

const save = (serverId: string, tool: string, input: Record<string, unknown>, owner = userId) => {
  const step: AutomationStep = { key: "call", type: "call_tool", serverId, tool, input };
  return runEffect(
    createAutomation(owner, {
      name: "Test",
      enabled: true,
      modelChoice: { provider: "claude", model: null },
      definition: { version: 1, trigger: { type: "row.created", entity: "mail" }, steps: [step] },
    }),
  );
};

const callAndFail = (serverId: string, tool: string, input: Record<string, unknown>) =>
  runEffect(
    ConnectedTools.use(({ call }) =>
      Effect.flip(call({ userId, serverId, tool, input, id: "event/1/call", automationRunId: 1 })),
    ),
  );

/** To every question of a sync: there is one calendar, without events. */
const ICLOUD_ANSWER = `<multistatus><response><href>/home/</href><propstat><prop>
<current-user-principal><href>/me/</href></current-user-principal>
<calendar-home-set><href>/all/</href></calendar-home-set>
<displayname>Home</displayname><resourcetype><calendar/></resourcetype><getctag>1</getctag>
</prop><status>HTTP/1.1 200 OK</status></propstat></response></multistatus>`;

const event = { calendar: "Home", title: "Dentist", start: "2026-04-10T14:00Z" };

it("lets an automation use only what its owner has connected, also while that has a problem", async () => {
  const refusal = "no connected server with this id offers it";
  await expect(save("notes", "create_note", {}, "other")).rejects.toThrow(refusal);
  await expect(save("notes", "delete_note", {})).rejects.toThrow(refusal);
  await expect(save(ICLOUD_SERVICE.id, "add_event", event)).rejects.toThrow(refusal);

  await connectIcloud();
  await database.db.update(mcpServers).set({ status: "expired" });
  await database.db.update(integrations).set({ status: "error" });

  await save("notes", "create_note", {});
  await save(ICLOUD_SERVICE.id, "add_event", event);
  await expect(save(ICLOUD_SERVICE.id, "add_event", { title: "Dentist" })).rejects.toThrow(
    "input.calendar is missing",
  );
});

it("describes every tool that the AI sees, by the name that it sees", async () => {
  await connectIcloud();
  const tools = await runEffect(createConnectedTools(userId));

  const described = await Promise.all(
    tools.map(({ name }) => runEffect(describeConnectedTool(userId, name))),
  );

  expect(described).toMatchObject([
    { serverId: "notes", server: "Notes", tool: "create_note", outputSchema: null },
    { serverId: "icloud", server: "iCloud", tool: "add_event" },
    { serverId: "icloud", server: "iCloud", tool: "change_event" },
    { serverId: "icloud", server: "iCloud", tool: "delete_event" },
  ]);
  await expect(runEffect(describeConnectedTool(userId, "icloud__send_mail"))).rejects.toThrow(
    "does not offer this",
  );
});

it("lets a call be made again only when nothing can happen twice", async () => {
  notes.onCall(() => ({ result: { content: [{ type: "text", text: "Full" }], isError: true } }));
  const refused = await callAndFail("notes", "create_note", {});
  expect(refused).toBeInstanceOf(NonRetryableJobError);
  expect(refused.message).toBe("Full");

  await connectIcloud();
  expect(await callAndFail(ICLOUD_SERVICE.id, "add_event", {})).toBeInstanceOf(
    NonRetryableJobError,
  );

  vi.stubGlobal("fetch", () => Promise.reject(new Error("Offline")));
  expect(await callAndFail("notes", "create_note", {})).toMatchObject({ code: "mcp_unavailable" });
  expect(await callAndFail(ICLOUD_SERVICE.id, "add_event", event)).toMatchObject({
    code: "icloud_not_reached",
  });

  vi.stubGlobal("fetch", (_url: string, { method }: RequestInit) =>
    Promise.resolve(
      method === "PUT"
        ? new Response(null, { status: 503 })
        : new Response(ICLOUD_ANSWER, { status: 207 }),
    ),
  );
  expect(await callAndFail(ICLOUD_SERVICE.id, "add_event", event)).toMatchObject({
    code: "icloud_unanswered",
  });
});
