import { and, eq } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import type {
  AddEventPlan,
  ChangeEventPlan,
  DeleteEventPlan,
} from "@clanki/contracts/integrations/icloud-events";
import type { OntologyEventSource } from "@clanki/contracts/ontology/types";
import { integrationExternalIds } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

import { downloadEvent, removeEvent, uploadEvent, uploadNewEvent } from "./caldav.ts";
import { createEvent, editEvent, inspectEvent, type Move } from "./edit.ts";
import {
  EventChanged,
  EventHasGuests,
  EventNotFound,
  IcloudNotAccepted,
  IcloudUnanswered,
  InvalidEvent,
} from "./errors.ts";
import {
  type Account,
  getIdPrefix,
  listIcloudCalendars,
  saveEvent,
  withIcloud,
} from "./icloud-sync.ts";
import { readEvents } from "./read.ts";
import { describeTimes, planTimes, readTimes } from "./times.ts";
import type { AddEventInput, ChangeEventInput } from "./tool-inputs.ts";

/** How often a new event is sent when no answer comes. Its ID makes sure that it is added once. */
const ADD_RETRIES = 2;

const matchKey = (integrationId: number) =>
  and(
    eq(integrationExternalIds.integrationId, integrationId),
    eq(integrationExternalIds.externalKind, "event"),
  );

const findExternalId = Effect.fnUntraced(function* (integrationId: number, rowId: number) {
  const rows = yield* query((db) =>
    db
      .select({ externalId: integrationExternalIds.externalId })
      .from(integrationExternalIds)
      .where(and(matchKey(integrationId), eq(integrationExternalIds.rowId, rowId))),
  );
  return rows.at(0)?.externalId ?? (yield* Effect.fail(new EventNotFound()));
});

/** Null for an event outside of the time that Clanki reads. */
const findRowId = Effect.fnUntraced(function* (integrationId: number, externalId: string) {
  const rows = yield* query((db) =>
    db
      .select({ rowId: integrationExternalIds.rowId })
      .from(integrationExternalIds)
      .where(and(matchKey(integrationId), eq(integrationExternalIds.externalId, externalId))),
  );
  return rows.at(0)?.rowId ?? null;
});

const findCalendar = Effect.fnUntraced(function* (integrationId: number, name: string) {
  const calendars = yield* listIcloudCalendars(integrationId);
  const [calendar, other] = calendars.filter((one) => one.isSynced && one.name === name);
  if (!calendar) {
    return yield* Effect.fail(
      new InvalidEvent(
        `There is no calendar ${JSON.stringify(name)}, or it is turned off in the settings.`,
      ),
    );
  }
  return other
    ? yield* Effect.fail(
        new InvalidEvent(
          `There are two calendars called ${JSON.stringify(name)}. Clanki does not know which one to use until one has another name.`,
        ),
      )
    : calendar;
});

type Icloud = Parameters<Parameters<typeof withIcloud>[1]>[0];

/** The event as it is in iCloud now, and the time of it that the row is about. */
const openEvent = Effect.fnUntraced(function* ({ account, login, find }: Icloud, rowId: number) {
  const externalId = yield* findExternalId(account.integrationId, rowId);
  const [calendarUrl = "", ...id] = externalId.split("#");
  const calendars = yield* listIcloudCalendars(account.integrationId);
  const calendar = calendars.find((one) => one.isSynced && one.url === calendarUrl);
  const url = find(externalId);
  const found = calendar && url !== undefined ? yield* downloadEvent(login, url) : null;
  if (!calendar || url === undefined || !found) {
    return yield* Effect.fail(new EventNotFound());
  }
  const { hasGuests, repeats } = inspectEvent(found.text);
  if (hasGuests) {
    return yield* Effect.fail(new EventHasGuests());
  }
  const { events } = readEvents([found.text], yield* Clock.currentTimeMillis);
  const row = events.get(id.join("#")) ?? (yield* Effect.fail(new EventChanged()));
  return { calendar, url, ...found, repeats, row };
});

type OpenedEvent = Effect.Success<ReturnType<typeof openEvent>>;

const describeOpened = (event: number, { calendar, version, repeats, row }: OpenedEvent) => ({
  event,
  calendar: calendar.name,
  version,
  repeats,
  before: {
    title: row.title,
    when: describeTimes(row),
    location: row.location,
    notes: row.description,
  },
});

const edit = Effect.fnUntraced(function* (
  { text, row }: OpenedEvent,
  { when, ...texts }: ChangeEventPlan["after"],
) {
  let move: Move | undefined;
  if (when) {
    move = { from: { start: row.starts_at, end: row.ends_at }, to: yield* readTimes(when), when };
  }
  const now = yield* Clock.currentTimeMillis;
  return yield* Effect.try({
    try: () => editEvent(text, { ...texts, move, now }),
    catch: (error) => {
      if (error instanceof InvalidEvent) {
        return error;
      }
      throw error;
    },
  });
});

const orNull = (text: string | undefined) => (text === undefined || text === "" ? null : text);

export const planAddition = Effect.fnUntraced(function* (userId: string, input: AddEventInput) {
  const { calendar, title, location, notes } = input;
  const when = yield* planTimes(input, null);
  const plan: AddEventPlan = {
    calendar,
    title,
    when,
    location: orNull(location),
    notes: orNull(notes),
  };
  return yield* withIcloud(userId, ({ account }) =>
    Effect.as(findCalendar(account.integrationId, calendar), plan),
  );
});

const planOf = Effect.fnUntraced(function* (opened: OpenedEvent, input: ChangeEventInput) {
  const { event, title, location, notes, start, end, whole_days } = input;
  const { row } = opened;
  const movesIt = [start, end, whole_days].some((value) => value !== undefined);
  const when = movesIt ? yield* planTimes(input, row) : null;
  const described = describeOpened(event, opened);
  const before = when ? describeTimes(row, when.timeZone) : described.before.when;
  const after: ChangeEventPlan["after"] = {
    ...(title !== undefined && title !== row.title && { title }),
    ...(when && JSON.stringify(when) !== JSON.stringify(before) && { when }),
    ...(location !== undefined &&
      orNull(location) !== row.location && { location: orNull(location) }),
    ...(notes !== undefined && orNull(notes) !== row.description && { notes: orNull(notes) }),
  };
  // Here too, so that the user is not asked to approve what cannot be done.
  yield* edit(opened, after);
  return { ...described, before: { ...described.before, when: before }, after };
});

export const planChange = (userId: string, input: ChangeEventInput) =>
  withIcloud(userId, (icloud) =>
    Effect.flatMap(openEvent(icloud, input.event), (opened) => planOf(opened, input)),
  );

export const planDeletion = (userId: string, { event }: { event: number }) =>
  withIcloud(userId, (icloud) =>
    Effect.map(openEvent(icloud, event), (opened) => describeOpened(event, opened)),
  );

/** `uid` must be the same when this is tried again. Gives the row of the event. */
export const addEvent = Effect.fnUntraced(function* (
  userId: string,
  { calendar: name, ...plan }: AddEventPlan,
  uid: string,
  source: OntologyEventSource,
) {
  const times = yield* readTimes(plan.when);
  return yield* withIcloud(userId, ({ account, login }) =>
    Effect.gen(function* () {
      const calendar = yield* findCalendar(account.integrationId, name);
      const url = new URL(`${uid}.ics`, calendar.url.replace(/\/?$/, "/")).href;
      const text = createEvent(uid, { ...plan, times, now: yield* Clock.currentTimeMillis });
      const isNew = yield* uploadNewEvent(login, url, text).pipe(
        Effect.retry({
          times: ADD_RETRIES,
          while: (error) => error instanceof IcloudUnanswered,
        }),
      );
      const stored = yield* readBack(login, url);
      if (!isNew && stored === null) {
        return yield* Effect.fail(new IcloudNotAccepted());
      }
      yield* saveEvent(account, { calendar: calendar.url, url, text: stored ?? text }, source);
      return yield* findRowId(account.integrationId, `${getIdPrefix(calendar.url)}${uid}`);
    }),
  );
});

/** What iCloud made of it. The change is done, so a problem here must not look like a failure. */
const readBack = (login: Icloud["login"], url: string) =>
  downloadEvent(login, url).pipe(
    Effect.map((found) => found?.text ?? null),
    Effect.catchTag(["IcloudRefused", "IcloudNotReached"], () => Effect.succeed(null)),
  );

const save = (
  account: Account,
  { calendar, url }: OpenedEvent,
  text: string | null,
  source: OntologyEventSource,
) => saveEvent(account, { calendar: calendar.url, url, text }, source);

const applyChange = Effect.fnUntraced(function* (
  { account, login }: Icloud,
  opened: OpenedEvent,
  { after }: Pick<ChangeEventPlan, "after">,
  source: OntologyEventSource,
) {
  const text = yield* edit(opened, after);
  if (!(yield* uploadEvent(login, opened.url, opened.version, text))) {
    return yield* Effect.fail(new EventChanged());
  }
  yield* save(account, opened, (yield* readBack(login, opened.url)) ?? text, source);
});

const applyDeletion = Effect.fnUntraced(function* (
  { account, login }: Icloud,
  opened: OpenedEvent,
  source: OntologyEventSource,
) {
  if (!(yield* removeEvent(login, opened.url, opened.version))) {
    return yield* Effect.fail(new EventChanged());
  }
  yield* save(account, opened, null, source);
});

const openPlanned = Effect.fnUntraced(function* (
  icloud: Icloud,
  { event, version }: DeleteEventPlan,
) {
  const opened = yield* openEvent(icloud, event);
  return opened.version === version ? opened : yield* Effect.fail(new EventChanged());
});

export const changeEvent = (userId: string, plan: ChangeEventPlan, source: OntologyEventSource) =>
  withIcloud(userId, (icloud) =>
    Effect.flatMap(openPlanned(icloud, plan), (opened) =>
      applyChange(icloud, opened, plan, source),
    ),
  );

export const deleteEvent = (userId: string, plan: DeleteEventPlan, source: OntologyEventSource) =>
  withIcloud(userId, (icloud) =>
    Effect.flatMap(openPlanned(icloud, plan), (opened) => applyDeletion(icloud, opened, source)),
  );

/** For an automation, which nobody has to approve in between. */
export const planAndChange = (
  userId: string,
  input: ChangeEventInput,
  source: OntologyEventSource,
) =>
  withIcloud(
    userId,
    Effect.fnUntraced(function* (icloud) {
      const opened = yield* openEvent(icloud, input.event);
      const plan = yield* planOf(opened, input);
      if (Object.keys(plan.after).length > 0) {
        yield* applyChange(icloud, opened, plan, source);
      }
    }),
  );

export const planAndDelete = (
  userId: string,
  { event }: { event: number },
  source: OntologyEventSource,
) =>
  withIcloud(userId, (icloud) =>
    Effect.flatMap(openEvent(icloud, event), (opened) => applyDeletion(icloud, opened, source)),
  );
