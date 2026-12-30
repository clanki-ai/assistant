import { expect, it } from "@effect/vitest";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import { afterEach, beforeEach, vi } from "vite-plus/test";

import type { ReportError } from "@clanki/contracts/errors";
import { gmail } from "@clanki/contracts/integrations/mail/provider";
import type { OntologyEvent } from "@clanki/contracts/ontology/types";
import { createCredentialStore } from "@clanki/db/credentials";
import { Db } from "@clanki/db/service";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";
import { subscribeToRowEvents } from "@clanki/ontology/events";

import { IntegrationSettings } from "../settings.ts";
import { addEvent, changeEvent, deleteEvent, planChange, planDeletion } from "./events.ts";
import {
  chooseCalendar,
  connectIcloud,
  IcloudSync,
  stopIcloud,
  syncIcloud,
} from "./icloud-sync.ts";
import { callIcloudTool } from "./tools.ts";

const USER = "user-1";
const CHAT = { type: "chat", userId: USER } as const;
const ROOT = "https://caldav.icloud.com/";
const HOME = `${ROOT}home/`;
const database = setUpTestDatabase();

/** By address. */
let stored: Map<string, { text: string; etag: string }>;
let requests: string[];
let written: string[];
let rows: Array<OntologyEvent["row"]>;
let onRequest: (method: string, url: string) => Promise<Response | null>;

const toEvent = (uid: string, title: string, ...lines: string[]) =>
  [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    "DTSTART:20260410T090000Z",
    "DTEND:20260410T100000Z",
    `SUMMARY:${title}`,
    ...lines,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

const put = (name: string, text: string) =>
  stored.set(`${HOME}${name}.ics`, { text, etag: `"${crypto.randomUUID()}"` });

const toResponse = (href: string, prop: string) =>
  `<response><href>${href}</href><propstat><prop>${prop}</prop><status>HTTP/1.1 200 OK</status></propstat></response>`;

function answerRequest(method: string, url: string, headers: Headers, body: string): Response {
  const found = stored.get(url);
  if (method === "PUT" || method === "DELETE") {
    const isAllowed = headers.has("if-none-match")
      ? !found
      : headers.get("if-match") === found?.etag;
    if (!isAllowed) {
      return new Response(null, { status: 412 });
    }
    if (method === "PUT") {
      stored.set(url, { text: body, etag: `"${crypto.randomUUID()}"` });
    } else {
      stored.delete(url);
    }
    return new Response(null, { status: 204 });
  }
  if (method === "GET") {
    return found
      ? new Response(found.text, { headers: { etag: found.etag } })
      : new Response(null, { status: 404 });
  }
  const events = Array.from(stored, ([href, { text }]) =>
    toResponse(href, `<calendar-data><![CDATA[${text}]]></calendar-data>`),
  ).join("");
  const properties =
    url === ROOT
      ? "<current-user-principal><href>/me/</href></current-user-principal><calendar-home-set><href>/all/</href></calendar-home-set>"
      : url.endsWith("/me/")
        ? "<calendar-home-set><href>/all/</href></calendar-home-set>"
        : `<displayname>Home</displayname><resourcetype><calendar/></resourcetype><getctag>${crypto.randomUUID()}</getctag>`;
  const answer = method === "REPORT" ? events : toResponse(HOME, properties);
  return new Response(`<multistatus>${answer}</multistatus>`, { status: 207 });
}

beforeEach(async () => {
  stored = new Map();
  requests = [];
  written = [];
  rows = [];
  onRequest = () => Promise.resolve(null);
  vi.stubEnv("TZ", "Europe/Amsterdam");
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      const method = init?.method ?? "GET";
      requests.push(method);
      const early = await onRequest(method, url);
      const body = typeof init?.body === "string" ? init.body : "";
      return early ?? answerRequest(method, url, new Headers(init?.headers), body);
    }),
  );
  subscribeToRowEvents("test", ({ type, row, source }) =>
    Effect.sync(() => {
      written.push(`${source.type} ${type} ${String(row.title)}`);
      rows.push(row);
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
    onError: vi.fn<ReportError>(),
  }),
).pipe(Layer.provideMerge(Db.layer));

const connect = Effect.gen(function* () {
  yield* TestClock.setTime(Date.parse("2026-04-01T12:00:00Z"));
  const key = "abcd-efgh-ijkl-mnop";
  const id = yield* connectIcloud(USER, { type: "icloud", address: "ada@icloud.com", key });
  yield* stopIcloud;
  yield* syncIcloud(id);
  written = [];
  requests = [];
  return id;
});

const listTitles = Effect.promise(async () => {
  const [row] = await database.db.all(
    sql`SELECT group_concat(title, ', ' ORDER BY id) AS titles FROM entity_event`,
  );
  return row;
});

const plan = {
  calendar: "Home",
  title: "Dentist",
  when: {
    start: "2026-04-10T14:00",
    end: "2026-04-10T15:00",
    isWholeDays: false,
    timeZone: "Europe/Amsterdam",
  },
  location: null,
  notes: null,
};
const add = {
  userId: USER,
  tool: "add_event",
  input: { calendar: "Home", title: "Dentist", start: "2026-04-10T14:00Z" },
  id: "event/1/add",
  automationRunId: 7,
};

it.effect("adds an event once when answers get lost and the step runs again", () =>
  Effect.gen(function* () {
    const id = yield* connect;
    let isLosing = true;
    onRequest = (method, url) => {
      if (method !== "PUT" || !isLosing) {
        return Promise.resolve(null);
      }
      put(url.slice(HOME.length, -4), toEvent(url.slice(HOME.length, -4), "Dentist"));
      return Promise.reject(new Error("The connection was lost"));
    };
    expect(yield* Effect.flip(callIcloudTool(add))).toMatchObject({ code: "icloud_unanswered" });

    isLosing = false;
    const { structured } = yield* callIcloudTool(add);
    yield* syncIcloud(id);

    expect(stored.size).toBe(1);
    expect(structured).toStrictEqual({ event: 1 });
    expect(written).toStrictEqual(["automation row.created Dentist"]);
  }).pipe(Effect.provide(services)),
);

it.effect(
  "lets an automation plan at the times of another event, with a time and of whole days",
  () =>
    Effect.gen(function* () {
      const id = yield* connect;
      put("review", toEvent("review", "Review"));
      const trip = toEvent("trip", "Trip").replaceAll(/:(\d{8})T\d+Z/g, ";VALUE=DATE:$1");
      put("trip", trip.replace("DTEND;VALUE=DATE:20260410", "DTEND;VALUE=DATE:20260412"));
      rows = [];
      yield* syncIcloud(id);
      const planned = [...rows];

      stored.clear();
      for (const { title, starts_at, ends_at, is_all_day } of planned) {
        const input = { calendar: "Home", title: `${String(title)} 2` };
        const times = { start: starts_at, end: ends_at, whole_days: is_all_day };
        yield* callIcloudTool({ ...add, id: String(title), input: { ...input, ...times } });
      }
      expect(rows.slice(2)).toMatchObject(
        planned.map(({ title, starts_at, ends_at, is_all_day }) => ({
          title: `${String(title)} 2`,
          starts_at,
          ends_at,
          is_all_day,
        })),
      );
      expect(planned).toMatchObject([
        { starts_at: "2026-04-10T11:00:00+02:00", is_all_day: false },
        { starts_at: "2026-04-10T00:00:00+02:00", is_all_day: true },
      ]);
    }).pipe(Effect.provide(services)),
);

it.effect("starts no automation for an event of an automation that only the sync could save", () =>
  Effect.gen(function* () {
    const id = yield* connect;
    onRequest = (method, url) => {
      if (method === "PUT") {
        put("lost", toEvent(url.slice(HOME.length, -4), "Dentist"));
      }
      return Promise.resolve(method === "PUT" ? new Response(null, { status: 503 }) : null);
    };
    yield* Effect.flip(callIcloudTool(add));
    put("other", toEvent("other", "Added by phone"));
    yield* syncIcloud(id);

    expect(written.toSorted()).toStrictEqual([
      "integration row.created Added by phone",
      "system row.created Dentist",
    ]);
  }).pipe(Effect.provide(services)),
);

it.effect("does not let a sync that runs undo a change, or start automations for it", () =>
  Effect.gen(function* () {
    const id = yield* connect;
    const reading = Promise.withResolvers<null>();
    const release = Promise.withResolvers<null>();
    onRequest = async (method, url) => {
      if (method !== "REPORT") {
        return null;
      }
      // Read before the change, and answered after it.
      const old = answerRequest(method, url, new Headers(), "");
      reading.resolve(null);
      await release.promise;
      return old;
    };
    const sync = yield* Effect.forkChild(syncIcloud(id));
    yield* Effect.promise(() => reading.promise);
    const adding = yield* Effect.forkChild(addEvent(USER, plan, "new", CHAT));
    release.resolve(null);
    yield* Fiber.join(sync);
    yield* Fiber.join(adding);

    expect(yield* listTitles).toStrictEqual({ titles: "Dentist" });
    expect(written).toStrictEqual(["chat row.created Dentist"]);
  }).pipe(Effect.provide(services)),
);

it.effect("changes an event, and refuses when it was changed since the user saw it", () =>
  Effect.gen(function* () {
    put("a", toEvent("a", "Old", "X-OTHER:kept"));
    const id = yield* connect;
    const change = yield* planChange(USER, { event: 1, title: "New" });
    expect(change).toMatchObject({ before: { title: "Old" }, after: { title: "New" } });

    put("a", toEvent("a", "Changed by phone"));
    const { text } = stored.get(`${HOME}a.ics`) ?? {};
    const refused = yield* Effect.flip(changeEvent(USER, change, CHAT));
    expect(refused).toMatchObject({ code: "event_changed" });
    expect(requests).not.toContain("PUT");
    expect(stored.get(`${HOME}a.ics`)?.text).toBe(text);

    // Between the last look and the change.
    const again = yield* planChange(USER, { event: 1, title: "New" });
    onRequest = (method) => {
      if (method === "PUT") {
        put("a", toEvent("a", "Changed again", "X-OTHER:kept"));
      }
      return Promise.resolve(null);
    };
    expect(yield* Effect.flip(changeEvent(USER, again, CHAT))).toMatchObject({
      code: "event_changed",
    });

    onRequest = () => Promise.resolve(null);
    yield* changeEvent(USER, yield* planChange(USER, { event: 1, title: "New" }), CHAT);
    yield* syncIcloud(id);
    expect(stored.get(`${HOME}a.ics`)?.text).toContain("X-OTHER:kept");
    expect(written).toStrictEqual(["chat row.updated New"]);
  }).pipe(Effect.provide(services)),
);

it.effect("deletes all times of a repeating event", () =>
  Effect.gen(function* () {
    put("a", toEvent("a", "Weekly", "RRULE:FREQ=WEEKLY;COUNT=3"));
    put("b", toEvent("b", "Other"));
    yield* connect;

    const deletion = yield* planDeletion(USER, { event: 2 });
    expect(deletion).toMatchObject({ repeats: true });
    yield* deleteEvent(USER, deletion, CHAT);

    expect([...stored.keys()]).toStrictEqual([`${HOME}b.ics`]);
    expect(yield* listTitles).toStrictEqual({ titles: "Other" });
  }).pipe(Effect.provide(services)),
);

it.effect("leaves an event with guests alone, because Apple may mail them", () =>
  Effect.gen(function* () {
    put("a", toEvent("a", "Party", "ATTENDEE:mailto:bob@a.example"));
    yield* connect;

    for (const planned of [
      planChange(USER, { event: 1, title: "B" }),
      planDeletion(USER, { event: 1 }),
    ]) {
      expect(yield* Effect.flip(Effect.asVoid(planned))).toMatchObject({
        code: "event_has_guests",
      });
    }
    for (const [tool, input] of [
      ["change_event", { event: 1, title: "B" }],
      ["delete_event", { event: 1 }],
      ["add_event", { ...add.input, guests: ["bob@a.example"] }],
    ] as const) {
      yield* Effect.flip(callIcloudTool({ ...add, tool, input }));
    }
    expect(new Set(requests)).toStrictEqual(new Set(["GET"]));
  }).pipe(Effect.provide(services)),
);

it.effect("writes only to calendars that are switched on", () =>
  Effect.gen(function* () {
    const id = yield* connect;
    yield* chooseCalendar(id, { url: HOME, isSynced: false });

    expect(yield* Effect.flip(addEvent(USER, plan, "new", CHAT))).toMatchObject({
      code: "invalid_event",
    });
    expect(requests).toStrictEqual([]);
  }).pipe(Effect.provide(services)),
);

it.effect("sends a refused password once, and never tells it in an error", () =>
  Effect.gen(function* () {
    yield* connect;
    onRequest = (method) =>
      method === "PUT"
        ? Promise.resolve(new Response(null, { status: 401 }))
        : Promise.resolve(null);

    const error = yield* Effect.flip(addEvent(USER, plan, "new", CHAT));
    yield* Effect.flip(addEvent(USER, plan, "new", CHAT));

    expect(error).toMatchObject({ code: "icloud_key_refused" });
    expect(error).not.toHaveProperty("cause");
    expect(requests).toStrictEqual(["PUT"]);
  }).pipe(Effect.provide(services)),
);
