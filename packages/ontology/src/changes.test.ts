import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";

import type { RowChangeEvent } from "@clanki/contracts/ontology/types";
import { Db } from "@clanki/db/service";
import { setUpTestDatabase } from "@clanki/db/testing";

import { followRowChanges } from "./changes.ts";
import { createEntity } from "./entities.ts";
import { deleteRow, insertRows, updateRow } from "./rows.ts";

setUpTestDatabase();

layer(Db.layer)((it) => {
  it.effect("tells which entities changed, once for many rows, and nothing of a failed write", () =>
    Effect.gen(function* () {
      yield* createEntity({ name: "film", columns: [] });
      yield* createEntity({
        name: "maker",
        columns: [{ name: "name", type: "text", required: true }],
      });
      const events: RowChangeEvent[] = [];
      const following = yield* Effect.forkChild(
        followRowChanges((event) => void events.push(event)),
      );
      yield* Effect.yieldNow;
      expect(events.splice(0)).toStrictEqual([{ type: "following" }]);

      yield* Effect.flip(insertRows("maker", [{}]));
      yield* insertRows("film", [{}, {}]);
      yield* Effect.yieldNow;
      expect(events.splice(0)).toStrictEqual([{ type: "changed", entities: ["film"] }]);

      yield* insertRows("maker", [{ name: "Ada" }]);
      yield* updateRow("maker", 1, { name: "Bo" });
      yield* deleteRow("film", 1);
      expect(events).toStrictEqual([]);
      yield* TestClock.adjust("200 millis");
      expect(events.splice(0)).toStrictEqual([{ type: "changed", entities: ["maker", "film"] }]);

      yield* Fiber.interrupt(following);
      yield* deleteRow("film", 2);
      yield* TestClock.adjust("1 second");
      expect(events).toStrictEqual([]);
    }),
  );
});
