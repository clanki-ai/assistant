import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { readEvents } from "./read.ts";

const NOW = Date.parse("2026-04-01T12:00:00Z");

beforeEach(() => {
  vi.stubEnv("TZ", "Europe/Amsterdam");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

function read(...events: string[][]) {
  const lines = events.flatMap((event) => ["BEGIN:VEVENT", ...event, "END:VEVENT"]);
  const text = ["BEGIN:VCALENDAR", "VERSION:2.0", ...lines, "END:VCALENDAR"].join("\r\n");
  const { events: found, unreadable } = readEvents([text], NOW);
  const rows = Array.from(found, ([id, row]) => [
    id,
    row.title,
    new Date(row.starts_at).toISOString(),
    new Date(row.ends_at).toISOString(),
  ]);
  return { events: rows, unreadable };
}

it("gives each time of a repeating event, at the same local time after the clock changes", () => {
  const { events } = read(
    [
      "UID:a",
      "SUMMARY:Weekly",
      "DTSTART;TZID=Europe/Amsterdam:20260322T090000",
      "DTEND;TZID=Europe/Amsterdam:20260322T100000",
      "RRULE:FREQ=WEEKLY;COUNT=5",
      "EXDATE;TZID=Europe/Amsterdam:20260405T090000",
    ],
    [
      "UID:a",
      "SUMMARY:Moved",
      "RECURRENCE-ID;TZID=Europe/Amsterdam:20260412T090000",
      "DTSTART;TZID=Europe/Amsterdam:20260413T140000",
      "DTEND;TZID=Europe/Amsterdam:20260413T150000",
    ],
    [
      "UID:a",
      "STATUS:CANCELLED",
      "RECURRENCE-ID;TZID=Europe/Amsterdam:20260419T090000",
      "DTSTART;TZID=Europe/Amsterdam:20260419T090000",
      "DTEND;TZID=Europe/Amsterdam:20260419T100000",
    ],
  );
  expect(events).toStrictEqual([
    [
      "a/2026-03-22T08:00:00.000Z",
      "Weekly",
      "2026-03-22T08:00:00.000Z",
      "2026-03-22T09:00:00.000Z",
    ],
    [
      "a/2026-03-29T07:00:00.000Z",
      "Weekly",
      "2026-03-29T07:00:00.000Z",
      "2026-03-29T08:00:00.000Z",
    ],
    ["a/2026-04-12T07:00:00.000Z", "Moved", "2026-04-13T12:00:00.000Z", "2026-04-13T13:00:00.000Z"],
  ]);
});

const invite = (day: string) => [
  "UID:a",
  `RECURRENCE-ID:${day}T090000Z`,
  `DTSTART:${day}T090000Z`,
  `DTEND:${day}T100000Z`,
];

it("reads all times of an event that the user is only invited to for some", () => {
  const { events } = read(invite("20260410"), invite("20260417"));
  expect(events.map(([id]) => id)).toStrictEqual([
    "a/2026-04-10T09:00:00.000Z",
    "a/2026-04-17T09:00:00.000Z",
  ]);
});

it("knows whole days again after the computer moved to another time zone", () => {
  const birthday = ["UID:a", "DTSTART;VALUE=DATE:19900405", "RRULE:FREQ=YEARLY"];
  const home = read(birthday).events;
  vi.stubEnv("TZ", "America/New_York");
  const away = read(birthday).events;

  expect(home).toStrictEqual([
    ["a/2026-4-5", null, "2026-04-04T22:00:00.000Z", "2026-04-05T22:00:00.000Z"],
  ]);
  expect(away).toStrictEqual([
    ["a/2026-4-5", null, "2026-04-05T04:00:00.000Z", "2026-04-06T04:00:00.000Z"],
  ]);
});

it("counts an event that it cannot read, and reads the others", () => {
  const { events, unreadable } = read(
    ["UID:endless", "DTSTART:20200101T090000Z", "RRULE:FREQ=SECONDLY"],
    ["UID:no-start", "SUMMARY:Nothing"],
    ["UID:good", "DTSTART:20260410T090000Z", "DTEND:20260410T100000Z"],
  );
  expect(events.map(([id]) => id)).toStrictEqual(["good"]);
  expect(unreadable).toBe(2);
});
