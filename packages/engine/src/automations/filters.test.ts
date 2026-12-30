import { expect, it } from "vite-plus/test";

import type { FilterClause } from "@clanki/contracts/automations/types";
import type { RowValues } from "@clanki/contracts/ontology/types";

import { matchesFilter } from "./filters.ts";

type Value = RowValues[string];

const columns = [
  { name: "day", type: "date" as const },
  { name: "at", type: "datetime" as const },
  { name: "note", type: "text" as const },
];

const OPS = ["eq", "neq", "gt", "gte", "lt", "lte"] as const;
type Op = (typeof OPS)[number];

const matching = (field: string, value: Value, expected: Value, today = "2026-12-30") =>
  OPS.filter((op: FilterClause["op"]) =>
    matchesFilter({ all: [{ field, op, value: expected }] }, { [field]: value }, columns, {
      day: today,
      timeZone: "Europe/Amsterdam",
    }),
  );

const BEFORE: Op[] = ["neq", "lt", "lte"];
const SAME: Op[] = ["eq", "gte", "lte"];
const AFTER: Op[] = ["neq", "gt", "gte"];

it.each<[Value, Value, Op[]]>([
  ["2026-12-29", "{{today}}", BEFORE],
  ["2026-12-30", "{{today}}", SAME],
  ["2026-12-31", "{{today}}", AFTER],
  ["2027-01-01", "{{today+2}}", SAME],
  ["2026-12-23", "{{today-7}}", SAME],
  ["2026-12-29", "2026-12-30", BEFORE],
  ["2026-12-30", "2026-12-30", SAME],
  ["2027-01-01", "2026-12-30", AFTER],
  [null, "{{today}}", ["neq"]],
])("compares the day %s with %s", (value, expected, ops) => {
  expect(matching("day", value, expected)).toStrictEqual(ops);
});

const NOON = Date.parse("2026-12-30T11:00Z");

it.each<[string, Value, Op[]]>([
  ["2026-12-29T23:59:59.999+01:00", "{{today}}", BEFORE],
  ["2026-12-30T00:00:00+01:00", "{{today}}", SAME],
  ["2026-12-30T23:59:59.999+01:00", "{{today}}", SAME],
  ["2026-12-31T00:00:00+01:00", "{{today}}", AFTER],
  ["2026-12-31T00:00:00+01:00", "{{today+1}}", SAME],
  ["2026-12-30T12:00:00+01:00", "2026-12-30", SAME],
  // The time zone of the user can be another than that of the schedule.
  ["2026-12-30T18:30:00-05:00", "{{today}}", AFTER],
  ["2026-12-30T12:00:00+01:00", "2026-12-30T06:00:00-05:00", SAME],
  ["2026-12-30T12:00:00+01:00", "2026-12-30T12:00", SAME],
  ["2026-12-30T12:00:00+01:00", NOON, SAME],
  ["2026-12-30T12:00:00+01:00", NOON + 1, BEFORE],
  ["2026-12-30T12:00:00+01:00", NOON - 1, AFTER],
])("compares the moment %s with %s", (value, expected, ops) => {
  expect(matching("at", value, expected)).toStrictEqual(ops);
});

it.each([
  ["2026-03-29", "2026-03-29T00:00:00+01:00", "2026-03-29T23:59:59+02:00"],
  ["2026-10-25", "2026-10-25T00:00:00+02:00", "2026-10-25T23:59:59+01:00"],
])("takes the whole of %s, when the clocks change", (today, first, last) => {
  expect(matching("at", first, "{{today}}", today)).toStrictEqual(SAME);
  expect(matching("at", last, "{{today}}", today)).toStrictEqual(SAME);
  const next = new Date(Date.parse(last) + 1_000).toISOString();
  const previous = new Date(Date.parse(first) - 1).toISOString();
  expect(matching("at", next, "{{today}}", today)).toStrictEqual(AFTER);
  expect(matching("at", previous, "{{today}}", today)).toStrictEqual(BEFORE);
});

it("matches nothing when a column that was made later turns out to be no date", () => {
  expect(matching("note", "2026-12-30", "{{today}}")).toStrictEqual([]);
});
