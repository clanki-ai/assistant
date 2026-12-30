import { getTimeZone, toWall } from "@clanki/contracts/dates";
import type { EventWhen } from "@clanki/contracts/integrations/icloud-events";

import { InvalidEvent } from "./errors.ts";
import { addDays, isTimeZone } from "./times.ts";

/** Without the breaks that keep a line short. What is not changed is written as it was. */
type Line = { raw: string; name: string; params: string; value: string };

type Texts = { title?: string; location?: string | null; notes?: string | null };
export type Moment = { start: number; end: number };
/** `from` is the time that the user chose, which can be any of a repeating event. */
export type Move = { from: Moment; to: Moment; when: EventWhen };

const LINE = /^([^;:]+)((?:;[^=]+=(?:"[^"]*"|[^";:,]*)(?:,(?:"[^"]*"|[^";:,]*))*)*):(.*)$/s;

const readLines = (content: string): Line[] =>
  content.split(/\r?\n(?![ \t])/).flatMap((raw) => {
    if (raw === "") {
      return [];
    }
    const text = raw.replaceAll(/\r?\n[ \t]/g, "");
    const [, name = /^[^;:]*/.exec(text)?.[0] ?? "", params = "", value = ""] =
      LINE.exec(text) ?? [];
    return [{ raw, name: name.toUpperCase(), params, value }];
  });

const writeLines = (lines: readonly Line[]) => lines.map(({ raw }) => `${raw}\r\n`).join("");

/** A line may have 75 bytes. */
function fold(text: string): string {
  const parts: string[] = [];
  let part = "";
  for (const character of text) {
    if (Buffer.byteLength(part + character) > 74) {
      parts.push(part);
      part = "";
    }
    part += character;
  }
  return [...parts, part].join("\r\n ");
}

const createLine = (name: string, value: string, params = ""): Line => ({
  raw: fold(`${name}${params}:${value}`),
  name,
  params,
  value,
});

const escapeText = (text: string) =>
  text.replaceAll(/[\\;,]/g, String.raw`\$&`).replaceAll(/\r\n|\r|\n/g, String.raw`\n`);

/** Changes the lines of each event, and not those of what is inside, such as an alarm. */
function mapEvents(lines: readonly Line[], change: (own: Line[]) => Line[]): Line[] {
  const result: Line[] = [];
  const open: string[] = [];
  let own: Line[] = [];
  let inside: Line[] = [];
  for (const line of lines) {
    const isEvent = open.length === 2 && open[1] === "VEVENT";
    const kind = line.value.toUpperCase();
    if (line.name === "END") {
      if (isEvent) {
        result.push(...change(own), ...inside);
        own = [];
        inside = [];
      }
      open.pop();
    }
    if (isEvent && line.name !== "BEGIN" && line.name !== "END") {
      own.push(line);
    } else if (open.length >= 2 && open[1] === "VEVENT") {
      inside.push(line);
    } else {
      result.push(line);
    }
    if (line.name === "BEGIN") {
      open.push(kind);
    }
  }
  return result;
}

export function inspectEvent(text: string) {
  const names = new Set<string>();
  mapEvents(readLines(text), (own) => {
    for (const { name } of own) {
      names.add(name);
    }
    return own;
  });
  return {
    hasGuests: names.has("ATTENDEE") || names.has("ORGANIZER"),
    repeats: ["RRULE", "RDATE", "RECURRENCE-ID"].some((name) => names.has(name)),
  };
}

const compact = (wall: string) => wall.replaceAll(/[-:]/g, "");
const toUtc = (time: number) => `${compact(toWall(time, "UTC"))}Z`;

const findZone = (params: string) => /;TZID="?([^";:,]+)/i.exec(params)?.[1];

/** The zone that a time is written in, or undefined for one that nobody knows. */
function getZone({ params, value }: Line): string | undefined {
  if (value.endsWith("Z")) {
    return "UTC";
  }
  const zone = findZone(params);
  return zone === undefined ? getTimeZone() : isTimeZone(zone) ? zone : undefined;
}

const isDate = ({ value }: Line) => /^\d{8}$/.test(value);

/** Keeps the time zone of the event, which can be another than that of the user. */
function writeTimes(start: Line, { to, when }: Move): Line[] {
  if (when.isWholeDays) {
    return [
      createLine("DTSTART", compact(when.start), ";VALUE=DATE"),
      createLine("DTEND", compact(when.end), ";VALUE=DATE"),
    ];
  }
  const zone = isDate(start) || start.value.endsWith("Z") ? undefined : getZone(start);
  const write = (name: string, time: number) =>
    zone === undefined
      ? createLine(name, toUtc(time))
      : createLine(name, compact(toWall(time, zone)), start.params);
  return [write("DTSTART", to.start), write("DTEND", to.end)];
}

const TIME = /(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d))?/g;

const DAY_MS = 24 * 60 * 60_000;

/** Moves what the clock shows, so that it is the same all year. A date moves only by whole days. */
const shift = (value: string, by: number) =>
  value.replaceAll(TIME, (_, year, month, day, hour, minute, second) => {
    const date = `${year}-${month}-${day}`;
    if (hour === undefined) {
      return compact(addDays(date, Math.trunc(by / DAY_MS)));
    }
    const time = Date.parse(`${date}T${hour}:${minute}:${second}Z`);
    return compact(new Date(time + by).toISOString().slice(0, 19));
  });

const shiftLine = (line: Line, by: number) =>
  createLine(line.name, shift(line.value, by), line.params);

/** How far each time of a repeating event moves. */
function measureMove(start: Line, { from, to, when }: Move) {
  const zone = isDate(start) ? getTimeZone() : getZone(start);
  if (when.isWholeDays !== isDate(start)) {
    throw new InvalidEvent(
      "Clanki cannot change a repeating event between whole days and a time. The user can do that in their own calendar app.",
    );
  }
  if (zone === undefined) {
    throw new InvalidEvent(
      "Clanki does not know the time zone of this repeating event, so it cannot move it. The user can do that in their own calendar app.",
    );
  }
  const read = (time: number) => Date.parse(`${toWall(time, zone)}Z`);
  // The rule can name days, such as each Monday, which would then no longer fit.
  if (toWall(from.start, zone).slice(0, 10) !== toWall(to.start, zone).slice(0, 10)) {
    throw new InvalidEvent(
      "Clanki can only move a repeating event to another time on the same day. The user can move it to another day in their own calendar app.",
    );
  }
  return {
    start: read(to.start) - read(from.start),
    end: read(to.end) - read(from.end),
    length: read(to.end) - read(to.start),
  };
}

function moveSeries(own: Line[], by: ReturnType<typeof measureMove>): Line[] {
  const hasEnd = own.some(({ name }) => name === "DTEND");
  return own.flatMap((line) => {
    switch (line.name) {
      case "DTSTART":
        return [
          shiftLine(line, by.start),
          ...(hasEnd
            ? []
            : [createLine("DTEND", shift(line.value, by.start + by.length), line.params)]),
        ];
      case "DTEND":
        return shiftLine(line, by.end);
      case "DURATION":
        return [];
      case "EXDATE":
      case "RDATE":
      case "RECURRENCE-ID":
        return shiftLine(line, by.start);
      case "RRULE": {
        const value = line.value.replace(/UNTIL=\d{8}T\d{6}/i, (until) => shift(until, by.start));
        return createLine(line.name, value, line.params);
      }
      default:
        return line;
    }
  });
}

const TEXT_LINES = {
  title: ["SUMMARY"],
  // Apple shows the place on its map instead of the text, so an old one must not stay.
  location: ["LOCATION", "X-APPLE-STRUCTURED-LOCATION", "GEO"],
  notes: ["DESCRIPTION", "X-ALT-DESC"],
};

function replaceTexts(own: Line[], texts: Texts): Line[] {
  let lines = own;
  for (const key of ["title", "location", "notes"] as const) {
    const text = texts[key];
    if (text === undefined) {
      continue;
    }
    const [name = "", ...others] = TEXT_LINES[key];
    lines = lines.filter((line) => line.name !== name && !others.includes(line.name));
    if (text !== null) {
      lines.push(createLine(name, escapeText(text)));
    }
  }
  return lines;
}

/** Throws an `InvalidEvent` for what it cannot change. Keeps all that Clanki does not know. */
export function editEvent(
  text: string,
  { move, now, ...texts }: Texts & { move?: Move | undefined; now: number },
): string {
  const lines = readLines(text);
  const { repeats } = inspectEvent(text);
  let start: Line | undefined;
  mapEvents(lines, (own) => {
    // The event itself, and not one of its times that was changed apart.
    if (!start || !own.some(({ name }) => name === "RECURRENCE-ID")) {
      start = own.find(({ name }) => name === "DTSTART");
    }
    return own;
  });
  const first = start;
  if (!first) {
    throw new InvalidEvent("Clanki cannot read this event.");
  }
  const by = move && repeats ? measureMove(first, move) : undefined;
  const stamp = toUtc(now);
  const edited = mapEvents(lines, (own) => {
    let changed = replaceTexts(own, texts);
    if (by) {
      changed = moveSeries(changed, by);
    } else if (move) {
      const rest = changed.filter(({ name }) => !["DTSTART", "DTEND", "DURATION"].includes(name));
      changed = [...writeTimes(first, move), ...rest];
    }
    return [
      ...changed.filter(({ name }) => name !== "DTSTAMP" && name !== "LAST-MODIFIED"),
      createLine("DTSTAMP", stamp),
      createLine("LAST-MODIFIED", stamp),
    ];
  });
  return writeLines(edited);
}

export function createEvent(
  uid: string,
  {
    title,
    location,
    notes,
    when,
    times,
    now,
  }: Required<Texts> & { when: EventWhen; times: Moment; now: number },
): string {
  const start = createLine("DTSTART", toUtc(times.start));
  const own = [
    createLine("UID", uid),
    createLine("CREATED", toUtc(now)),
    createLine("DTSTAMP", toUtc(now)),
    ...writeTimes(start, { from: times, to: times, when }),
  ];
  return writeLines([
    createLine("BEGIN", "VCALENDAR"),
    createLine("VERSION", "2.0"),
    createLine("PRODID", "-//Clanki//Clanki//EN"),
    createLine("BEGIN", "VEVENT"),
    ...replaceTexts(own, { title, location, notes }),
    createLine("END", "VEVENT"),
    createLine("END", "VCALENDAR"),
  ]);
}
