import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import { afterEach, vi } from "vite-plus/test";

import type { ColumnType } from "@clanki/contracts/ontology/types";

import {
  data,
  fakeRelay,
  fakeServer,
  lateAnswer,
  open,
  services,
  settle,
} from "../testing/server.ts";
import {
  countDecimals,
  describeColumnType,
  entitiesQuery,
  findTitleColumn,
  formatValue,
  getPageTitle,
  getRowTitle,
  getShownColumns,
  loadOlderRows,
  preloadEntity,
  reloadRowList,
  rowListQuery,
  rowQuery,
} from "./entities.ts";

const film = { entity: "film", columns: "id,title" };
const address = (limit: number, beforeId?: number) =>
  `GET /api/entities/film/rows?columns=id%2Ctitle&order=desc&limit=${limit}${beforeId === undefined ? "" : `&beforeId=${beforeId}`}`;
const rows = (from: number, count: number) =>
  Array.from({ length: count }, (_, index) => ({ id: from - index, title: "Alien" }));

afterEach(() => {
  vi.unstubAllGlobals();
});

it.effect("adds older rows until there are none, and keeps them when a new row comes", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer("GET /api/entities", data([]));
    server.answer("GET /api/links", data([]));
    server.answer(address(50), data(rows(60, 50)));
    server.answer(address(50, 11), data(rows(10, 10)));
    const list = yield* open(rowListQuery(film.entity, film.columns));
    expect(list.read().data).toMatchObject({ hasMore: true });

    yield* loadOlderRows(film);
    expect(list.read().data).toStrictEqual({ rows: rows(60, 60), hasMore: false });

    server.answer(address(110), data(rows(61, 61)));
    yield* reloadRowList(film);
    expect(list.read().data).toStrictEqual({ rows: rows(61, 61), hasMore: false });
  }).pipe(Effect.provide(services)),
);

it.effect("adds the older rows also when the list was loaded again in the meantime", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const late = lateAnswer();
    server.answer("GET /api/entities", data([]));
    server.answer("GET /api/links", data([]));
    server.answer(address(50), data(rows(60, 50)));
    server.answer(address(50, 11), late.answer);
    server.answer(address(50, 12), data(rows(11, 11)));
    const list = yield* open(rowListQuery(film.entity, film.columns));

    const loading = yield* Effect.forkChild(loadOlderRows(film));
    yield* settle;
    server.answer(address(50), data(rows(61, 50)));
    yield* reloadRowList(film);
    late.resolve(data(rows(10, 10))());
    yield* Fiber.join(loading);
    expect(list.read().data).toStrictEqual({ rows: rows(61, 61), hasMore: false });
  }).pipe(Effect.provide(services)),
);

it.effect(
  "shows a guest the rows, and never asks for the links, which would end their session",
  () => {
    const server = fakeServer();
    return Effect.gen(function* () {
      server.answer("GET https://mac.example/api/entities", data([]));
      for (const limit of [50, 52]) {
        server.answer(address(limit).replace("/api", "https://mac.example/api"), data(rows(2, 2)));
      }
      const list = yield* open(rowListQuery(film.entity, film.columns));
      yield* reloadRowList(film);
      expect(list.read().data?.rows).toHaveLength(2);
      expect(server.requests.filter((name) => name.includes("links"))).toStrictEqual([]);
    }).pipe(Effect.provide(fakeRelay(server, "Home").services));
  },
);

it.effect("finds a row by its ID, and knows that there is none for another text", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer("GET /api/entities/film/rows?id=1", data(rows(1, 1)));

    const row = yield* open(rowQuery("film", "1"));
    const none = yield* open(rowQuery("film", "abc"));
    expect(row.read().data).toStrictEqual({ id: 1, title: "Alien" });
    expect(none.read()).toMatchObject({ data: null, error: null });
  }).pipe(Effect.provide(services)),
);

it.effect("loads the entities again for one that is not in the list yet", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer("GET /api/entities", data([]));
    const entities = yield* open(entitiesQuery());
    expect(entities.read().data).toStrictEqual([]);

    const made = { id: 1, name: "film", description: null, managedBy: null, columns: [] };
    server.answer("GET /api/entities", data([{ ...made, createdAt: "2026-01-01T00:00:00.000Z" }]));
    yield* preloadEntity("film");
    expect(entities.read().data).toMatchObject([made]);
  }).pipe(Effect.provide(services)),
);

it("names a row by its ID when it has no text, and never by the text of a mail", () => {
  const columns = [
    { name: "body_text", type: "text" as const, required: false },
    { name: "subject", type: "text" as const, required: false },
  ];
  const title = findTitleColumn(columns);
  expect(getRowTitle({ id: 7, body_text: "Hello", subject: "Lunch" }, title)).toBe("Lunch");
  expect(getRowTitle({ id: 7, body_text: "Hello", subject: " " }, title)).toBe("#7");
  expect(getRowTitle({ id: 7, body_text: "Hello" }, findTitleColumn(columns.slice(0, 1)))).toBe(
    "#7",
  );
});

it("shows columns, their types and values in words, without the ID", () => {
  const managed = { type: "integer" as const, required: false, description: null, isManaged: true };
  const columns = [
    { ...managed, name: "id" },
    { ...managed, name: "run_time" },
    { ...managed, name: "made_by_id" },
    { ...managed, name: "is_read", type: "boolean" as const },
  ];
  const link = {
    id: 1,
    source: "film_reel",
    target: "film_maker",
    linkName: "made_by",
    columnName: "made_by_id",
  };
  const reel = { name: "film_reel", columns };
  const row = { id: 7, run_time: 117, made_by_id: 3, is_read: 0 };
  const shown = getShownColumns(reel, [link]);
  expect(
    shown.map((column) => [
      column.label,
      describeColumnType(column),
      formatValue(row, column, undefined),
    ]),
  ).toStrictEqual([
    ["Run time", "Whole number", "117"],
    ["Made by", "Link to Film maker", "Film maker #3"],
    ["Is read", "Yes or no", "No"],
  ]);
  expect(getPageTitle(reel, row)).toBe("Film reel #7");
});

const show = (name: string, type: ColumnType, value: string | number, timeZone?: string) =>
  formatValue({ [name]: value }, { name, type, target: null }, timeZone);

it("shows days and times as people write them, and other values as they are", () => {
  const noon = new Date(2026, 11, 30, 12);

  expect(show("due_on", "text", "2026-12-30")).toBe(
    new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(noon),
  );
  expect(show("received_at", "integer", noon.getTime())).toBe(
    new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(noon),
  );
  expect(show("due_on", "text", "2026-02-31")).toBe("2026-02-31");
  expect(show("looked_at", "integer", 12)).toBe("12");
  expect(show("looked_at", "integer", 9e15)).toBe("9000000000000000");
});

it("shows a day as it is, and a time in the time zone of the user", () => {
  const time = Date.parse("2026-12-30T23:30:00Z");
  const format = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });

  expect(show("expected_on", "date", "2026-12-30", "Asia/Tokyo")).toBe(
    show("due_on", "text", "2026-12-30"),
  );
  for (const [type, name] of [
    ["datetime", "arrival"],
    ["integer", "received_at"],
  ] as const) {
    expect(show(name, type, time, "Asia/Tokyo")).toBe(format.format(time + 9 * 60 * 60_000));
    expect(show(name, type, time, "America/New_York")).toBe(format.format(time - 5 * 60 * 60_000));
  }
});

const count = (...values: Array<number | null>) =>
  countDecimals(
    values.map((price) => ({ price })),
    { name: "price", type: "real" },
  );

it("gives amounts equal decimals, but never rounds a value away", () => {
  expect(count(24.95, 249, null)).toBe(2);
  expect(count(3, 4)).toBe(0);
  expect(count(24.95, 1e-7)).toBeNull();
  expect(count(24.95, 1.234)).toBeNull();
});
