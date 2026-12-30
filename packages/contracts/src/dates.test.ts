import { expect, it } from "vite-plus/test";

import { formatMoment, isDay, parseMoment } from "./dates.ts";

const AMSTERDAM = "Europe/Amsterdam";

it.each<[string, string, string]>([
  ["in winter", "2026-12-30T13:05:00Z", "2026-12-30T14:05:00+01:00"],
  ["in summer", "2026-07-01T12:05:00Z", "2026-07-01T14:05:00+02:00"],
  ["at midnight, which is another day in UTC", "2026-06-30T22:00Z", "2026-07-01T00:00:00+02:00"],
  ["with parts of a second", "2026-12-30T13:05:00.120Z", "2026-12-30T14:05:00.120+01:00"],
  ["just before summer time", "2026-03-29T00:59:59Z", "2026-03-29T01:59:59+01:00"],
  ["when summer time begins", "2026-03-29T01:00Z", "2026-03-29T03:00:00+02:00"],
  ["the first time that the clock shows it", "2026-10-25T00:30Z", "2026-10-25T02:30:00+02:00"],
  ["the second time that the clock shows it", "2026-10-25T01:30Z", "2026-10-25T02:30:00+01:00"],
])("writes a moment %s with its offset, and reads the same moment back", (_, utc, text) => {
  expect(formatMoment(Date.parse(utc), AMSTERDAM)).toBe(text);
  expect(parseMoment(text, AMSTERDAM)).toBe(Date.parse(utc));
});

it.each<[string, string | null]>([
  ["2026-12-30T14:05", "2026-12-30T13:05:00Z"],
  ["2026-07-01T00:00:30.5", "2026-06-30T22:00:30.500Z"],
  // Twice on the clock, so the first.
  ["2026-10-25T02:30", "2026-10-25T00:30:00Z"],
  // Never on the clock.
  ["2026-03-29T02:30", null],
  ["2026-02-30T10:00", null],
  ["2026-02-30T10:00Z", null],
  ["2026-12-30T25:00Z", null],
  ["2026-12-30", null],
  ["30 December 2026, 14:05", null],
])("reads %s in the time zone as %s", (text, utc) => {
  expect(parseMoment(text, AMSTERDAM)).toBe(utc === null ? null : Date.parse(utc));
});

it.each([
  ["2028-02-29", true],
  ["2026-02-29", false],
  ["2026-13-01", false],
  ["2026-1-31", false],
  ["2026-12-30T14:05", false],
])("knows whether %s is a day: %s", (text, expected) => {
  expect(isDay(text)).toBe(expected);
});
