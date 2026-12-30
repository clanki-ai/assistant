import { expect, it } from "@effect/vitest";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import { afterEach, beforeEach, vi } from "vite-plus/test";

import type { ReportError } from "@clanki/contracts/errors";
import { gmail } from "@clanki/contracts/integrations/mail/provider";
import { createCredentialStore } from "@clanki/db/credentials";
import { integrations, storedCredentials } from "@clanki/db/schema";
import { Db } from "@clanki/db/service";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";
import { createEntity } from "@clanki/ontology/entities";
import { subscribeToRowEvents } from "@clanki/ontology/events";

import { icloudContract } from "../contracts/icloud.ts";
import { updateIntegrationTable } from "../schema.ts";
import { IntegrationSettings } from "../settings.ts";
import {
  chooseCalendar,
  connectIcloud,
  disconnectIcloud,
  IcloudSync,
  startIcloud,
  stopIcloud,
  syncIcloud,
} from "./icloud-sync.ts";

const NOW = Date.parse("2026-04-01T12:00:00Z");
const HOME = "https://p01-caldav.icloud.com:443/1/calendars/";
const LOGIN = { type: "icloud", address: "ada@icloud.com", key: "ABCD efgh-ijkl mnop" } as const;
const onError = vi.fn<ReportError>();
const database = setUpTestDatabase();

type Calendar = { name: string; version: string; events: string[] };
/** By the last part of their address. */
let calendars: Record<string, Calendar>;
let isRefusing: boolean;
let requests: string[];
let written: string[];
let starts: unknown[];

const toEvent = (uid: string, day: string, title: string) =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTART:${day}T090000Z`,
    `DTEND:${day}T100000Z`,
    `SUMMARY:${title}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

/** Like Apple does, with `xmlns` on each element. */
const toResponse = (href: string, prop: string) =>
  `<response xmlns="DAV:"><href>${href}</href><propstat><prop>${prop}</prop><status>HTTP/1.1 200 OK</status></propstat><propstat><prop><supported-calendar-component-set xmlns="urn:ietf:params:xml:ns:caldav"/></prop><status>HTTP/1.1 404 Not Found</status></propstat></response>`;
const toCollection = (id: string, { name, version }: Calendar, kind: string) =>
  toResponse(
    `/1/calendars/${id}/`,
    `<displayname xmlns="DAV:">${name}</displayname><resourcetype xmlns="DAV:"><collection/><calendar xmlns="urn:ietf:params:xml:ns:caldav"/></resourcetype><getctag xmlns="http://calendarserver.org/ns/">${version}</getctag><supported-calendar-component-set xmlns="urn:ietf:params:xml:ns:caldav"><comp name="${kind}"/></supported-calendar-component-set>`,
  );

function answer(url: string): string {
  if (url === "https://caldav.icloud.com/") {
    return toResponse(
      "/",
      '<current-user-principal xmlns="DAV:"><href xmlns="DAV:">/1/principal/</href></current-user-principal>',
    );
  }
  if (url === "https://caldav.icloud.com/1/principal/") {
    return toResponse(
      "/1/principal/",
      `<calendar-home-set xmlns="urn:ietf:params:xml:ns:caldav"><href xmlns="DAV:">${HOME}</href></calendar-home-set>`,
    );
  }
  if (url === new URL(HOME).href) {
    return [
      toResponse("/1/calendars/", '<resourcetype xmlns="DAV:"><collection/></resourcetype>'),
      ...Object.entries(calendars).map(([id, calendar]) => toCollection(id, calendar, "VEVENT")),
      toCollection("tasks", { name: "Reminders", version: "1", events: [] }, "VTODO"),
    ].join("");
  }
  const id = url.split("/").at(-2) ?? "";
  return (calendars[id]?.events ?? [])
    .map((event, index) =>
      toResponse(
        `/1/calendars/${id}/${index}.ics`,
        `<calendar-data xmlns="urn:ietf:params:xml:ns:caldav"><![CDATA[${event}]]></calendar-data>`,
      ),
    )
    .join("");
}

beforeEach(async () => {
  isRefusing = false;
  requests = [];
  written = [];
  starts = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>((input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      requests.push(`${init?.method} ${url.split("/").at(-2)}`);
      const { authorization } = Object.fromEntries(new Headers(init?.headers));
      const isKnown = authorization === `Basic ${btoa("ada@icloud.com:abcd-efgh-ijkl-mnop")}`;
      return Promise.resolve(
        isRefusing || !isKnown
          ? new Response(null, { status: 401 })
          : new Response(`<multistatus xmlns="DAV:">${answer(url)}</multistatus>`, { status: 207 }),
      );
    }),
  );
  onError.mockClear();
  subscribeToRowEvents("test", ({ type, row }) =>
    Effect.sync(() => {
      written.push(`${type} ${String(row.title)}`);
      starts.push(row.starts_at);
      return { getStatements: () => [], topics: [] };
    }),
  );
  await createTestUser(database.db);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const services = Layer.mergeAll(
  IcloudSync.layer,
  Layer.succeed(IntegrationSettings, {
    provider: gmail,
    credentials: createCredentialStore({ find: () => "secret", findOrCreate: () => "secret" }),
    onError,
  }),
).pipe(Layer.provideMerge(Db.layer));

const listEvents = () =>
  Effect.promise(async () => {
    const rows = await database.db.all(
      sql`SELECT group_concat(calendar || ': ' || title, ', ' ORDER BY calendar, title) AS events FROM entity_event`,
    );
    return rows.at(0);
  });
const findIntegration = () =>
  Effect.promise(async () => (await database.db.select().from(integrations)).at(0));

/** Without the syncs that repeat, so that each test decides when one runs. */
const connect = Effect.gen(function* () {
  yield* TestClock.setTime(NOW);
  const id = yield* connectIcloud("user-1", LOGIN);
  yield* stopIcloud;
  yield* syncIcloud(id);
  written = [];
  requests = [];
  return id;
});

it.effect("reads all calendars, and an invitation in each that it is in", () =>
  Effect.gen(function* () {
    const party = toEvent("a", "20260410", "Party");
    calendars = {
      home: { name: "Home &amp; garden", version: "1", events: [party] },
      work: { name: "Work", version: "1", events: [party, toEvent("b", "20260411", "Review")] },
    };
    yield* connect;
    expect(yield* listEvents()).toStrictEqual({
      events: "Home & garden: Party, Work: Party, Work: Review",
    });
  }).pipe(Effect.provide(services)),
);

it.effect("downloads only the calendar that changed, and writes only what changed in it", () =>
  Effect.gen(function* () {
    const stays = toEvent("a", "20260410", "stays");
    calendars = {
      home: { name: "Home", version: "1", events: [stays] },
      work: { name: "Work", version: "1", events: [stays, toEvent("b", "20260411", "old")] },
    };
    const id = yield* connect;

    calendars.work = {
      name: "Work",
      version: "2",
      events: [stays, toEvent("b", "20260412", "new")],
    };
    yield* syncIcloud(id);
    expect(requests.filter((request) => request.startsWith("REPORT"))).toStrictEqual([
      "REPORT work",
    ]);
    expect(written).toStrictEqual(["row.updated new"]);
  }).pipe(Effect.provide(services)),
);

it.effect("writes no event again after the table of an older version got its types", () =>
  Effect.gen(function* () {
    vi.stubEnv("TZ", "Europe/Amsterdam");
    yield* createEntity(
      {
        ...icloudContract.table,
        columns: icloudContract.table.columns.map((column) =>
          column.type === "datetime" ? { ...column, type: "integer" } : column,
        ),
      },
      { managedBy: "icloud", contractVersion: 1 },
    );
    const party = toEvent("a", "20260410", "Party");
    calendars = { home: { name: "Home", version: "1", events: [party] } };
    const id = yield* connect;
    expect(starts).toStrictEqual([Date.parse("2026-04-10T09:00Z")]);

    yield* updateIntegrationTable(icloudContract);
    // A restart forgets what was downloaded, and so does another version.
    calendars = { home: { name: "Home", version: "2", events: [party] } };
    yield* syncIcloud(id);
    expect(requests).toContain("REPORT home");
    expect(written).toStrictEqual([]);

    const later = toEvent("a", "20260411", "Party");
    calendars = { home: { name: "Home", version: "3", events: [later] } };
    yield* syncIcloud(id);
    expect(starts.at(-1)).toBe("2026-04-11T11:00:00+02:00");
  }).pipe(Effect.provide(services)),
);

it.effect("moves events of whole days after the time zone changed", () =>
  Effect.gen(function* () {
    vi.stubEnv("TZ", "Europe/Amsterdam");
    const birthday = toEvent("a", "20260410", "Birthday").replaceAll(
      /:(\d{8})T\d+Z/g,
      ";VALUE=DATE:$1",
    );
    calendars = { home: { name: "Home", version: "1", events: [birthday] } };
    const id = yield* connect;
    vi.stubEnv("TZ", "Asia/Tokyo");
    yield* syncIcloud(id);
    expect(written).toStrictEqual(["row.updated Birthday"]);
  }).pipe(Effect.provide(services)),
);

it.effect("reads only the calendars that the user wants", () =>
  Effect.gen(function* () {
    const party = toEvent("a", "20260410", "Party");
    calendars = {
      home: { name: "Home", version: "1", events: [party] },
      work: { name: "Work", version: "1", events: [party] },
    };
    const id = yield* connect;

    const url = new URL("work/", HOME).href;
    yield* chooseCalendar(id, { url, isSynced: false });
    expect(yield* listEvents()).toStrictEqual({ events: "Home: Party" });
    calendars.work = { name: "Work", version: "2", events: [party] };
    yield* syncIcloud(id);
    expect(requests).not.toContain("REPORT work");
    expect(yield* listEvents()).toStrictEqual({ events: "Home: Party" });

    yield* chooseCalendar(id, { url, isSynced: true });
    yield* stopIcloud;
    yield* syncIcloud(id);
    expect(yield* listEvents()).toStrictEqual({ events: "Home: Party, Work: Party" });
  }).pipe(Effect.provide(services)),
);

it.effect("deletes events that are gone, but not those too old to be read", () =>
  Effect.gen(function* () {
    const events = [toEvent("a", "20260320", "past"), toEvent("b", "20260520", "future")];
    calendars = { home: { name: "Home", version: "1", events } };
    const id = yield* connect;

    yield* TestClock.adjust("30 days");
    calendars = {};
    yield* syncIcloud(id);
    expect(yield* listEvents()).toStrictEqual({ events: "Home: past" });
  }).pipe(Effect.provide(services)),
);

it.effect("sends a password that Apple refused no more, until the user tries again", () =>
  Effect.gen(function* () {
    const events = [toEvent("a", "20260410", "kept")];
    calendars = { home: { name: "Home", version: "1", events } };
    const id = yield* connect;

    isRefusing = true;
    expect(yield* Effect.flip(syncIcloud(id))).toMatchObject({ code: "icloud_key_refused" });
    expect(yield* findIntegration()).toMatchObject({ status: "error" });
    expect(yield* listEvents()).toStrictEqual({ events: "Home: kept" });
    requests = [];
    yield* startIcloud;
    yield* TestClock.adjust("1 hour");
    yield* stopIcloud;
    expect(requests).toStrictEqual([]);

    isRefusing = false;
    yield* syncIcloud(id);
    expect(yield* findIntegration()).toMatchObject({ status: "connected", lastSyncError: null });
  }).pipe(Effect.provide(services)),
);

it.effect("saves nothing when Apple refuses the password", () =>
  Effect.gen(function* () {
    isRefusing = true;
    const error = yield* Effect.flip(connectIcloud("user-1", LOGIN));
    expect(error).toMatchObject({ code: "icloud_key_refused" });
    expect(yield* findIntegration()).toBeUndefined();
  }).pipe(Effect.provide(services)),
);

it.effect("refuses another account while one is connected", () =>
  Effect.gen(function* () {
    calendars = {};
    yield* connect;
    const other = { ...LOGIN, address: "bob@icloud.com" };
    const error = yield* Effect.flip(connectIcloud("user-1", other));
    expect(error).toMatchObject({ code: "icloud_exists" });
    expect(requests).toStrictEqual([]);
  }).pipe(Effect.provide(services)),
);

it.effect("deletes the password and the events with a disconnect", () =>
  Effect.gen(function* () {
    const events = [toEvent("a", "20260410", "gone")];
    calendars = { home: { name: "Home", version: "1", events } };
    const id = yield* connect;

    yield* disconnectIcloud(id);
    expect(yield* listEvents()).toStrictEqual({ events: null });
    expect(yield* findIntegration()).toMatchObject({ status: "disconnected" });
    expect(yield* Effect.promise(() => database.db.select().from(storedCredentials))).toStrictEqual(
      [],
    );

    yield* connect;
    expect(yield* listEvents()).toStrictEqual({ events: "Home: gone" });
  }).pipe(Effect.provide(services)),
);
