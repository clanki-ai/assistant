import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { afterEach, vi } from "vite-plus/test";

import { data, fakeServer, open, services } from "../testing/server.ts";
import { loadOlderRows, reloadRowList, rowListQuery } from "./entities.ts";

const film = { entity: "film", columns: "id,title" };
const address = (limit: number, beforeId?: number) =>
  `GET /api/entities/film/rows?columns=id%2Ctitle&order=desc&limit=${limit}${beforeId === undefined ? "" : `&beforeId=${beforeId}`}`;
/** Rows from the ID `from` down. */
const rows = (from: number, count: number) =>
  Array.from({ length: count }, (_, index) => ({ id: from - index, title: "Alien" }));

afterEach(() => {
  vi.unstubAllGlobals();
});

it.effect("adds older rows to a list until there are none, and keeps them when it reloads", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer("GET /api/entities", data([]));
    server.answer(address(50), data(rows(60, 50)));
    server.answer(address(50, 11), data(rows(10, 10)));
    const list = yield* open(rowListQuery(film.entity, film.columns));
    expect(list.read().data).toMatchObject({ hasMore: true });

    yield* loadOlderRows({ ...film, before: 11 });
    expect(list.read().data).toStrictEqual({ rows: rows(60, 60), hasMore: false });

    server.answer(address(60), data(rows(61, 60)));
    yield* reloadRowList(film);
    expect(list.read().data).toStrictEqual({ rows: rows(61, 60), hasMore: true });

    // For the list as it was before that.
    yield* loadOlderRows({ ...film, before: 11 });
    expect(list.read().data?.rows).toHaveLength(60);
  }).pipe(Effect.provide(services)),
);
