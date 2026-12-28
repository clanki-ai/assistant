import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { afterEach, vi } from "vite-plus/test";

import { data, fakeServer, open, services } from "../testing/server.ts";
import { addMember, inviteAgain, shareTable, spacesQuery } from "./spaces.ts";

const home = { id: "home", name: "Home", tables: ["chore"], apps: [], members: [] };
const work = { ...home, id: "work", name: "Work", tables: [] };
const bo = { id: "bo", name: "Bo", lastUsedAt: null, invitedUntil: "2026-01-02T09:00:00.000Z" };

afterEach(() => {
  vi.unstubAllGlobals();
});

it.effect(
  "shows where a table went, and a member in the same place however often they are invited",
  () =>
    Effect.gen(function* () {
      const server = fakeServer();
      server.answer("GET /api/spaces", data([home, work]));
      const spaces = yield* open(spacesQuery());
      const getSpaces = () => spaces.read().data;

      const moved = [
        { ...home, tables: [] },
        { ...work, tables: ["chore"] },
      ];
      server.answer("PUT /api/spaces/work/tables/chore", data(moved));
      yield* shareTable({ id: "work", entity: "chore" });
      expect(getSpaces()).toStrictEqual(moved);

      server.answer("POST /api/spaces/home/members", data({ member: bo, href: "clanki://1" }));
      yield* addMember({ id: "home", name: "Bo" });
      const sam = { ...bo, id: "sam", name: "Sam" };
      server.answer("POST /api/spaces/home/members", data({ member: sam, href: "clanki://3" }));
      yield* addMember({ id: "home", name: "Sam" });
      const later = { ...bo, invitedUntil: "2026-01-03T09:00:00.000Z" };
      const again = data({ member: later, href: "clanki://2" });
      server.answer("POST /api/spaces/home/members/bo/invite", again);
      expect((yield* inviteAgain({ id: "home", memberId: "bo" })).href).toBe("clanki://2");
      expect(getSpaces()).toMatchObject([
        { members: [{ id: "bo", invitedUntil: new Date(later.invitedUntil) }, { id: "sam" }] },
        { members: [] },
      ]);
      spaces.close();
    }).pipe(Effect.provide(services)),
);
