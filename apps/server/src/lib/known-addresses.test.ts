import { chatMessages, chats, chatToolCalls } from "@clanki/db/schema";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";
import { createEntity } from "@clanki/ontology/entities";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import { runEffect, stopServices } from "#/lib/services.ts";
import { setUpTestHome } from "#/test/home.ts";

import { isKnownAddress } from "./known-addresses.ts";

setUpTestHome();
const database = setUpTestDatabase();
let userId: string;

const PARCEL = "https://post.example/track?code=3SABC&zip=1234AB";

beforeEach(async () => {
  userId = await createTestUser(database.db);
  await database.db
    .insert(chats)
    .values({ id: "thread", userId, provider: "claude", title: "Chat", isThread: true });
});
afterEach(stopServices);

const isKnown = (address: string) => runEffect(isKnownAddress(userId, address));

const say = (role: "user" | "assistant" | "clanki", text: string) =>
  database.db.insert(chatMessages).values({
    chatId: "thread",
    role,
    parts: JSON.stringify([{ type: "text", text }]),
    status: "done",
  });

const call = (name: string, input: unknown, result: string, state: "finished" | "denied") =>
  database.db.insert(chatToolCalls).values({
    chatId: "thread",
    callId: crypto.randomUUID(),
    name,
    input: JSON.stringify(input),
    state,
    result,
  });

async function receiveMail(body: string) {
  const text = { type: "text", required: false } as const;
  await runEffect(
    createEntity({
      name: "mail",
      columns: [
        { ...text, name: "subject" },
        { ...text, name: "body" },
      ],
    }),
  );
  await database.db.run(sql`INSERT INTO entity_mail (subject, body) VALUES (NULL, ${body})`);
}

it.each([
  ["as it is", `Track it: ${PARCEL}`],
  ["at the end of a sentence", `Look at ${PARCEL}.\nThanks`],
  ["in quotes", `Look at "${PARCEL}"`],
  ["without the scheme", `Look at ${PARCEL.replace("https://", "")}, please`],
])("knows an address that the user wrote %s", async (_, text) => {
  await say("user", text);
  expect(await isKnown(PARCEL)).toBe(true);
});

it("knows the address of a whole site with and without the last slash", async () => {
  await say("user", "Look at https://a.example/ and b.example");
  expect(await isKnown("https://a.example")).toBe(true);
  expect(await isKnown("https://b.example/")).toBe(true);
});

it("knows an address in a row, also in the HTML of a mail", async () => {
  await receiveMail(`<a href="${PARCEL.replaceAll("&", "&amp;")}">Track</a>`);
  expect(await isKnown(PARCEL)).toBe(true);
});

it("knows an address in the text that is made from the HTML of a mail", async () => {
  await receiveMail(`Track your parcel (${PARCEL})`);
  expect(await isKnown(PARCEL)).toBe(true);
  expect(await isKnown(PARCEL.slice(0, -1))).toBe(false);
});

it("does not know an address that the AI changed or cut off", async () => {
  await say("user", PARCEL);
  await receiveMail(`<a href="${PARCEL}">Track</a>`);
  const changed = [
    `${PARCEL}&note=secret`,
    PARCEL.slice(0, -1),
    PARCEL.replace("&zip=1234AB", ""),
    PARCEL.replace("3SABC", "3SABD"),
    "https://post.example/other",
  ];
  expect(await Promise.all(changed.map(isKnown))).toStrictEqual(changed.map(() => false));
});

it("does not know an address from text that the AI can shape", async () => {
  await say("assistant", PARCEL);
  await say("clanki", PARCEL);
  await call("query_rows", { sql: `SELECT '${PARCEL}'` }, `[{"a":"${PARCEL}"}]`, "finished");
  await call("web_search", { query: PARCEL }, "https://other.example/", "finished");
  await call("read_page", { address: PARCEL }, "", "denied");
  expect(await isKnown(PARCEL)).toBe(false);
});

it("knows what a search or an opened page gave, and what was opened before", async () => {
  await call("web_search", { query: "a" }, "https://a.example/1\nhttps://a.example/2", "finished");
  const page = JSON.stringify({ links: [{ text: "More", address: "https://a.example/3" }] });
  await call("read_page", { address: PARCEL }, page, "finished");
  const known = ["https://a.example/1", "https://a.example/2", "https://a.example/3", PARCEL];
  expect(await Promise.all(known.map(isKnown))).toStrictEqual(known.map(() => true));
});

it("knows an address that was opened in the browser, and not what that page says", async () => {
  await call(
    "open_page",
    { address: PARCEL, host: "post.example", isKnown: false },
    "https://a.example/typed",
    "finished",
  );
  await call("open_page", { address: "https://a.example/no" }, "", "denied");
  const addresses = [PARCEL, "https://a.example/typed", "https://a.example/no"];
  expect(await Promise.all(addresses.map(isKnown))).toStrictEqual([true, false, false]);
});
