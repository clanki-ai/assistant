import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";

/** On the server that of the user, which it sets on its own process. */
export const getTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Text such as 2026-12-30. Not the 31st of February, which JavaScript reads as a day in March. */
export function isDay(text: string): boolean {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(text) : Number.NaN;
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text);
}

const formatIso = (time: number, timeZone: string) =>
  DateTime.formatIsoOffset(DateTime.makeZonedUnsafe(time, { timeZone }));

/** What the clock shows there, such as 2026-01-31T09:00:00. */
export const toWall = (time: number, timeZone: string) => formatIso(time, timeZone).slice(0, 19);

/** The first of the two when the clock shows it twice. Null when it never does. */
export function fromWall(wall: string, timeZone: string): number | null {
  const found = DateTime.makeZoned(`${wall}Z`, { timeZone, adjustForTimeZone: true });
  if (Option.isNone(found)) {
    return null;
  }
  const time = DateTime.toEpochMillis(found.value);
  return toWall(time, timeZone).startsWith(wall.slice(0, 19)) ? time : null;
}

/** ISO text with the offset there at that moment, such as 2026-12-30T14:05:00+01:00. */
export const formatMoment = (time: number, timeZone = getTimeZone()) =>
  formatIso(time, timeZone).replace(".000", "");

const MOMENT = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/;

/** ISO text with a time. Without an offset it is what the clock shows there. Null for any other text. */
export function parseMoment(text: string, timeZone = getTimeZone()): number | null {
  const [, day = "", offset] = MOMENT.exec(text) ?? [];
  if (!isDay(day)) {
    return null;
  }
  const time = offset === undefined ? fromWall(text, timeZone) : Date.parse(text);
  return Number.isNaN(time) ? null : time;
}
