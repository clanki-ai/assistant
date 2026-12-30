import * as Effect from "effect/Effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { ColumnType, RowValues } from "@clanki/contracts/ontology/types";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import { integrations } from "@clanki/db/schema";
import { createTestUser, runWithDb, setUpTestDatabase } from "@clanki/db/testing";

import { changeColumnType } from "./column-type.ts";
import { createEntity, updateEntity } from "./entities.ts";
import { subscribeToRowEvents } from "./events.ts";
import { getEntityColumns } from "./introspect.ts";
import { createLink } from "./links.ts";
import { deleteRow, insertRows, listRows, updateRow } from "./rows.ts";

vi.mock(import("@clanki/db/changes"), { spy: true });

const database = setUpTestDatabase();

beforeEach(() => {
  vi.stubEnv("TZ", "Europe/Amsterdam");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

type Value = RowValues[string];

const change = (from: ColumnType, to: ColumnType, column = "value") =>
  runWithDb(changeColumnType({ entity: "thing", column, from, to }));

async function store(type: ColumnType, values: Value[], required = false) {
  await runWithDb(createEntity({ name: "thing", columns: [{ name: "value", type, required }] }));
  await runWithDb(
    insertRows(
      "thing",
      values.map((value) => ({ value })),
    ),
  );
}

const readValues = async () => (await runWithDb(listRows("thing"))).map(({ value }) => value);
const readType = async () => (await runWithDb(getEntityColumns("thing"))).at(-1)?.type;

const MOMENT = Date.parse("2026-12-30T13:05:00Z");

describe("a change that loses nothing", () => {
  it.each<[ColumnType, ColumnType, Value[], Value[]]>([
    ["text", "integer", ["42", "-7", "0", "12.0", "", null], [42, -7, 0, 12, null, null]],
    [
      "text",
      "real",
      ["12.50", "-0.1", "1000", "0.30000000000000004"],
      [12.5, -0.1, 1000, 0.1 + 0.2],
    ],
    ["text", "boolean", ["yes", "No", "TRUE", "false", "1", "0", ""], [1, 0, 1, 0, 1, 0, null]],
    ["text", "date", ["2026-12-30", ""], ["2026-12-30", null]],
    ["text", "datetime", ["2026-12-30T14:05", "2026-12-30T13:05:00.000000Z"], [MOMENT, MOMENT]],
    ["integer", "text", [42, null], ["42", null]],
    ["integer", "real", [42], [42]],
    ["integer", "boolean", [1, 0], [1, 0]],
    ["integer", "datetime", [MOMENT], [MOMENT]],
    ["real", "text", [12.5, 3], ["12.5", "3"]],
    ["real", "integer", [3, 1e15], [3, 1e15]],
    ["real", "boolean", [1, 0], [1, 0]],
    ["real", "datetime", [MOMENT], [MOMENT]],
    ["boolean", "text", [true, false], ["yes", "no"]],
    ["boolean", "integer", [true, false], [1, 0]],
    ["boolean", "real", [true, false], [1, 0]],
    ["date", "text", ["2026-12-30"], ["2026-12-30"]],
    ["datetime", "text", [MOMENT], ["2026-12-30T14:05:00+01:00"]],
    ["datetime", "integer", [MOMENT], [MOMENT]],
    ["datetime", "real", [MOMENT], [MOMENT]],
    ["datetime", "date", [null], [null]],
  ])("makes %s into %s", async (from, to, before, after) => {
    await store(from, before);
    await change(from, to);

    expect(await readType()).toBe(to);
    expect(await readValues()).toStrictEqual(after);
  });
});

describe("a change that would lose something", () => {
  it.each<[ColumnType, ColumnType, Value[]]>([
    ["text", "integer", ["12.5", "0612345678", " 42", "+42", "1,000", "9007199254740993"]],
    ["text", "real", ["12,50", "€ 5", "five", "0.12345678901234567890", "Infinity", "NaN"]],
    ["text", "boolean", ["y", "maybe", "2"]],
    ["text", "date", ["31-12-2026", "2026-02-30", "2026", "2026-12-30T14:05"]],
    ["text", "datetime", ["2026-12-30", "14:05", "2026-12-30T14:05:00.123456Z", "1767100000000"]],
    ["integer", "boolean", [2, -1]],
    ["integer", "date", [20_261_230]],
    ["integer", "datetime", [9e15]],
    ["real", "integer", [12.5]],
    ["boolean", "date", [true]],
    ["boolean", "datetime", [true, false]],
    ["boolean", "text", [5]],
    ["date", "integer", ["2026-12-30"]],
    ["date", "boolean", ["2026-12-30"]],
    ["date", "datetime", ["2026-12-30"]],
    ["datetime", "date", [MOMENT]],
    ["datetime", "boolean", [MOMENT]],
  ])("does not make %s into %s", async (from, to, values) => {
    await store(from, values);
    const before = await readValues();

    await expect(change(from, to)).rejects.toThrow(
      `Nothing changed. ${values.length} of the ${values.length} values`,
    );
    expect(await readType()).toBe(from);
    expect(await readValues()).toStrictEqual(before);
  });

  it("says how many values do not fit, with examples, and changes none", async () => {
    const bad = ["next week", "x".repeat(500), "a", "b", "c", "d"];
    await store("text", ["2026-12-30", null, ...bad]);

    const refused = change("text", "date");
    await expect(refused).rejects.toThrow(
      /^Nothing changed\. 6 of the 7 values in column "value" .*row 3: "next week", row 4: "x{100}", row 5: "a", row 6: "b", row 7: "c"$/,
    );
    expect(await readValues()).toStrictEqual(["2026-12-30", null, ...bad]);
  });

  it("refuses empty text in a required column, which stays required", async () => {
    await store("text", ["2026-12-30", ""], true);
    await expect(change("text", "date")).rejects.toThrow(/1 of the 2 .*required.*row 2: ""$/);

    await runWithDb(deleteRow("thing", 2));
    await change("text", "date");
    await expect(runWithDb(insertRows("thing", [{}]))).rejects.toMatchObject({
      code: "missing_column",
    });
  });
});

it("holds back a write until all rows have the new type", async () => {
  const count = 2_500;
  await store(
    "text",
    Array.from({ length: count }, () => "2026-12-30T14:05"),
  );

  const [, late, inserted] = await Promise.allSettled([
    change("text", "datetime"),
    runWithDb(updateRow("thing", 1, { value: "next week" })),
    runWithDb(insertRows("thing", [{ value: "2026-12-30T13:05:00Z" }])),
  ]);

  expect(late).toMatchObject({ status: "rejected", reason: { code: "invalid_value" } });
  expect(inserted).toMatchObject({ status: "fulfilled", value: [{ id: count + 1 }] });
  const rows = await runWithDb(listRows("thing", { limit: 5_000, filters: { value: MOMENT } }));
  expect(rows).toHaveLength(count + 1);
});

it("keeps the links and ids, starts nothing, and tells the apps", async () => {
  const onEvent = vi.fn<() => void>();
  await runWithDb(createEntity({ name: "shop", columns: [] }));
  await store("text", ["1", "2", "3"]);
  const link = { source: "thing", target: "shop", linkName: "shop", required: false };
  await runWithDb(createLink(link));
  await runWithDb(insertRows("shop", [{}]));
  await runWithDb(updateRow("thing", 1, { shop_id: 1 }));
  await runWithDb(deleteRow("thing", 3));
  subscribeToRowEvents("test", () => {
    onEvent();
    return Effect.succeed({ getStatements: () => [], topics: [] });
  });
  vi.mocked(announce).mockClear();

  await change("text", "integer");

  expect(onEvent).not.toHaveBeenCalled();
  expect(vi.mocked(announce).mock.calls).toStrictEqual([[[topics.entities, topics.rows("thing")]]]);
  expect(await runWithDb(insertRows("thing", [{ value: 4 }]))).toMatchObject([{ id: 4 }]);
  expect(await runWithDb(listRows("thing"))).toMatchObject([
    { id: 1, value: 1, shop_id: 1 },
    { id: 2, value: 2, shop_id: null },
    { id: 4, value: 4 },
  ]);
  await expect(runWithDb(deleteRow("shop", 1))).rejects.toMatchObject({ code: "row_referenced" });
});

it("leaves the id, a link and the columns of an integration alone, but not those of the user", async () => {
  const userId = await createTestUser(database.db);
  await database.db.insert(integrations).values({ userId, type: "gmail", status: "connected" });
  const value = { name: "value", type: "text" as const, required: false };
  await runWithDb(createEntity({ name: "shop", columns: [] }));
  await runWithDb(createEntity({ name: "thing", columns: [value] }, { managedBy: "gmail" }));
  const link = { source: "thing", target: "shop", linkName: "shop", required: false };
  await runWithDb(createLink(link));
  const addColumns = [{ ...value, name: "mine" }];
  await runWithDb(updateEntity({ name: "thing", addColumns, columnDescriptions: {} }));

  for (const [from, column, code] of [
    ["integer", "id", "column_type_fixed"],
    ["integer", "shop_id", "column_type_fixed"],
    ["text", "value", "integration_managed"],
    ["text", "other", "unknown_column"],
    ["date", "mine", "column_type_differs"],
  ] as const) {
    await expect(change(from, "real", column)).rejects.toMatchObject({ code });
  }
  await expect(change("text", "real", "mine")).resolves.toMatchObject({ type: "real" });
});
