import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";

import { type ChangeEvent, topics } from "@clanki/contracts/topics";
import { followChanges, getLastChange } from "@clanki/db/changes";
import { dbLayer } from "@clanki/db/service";
import { setUpTestDatabase } from "@clanki/db/testing";

import { createEntity, updateEntity } from "./entities.ts";
import { createLink } from "./links.ts";
import { deleteRow, insertRows, updateRow } from "./rows.ts";

setUpTestDatabase();

layer(dbLayer)((it) => {
  it.effect("tells which rows changed, once for many rows, and nothing of a failed write", () =>
    Effect.gen(function* () {
      yield* createEntity({ name: "film", columns: [] });
      yield* createEntity({
        name: "maker",
        columns: [{ name: "name", type: "text", required: true }],
      });
      const start = getLastChange();
      const events: ChangeEvent[] = [];
      const following = yield* Effect.forkChild(followChanges((event) => void events.push(event)));
      yield* Effect.yieldNow;
      expect(events.splice(0)).toStrictEqual([{ type: "following" }]);

      yield* Effect.flip(insertRows("maker", [{}]));
      yield* insertRows("film", [{}, {}]);
      yield* Effect.yieldNow;
      expect(events.splice(0)).toStrictEqual([
        { type: "changed", topics: [topics.rows("film")], change: start + 1 },
      ]);

      yield* insertRows("maker", [{ name: "Ada" }]);
      yield* updateRow("maker", 1, { name: "Bo" });
      yield* deleteRow("film", 1);
      expect(events).toStrictEqual([]);
      yield* TestClock.adjust("200 millis");
      expect(events.splice(0)).toStrictEqual([
        { type: "changed", topics: [topics.rows("maker"), topics.rows("film")], change: start + 4 },
      ]);

      yield* Fiber.interrupt(following);
      yield* deleteRow("film", 2);
      yield* TestClock.adjust("1 second");
      expect(events).toStrictEqual([]);
    }),
  );

  it.effect("tells that the entities changed for a new one, a new column and a new link", () =>
    Effect.gen(function* () {
      const events: ChangeEvent[] = [];
      yield* Effect.forkChild(followChanges((event) => void events.push(event)));
      yield* Effect.yieldNow;
      const column = { name: "year", type: "integer", required: false } as const;
      for (const write of [
        createEntity({ name: "studio", columns: [] }),
        createEntity({ name: "poster", columns: [] }),
        updateEntity({ name: "poster", addColumns: [column], columnDescriptions: {} }),
        createLink({ source: "poster", target: "studio", linkName: "made_by", required: false }),
      ]) {
        events.length = 0;
        yield* write;
        yield* TestClock.adjust("200 millis");
        expect(events).toMatchObject([{ type: "changed", topics: [topics.entities] }]);
      }
    }),
  );
});
