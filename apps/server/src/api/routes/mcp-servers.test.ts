import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { mcpCheckApi, mcpServersApi, mcpSignInApi } from "@clanki/contracts/api/endpoints";
import { MCP_RETURN_URL } from "@clanki/contracts/connect/account";
import { MCP_RETURN_PORT_HEADER } from "@clanki/contracts/integrations/mcp";
import type { McpCatalogEntry } from "@clanki/contracts/integrations/mcp-catalog";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";
import { mcpTools, storedCredentials } from "@clanki/db/schema";
import { readMissingLabels } from "@clanki/mcp/servers";
import { startNotesServer } from "@clanki/mcp/testing";
import { createApp } from "#/api/app.ts";
import { routes } from "#/api/routes.ts";
import type { Session } from "#/lib/auth/index.ts";
import { credentials } from "#/lib/credentials.ts";
import { runEffect, stopServices } from "#/lib/services.ts";
import { setUpTestHome } from "#/test/home.ts";
import { testSession } from "#/test/session.ts";

let session: Session | null;
vi.mock(import("#/lib/auth/index.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  getSessionFromRequest: () => Effect.succeed(session),
}));
const catalog = vi.hoisted((): McpCatalogEntry[] => []);
vi.mock(import("@clanki/contracts/integrations/mcp-catalog"), () => ({ mcpCatalog: catalog }));
setUpTestHome();
const database = setUpTestDatabase();
const app = createApp(routes);

let notes: Awaited<ReturnType<typeof startNotesServer>>;
/** Every answer of the API. */
let answers: string[];

beforeEach(async () => {
  session = { ...testSession, kind: "desktop" };
  answers = [];
  catalog.length = 0;
  notes = await startNotesServer();
  await createTestUser(database.db);
});
afterEach(async () => {
  vi.useRealTimers();
  await stopServices();
  await notes.close();
});

async function ask(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const url = path.startsWith("http:") ? path : `http://127.0.0.1:3000${path}`;
  const init = {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
  const response = await app(new Request(url, init));
  const text = (await response?.text()) ?? "";
  answers.push(text);
  return { status: response?.status, text };
}
const signInSchema = Schema.Struct({ type: Schema.Literal("sign-in"), url: Schema.String });
const parseData = <T>(schema: Schema.Decoder<T>, text: string): T =>
  Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Struct({ data: schema })))(text).data;

const list = async () =>
  parseData(mcpServersApi.endpoints.GET.data, (await ask("GET", "/api/mcp-servers")).text);
const choose = (body: unknown) => ask("POST", "/api/mcp-servers", body);
const add = (url: string) => choose({ url });

/** What the page of the server sends the browser back with. */
async function signIn(step = add(notes.url)) {
  const { url } = parseData(signInSchema, (await step).text);
  const page = await fetch(url, { redirect: "manual" });
  return page.headers.get("location") ?? "";
}

async function connect(step = add(notes.url)) {
  const callback = await signIn(step);
  session = null;
  expect(await ask("GET", callback)).toMatchObject({ status: 200 });
  session = { ...testSession, kind: "desktop" };
  return parseData(mcpSignInApi.endpoints.GET.data, (await ask("GET", mcpSignInApi.path)).text);
}

it("connects a server, and forgets its tokens when it is disconnected", async () => {
  const server = await connect();
  expect(server).toMatchObject({
    name: "Acme Notes",
    status: "connected",
    tools: [
      { name: "create_note", description: "Writes a new note in a notebook." },
      { name: "list_notebooks", description: null },
      { name: "search_notes", description: "Finds notes by their text." },
    ],
  });
  expect(await list()).toStrictEqual([server]);
  expect(await database.db.select().from(storedCredentials)).toHaveLength(1);

  expect(await ask("DELETE", `/api/mcp-servers/${server.id}`)).toMatchObject({ status: 200 });
  expect(await list()).toStrictEqual([]);
  expect(await database.db.select().from(storedCredentials)).toStrictEqual([]);
  expect(await database.db.select().from(mcpTools)).toStrictEqual([]);

  expect(notes.secrets).toHaveLength(3);
  const leaked = notes.secrets.filter((secret) => answers.some((text) => text.includes(secret)));
  expect(leaked).toStrictEqual([]);
});

it("lets the browser of a sign-in in once, and only with its state", async () => {
  const callback = await signIn();
  session = null;
  const forged = new URL(callback);
  forged.searchParams.set("state", "guess");
  expect(await ask("GET", forged.href)).toMatchObject({ status: 409 });
  expect(await ask("POST", callback)).toMatchObject({ status: 401 });
  expect(await ask("GET", callback.replace("127.0.0.1", "mac.example"))).toMatchObject({
    status: 401,
  });

  expect(await ask("GET", callback)).toMatchObject({ status: 200 });
  expect(await ask("GET", callback)).toMatchObject({ status: 409 });
});

it("renews the access, and asks for a new sign-in once that is refused", async () => {
  const server = await connect();
  notes.endAccess();
  const checks = await Promise.all([ask("POST", mcpCheckApi.path), ask("POST", mcpCheckApi.path)]);
  expect(checks.map(({ status }) => status)).toStrictEqual([200, 200]);
  expect(await list()).toStrictEqual([server]);
  expect(await database.db.select().from(storedCredentials)).toHaveLength(1);

  notes.revoke();
  await ask("POST", mcpCheckApi.path);
  expect(await list()).toMatchObject([{ id: server.id, status: "expired", tools: server.tools }]);

  await ask("GET", await signIn(ask("POST", `/api/mcp-servers/${server.id}/sign-in`)));
  expect(await list()).toStrictEqual([server]);
  expect(await database.db.select().from(storedCredentials)).toHaveLength(1);
});

it("connects a server that speaks only the newest version of MCP", async () => {
  await notes.close();
  notes = await startNotesServer({ isModern: true });
  expect(await connect()).toMatchObject({
    name: "Acme Notes",
    status: "connected",
    tools: [{ name: "create_note" }, { name: "list_notebooks" }, { name: "search_notes" }],
  });
});

it("says what is wrong with an address, without the answer of the server", async () => {
  const other = await add(notes.url.replace("/mcp", "/other"));
  expect(other.status).toBe(502);
  expect(other.text).toContain("not like an MCP server");

  const callback = new URL(await signIn());
  const waiting = ask("GET", mcpSignInApi.path);
  callback.searchParams.set("code", "wrong-code");
  const page = await ask("GET", callback.href);
  expect(page.status).toBe(502);
  expect(page.text).not.toMatch(/wrong-code|secret-reason/);
  expect((await waiting).text).toContain("mcp_sign_in_failed");
  expect(await list()).toStrictEqual([]);
});

it("connects an entry of the catalog once, at the address of the catalog", async () => {
  catalog.push({ id: "notes", name: "My Notes", description: "", group: "notes", url: notes.url });
  expect(await choose({ catalogId: "other" })).toMatchObject({ status: 404 });
  const both = { catalogId: "notes", url: "https://other.example/mcp" };
  expect(await choose(both)).toMatchObject({ status: 400 });

  const server = await connect(choose({ catalogId: "notes" }));
  expect(server).toMatchObject({
    name: "My Notes",
    catalogId: "notes",
    host: new URL(notes.url).host,
  });
  expect(await choose({ catalogId: "notes" })).toMatchObject({ status: 409 });
  expect(await add(notes.url)).toMatchObject({ status: 409 });
  expect(await list()).toStrictEqual([server]);
});

it("takes a typed address that is in the catalog for that entry", async () => {
  catalog.push({ id: "notes", name: "My Notes", description: "", group: "notes", url: notes.url });
  expect(await connect(add(`${notes.url}/?from=me`))).toMatchObject({
    name: "My Notes",
    catalogId: "notes",
  });
});

it("refuses an answer that is not from the server that the user signed in to", async () => {
  const other = new URL(await signIn());
  other.searchParams.set("iss", "https://other.example");
  expect(await ask("GET", other.href)).toMatchObject({ status: 502 });

  // The server says that it always names itself.
  const nameless = new URL(await signIn());
  nameless.searchParams.delete("iss");
  expect(await ask("GET", nameless.href)).toMatchObject({ status: 502 });
  expect(await list()).toStrictEqual([]);
});

it("lets only the phone that began a sign-in complete it", async () => {
  session = { ...testSession, kind: "app", id: "phone" };
  const back = new URL(await signIn());
  expect(back.origin + back.pathname).toBe(MCP_RETURN_URL);

  const answer = Object.fromEntries(back.searchParams);
  const complete = () => ask("POST", mcpSignInApi.path, answer);
  expect(await ask("GET", `${mcpSignInApi.path}/callback${back.search}`)).toMatchObject({
    status: 409,
  });
  session = { ...testSession, kind: "app", id: "other-phone" };
  expect(await complete()).toMatchObject({ status: 409 });

  session = { ...testSession, kind: "app", id: "phone" };
  const { status, text } = await complete();
  expect(status).toBe(200);
  expect(await list()).toStrictEqual([parseData(mcpSignInApi.endpoints.POST.data, text)]);
  expect(await complete()).toMatchObject({ status: 409 });
});

it("sends the browser back to the other computer that began a sign-in", async () => {
  session = { ...testSession, kind: "app", id: "other-computer" };
  const start = (port: string) =>
    ask("POST", "/api/mcp-servers", { url: notes.url }, { [MCP_RETURN_PORT_HEADER]: port });
  const back = new URL(await signIn(start("23456")));
  expect(back.origin + back.pathname).toBe("http://127.0.0.1:23456/api/mcp-sign-in/callback");
  expect(await start("1@evil.example")).toMatchObject({ status: 500 });

  const answer = Object.fromEntries(back.searchParams);
  expect(await ask("POST", mcpSignInApi.path, answer)).toMatchObject({ status: 200 });
  expect(await list()).toHaveLength(1);
});

const codeStepSchema = Schema.Struct({
  type: Schema.Literal("code"),
  url: Schema.String,
  code: Schema.String,
});

async function startCodeServer() {
  await notes.close();
  notes = await startNotesServer({ clientId: "clanki-app" });
  catalog.push({
    id: "notes",
    name: "My Notes",
    description: "",
    group: "notes",
    url: notes.url,
    app: { clientId: "clanki-app", accessUrl: "https://notes.example/access" },
  });
}
const waitForServer = () => ask("GET", mcpSignInApi.path);

it("signs in with a code, renews that access, and signs in with a new code", async () => {
  await startCodeServer();
  const step = parseData(codeStepSchema, (await choose({ catalogId: "notes" })).text);
  expect(step.code).toBe("ABCD-1234");
  const waiting = waitForServer();
  expect(await list()).toStrictEqual([]);
  notes.answerCodes("");
  const server = parseData(mcpSignInApi.endpoints.GET.data, (await waiting).text);
  expect(server).toMatchObject({ name: "My Notes", catalogId: "notes", status: "connected" });

  notes.endAccess();
  await ask("POST", mcpCheckApi.path);
  expect(await list()).toStrictEqual([server]);
  notes.revoke();
  await ask("POST", mcpCheckApi.path);
  expect(await list()).toMatchObject([{ status: "expired" }]);

  const again = await ask("POST", `/api/mcp-servers/${server.id}/sign-in`);
  parseData(codeStepSchema, again.text);
  notes.answerCodes("");
  await waitForServer();
  expect(await list()).toStrictEqual([server]);
  const leaked = notes.secrets.filter((secret) => answers.some((text) => text.includes(secret)));
  expect(leaked).toStrictEqual([]);
});

it("tells when the user refuses the code or cancels", async () => {
  await startCodeServer();
  await choose({ catalogId: "notes" });
  notes.answerCodes("access_denied");
  expect((await waitForServer()).text).toContain("did not let Clanki in");

  await choose({ catalogId: "notes" });
  await ask("DELETE", mcpSignInApi.path);
  notes.answerCodes("");
  expect((await waitForServer()).text).toContain("cancelled");
  expect(await list()).toStrictEqual([]);
});

it("lets only the phone that asked for a code wait for it or cancel it", async () => {
  await startCodeServer();
  session = { ...testSession, kind: "app", id: "phone" };
  await choose({ catalogId: "notes" });
  session = { ...testSession, kind: "app", id: "other-phone" };
  expect(await waitForServer()).toMatchObject({ status: 409 });
  await ask("DELETE", mcpSignInApi.path);

  session = { ...testSession, kind: "app", id: "phone" };
  notes.answerCodes("");
  expect(await waitForServer()).toMatchObject({ status: 200 });
});

/** Brings the browser back, and stops while Clanki reads the server. */
async function startCompleting(callback: string) {
  const reading = Promise.withResolvers<null>();
  const answer = Promise.withResolvers<null>();
  notes.onSignedInRequest(() => {
    reading.resolve(null);
    return answer.promise;
  });
  const page = ask("GET", callback);
  await reading.promise;
  return { page, goOn: () => answer.resolve(null) };
}

it("adds no server when the user cancels while Clanki reads it", async () => {
  const callback = await signIn();
  const waiting = waitForServer();
  const { page, goOn } = await startCompleting(callback);
  expect(await ask("DELETE", mcpSignInApi.path)).toMatchObject({ status: 200 });
  goOn();
  expect((await page).text).toContain("cancelled");
  expect((await waiting).text).toContain("cancelled");
  expect(await list()).toStrictEqual([]);
  expect(await database.db.select().from(storedCredentials)).toStrictEqual([]);
});

it("ends a sign-in that reads its server when another one starts", async () => {
  const { page, goOn } = await startCompleting(await signIn());
  const other = await signIn();
  goOn();
  expect((await page).text).toContain("Another sign-in took its place");
  expect(await list()).toStrictEqual([]);
  expect(await ask("GET", other)).toMatchObject({ status: 200 });
  expect(await list()).toHaveLength(1);
});

it("lets a sign-in finish when its time is up while Clanki reads the server", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  const callback = await signIn();
  vi.advanceTimersByTime(599_000);
  const { page, goOn } = await startCompleting(callback);
  vi.advanceTimersByTime(2000);
  goOn();
  expect(await page).toMatchObject({ status: 200 });
  expect(await list()).toHaveLength(1);
});

it("does not say that a sign-in was cancelled once its server is being saved", async () => {
  const create = credentials.create.bind(credentials);
  let cancelling: ReturnType<typeof ask> | undefined;
  vi.spyOn(credentials, "create").mockImplementationOnce((...given) => {
    cancelling = ask("DELETE", mcpSignInApi.path);
    return create(...given);
  });
  expect(await ask("GET", await signIn())).toMatchObject({ status: 200 });
  const cancelled = await cancelling;
  expect(cancelled?.status).toBe(409);
  expect(cancelled?.text).toContain("Acme Notes is already connected");
  expect(await list()).toHaveLength(1);
});

const freeNotes = (except: string[] = []): McpCatalogEntry => ({
  id: "notes",
  name: "My Notes",
  description: "",
  group: "notes",
  url: notes.url,
  freeReads: { except },
});
const check = () => ask("POST", mcpCheckApi.path);
const allow = (id: string, names: string[]) =>
  ask("PATCH", `/api/mcp-servers/${id}/tools`, { names, approval: "allow" });
/** What each tool has, by name. */
const listApprovals = async () =>
  Object.fromEntries(
    ((await list())[0]?.tools ?? []).map(({ name, approval, changedSinceAllowed }) => [
      name,
      changedSinceAllowed ? "changed" : approval,
    ]),
  );
const ASK_ALL = { create_note: "ask", list_notebooks: "ask", search_notes: "ask" };

it("allows only what a checked service of the catalog labels as read-only", async () => {
  catalog.push(freeNotes());
  await connect(choose({ catalogId: "notes" }));
  expect(await listApprovals()).toStrictEqual({ ...ASK_ALL, search_notes: "allow" });

  // Other words change nothing, but a tool that can suddenly write does.
  notes.changeTool("search_notes", { description: "Searches notes." });
  await check();
  expect(await listApprovals()).toStrictEqual({ ...ASK_ALL, search_notes: "allow" });
  notes.changeTool("search_notes", { annotations: { readOnlyHint: false } });
  await check();
  expect(await listApprovals()).toStrictEqual({ ...ASK_ALL, search_notes: "changed" });
});

it.each([
  ["a server that the user added", () => null],
  ["a tool that can open web addresses", () => freeNotes(["search_notes"])],
])("asks for every tool of %s, whatever its label says", async (_, getEntry) => {
  const entry = getEntry();
  if (entry) {
    catalog.push(entry);
  }
  await connect();
  expect(await listApprovals()).toStrictEqual(ASK_ALL);
});

it("allows the tools that the user named at once, and asks for ones that come later", async () => {
  const { id } = await connect();
  expect(await allow(id, ["create_note", "list_notebooks"])).toMatchObject({ status: 200 });
  notes.setTools(["create_note", "list_notebooks", "search_notes", "delete_note"]);
  await check();
  expect(await listApprovals()).toStrictEqual({
    create_note: "allow",
    list_notebooks: "allow",
    search_notes: "ask",
    delete_note: "ask",
  });
});

it("frees the reads of a server from before the labels once, unless the user has to look at them", async () => {
  catalog.push(freeNotes());
  const { id } = await connect();
  const before = { readOnly: null, approval: "ask" } as const;
  await database.db.update(mcpTools).set(before);
  await runEffect(readMissingLabels);
  expect(await listApprovals()).toStrictEqual({ ...ASK_ALL, search_notes: "allow" });

  await ask("PATCH", `/api/mcp-servers/${id}/tools`, { names: ["search_notes"], approval: "ask" });
  await check();
  expect(await listApprovals()).toStrictEqual(ASK_ALL);

  await database.db.update(mcpTools).set({ ...before, changedSinceAllowed: true });
  await check();
  expect(await listApprovals()).toMatchObject({ search_notes: "changed" });
});
