import type { AutomationDefinition, AutomationStep } from "@clanki/contracts/automations/types";
import { BROWSER_SERVICE } from "@clanki/contracts/integrations/browser";
import { ICLOUD_SERVICE } from "@clanki/contracts/integrations/icloud-events";
import {
  icloudAccounts,
  icloudCalendars,
  integrations,
  mcpServers,
  mcpTools,
} from "@clanki/db/schema";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";
import { ConnectedTools, createAutomation } from "@clanki/engine/automations";
import { NonRetryableJobError } from "@clanki/engine/jobs";
import { startNotesServer } from "@clanki/mcp/testing";
import { PageUnreadable } from "@clanki/vm/errors";
import { readPage } from "@clanki/vm/read-page";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { credentials } from "#/lib/credentials.ts";
import { runEffect, stopServices } from "#/lib/services.ts";
import { setUpTestHome } from "#/test/home.ts";

import { createConnectedTools, describeConnectedTool } from "./index.ts";

vi.mock(import("@clanki/vm/read-page"), async (importOriginal) => ({
  ...(await importOriginal()),
  readPage: vi.fn<typeof readPage>(),
}));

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

const onMail = { trigger: { type: "row.created" as const, entity: "mail" } };

const save = (
  serverId: string,
  tool: string,
  input: Record<string, unknown>,
  owner = userId,
  start: Pick<AutomationDefinition, "trigger" | "forEach"> = onMail,
) => {
  const step: AutomationStep = { key: "call", type: "call_tool", serverId, tool, input };
  return runEffect(
    createAutomation(owner, {
      name: "Test",
      enabled: true,
      modelChoice: { provider: "claude", model: null },
      definition: { version: 1, ...start, steps: [step] },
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
  expect(await runEffect(describeConnectedTool(userId, "read_page"))).toMatchObject({
    serverId: "browser",
    server: "Browser",
    tool: "read_page",
  });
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

const open = (address: string) => save(BROWSER_SERVICE.id, "read_page", { address });

it("lets an automation open only a fixed address, or the one in a column of its row", async () => {
  await open("https://post.example/track?code=1");
  await open("{{trigger.row.link}}");
  await save(BROWSER_SERVICE.id, "read_page", { address: "{{each.row.link}}" }, userId, {
    trigger: { type: "schedule", cron: "0 * * * *", timeZone: "UTC" },
    forEach: { entity: "parcel" },
  });
  for (const address of [
    "https://post.example/{{trigger.row.link}}",
    "{{trigger.row.link}}{{trigger.row.link}}",
    "{{trigger.row}}",
    "{{trigger.occurredAt}}",
  ]) {
    await expect(open(address)).rejects.toThrow("must be one of two things");
  }
  await expect(open("post.example")).rejects.toThrow("must be a whole address");
});

it("answers with the text of a page without its links, and may read a page again", async () => {
  const input = { address: "https://post.example/" };
  const links = [{ text: "Help", address: "https://post.example/help" }];
  const page = { ...input, title: "Parcel 1", text: "On its way", isCutOff: false, links };
  vi.mocked(readPage).mockReturnValueOnce(Effect.succeed(page));
  const call = { userId, serverId: BROWSER_SERVICE.id, tool: "read_page", input };

  expect(
    await runEffect(
      ConnectedTools.use((tools) =>
        tools.call({ ...call, id: "event/1/look", automationRunId: 1 }),
      ),
    ),
  ).toStrictEqual({ text: "Parcel 1\n\nOn its way", structured: page });

  vi.mocked(readPage).mockReturnValueOnce(Effect.fail(new PageUnreadable("Too slow")));
  expect(await callAndFail(call.serverId, call.tool, input)).toMatchObject({
    code: "page_unreadable",
  });
});

it("gives up at once when a row has no whole web address", async () => {
  const failed = await callAndFail(BROWSER_SERVICE.id, "read_page", { address: "3S123" });

  expect(failed).toBeInstanceOf(NonRetryableJobError);
  expect(failed.message).toBe("There is no web address to open.");
});
