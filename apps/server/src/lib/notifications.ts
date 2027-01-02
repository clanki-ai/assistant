import { createHash } from "node:crypto";

import { and, eq, gt, isNotNull, ne } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { AppError } from "@clanki/contracts/errors";
import { type Database, type Db, query } from "@clanki/db/service";
import { sessions } from "@clanki/db/schema";
import type { SendNotification } from "@clanki/engine/automations";
import { enqueueJob, type JobType, NonRetryableJobError } from "@clanki/engine/jobs";
import { defineJob, requestJob } from "@clanki/engine/workflows";
import type { Session } from "#/lib/auth/index.ts";
import { captureError } from "#/lib/sentry/capture.ts";

/**
 * Notifications for the phone app. They go through the push service of Expo, which passes them on to
 * Apple. Both can read the start of an answer or question, and the text of an automation, which can
 * hold data of the user. About an approval they get only the text below.
 */
const EXPO_URL = "https://exp.host/--/api/v2/push";
/** For when there is no text of the chat to show. */
const TEXTS = {
  answer: "You have a new message.",
  approval: "Clanki needs your approval.",
  question: "Clanki has a question for you.",
  device: "A new device can use your Clanki. If it is not yours, remove it in Settings.",
};
/** Apple has answered Expo by then. Expo forgets receipts after a day. */
const RECEIPT_DELAY_MS = 15 * 60_000;

const notificationFields = {
  chatId: Schema.String,
  about: Schema.Literals(["answer", "approval", "question"]),
  /** The background task that asks, in the thread. */
  taskId: Schema.optionalKey(Schema.String),
  /** What the assistant wrote or asks. */
  text: Schema.optionalKey(Schema.String),
};
const notificationSchema = Schema.Struct(notificationFields);
type Notification = typeof notificationSchema.Type;

const automationNotificationFields = {
  about: Schema.Literal("automation"),
  collapseId: Schema.String,
  title: Schema.String,
  message: Schema.String,
};
type AutomationNotification = Schema.Struct.Type<typeof automationNotificationFields>;
/** Someone used a link that gives access to everything. */
const deviceNotificationFields = { about: Schema.Literal("device") };
type DeviceNotification = Schema.Struct.Type<typeof deviceNotificationFields>;
/** Apple refuses more than 4 KB, and a phone shows only a few lines. */
const MAX_TITLE_LENGTH = 100;
const MAX_MESSAGE_LENGTH = 500;

// Jobs name the session of a phone, and never its token, which must be gone once the user says so.
const phoneNotificationSchema = Schema.Union([
  Schema.Struct({ ...notificationFields, sessionId: Schema.String }),
  Schema.Struct({ ...automationNotificationFields, sessionId: Schema.String }),
  Schema.Struct({ ...deviceNotificationFields, sessionId: Schema.String }),
]);
const receiptSchema = Schema.Struct({ sessionId: Schema.String, receiptId: Schema.String });

export const notificationJob: JobType<Notification> = {
  name: "notification",
  payload: notificationSchema,
};
export const phoneNotificationJob: JobType<typeof phoneNotificationSchema.Type> = {
  name: "phone-notification",
  payload: phoneNotificationSchema,
};
export const receiptJob = defineJob({ name: "notification-receipt", payload: receiptSchema });

/** Without half an emoji at the end, which is not valid text. */
const shorten = (text: string, maxLength: number) =>
  text.length > maxLength
    ? `${text.slice(0, maxLength - 1).replace(/[\uD800-\uDBFF]$/, "")}…`
    : text;

/** To store together with what it is about. */
export const notifyPhones = (db: Database, { text = "", ...notification }: Notification) =>
  enqueueJob(db, notificationJob, {
    ...notification,
    ...(text === "" ? {} : { text: shorten(text, MAX_MESSAGE_LENGTH) }),
  });

class NotAPhone extends AppError {
  readonly _tag = "NotAPhone";

  constructor() {
    super("Only the phone app gets notifications", "not_a_phone", 403);
  }
}

export const hasNotifications = ({ id }: Session) =>
  query((db) => db.$count(sessions, and(eq(sessions.id, id), isNotNull(sessions.pushToken)))).pipe(
    Effect.map((count) => count > 0),
  );

export const turnOnNotifications = Effect.fnUntraced(function* (
  { id, kind }: Session,
  pushToken: string,
) {
  if (kind !== "app") {
    return yield* Effect.fail(new NotAPhone());
  }
  yield* query((db) =>
    db.batch([
      // A phone that was connected before keeps its token, and must not get everything twice.
      db
        .update(sessions)
        .set({ pushToken: null })
        .where(and(eq(sessions.pushToken, pushToken), ne(sessions.id, id))),
      db.update(sessions).set({ pushToken }).where(eq(sessions.id, id)),
    ]),
  );
});

export const turnOffNotifications = ({ id }: Session) =>
  query((db) => db.update(sessions).set({ pushToken: null }).where(eq(sessions.id, id)));

const forgetToken = (token: string) =>
  query((db) => db.update(sessions).set({ pushToken: null }).where(eq(sessions.pushToken, token)));

/** Something that trying again can solve. */
class ExpoUnavailable extends Error {
  readonly _tag = "ExpoUnavailable";
}

const errorDetailsSchema = Schema.Struct({ error: Schema.optionalKey(Schema.String) });
const outcomeSchema = Schema.Union([
  Schema.Struct({ status: Schema.Literal("ok"), id: Schema.optionalKey(Schema.String) }),
  Schema.Struct({
    status: Schema.Literal("error"),
    details: Schema.optionalKey(errorDetailsSchema),
  }),
]);
type Outcome = typeof outcomeSchema.Type;
const ticketsSchema = Schema.Struct({ data: Schema.Tuple([outcomeSchema]) });
const receiptAnswerSchema = Schema.Struct({ data: Schema.Record(Schema.String, outcomeSchema) });

const askExpo = Effect.fnUntraced(function* <T>(
  path: "send" | "getReceipts",
  body: unknown,
  schema: Schema.Decoder<T>,
) {
  const { status, text } = yield* Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(`${EXPO_URL}/${path}`, {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify(body),
        signal,
      });
      return { status: response.status, text: await response.text() };
    },
    catch: (cause) => new ExpoUnavailable("The push service of Expo did not answer", { cause }),
  }).pipe(
    Effect.timeoutOrElse({
      duration: "10 seconds",
      orElse: () => Effect.fail(new ExpoUnavailable("The push service of Expo took too long")),
    }),
  );
  if (status === 429 || status >= 500) {
    return yield* Effect.fail(new ExpoUnavailable(`The push service of Expo answered ${status}`));
  }
  return yield* Schema.decodeEffect(Schema.fromJsonString(schema))(text).pipe(
    Effect.mapError(
      () => new NonRetryableJobError(`The push service of Expo refused a request (${status})`),
    ),
  );
});

/** Stops sending to an app that is gone. Reports what the owner has to solve, such as a lost key. */
const handleOutcome = Effect.fnUntraced(function* (token: string, outcome: Outcome) {
  if (outcome.status === "ok") {
    return;
  }
  const code = outcome.details?.error;
  if (code === "DeviceNotRegistered") {
    yield* forgetToken(token);
    return;
  }
  yield* Effect.sync(() =>
    captureError(new Error(`Expo could not deliver a notification: ${code ?? "no reason given"}`), {
      source: "notifications",
    }),
  );
});

/**
 * Gives each phone a job of its own, so that a phone that fails does not affect the others. Answers
 * with the number of phones.
 */
export const sendToPhones = Effect.fnUntraced(function* (
  notification: Notification | AutomationNotification | DeviceNotification,
) {
  const now = yield* Clock.currentTimeMillis;
  const phones = yield* query((db) =>
    db
      .select({ sessionId: sessions.id })
      .from(sessions)
      .where(and(isNotNull(sessions.pushToken), gt(sessions.expiresAt, new Date(now)))),
  );
  const [first, ...rest] = phones;
  if (!first) {
    return 0;
  }
  yield* query((db) => {
    const enqueue = ({ sessionId }: typeof first) =>
      enqueueJob(db, phoneNotificationJob, { ...notification, sessionId });
    return db.batch([enqueue(first), ...rest.map(enqueue)]);
  });
  return phones.length;
});

export const sendAutomationNotification: SendNotification<Db> = ({ id, title, message }) =>
  sendToPhones({
    about: "automation",
    // Apple takes at most 64 bytes, and the key of a step can be longer.
    collapseId: createHash("sha256").update(id).digest("base64url"),
    title: shorten(title, MAX_TITLE_LENGTH),
    message: shorten(message, MAX_MESSAGE_LENGTH),
  });

type PhoneNotification = typeof phoneNotificationSchema.Type;

function describeNotification(notification: PhoneNotification) {
  switch (notification.about) {
    case "automation":
      return {
        ...(notification.title === "" ? {} : { title: notification.title }),
        body: notification.message,
        collapseId: notification.collapseId,
      };
    case "device":
      return { body: TEXTS.device, collapseId: "device" };
    default:
      return {
        body: notification.text ?? TEXTS[notification.about],
        data: { chatId: notification.chatId },
        // The next answer of the thread must not take the place of what a task still waits for.
        collapseId: notification.taskId ?? notification.chatId,
      };
  }
}

/** Null when the user turned notifications off, or removed the phone. */
const findToken = (sessionId: string) =>
  query((db) =>
    db.select({ token: sessions.pushToken }).from(sessions).where(eq(sessions.id, sessionId)),
  ).pipe(Effect.map(([phone]) => phone?.token ?? null));

/** When this runs twice, the second notification takes the place of the first. */
export const sendToPhone = Effect.fnUntraced(function* (notification: PhoneNotification) {
  const { sessionId } = notification;
  const token = yield* findToken(sessionId);
  if (token === null) {
    return;
  }
  const message = { to: token, sound: "default", ...describeNotification(notification) };
  const [ticket] = (yield* askExpo("send", [message], ticketsSchema)).data;
  yield* handleOutcome(token, ticket);
  if (ticket.status === "ok" && ticket.id !== undefined) {
    const receipt = { sessionId, receiptId: ticket.id };
    const runAt = new Date((yield* Clock.currentTimeMillis) + RECEIPT_DELAY_MS);
    yield* query((db) => requestJob(db, receiptJob, receipt, { runAt }));
  }
});

/** Expo often hears only from Apple that an app is gone, so after it accepted the notification. */
export const checkReceipt = Effect.fnUntraced(function* ({
  sessionId,
  receiptId,
}: typeof receiptSchema.Type) {
  const token = yield* findToken(sessionId);
  if (token === null) {
    return;
  }
  const { data } = yield* askExpo("getReceipts", { ids: [receiptId] }, receiptAnswerSchema);
  const receipt = data[receiptId];
  if (receipt) {
    yield* handleOutcome(token, receipt);
  }
});
