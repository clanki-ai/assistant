import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import type { EventWhen } from "@clanki/contracts/integrations/icloud-events";

import { createEvent, editEvent, inspectEvent, type Move } from "./edit.ts";
import { readEvents } from "./read.ts";

const NOW = Date.parse("2026-04-01T12:00:00Z");

beforeEach(() => {
  vi.stubEnv("TZ", "Europe/Amsterdam");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const wrap = (...events: string[][]) =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    ...events.flatMap((event) => ["BEGIN:VEVENT", ...event, "END:VEVENT"]),
    "END:VCALENDAR",
    "",
  ].join("\r\n");

const ALARM = [
  "BEGIN:VALARM",
  "DESCRIPTION:Reminder",
  "ATTENDEE:mailto:me@a.example",
  "END:VALARM",
];
const weekly = [
  "UID:a",
  "SUMMARY:Weekly",
  "DTSTART;TZID=Europe/Amsterdam:20260318T090000",
  "DTEND;TZID=Europe/Amsterdam:20260318T100000",
  "RRULE:FREQ=WEEKLY;BYDAY=WE;UNTIL=20260415T070000Z",
  "EXDATE;TZID=Europe/Amsterdam:20260408T090000",
];
const timed: Pick<EventWhen, "isWholeDays" | "timeZone"> = {
  isWholeDays: false,
  timeZone: "Europe/Amsterdam",
};

const read = (text: string) =>
  Array.from(readEvents([text], NOW).events.values(), ({ title, starts_at, ends_at }) =>
    [title, new Date(starts_at).toISOString(), new Date(ends_at).toISOString()].join(" "),
  );

const parse = ([start, end]: [string, string]) => ({
  start: Date.parse(start),
  end: Date.parse(end),
});
const move = (from: [string, string], to: [string, string]): Move => ({
  from: parse(from),
  to: parse(to),
  when: { ...timed, start: "", end: "" },
});

it("changes only what was asked, and keeps every other line as it was", () => {
  const folded = `X-LONG:${"é".repeat(30)}\r\n ${"é".repeat(30)}`;
  const text = wrap([
    "UID:a",
    "DTSTART:20260410T090000Z",
    "SUMMARY;LANGUAGE=nl:Old",
    folded,
    ...ALARM,
  ]);

  const edited = editEvent(text, { title: "New; with, all\nof \\ it", now: NOW });

  expect(edited).toBe(
    wrap([
      "UID:a",
      "DTSTART:20260410T090000Z",
      folded,
      String.raw`SUMMARY:New\; with\, all\nof \\ it`,
      "DTSTAMP:20260401T120000Z",
      "LAST-MODIFIED:20260401T120000Z",
      ...ALARM,
    ]),
  );
});

it("writes a long text in lines that others can read", () => {
  const notes = "Één lange tekst, ".repeat(30).trim();
  const text = editEvent(wrap(["UID:a", "DTSTART:20260410T090000Z", "DTEND:20260410T100000Z"]), {
    notes,
    now: NOW,
  });

  expect(text.split("\r\n").filter((line) => Buffer.byteLength(line) > 75)).toStrictEqual([]);
  expect(readEvents([text], NOW).events.get("a")?.description).toBe(notes);
});

it("keeps the time zone of an event that moves", () => {
  const text = wrap([
    "UID:a",
    "SUMMARY:Call",
    "DTSTART;TZID=America/New_York:20260410T090000",
    "DURATION:PT1H",
  ]);

  const edited = editEvent(text, {
    move: move(
      ["2026-04-10T13:00Z", "2026-04-10T14:00Z"],
      ["2026-04-11T15:00Z", "2026-04-11T15:30Z"],
    ),
    now: NOW,
  });

  expect(edited).toContain("DTSTART;TZID=America/New_York:20260411T110000\r\n");
  expect(edited).toContain("DTEND;TZID=America/New_York:20260411T113000\r\n");
  expect(edited).not.toContain("DURATION");
});

it("moves every time of a repeating event, with the times that were skipped or changed", () => {
  const changed = [
    "UID:a",
    "SUMMARY:Weekly",
    "RECURRENCE-ID;TZID=Europe/Amsterdam:20260401T090000",
    "DTSTART;TZID=Europe/Amsterdam:20260402T120000",
    "DTEND;TZID=Europe/Amsterdam:20260402T130000",
  ];
  const text = wrap(weekly, changed);
  expect(read(text)).toHaveLength(4);

  const edited = editEvent(text, {
    // The one after the clocks changed.
    move: move(
      ["2026-04-15T07:00Z", "2026-04-15T08:00Z"],
      ["2026-04-15T08:30Z", "2026-04-15T10:00Z"],
    ),
    now: NOW,
  });

  expect(read(edited).toSorted()).toStrictEqual([
    "Weekly 2026-03-18T09:30:00.000Z 2026-03-18T11:00:00.000Z",
    "Weekly 2026-03-25T09:30:00.000Z 2026-03-25T11:00:00.000Z",
    "Weekly 2026-04-02T11:30:00.000Z 2026-04-02T13:00:00.000Z",
    "Weekly 2026-04-15T08:30:00.000Z 2026-04-15T10:00:00.000Z",
  ]);
});

it("refuses to move a repeating event to another day, which its rule can contradict", () => {
  const change = move(
    ["2026-04-15T07:00Z", "2026-04-15T08:00Z"],
    ["2026-04-16T07:00Z", "2026-04-16T08:00Z"],
  );

  expect(() => editEvent(wrap(weekly), { move: change, now: NOW })).toThrow("same day");
});

it("sees guests, but not the address of an alarm", () => {
  const event = ["UID:a", "DTSTART:20260410T090000Z"];

  expect(inspectEvent(wrap([...event, ...ALARM])).hasGuests).toBe(false);
  for (const guest of [
    'ATTENDEE;CN="Bob: \r\n the builder":mailto:bob@a.example',
    "attendee;broken",
    "ORGANIZER:mailto:bob@a.example",
  ]) {
    expect(inspectEvent(wrap(event, [...event, guest])).hasGuests).toBe(true);
  }
});

it("makes an event of whole days", () => {
  const times = { start: Date.parse("2026-04-09T22:00Z"), end: Date.parse("2026-04-11T22:00Z") };
  const when = { ...timed, isWholeDays: true, start: "2026-04-10", end: "2026-04-12" };
  const text = createEvent("a", {
    title: "Trip",
    location: "Paris",
    notes: null,
    when,
    times,
    now: NOW,
  });

  expect(readEvents([text], NOW).events.get("a")).toStrictEqual({
    title: "Trip",
    starts_at: times.start,
    ends_at: times.end,
    is_all_day: true,
    location: "Paris",
    description: null,
  });
});
