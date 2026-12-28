import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import type { EventWhen } from "@clanki/contracts/integrations/icloud-events";

import { InvalidEvent } from "./errors.ts";
import type { EventRow } from "./read.ts";

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** Rows have whole days in this time zone too. */
export const getTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export const isTimeZone = (name: string) => Option.isSome(DateTime.zoneMakeNamed(name));

/** What the clock shows there, such as 2026-01-31T09:00:00. */
export const toWall = (time: number, timeZone: string) =>
  DateTime.formatIsoOffset(DateTime.makeZonedUnsafe(time, { timeZone })).slice(0, 19);

/** Null when the clock never shows it there. */
function fromWall(wall: string, timeZone: string): number | null {
  const found = DateTime.makeZoned(`${wall}Z`, { timeZone, adjustForTimeZone: true });
  if (Option.isNone(found)) {
    return null;
  }
  const time = DateTime.toEpochMillis(found.value);
  return toWall(time, timeZone).startsWith(wall) ? time : null;
}

const toDate = (time: number) => toWall(time, getTimeZone()).slice(0, 10);

export const addDays = (date: string, days: number) =>
  new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);

const countDays = (start: string, end: string) =>
  Math.round((Date.parse(end) - Date.parse(start)) / DAY_MS);

type Times = Pick<EventRow, "starts_at" | "ends_at" | "is_all_day">;

export function describeTimes(times: Times, timeZone = getTimeZone()): EventWhen {
  const write = (time: number) =>
    times.is_all_day ? toDate(time) : toWall(time, timeZone).slice(0, 16);
  return {
    start: write(times.starts_at),
    end: write(times.ends_at),
    isWholeDays: times.is_all_day,
    timeZone,
  };
}

/** The moments that a plan stands for. Those of whole days mean nothing outside of this computer. */
export const readTimes = Effect.fnUntraced(function* (when: EventWhen) {
  const timeZone = when.isWholeDays ? getTimeZone() : when.timeZone;
  const read = Effect.fnUntraced(function* (text: string) {
    const wall = when.isWholeDays ? `${text}T00:00` : text;
    return fromWall(wall, timeZone) ?? (yield* Effect.fail(noSuchTime(text, timeZone)));
  });
  return { start: yield* read(when.start), end: yield* read(when.end) };
});

const noSuchTime = (text: string, timeZone: string) =>
  new InvalidEvent(`There is no time ${text} in the time zone ${timeZone}.`);

export type TimesInput = {
  start?: string | number | undefined;
  end?: string | number | undefined;
  whole_days?: boolean | 0 | 1 | undefined;
  time_zone?: string | undefined;
};

const isDateOnly = (value: string | number | undefined) =>
  typeof value === "string" && value.length === 10;

/** `before` is what it was, for what the input leaves out. */
export const planTimes = Effect.fnUntraced(function* (input: TimesInput, before: Times | null) {
  const { start, end, time_zone: timeZone = getTimeZone() } = input;
  if (!isTimeZone(timeZone)) {
    return yield* Effect.fail(
      new InvalidEvent(
        `There is no time zone ${JSON.stringify(timeZone)}. Use a name such as Europe/Amsterdam.`,
      ),
    );
  }
  const readTime = Effect.fnUntraced(function* (value: string | number) {
    const time =
      typeof value === "number"
        ? value
        : /T.*(?:Z|[+-]\d\d:\d\d)$/.test(value)
          ? Date.parse(value)
          : fromWall(value.length === 10 ? `${value}T00:00` : value, timeZone);
    return time === null || !Number.isFinite(time)
      ? yield* Effect.fail(noSuchTime(String(value), timeZone))
      : time;
  });

  const isWholeDays =
    input.whole_days === undefined
      ? start === undefined
        ? (before?.is_all_day ?? false)
        : isDateOnly(start)
      : Boolean(input.whole_days);
  const isSameKind = before?.is_all_day === isWholeDays;
  if (start === undefined && !isSameKind) {
    return yield* Effect.fail(new InvalidEvent("Give the start of the event."));
  }

  let when: EventWhen;
  if (isWholeDays) {
    const readDate = Effect.fnUntraced(function* (value: string | number) {
      if (typeof value === "string" && !/(?:Z|[+-]\d\d:\d\d)$/.test(value.slice(10))) {
        yield* readTime(value);
        return value.slice(0, 10);
      }
      return toDate(yield* readTime(value));
    });
    const old = before && isSameKind ? describeTimes(before) : null;
    const first = start === undefined ? (old?.start ?? "") : yield* readDate(start);
    const days = old ? countDays(old.start, old.end) : 1;
    const last = end === undefined ? addDays(first, days) : yield* readDate(end);
    when = { start: first, end: last, isWholeDays, timeZone };
  } else {
    if (isDateOnly(start) || isDateOnly(end)) {
      return yield* Effect.fail(
        new InvalidEvent("Give a time with each date, or make it an event of whole days."),
      );
    }
    const first = start === undefined ? (before?.starts_at ?? 0) : yield* readTime(start);
    const length = before && isSameKind ? before.ends_at - before.starts_at : 60 * MINUTE_MS;
    const last = end === undefined ? first + length : yield* readTime(end);
    when = describeTimes({ starts_at: first, ends_at: last, is_all_day: false }, timeZone);
  }
  const times = yield* readTimes(when);
  if (times.end < times.start || (isWholeDays && times.end === times.start)) {
    return yield* Effect.fail(
      new InvalidEvent(
        isWholeDays
          ? "The end must be after the start. For whole days it is the day after the last day."
          : "The end must not be before the start.",
      ),
    );
  }
  return when;
});
