import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { afterEach, vi } from "vite-plus/test";

import { composeAppPage } from "../apps/page.ts";
import { data, fakeServer, refusal, services } from "../testing/server.ts";
import { answerAppMessage } from "./apps.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

const ask = (message: unknown) =>
  Effect.map(answerAppMessage(JSON.stringify(message), "<p>Hello"), (answer): unknown =>
    answer === null ? null : JSON.parse(answer),
  );

const askRows = (params: object) => ask({ type: "call", id: "1", method: "query", params });

it.effect("answers a frame that is ready with the page, in which the policy comes first", () =>
  Effect.gen(function* () {
    const html = composeAppPage("<p>Hello");
    expect(yield* ask({ type: "ready" })).toStrictEqual({ type: "document", html });
    expect(html).toMatch(
      /^<!doctype html>\n<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:">\n.*<script>.*window\.clanki = .*<\/script>\n<p>Hello$/s,
    );
  }).pipe(Effect.provide(services)),
);

it.effect("answers a query with rows, or with why there are none", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const query = new URLSearchParams({
      sort: "eta",
      order: "asc",
      limit: "5",
      filters: '{"arrived":false}',
      columns: "carrier,eta",
    });
    const path = `GET /api/entities/parcel/rows?${query.toString()}`;
    const params = {
      entity: "parcel",
      options: { sort: "eta", limit: 5, filters: { arrived: false }, columns: ["carrier", "eta"] },
    };
    server.answer(path, data([{ id: 7, carrier: "PostNL", eta: null }]));
    expect(yield* askRows(params)).toStrictEqual({
      type: "result",
      id: "1",
      value: [{ id: 7, carrier: "PostNL", eta: null }],
    });
    server.answer(path, refusal("unknown_column", 400));
    expect(yield* askRows(params)).toStrictEqual({
      type: "error",
      id: "1",
      message: "The server says why",
    });
  }).pipe(Effect.provide(services)),
);

it.effect("asks the server nothing for a message that is not a query for rows", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    for (const message of [null, "query", { type: "delete", id: "1" }, { type: "call" }]) {
      expect(yield* ask(message)).toBeNull();
    }
    expect(yield* answerAppMessage({ type: "ready" }, "")).toBeNull();
    expect(yield* answerAppMessage("{", "")).toBeNull();

    expect(yield* ask({ type: "call", id: "1", method: "deleteRow" })).toMatchObject({
      message: 'Clanki has no "deleteRow" for apps',
    });
    expect(yield* askRows({ entity: "../chats" })).toMatchObject({ type: "error" });
    expect(yield* askRows({ entity: "parcel", options: { where: {} } })).toMatchObject({
      message: "options.where: Unrecognized key",
    });
    expect(server.requests).toStrictEqual([]);
  }).pipe(Effect.provide(services)),
);
