import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { inspect } from "node:util";

import { createClient } from "@libsql/client";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import {
  imapMailboxes,
  imapMessages,
  integrationSyncRuns,
  storedCredentials,
} from "@clanki/db/schema";
import { createJobRunner, handleJob, type JobRunner } from "#/jobs/index.ts";
import { subscribeAutomationsToRowEvents } from "#/lib/automations/dispatch.ts";
import { createAutomation } from "#/lib/automations/registry.ts";
import { listAutomationRuns } from "#/lib/automations/runs.ts";
import type { ReportError } from "@clanki/contracts/errors";
import { gmailContract } from "#/lib/integrations/contracts/gmail.ts";
import { mailSyncJob } from "#/lib/integrations/mail/job.ts";
import { createLoginLimit } from "#/lib/integrations/mail/login-limit.ts";
import type { MailSyncOptions } from "#/lib/integrations/mail/mail-sync.ts";
import {
  ADDRESS,
  KEY,
  startFakeGmail,
  type FakeGmail,
  type FakeMessage,
} from "#/lib/integrations/mail/testing/fake-gmail.ts";
import { ensureIntegrationSchema } from "#/lib/integrations/schema.ts";
import { getMail, startMail, stopMail } from "#/lib/mail.ts";
import { upsertRow } from "#/lib/ontology/rows.ts";
import { Route as integrationsRoute } from "#/routes/api/integrations.ts";
import { Route as integrationRoute } from "#/routes/api/integrations/$id.ts";
import { Route as syncRoute } from "#/routes/api/integrations/$id/sync.ts";
import { Route as noticeRoute } from "#/routes/api/integrations/gmail-notice.ts";
import { callApi } from "#/test/api.ts";
import { createTestUser, lockDatabase, openTestDatabase } from "@clanki/db/testing";
import { testSession } from "#/test/session.ts";

vi.mock(import("#/lib/auth-session.ts"), () => ({
  getSessionFromRequest: () => Promise.resolve(testSession),
}));

const home = mkdtempSync(join(tmpdir(), "clanki-mail-"));
mkdirSync(join(home, "data"), { mode: 0o700 });
vi.stubEnv("CLANKI_HOME", home);
vi.setConfig({ testTimeout: 15_000 });
afterAll(() => {
  rmSync(home, { recursive: true });
});

let server: FakeGmail;
let database: Awaited<ReturnType<typeof openTestDatabase>>;
let runner: JobRunner;
/** All that was answered, logged and reported. */
let output: string;
const onError = vi.fn<ReportError>();

const TIMING = { firstRetryMs: 20, maxRetryMs: 100, cooldownMs: 0 };

/** As at the start of the server. */
async function start(settings: Partial<MailSyncOptions> = {}) {
  await startMail({
    provider: server.provider,
    ca: server.ca,
    onError,
    timing: TIMING,
    logins: createLoginLimit({ automatic: 1_000 }),
    ...settings,
  });
  runner = createJobRunner({
    db: database.db,
    handlers: [handleJob(mailSyncJob, { run: (job, { signal }) => getMail().runJob(job, signal) })],
    onError,
    pollIntervalMs: 20,
    retryDelayMs: 50,
  });
  await runner.start();
}

async function stop() {
  await stopMail();
  await runner.stop();
}

beforeEach(async () => {
  output = "";
  onError.mockReset();
  onError.mockImplementation((...parts) => {
    output += inspect(parts, { depth: 10 });
  });
  const record = (...parts: unknown[]) => {
    output += parts.map((part) => inspect(part, { depth: 10 })).join(" ");
  };
  for (const method of ["error", "warn", "info", "log", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation(record);
  }
  server = await startFakeGmail();
  database = await openTestDatabase();
  await createTestUser(database.db);
  await start();
});
afterEach(async () => {
  await stop();
  await server.stop();
  database.dispose();
});

const message = (id: string, changes: Partial<FakeMessage> = {}): FakeMessage => ({
  id,
  header: `From: Shop <shop@example.com>\r\nSubject: Parcel ${id}`,
  receivedAt: new Date(Date.UTC(2026, 0, 1) + Number.parseInt(id, 16) * 1000),
  parts: [{ type: "text/plain", content: `Text of ${id}` }],
  ...changes,
});

const textMatching = (text: RegExp): unknown => expect.stringMatching(text);
const textContaining = (text: string): unknown => expect.stringContaining(text);
const answerSchema = z.object({
  data: z.unknown().optional(),
  error: z.object({ code: z.string(), message: z.string() }).optional(),
});
async function read(response: Promise<Response>) {
  const text = await (await response).text();
  output += text;
  return answerSchema.parse(JSON.parse(text));
}
const connect = (input: object = {}) =>
  read(
    callApi(integrationsRoute, "POST", {
      body: { type: "gmail", address: ADDRESS, key: KEY, ...input },
    }),
  );
const countCommands = (name: string) =>
  server.commands.filter((command) => command.includes(name)).length;
const params = { id: "1" };
const disconnect = () => read(callApi(integrationRoute, "DELETE", { params }));
const getIntegration = async () => {
  const { data } = await read(callApi(integrationsRoute, "GET"));
  return { data: z.array(z.unknown()).parse(data).at(0) };
};
const listRuns = async () => JSON.stringify(await database.db.select().from(integrationSyncRuns));
const sync = () => read(callApi(syncRoute, "POST", { params }));

const until = (check: () => unknown) => vi.waitFor(check, { timeout: 10_000, interval: 20 });
const listMail = async () => {
  const rows = await database.db.all<{ subject: string }>(
    sql`SELECT subject FROM email ORDER BY received_at`,
  );
  return rows.map(({ subject }) => subject);
};
const untilMail = (...ids: string[]) =>
  until(async () => {
    expect(await listMail()).toStrictEqual(ids.map((id) => `Parcel ${id}`));
  });
const untilConnected = () =>
  until(async () => {
    expect(await getIntegration()).toMatchObject({ data: { status: "connected" } });
    expect(server.isWatched()).toBe(true);
  });

it("imports the newest mail with all its fields, and then is connected", async () => {
  server.deliver(message("1"));
  server.deliver(message("2"));
  server.deliver({
    id: "18f0c0ffee123456",
    header:
      "From: =?utf-8?q?Zo=C3=AB?= <Zoe@Example.com>\r\nSubject: =?utf-8?b?SGFsbMOzIQ==?=\r\nContent-Type: multipart/mixed; boundary=b",
    receivedAt: new Date("2026-02-01T10:00:00Z"),
    parts: [
      {
        type: "text/plain",
        content: "Caf=E9\r\nopen",
        charset: "iso-8859-1",
        encoding: "QUOTED-PRINTABLE",
      },
      {
        type: "text/html",
        content: Buffer.from("<b>Café</b>").toString("base64"),
        charset: "utf-8",
        encoding: "BASE64",
      },
      { type: "text/plain", content: "x".repeat(1000), filename: "notes.txt" },
      { type: "application/pdf", content: "%PDF", filename: "bill.pdf" },
    ],
  });

  expect(await connect({ options: { maxMessages: 2 } })).toMatchObject({
    data: { status: "syncing", address: ADDRESS },
  });
  await untilConnected();

  expect(await listMail()).toStrictEqual(["Parcel 2", "Halló!"]);
  expect(
    await database.db.all(sql`SELECT email.*, external_id FROM email
      JOIN integration_external_ids ON row_id = email.id AND external_kind = 'message'
      WHERE sender_email = 'zoe@example.com'`),
  ).toMatchObject([
    {
      external_id: "18f0c0ffee123456",
      snippet: "Café open",
      body_text: "Café\nopen\n",
      body_html: "<b>Café</b>",
      received_at: Date.UTC(2026, 1, 1, 10),
    },
  ]);
  // Neither attachment was downloaded.
  expect(server.commands.join(",")).not.toMatch(/BODY\.PEEK\[[34]\]/);
});

const countStored = async () => {
  const [counts] = await database.db.all(sql`SELECT
    (SELECT count(*) FROM stored_credentials) AS keys,
    (SELECT count(*) FROM imap_mailboxes) AS mailboxes`);
  return counts;
};

it.each([
  ["[AUTHENTICATIONFAILED] Invalid credentials (Failure)", "mail_key_refused", /2-Step/],
  [
    "[ALERT] Application-specific password required: https://support.google.com/accounts/answer/185833 (Failure)",
    "mail_key_refused",
    /normal password/,
  ],
  ["[ALERT] Your account is not enabled for IMAP use.", "mail_not_allowed", /administrator/],
  [
    "[ALERT] Please log in via your web browser: https://support.google.com/mail/accounts/answer/78754 (Failure)",
    "mail_not_allowed",
    /Open Gmail in your browser/,
  ],
  ["[ALERT] Too many simultaneous connections. (Failure)", "mail_limit_reached", /same time/],
  ["[UNAVAILABLE] Something new", "mail_unreachable", /could not reach Gmail/],
])("explains the answer %s, and stores nothing", async (refusal, code, text) => {
  server.refusal = refusal;
  const { error } = await connect();
  expect(error).toStrictEqual({ code, message: textMatching(text) });
  expect(await countStored()).toStrictEqual({ keys: 0, mailboxes: 0 });
  expect(await read(callApi(integrationsRoute, "GET"))).toStrictEqual({ data: [] });
});

it("never sends what cannot be an app password, such as the normal one", async () => {
  for (const key of ["", "hunter2-hunter2!", "abcd efgh ijkl mno"]) {
    expect(await connect({ key })).toMatchObject({ error: { code: "mail_key_invalid" } });
  }
  expect(server.commands).toStrictEqual([]);
});

it("does not send the key when the certificate is not trusted", async () => {
  await stop();
  await start({ ca: undefined });
  expect(await connect()).toMatchObject({ error: { code: "mail_not_secure" } });
  expect(server.commands).toStrictEqual([]);
});

it("explains that Gmail cannot be reached", async () => {
  await server.pause();
  expect(await connect()).toMatchObject({ error: { code: "mail_unreachable" } });
});

it("explains how to show all mail to Clanki when that is hidden", async () => {
  server.hidden.add("all");
  expect(await connect()).toMatchObject({
    error: { code: "mail_setup_incomplete", message: textContaining("Show in IMAP") },
  });
});

it("imports what arrives at once, and starts automations for it", async () => {
  server.deliver(message("1"));
  await connect();
  await untilConnected();
  subscribeAutomationsToRowEvents(onError);
  const automation = await createAutomation("user-1", {
    name: "On mail",
    enabled: true,
    definition: {
      version: 1,
      trigger: { type: "row.created", entity: "email" },
      steps: [{ key: "notify", type: "webhook", method: "POST", url: "http://127.0.0.1:1/" }],
    },
  });
  const signIns = countCommands("AUTHENTICATE");

  server.deliver(message("2"));
  await untilMail("1", "2");
  server.deliver(message("3"));
  await untilMail("1", "2", "3");

  expect(await listAutomationRuns(automation.id)).toHaveLength(2);
  expect(countCommands("AUTHENTICATE")).toBe(signIns);
});

it("catches up when the connection was lost for a while", async () => {
  server.deliver(message("1"));
  await connect();
  await untilConnected();

  await server.pause();
  server.deliver(message("2"));
  server.remove("all", "1");
  await until(async () => {
    expect(await getIntegration()).toMatchObject({
      data: { status: "connected", lastSyncError: textContaining("could not reach") },
    });
  });
  await server.resume();

  await untilMail("2");
  await until(async () => {
    expect(await getIntegration()).toMatchObject({ data: { lastSyncError: null } });
  });
});

it("goes on with the first import after a restart, without reading mail again", async () => {
  const seen: string[] = [];
  for (const id of ["1", "2", "3", "4"]) {
    server.deliver(message(id));
  }
  const interrupted = new Promise<void>((resolve) => {
    server.onRead = (id) => {
      seen.push(id);
      if (id !== "2") {
        return true;
      }
      resolve();
      return false;
    };
  });
  await connect();
  await interrupted;
  await stop();
  expect(await listMail()).toStrictEqual(["Parcel 3", "Parcel 4"]);
  // Arrives while the server is off.
  server.deliver(message("5"));
  seen.length = 0;
  server.onRead = (id) => seen.push(id) > 0;

  await start();

  await untilMail("1", "2", "3", "4", "5");
  expect([...new Set(seen)]).toStrictEqual(["2", "1", "5"]);
});

it("recognises its mail after the server numbered everything anew", async () => {
  for (const id of ["1", "2", "3"]) {
    server.deliver(message(id));
  }
  await connect();
  await untilConnected();
  const seen: string[] = [];
  server.onRead = (id) => seen.push(id) > 0;

  await server.pause();
  server.remove("all", "2");
  server.deliver(message("4", { receivedAt: new Date() }));
  server.renumber();
  await server.resume();

  await untilMail("1", "3", "4");
  expect([...new Set(seen)]).toStrictEqual(["4"]);
});

it("deletes mail once it is gone for good, but not while it is in the bin", async () => {
  for (const id of ["1", "2", "3"]) {
    server.deliver(message(id));
  }
  await connect();
  await untilConnected();

  server.move("1", "all", "trash");
  server.move("2", "all", "spam");
  server.remove("all", "3");
  await untilMail("1", "2");
  server.move("2", "spam", "all");
  server.remove("trash", "1");
  expect(await sync()).toMatchObject({ data: { stats: { deleted: 1 } } });
  await untilMail("2");
  server.remove("all", "2");
  await untilMail();
});

it("keeps old mail when Gmail shows only the newest to mail programs", async () => {
  server.deliver(message("1"));
  for (let id = 2; id <= 1_001; id += 1) {
    server.deliver(message(id.toString(16), { header: "Subject: Other" }));
  }
  await connect({ options: { query: "Parcel" } });
  await untilConnected();

  server.remove("all", "1");
  server.deliver(message("fff"));

  await untilMail("1", "fff");
  expect(await sync()).toMatchObject({ data: { stats: { deleted: 0 } } });
  await untilMail("1", "fff");
});

it("imports only what a search finds, when the options say so", async () => {
  server.deliver(message("1"));
  server.deliver(message("2", { header: "Subject: Other" }));
  server.deliver(message("3"));
  await connect({ options: { query: "Parcel" } });
  await untilConnected();
  expect(await listMail()).toStrictEqual(["Parcel 1", "Parcel 3"]);
});

it("forgets the key when it disconnects, and keeps the mail for the next time", async () => {
  server.deliver(message("1"));
  await connect();
  await untilConnected();

  expect(await disconnect()).toMatchObject({ data: { status: "disconnected", address: null } });
  expect(await countStored()).toStrictEqual({ keys: 0, mailboxes: 0 });
  await until(() => expect(server.countClients()).toBe(0));
  expect(await listMail()).toStrictEqual(["Parcel 1"]);
  expect(await sync()).toMatchObject({ error: { code: "integration_not_connected" } });

  server.deliver(message("2", { receivedAt: new Date() }));
  await connect();
  await untilMail("1", "2");
});

it("goes on where it stopped when the Gmail address is written in another way", async () => {
  server.address = "ada.lovelace@gmail.com";
  server.deliver(message("1"));
  server.deliver(message("2"));
  await connect({ address: server.address, options: { maxMessages: 1 } });
  await untilConnected();
  await disconnect();
  server.deliver(message("3", { receivedAt: new Date() }));
  server.deliver(message("4", { receivedAt: new Date() }));

  server.address = "adalovelace+mail@googlemail.com";
  await connect({ address: server.address });
  // A first import would take only the newest one.
  await untilMail("2", "3", "4");

  server.address = "ada.lovelace@gmail.com";
  await connect({ address: server.address });
  await untilConnected();
  expect(await getIntegration()).toMatchObject({ data: { address: server.address } });
});

it("goes on with mail that was imported through Google's API, and shows the notice once", async () => {
  await stop();
  database.dispose();
  database = await openTestDatabase({
    lastTag: "0012_drop_better_auth",
    fill: async (db) => {
      await createTestUser(db);
      await db.run(sql`INSERT INTO integrations
        (id, user_id, type, display_name, status, config, contract_version, last_sync_at, gmail_address, created_at)
        VALUES (1, 'user-1', 'gmail', 'Gmail', 'syncing', '{}', 2, unixepoch('2026-02-01'), ${ADDRESS}, 1)`);
      await db.run(sql`INSERT INTO integration_sync_runs (integration_id, status, started_at, stats)
        VALUES (1, 'running', 1, '{}')`);
      await ensureIntegrationSchema(gmailContract);
      const mail = { subject: "Parcel a1", sender_email: "shop@example.com", received_at: 1 };
      const externalKey = { integrationId: 1, externalKind: "message", externalId: "a1" };
      await upsertRow("email", mail, externalKey);
    },
  });
  await start();
  server.deliver(message("a0"));
  server.deliver(message("a1"));
  server.deliver(message("a2", { receivedAt: new Date("2026-02-02T00:00:00Z") }));

  await connect();
  await untilConnected();

  // Not "a0", which is older than the last sync and was not imported then.
  expect(await listMail()).toStrictEqual(["Parcel a1", "Parcel a2"]);
  expect(await read(callApi(noticeRoute, "GET"))).toStrictEqual({ data: true });
  await read(callApi(noticeRoute, "DELETE"));
  expect(await read(callApi(noticeRoute, "GET"))).toStrictEqual({ data: false });
});

it("takes a new key for the same mailbox, but no second mailbox", async () => {
  await connect();
  await untilConnected();
  for (const address of ["bob@example.com", "a.da@example.com", "ada+1@example.com"]) {
    expect(await connect({ address })).toMatchObject({ error: { code: "mailbox_exists" } });
  }
  await connect({ address: " Ada@Example.com ", key: KEY.replaceAll(" ", "") });
  await untilConnected();
  expect(await countStored()).toStrictEqual({ keys: 1, mailboxes: 1 });
});

it("stops when the key is revoked, says so, and goes on when it is accepted again", async () => {
  await connect();
  await untilConnected();
  server.refusal = "[AUTHENTICATIONFAILED] Invalid credentials (Failure)";
  server.disconnect();
  await until(async () => {
    expect(await getIntegration()).toMatchObject({
      data: { status: "error", lastSyncError: textContaining("did not accept") },
    });
  });
  const signIns = countCommands("AUTHENTICATE");
  await new Promise((resolve) => {
    setTimeout(resolve, 300);
  });
  expect(countCommands("AUTHENTICATE")).toBe(signIns);
  expect(await sync()).toMatchObject({ error: { code: "mail_key_refused" } });

  server.refusal = null;
  server.deliver(message("1"));
  expect(await sync()).toMatchObject({ data: { status: "success" } });
  await untilMail("1");
  await untilConnected();
});

it("asks for the key again when it can no longer read the stored one", async () => {
  await connect();
  await untilConnected();
  await stop();
  const keyFile = join(home, "data/credential-key");
  rmSync(keyFile);
  await start();
  await until(async () => {
    expect(await getIntegration()).toMatchObject({
      data: { status: "error", lastSyncError: textContaining("Enter it again") },
    });
  });
  expect(existsSync(keyFile)).toBe(false);
  expect(output).toContain('"credential-key" is missing');

  await connect();
  await untilConnected();
});

const readSealed = async () => {
  const [row] = await database.db.select().from(storedCredentials);
  return row.sealed;
};
const isInFiles = (sealed: Buffer) =>
  readdirSync(database.directory).some((name) =>
    readFileSync(join(database.directory, name)).includes(sealed),
  );

it("erases a password that was replaced or removed from the files of the database", async () => {
  await connect();
  await untilConnected();
  const first = await readSealed();
  expect(isInFiles(first)).toBe(true);

  await connect();
  await untilConnected();
  const second = await readSealed();
  expect(isInFiles(second)).toBe(true);
  expect(isInFiles(first)).toBe(false);

  await disconnect();
  expect(isInFiles(second)).toBe(false);
});

it("erases a password later when another program keeps the database in use, without waiting", async () => {
  await stop();
  await start({ eraseRetryMs: 50 });
  await connect();
  await untilConnected();
  const sealed = await readSealed();
  const other = createClient({ url: `file:${join(database.directory, "test.db")}` });
  const reading = await other.transaction("read");
  await reading.execute("SELECT * FROM stored_credentials");

  const startedAt = Date.now();
  await disconnect();
  expect(Date.now() - startedAt).toBeLessThan(2_000);
  expect(isInFiles(sealed)).toBe(true);

  reading.close();
  other.close();
  await until(() => expect(isInFiles(sealed)).toBe(false));
  expect(onError).toHaveBeenCalledOnce();
});

it("erases a password also when the connection to the database lost its settings", async () => {
  await connect();
  await untilConnected();
  const sealed = await readSealed();
  await database.db.run(sql`PRAGMA secure_delete = OFF`);
  await disconnect();
  expect(isInFiles(sealed)).toBe(false);
});

it("makes a new key file when the old one was deleted while it runs", async () => {
  await connect();
  await untilConnected();
  rmSync(join(home, "data/credential-key"));
  await connect();
  await untilConnected();

  await stop();
  await start();
  server.deliver(message("1"));
  await untilMail("1");
  expect(existsSync(join(home, "data/credential-key"))).toBe(true);
});

it("keeps the old password in use when a new one cannot be stored, and says why", async () => {
  await connect();
  await untilConnected();
  const signIns = countCommands("AUTHENTICATE");
  const keyFile = join(home, "data/credential-key");
  const secret = readFileSync(keyFile);
  writeFileSync(keyFile, "damaged");

  expect(await connect()).toMatchObject({
    error: { message: textMatching(/damaged.*only have to enter the app password/) },
  });

  server.deliver(message("1"));
  await untilMail("1");
  // Only the test of the new password.
  expect(countCommands("AUTHENTICATE")).toBe(signIns + 1);
  writeFileSync(keyFile, secret);
});

it("does not start with a damaged key file, and says what deleting it means", async () => {
  await stop();
  const keyFile = join(home, "data/credential-key");
  writeFileSync(keyFile, "damaged", { mode: 0o600 });
  await expect(start()).rejects.toThrow(/damaged.*only have to enter the app password/);
  rmSync(keyFile);
  await start();
});

it("stays connected when the password could not be removed", async () => {
  await connect();
  await untilConnected();
  await database.db.run(sql`CREATE TRIGGER t BEFORE DELETE ON stored_credentials
    BEGIN SELECT RAISE(ABORT, 'broken'); END`);

  expect(await disconnect()).toMatchObject({ error: { code: "internal_error" } });

  expect(await sync()).toMatchObject({ data: { status: "success" } });
});

it("waits longer each time when the server ends every connection after a sync", async () => {
  await stop();
  await start({ timing: { firstRetryMs: 50, maxRetryMs: 60_000 } });
  await connect();
  const timer = setInterval(() => {
    if (server.isWatched()) {
      server.disconnect();
    }
  }, 5);
  await sleep(2_000);
  clearInterval(timer);
  // The test of the password, the first connection, and those after 50, 200 and 800 ms.
  expect(countCommands("AUTHENTICATE")).toBeLessThanOrEqual(5);
  expect(countCommands("AUTHENTICATE")).toBeGreaterThanOrEqual(4);
});

/** So many parts that their description is more than the IMAP library reads. */
const ENDLESS = `(${`("TEXT" "PLAIN" NIL NIL NIL "7BIT" 1 1)`.repeat(25_000)} "MIXED")`;

it("gets past any number of messages that end the connection with one new login", async () => {
  await stop();
  await start({ timing: { firstRetryMs: 200, maxRetryMs: 60_000 } });
  const ids = Array.from({ length: 20 }, (_, index) => (index + 1).toString(16));
  for (const [index, id] of ids.entries()) {
    server.deliver(message(id, index % 2 === 0 ? { structure: ENDLESS } : {}));
  }
  await connect();
  await untilMail(...ids);
  // The test of the password, the first connection, and one more.
  expect(countCommands("AUTHENTICATE")).toBe(3);
});

it("signs in only so many times an hour, and keeps some for the user", async () => {
  await stop();
  await start({ logins: createLoginLimit({ automatic: 2, user: 5 }) });
  await connect();
  await untilConnected();
  server.refusal = "[UNAVAILABLE] Something new";
  server.disconnect();
  await until(async () => {
    expect(await getIntegration()).toMatchObject({
      data: { lastSyncError: textContaining("very often") },
    });
  });
  // The test and the first connection were for the user, and so is this one.
  expect(countCommands("AUTHENTICATE")).toBe(4);
  await sync();
  expect(countCommands("AUTHENTICATE")).toBe(5);

  server.refusal = null;
  server.deliver(message("1"));
  expect(await connect()).toMatchObject({ data: { status: "syncing" } });
  // Also the connection that follows the test counts as one of the user.
  await untilMail("1");
  await untilConnected();
  expect(await connect()).toMatchObject({ error: { code: "mail_limit_reached" } });
});

it("refuses a new password when no login would be left to use it", async () => {
  await stop();
  await start({ logins: createLoginLimit({ user: 3 }) });
  await connect();
  await untilConnected();
  expect(await connect()).toMatchObject({ error: { code: "mail_limit_reached" } });
  expect(countCommands("AUTHENTICATE")).toBe(2);
});

const expectNoClients = () => expect(server.countClients()).toBe(0);
const expectWatchedOrLimited = async () => {
  const { data } = await getIntegration();
  const { lastSyncError } = z.object({ lastSyncError: z.string().nullable() }).parse(data);
  expect(server.isWatched() || lastSyncError?.includes("very often")).toBe(true);
};

it("counts the logins of a server that keeps restarting", async () => {
  await connect();
  await untilConnected();
  for (let count = 0; count < 4; count += 1) {
    await stop();
    await until(expectNoClients);
    await start({ logins: createLoginLimit({ automatic: 2 }) });
    await until(expectWatchedOrLimited);
  }
  expect(countCommands("AUTHENTICATE")).toBe(4);
});

it("does not ask Google again right after a refusal", async () => {
  await stop();
  await start({ timing: { ...TIMING, cooldownMs: 60_000 } });
  await connect();
  await untilConnected();
  server.refusal = "[AUTHENTICATIONFAILED] Invalid credentials (Failure)";
  const signIns = countCommands("AUTHENTICATE");
  server.disconnect();
  await until(() => expect(countCommands("AUTHENTICATE")).toBe(signIns + 1));
  for (let count = 0; count < 5; count += 1) {
    expect(await sync()).toMatchObject({ error: { code: "mail_key_refused" } });
  }
  expect(countCommands("AUTHENTICATE")).toBe(signIns + 1);
});

it("gives up on a server that does not answer", async () => {
  await stop();
  await start({ signInMs: 200 });
  server.isSilent = true;
  expect(await connect()).toMatchObject({ error: { code: "mail_unreachable" } });
});

it.each([
  ["stopping", stop],
  ["disconnecting", disconnect],
])("does not wait for a server that does not answer when %s", async (_, end) => {
  await connect();
  await untilConnected();
  server.isSilent = true;
  const { length } = server.commands;
  const connecting = connect();
  await until(() => expect(server.commands.length).toBeGreaterThan(length));

  const startedAt = Date.now();
  await end();

  expect(Date.now() - startedAt).toBeLessThan(3_000);
  expect(await connecting).toMatchObject({ error: { code: "mail_connect_cancelled" } });
});

it("counts what it read before a connection was lost", async () => {
  await stop();
  await start({ timing: { firstRetryMs: 60_000 } });
  const content = "x".repeat(100_000);
  const parts = ["text/plain", "text/html"].map((type) => ({ type, content }));
  server.deliver(message("1", { parts }));
  let reads = 0;
  // The header and the first text arrive.
  server.onRead = () => (reads += 1) < 3;
  await connect();
  await until(async () => {
    const [row] = await database.db.select().from(imapMailboxes);
    expect(row.receivedBytes).toBeGreaterThan(100_000);
  });
});

it("starts with a first import for another mailbox, even when it has some of the same mail", async () => {
  server.deliver(message("2"));
  await connect();
  await untilConnected();
  await disconnect();

  server.address = "bob@example.com";
  server.remove("all", "2");
  server.deliver(message("1"));
  server.deliver(message("2"));
  await connect({ address: server.address });
  await untilConnected();
  expect(await listMail()).toStrictEqual(["Parcel 1", "Parcel 2"]);
});

it("refuses a large request to connect", async () => {
  expect(await connect({ key: "a".repeat(20_000) })).toMatchObject({
    error: { code: "too_large" },
  });
});

it("stops for the day before Google would", async () => {
  await stop();
  await start({ provider: { ...server.provider, maxBytesPerDay: 20_000 } });
  for (const id of ["1", "2", "3"]) {
    const content = "x".repeat(15_000);
    server.deliver(message(id, { parts: [{ type: "text/plain", content }] }));
  }
  await connect();
  await until(async () => {
    expect(await getIntegration()).toMatchObject({
      data: { lastSyncError: textContaining("continues tomorrow") },
    });
  });
  expect(await listMail()).toStrictEqual(["Parcel 2", "Parcel 3"]);
});

it("survives messages that are made to cause trouble", async () => {
  const text = { type: "text/plain", content: "fine" };
  const nested = `${"(".repeat(200)}"TEXT" "PLAIN" NIL NIL NIL "7BIT" 4 1${` "MIXED")`.repeat(200)}`;
  const [spoofed, injected, huge, lying, deep, empty] = ["1", "2", "3", "4", "5", "6"];
  server.deliver(
    message(spoofed, {
      header: `From: "Bank <safe@bank.example>" <x@evil.example>\r\nSubject: Parcel 1\r\nSubject: Second`,
    }),
  );
  server.deliver(
    message(injected, {
      parts: [{ ...text, charset: `x"\\r\\n\\r\\nSubject: y`, encoding: "nonsense" }],
    }),
  );
  server.deliver(
    message(huge, {
      header: `Subject: Parcel 3\r\nFrom: a@example.com\r\nX-Long: ${"y".repeat(400_000)}`,
      parts: [{ type: "text/html", content: "<b>".repeat(1_000_000) }],
    }),
  );
  server.deliver(
    message(lying, { structure: `("TEXT" "PLAIN" NIL NIL NIL "BASE64" 999999999 1)` }),
  );
  server.deliver(message(deep, { structure: nested }));
  server.deliver(message(empty, { header: "", parts: [{ type: "text/plain", content: "" }] }));
  server.deliver(message("7"));

  await connect();
  await until(async () => {
    expect(await listMail()).toContain("Parcel 1");
  });
  await untilConnected();

  const rows = await database.db.all<{ subject: string; size: number }>(
    sql`SELECT subject, sender_email, length(body_html) AS size, body_text FROM email ORDER BY received_at`,
  );
  expect(rows).toMatchObject([
    { subject: "Parcel 1", sender_email: "x@evil.example" },
    { subject: "Parcel 2", body_text: "fine\n" },
    { subject: "Parcel 3", sender_email: "a@example.com" },
    { subject: "Parcel 4" },
    { subject: "Parcel 5" },
    { subject: "(no subject)", sender_email: "unknown@invalid", body_text: null },
    { subject: "Parcel 7" },
  ]);
  expect(rows[2].size).toBeLessThan(2.1 * 1024 * 1024);
});

it("has a small limit per day for messages that it tries again", async () => {
  const content = "x".repeat(1_000_000);
  for (const id of ["1", "2"]) {
    server.deliver(message(id, { parts: [{ type: "text/plain", content }] }));
  }
  server.onRead = () => false;
  await connect();
  await untilFailed(2);
  await untilConnected();
  server.onRead = () => true;
  const almost = 50 * 1024 * 1024 - 500_000;
  await database.db.update(imapMailboxes).set({ retriedBytes: almost });

  expect(await sync()).toMatchObject({ data: { stats: { inserted: 1 } } });
  expect(await sync()).toMatchObject({ data: { stats: { inserted: 0 } } });
  await untilFailed(1);
});

it("takes the logins that 'Sync now' costs from the share of the user", async () => {
  await stop();
  await start({ logins: createLoginLimit({ automatic: 4, user: 5 }) });
  server.deliver(message("1"));
  server.onRead = () => false;
  await connect();
  await untilFailed(1);
  await untilConnected();
  // The test and the first connection of the user, and three of Clanki.
  expect(countCommands("AUTHENTICATE")).toBe(5);

  for (let count = 0; count < 6; count += 1) {
    await sync();
    await untilConnected();
  }
  expect(countCommands("AUTHENTICATE")).toBe(8);
});

it("counts what it read when it could not save it", async () => {
  await connect();
  await untilConnected();
  await database.db.run(sql`CREATE TRIGGER t BEFORE INSERT ON email
    BEGIN SELECT RAISE(ABORT, 'broken'); END`);
  const content = "x".repeat(100_000);
  server.deliver(message("1", { parts: [{ type: "text/plain", content }] }));
  await until(async () => {
    const [row] = await database.db.select().from(imapMailboxes);
    expect(row.receivedBytes).toBeGreaterThan(100_000);
  });
});

it.each([
  [8, "after which libSQL stops saving"],
  [14, "during which the run cannot be closed either"],
])("imports everything after a lock of %d s, %s", { timeout: 60_000 }, async (seconds) => {
  const ids = Array.from({ length: 12 }, (_, index) => (index + 1).toString(16));
  for (const id of ids) {
    server.deliver(message(id));
  }
  await connect();
  await until(async () => expect(await listMail()).not.toStrictEqual([]));

  const { released } = await lockDatabase(join(database.directory, "test.db"), seconds * 1_000);
  await released;

  await untilMail(...ids);
  await untilConnected();
  expect(await sync()).toMatchObject({ data: { status: "success" } });
  expect(await listRuns()).not.toContain('"running"');
  // What libSQL says once it stopped saving.
  expect(output).not.toContain("SQL statements in progress");
});

it("tells why a sync failed, also when it could not record that", async () => {
  await connect();
  await untilConnected();
  await database.db.run(sql`CREATE TRIGGER t BEFORE INSERT ON email
    BEGIN SELECT RAISE(ABORT, 'the reason'); END`);
  await database.db.run(sql`CREATE TRIGGER u BEFORE UPDATE ON integration_sync_runs
    BEGIN SELECT RAISE(ABORT, 'not recorded'); END`);
  server.deliver(message("1"));
  await until(() => expect(output).toMatch(/will retry' \{[^}]*the reason/));
  expect(output).toContain("not recorded");
});

it("still notices new mail that arrives while the database is busy", async () => {
  await connect();
  await untilConnected();
  await database.db.run(sql`CREATE TRIGGER t BEFORE INSERT ON jobs
    BEGIN SELECT RAISE(ABORT, 'broken'); END`);
  server.deliver(message("1"));
  await until(() => expect(output).toContain("broken"));
  await database.db.run(sql`DROP TRIGGER t`);
  await untilMail("1");
  await untilConnected();
  expect(await listMail()).toStrictEqual(["Parcel 1"]);
});

/** As if the messages that could not be read were last tried two days ago. */
const waitTwoDays = async () => {
  const failedAt = new Date(Date.now() - 48 * 60 * 60_000);
  await database.db
    .update(imapMessages)
    .set({ failedAt })
    .where(sql`failed_at IS NOT NULL`);
};
function untilFailed(failedMessages: number) {
  return until(async () => {
    expect(await getIntegration()).toMatchObject({ data: { failedMessages } });
  });
}

it("leaves out a message that ends the connection each time, tells so, and tries it later", async () => {
  for (const id of ["1", "2", "3"]) {
    server.deliver(message(id));
  }
  server.onRead = (id) => id !== "2";
  await connect();
  await untilMail("1", "3");
  await untilConnected();
  await untilFailed(1);
  expect(onError).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ message: "A message could not be read" }),
    expect.objectContaining({ uid: 2 }),
  );

  server.onRead = () => true;
  server.deliver(message("4"));
  await untilMail("1", "3", "4");
  await untilFailed(1);
  expect(await sync()).toMatchObject({ data: { status: "success" } });
  await untilMail("1", "2", "3", "4");
  await untilFailed(0);
});

it("tries what it left out again after a day, also when all messages have new numbers", async () => {
  server.deliver(message("1"));
  server.deliver(message("2"));
  server.onRead = (id) => id !== "1";
  await connect();
  await untilMail("2");
  await untilConnected();
  await untilFailed(1);
  await stop();
  await waitTwoDays();
  server.renumber();
  // Otherwise it would also look there for what it lost.
  server.hidden.add("trash");
  const seen: string[] = [];
  server.onRead = (id) => seen.push(id) > 0;

  await start();

  await untilMail("1", "2");
  await untilFailed(0);
  expect(seen).toStrictEqual(["1"]);
});

it("reads a good message with very many parts, also right after one that ended the connection", async () => {
  const parts = `--b\r\n\r\nx\r\n`.repeat(1_500);
  const source = `Content-Type: multipart/mixed; boundary=b\r\n\r\n${parts}--b--`;
  const structure = `(${`("TEXT" "PLAIN" NIL NIL NIL "7BIT" 1 1)`.repeat(1_500)} "MIXED")`;
  server.deliver(message("1", { structure, source }));
  server.deliver(message("2", { structure: ENDLESS }));
  await connect();
  await untilMail("1", "2");
  await untilFailed(0);
  expect(countCommands("AUTHENTICATE")).toBe(3);
});

it("leaves out messages that it cannot decode, at one login an hour at most", async () => {
  const parts = `--b\r\n\r\nx\r\n`.repeat(2_000);
  const source = `Content-Type: multipart/mixed; boundary=b\r\n\r\n${parts}--b--`;
  server.deliver(message("1"));
  server.deliver(message("2", { structure: ENDLESS, source }));
  server.deliver(message("3", { structure: ENDLESS, source }));
  await connect();
  await untilMail("1");
  await untilFailed(2);
  await untilConnected();
  // The test, the first one, and one after each message that ended it. The last waits for an hour.
  expect(countCommands("AUTHENTICATE")).toBe(4);
  expect(await sync()).toMatchObject({ error: { code: "mail_message_unreadable" } });
  await untilConnected();

  // Its reader can never read them, so it does not download them again.
  const countDownloads = () => countCommands("BODY.PEEK[]");
  const downloads = countDownloads();
  expect(await sync()).toMatchObject({ data: { status: "success" } });
  await untilFailed(2);
  expect(countDownloads()).toBe(downloads);
  // Another version tries again.
  await database.db
    .update(imapMessages)
    .set({ refusedBy: 0 })
    .where(sql`failed_at IS NOT NULL`);
  expect(await sync()).toMatchObject({ data: { status: "partial", stats: { errors: 2 } } });
  // Deleting it ends the matter.
  server.remove("all", "2");
  server.remove("all", "3");
  await untilFailed(0);
});

it("loses no mail when the database refuses it, and tells so without what is in it", async () => {
  await connect();
  await untilConnected();
  await database.db.run(sql`CREATE TRIGGER t BEFORE INSERT ON email
    BEGIN SELECT RAISE(ABORT, 'broken'); END`);
  server.deliver(message("1", { header: "Subject: Parcel 1\r\nX-Note: private-note" }));
  server.deliver(message("2"));

  await until(async () => {
    expect(await getIntegration()).toMatchObject({
      data: { lastSyncError: textContaining("could not save new mail"), failedMessages: 0 },
    });
  });
  await sync();
  output += await listRuns();
  expect(output).toContain("broken");
  expect(output).toContain('"failed"');
  expect(output).not.toMatch(/Parcel 1|private-note|Text of 1/);

  await database.db.run(sql`DROP TRIGGER t`);
  await untilMail("1", "2");
  await until(async () => {
    expect(await getIntegration()).toMatchObject({ data: { lastSyncError: null } });
  });
});

it("shows the key nowhere: not in answers, logs, reports or the database", async () => {
  server.deliver(message("1"));
  await connect({ key: `${KEY} too long` });
  await connect({ key: { nested: KEY } });
  await connect();
  await untilConnected();
  await sync();
  output += await listRuns();
  server.refusal = `[AUTHENTICATIONFAILED] ${KEY} is wrong`;
  server.disconnect();
  await sync();
  await disconnect();
  server.refusal = null;
  await connect();
  await untilConnected();
  const secret = readFileSync(join(home, "data/credential-key"), "utf8").trim();
  const files = readdirSync(database.directory)
    .map((name) => readFileSync(join(database.directory, name), "latin1"))
    .join("");
  await database.db.run(sql`CREATE TRIGGER t BEFORE INSERT ON stored_credentials
    BEGIN SELECT RAISE(ABORT, 'broken'); END`);
  expect(await connect()).toMatchObject({ error: { code: "internal_error" } });

  expect(output).toContain("broken");
  const plain = KEY.replaceAll(" ", "");
  for (const text of [files, output]) {
    for (const hidden of [KEY, plain, secret, Buffer.from(plain).toString("base64")]) {
      expect(text).not.toContain(hidden);
    }
  }
});
