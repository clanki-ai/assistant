import { expect, it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { afterEach, beforeEach, vi } from "vite-plus/test";

import { jobs, workflowRequests } from "@clanki/db/schema";
import { Db, query } from "@clanki/db/service";
import { setUpTestDatabase } from "@clanki/db/testing";
import { NonRetryableJobError } from "@clanki/engine/jobs";

import { authLayer, deleteDeviceSession, getSessionFromRequest } from "#/lib/auth/index.ts";
import { PhoneAddress } from "#/lib/phone-address.ts";
import { openTestSession } from "#/test/open-session.ts";
import {
  checkReceipt,
  hasNotifications,
  phoneNotificationJob,
  receiptJob,
  sendAutomationNotification,
  sendToPhone,
  sendToPhones,
  turnOffNotifications,
  turnOnNotifications,
} from "./notifications.ts";

const services = Layer.mergeAll(Db.layer, PhoneAddress.layer, authLayer);
const PHONE = "ExponentPushToken[phone]";
const TABLET = "ExponentPushToken[tablet]";
const about = { chatId: "chat-1", about: "answer" } as const;

/** Expo, which must never get a request from a test. */
const expo = vi.fn<typeof fetch>();
const tellExpoTo = (answer: unknown, status = 200) =>
  expo.mockResolvedValueOnce(Response.json(answer, { status }));
const accept = (id: string) => tellExpoTo({ data: [{ status: "ok", id }] });
const gone = { status: "error", details: { error: "DeviceNotRegistered" } };
const parseBody = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown));
const sentBodies = () => expo.mock.calls.map(([, init]) => parseBody(init?.body));

setUpTestDatabase();
vi.stubEnv("CLANKI_HOME", "/nonexistent");
beforeEach(() => {
  expo.mockReset();
  vi.stubGlobal("fetch", expo);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const openSession = Effect.fnUntraced(function* (kind: "app" | "browser") {
  const token = yield* openTestSession(kind);
  const headers =
    kind === "app"
      ? { authorization: `Bearer ${token}` }
      : { cookie: `clanki_session_3000=${token}` };
  const session = yield* getSessionFromRequest(new Request("http://127.0.0.1:3000", { headers }));
  return session ?? (yield* Effect.die("No session"));
});
const connect = Effect.fnUntraced(function* (pushToken: string) {
  const session = yield* openSession("app");
  yield* turnOnNotifications(session, pushToken);
  return session;
});

const takeJobs = ({ name }: { name: string }) =>
  query((db) => db.delete(jobs).where(eq(jobs.type, name)).returning());
const decodeSend = Schema.decodeUnknownEffect(Schema.fromJsonString(phoneNotificationJob.payload));
const decodeMessages = Schema.decodeUnknownSync(
  Schema.Tuple([
    Schema.Struct({
      to: Schema.String,
      title: Schema.optionalKey(Schema.String),
      body: Schema.String,
      collapseId: Schema.String.check(Schema.isMaxLength(64)),
    }),
  ]),
);
const decodeReceipt = Schema.decodeUnknownEffect(Schema.fromJsonString(receiptJob.payload));
const takeSends = Effect.gen(function* () {
  return yield* Effect.forEach(yield* takeJobs(phoneNotificationJob), ({ payload }) =>
    decodeSend(payload),
  );
});
/** The jobs that send a notification, one for each phone. */
const prepare = (notification: Parameters<typeof sendToPhones>[0]) =>
  Effect.andThen(sendToPhones(notification), takeSends);
const send = (notification: Parameters<typeof sendToPhones>[0]) =>
  Effect.flatMap(prepare(notification), (phones) => Effect.forEach(phones, sendToPhone));

it.effect("sends the text of the chat, or else only what there is", () =>
  Effect.gen(function* () {
    yield* connect(PHONE);
    accept("receipt-1");
    accept("receipt-2");

    yield* send(about);
    yield* send({ ...about, about: "approval" });
    accept("receipt-3");
    yield* send({ ...about, about: "question", taskId: "task-1", text: "Which day?" });

    const rest = {
      to: PHONE,
      sound: "default",
      data: { chatId: "chat-1" },
      collapseId: "chat-1",
    };
    expect(sentBodies()).toStrictEqual([
      [{ ...rest, body: "You have a new message." }],
      [{ ...rest, body: "Clanki needs your approval." }],
      // Leads to the chat, but stays when the chat has news.
      [{ ...rest, body: "Which day?", collapseId: "task-1" }],
    ]);
  }).pipe(Effect.provide(services)),
);

it.effect("sends the text of an automation, and replaces it when the step runs again", () =>
  Effect.gen(function* () {
    yield* connect(PHONE);
    const tell = Effect.fnUntraced(function* (title: string, message: string) {
      const phones = yield* sendAutomationNotification({ id: "a".repeat(80), title, message });
      accept("receipt-1");
      yield* Effect.forEach(yield* takeSends, sendToPhone);
      return phones;
    });

    expect(yield* tell("", "🚚".repeat(600))).toBe(1);
    yield* tell("Parcel", "It is here");

    const [first, second] = sentBodies().map((body) => decodeMessages(body)[0]);
    expect(first).toStrictEqual({
      to: PHONE,
      body: `${"🚚".repeat(249)}…`,
      collapseId: first?.collapseId,
    });
    expect(second).toStrictEqual({
      to: PHONE,
      title: "Parcel",
      body: "It is here",
      collapseId: first?.collapseId,
    });
  }).pipe(Effect.provide(services)),
);

it.effect("sends nothing to a phone that was removed", () =>
  Effect.gen(function* () {
    yield* deleteDeviceSession((yield* connect(PHONE)).id);

    yield* send(about);

    expect(expo).not.toHaveBeenCalled();
  }).pipe(Effect.provide(services)),
);

it.effect("sends once to a phone that connected again", () =>
  Effect.gen(function* () {
    const before = yield* connect(PHONE);
    const after = yield* connect(PHONE);
    accept("receipt-1");

    yield* send(about);

    expect(expo).toHaveBeenCalledOnce();
    expect(yield* hasNotifications(before)).toBe(false);
    expect(yield* hasNotifications(after)).toBe(true);
  }).pipe(Effect.provide(services)),
);

it.effect("refuses a browser", () =>
  Effect.gen(function* () {
    const browser = yield* openSession("browser");

    expect(yield* Effect.flip(turnOnNotifications(browser, PHONE))).toMatchObject({ status: 403 });
  }).pipe(Effect.provide(services)),
);

it.effect("forgets an app that is gone, as soon as Expo knows", () =>
  Effect.gen(function* () {
    const phone = yield* connect(PHONE);
    tellExpoTo({ data: [gone] });
    yield* send(about);
    expect(yield* hasNotifications(phone)).toBe(false);

    yield* turnOnNotifications(phone, PHONE);
    accept("receipt-1");
    yield* send(about);
    expect(yield* hasNotifications(phone)).toBe(true);
    const [request] = yield* query((db) => db.delete(workflowRequests).returning());
    tellExpoTo({ data: { "receipt-1": gone } });
    yield* checkReceipt(yield* decodeReceipt(request?.payload));
    expect(yield* hasNotifications(phone)).toBe(false);
  }).pipe(Effect.provide(services)),
);

it.effect("has nothing left of a phone that turned them off, and sends it nothing more", () =>
  Effect.gen(function* () {
    const phone = yield* connect(PHONE);
    const waiting = yield* prepare(about);
    accept("receipt-1");
    yield* send(about);
    yield* turnOffNotifications(phone);

    yield* Effect.forEach(waiting, sendToPhone);

    expect(expo).toHaveBeenCalledOnce();
    const stored = [
      yield* query((db) => db.select().from(jobs)),
      yield* query((db) => db.select().from(workflowRequests)),
    ];
    expect(JSON.stringify(stored)).not.toContain(PHONE);
  }).pipe(Effect.provide(services)),
);

it.effect("sends to one phone when another one fails", () =>
  Effect.gen(function* () {
    yield* connect(PHONE);
    yield* connect(TABLET);
    const [first, second, ...others] = yield* prepare(about);
    if (!first || !second) {
      return yield* Effect.die("Each phone needs a job");
    }
    tellExpoTo({ errors: [{ code: "VALIDATION_ERROR" }] }, 400);
    accept("receipt-2");

    yield* Effect.flip(sendToPhone(first));
    yield* sendToPhone(second);

    expect(others).toStrictEqual([]);
    expect(sentBodies()).toMatchObject([[{ to: PHONE }], [{ to: TABLET }]]);
  }).pipe(Effect.provide(services)),
);

it.effect("tries again only when that can help", () =>
  Effect.gen(function* () {
    yield* connect(PHONE);
    const isFinal = Effect.map(Effect.exit(send(about)), (exit) =>
      Exit.isFailure(exit) ? Cause.squash(exit.cause) instanceof NonRetryableJobError : undefined,
    );

    expo.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect(yield* isFinal).toBe(false);
    tellExpoTo({ errors: [{ code: "TOO_MANY_REQUESTS" }] }, 429);
    expect(yield* isFinal).toBe(false);
    tellExpoTo("Bad gateway", 502);
    expect(yield* isFinal).toBe(false);
    tellExpoTo({ errors: [{ code: "VALIDATION_ERROR" }] }, 400);
    expect(yield* isFinal).toBe(true);
  }).pipe(Effect.provide(services)),
);
