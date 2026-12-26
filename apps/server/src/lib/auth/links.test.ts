import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import { afterEach, beforeEach } from "vite-plus/test";

import { Db } from "@clanki/db/service";
import { openTestDatabase } from "@clanki/db/testing";

import { createOneTimeLink, redeemLink } from "./links.ts";

let database: Awaited<ReturnType<typeof openTestDatabase>>;
beforeEach(async () => {
  database = await openTestDatabase();
});
afterEach(() => database.dispose());

const createToken = (minutes: number) =>
  Effect.map(createOneTimeLink("http://127.0.0.1:3000", minutes), ({ href }) =>
    new URL(href).hash.slice(1),
  );

it.effect("lets one of several simultaneous attempts in, and nobody after that", () =>
  Effect.gen(function* () {
    const token = yield* createToken(1);
    const attempts = yield* Effect.all([redeemLink(token), redeemLink(token), redeemLink(token)], {
      concurrency: "unbounded",
    });

    expect(attempts.filter(Boolean)).toHaveLength(1);
    expect(yield* redeemLink(token)).toBe(false);
  }).pipe(Effect.provide(Db.layer)),
);

it.effect("refuses a link from the moment that it expires", () =>
  Effect.gen(function* () {
    const [early, late] = [yield* createToken(2), yield* createToken(2)];

    yield* TestClock.adjust("119 seconds");
    expect(yield* redeemLink(early)).toBe(true);
    yield* TestClock.adjust("1 second");
    expect(yield* redeemLink(late)).toBe(false);
  }).pipe(Effect.provide(Db.layer)),
);
