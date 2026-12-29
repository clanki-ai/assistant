import { randomUUID } from "node:crypto";

import { and, asc, eq, inArray, ne } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { AppError } from "@clanki/contracts/errors";
import type { Space } from "@clanki/contracts/spaces/types";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import {
  ontologyEntities,
  sessions,
  spaceApps,
  spaceMembers,
  spaces,
  spaceTables,
} from "@clanki/db/schema";
import { query } from "@clanki/db/service";
import { requireEntityByName } from "@clanki/ontology/entities";

import { listApps, readApp } from "#/lib/apps.ts";
import { announceEnd } from "#/lib/auth/session-end.ts";

import { listMembers } from "./members.ts";
import { deleteSpaceApp, takeOutOfSpace } from "./space-apps.ts";

class SpaceNotFound extends AppError {
  readonly _tag = "SpaceNotFound";

  constructor() {
    super("This space does not exist any more", "space_not_found", 404);
  }
}

export const requireSpace = Effect.fnUntraced(function* (id: string) {
  if ((yield* query((db) => db.$count(spaces, eq(spaces.id, id)))) === 0) {
    return yield* Effect.fail(new SpaceNotFound());
  }
});

export const listSpaces = Effect.gen(function* () {
  const [all, tables, shared] = yield* query((db) =>
    db.batch([
      db.select().from(spaces).orderBy(asc(spaces.createdAt)),
      db
        .select({ spaceId: spaceTables.spaceId, name: ontologyEntities.name })
        .from(spaceTables)
        .innerJoin(ontologyEntities, eq(ontologyEntities.id, spaceTables.entityId))
        .orderBy(asc(ontologyEntities.name)),
      db.select().from(spaceApps),
    ]),
  );
  const apps = yield* listApps;
  const members = yield* listMembers;
  return all.map(({ id, name }): Space => {
    const slugs = new Set(shared.filter(({ spaceId }) => spaceId === id).map(({ slug }) => slug));
    return {
      id,
      name,
      tables: tables.flatMap((table) => (table.spaceId === id ? table.name : [])),
      apps: apps.filter(({ slug }) => slugs.has(slug)),
      members: members.flatMap(({ spaceId, member }) => (spaceId === id ? member : [])),
    };
  });
});

export const createSpace = Effect.fnUntraced(function* (name: string) {
  const id = randomUUID();
  yield* query(async (db) => {
    await db.insert(spaces).values({ id, name });
    announce([topics.spaces]);
  });
  const space: Space = { id, name, tables: [], apps: [], members: [] };
  return space;
});

export const renameSpace = Effect.fnUntraced(function* (id: string, name: string) {
  yield* requireSpace(id);
  yield* query(async (db) => {
    await db.update(spaces).set({ name }).where(eq(spaces.id, id));
    announce([topics.spaces]);
  });
});

/** Its members lose their access. Its tables and apps stay, and are private then. */
export const deleteSpace = Effect.fnUntraced(function* (id: string) {
  yield* requireSpace(id);
  const ended = yield* query(async (db) => {
    const members = db
      .select({ id: spaceMembers.id })
      .from(spaceMembers)
      .where(eq(spaceMembers.spaceId, id));
    const [deleted] = await db.batch([
      db.delete(sessions).where(inArray(sessions.memberId, members)).returning({ id: sessions.id }),
      db.delete(spaces).where(eq(spaces.id, id)),
    ]);
    announce([topics.spaces]);
    return deleted;
  });
  yield* Effect.forEach(ended, (session) => announceEnd(session.id));
});

export const shareTable = Effect.fnUntraced(function* (spaceId: string, entity: string) {
  yield* requireSpace(spaceId);
  const { id } = yield* requireEntityByName(entity);
  yield* query(async (db) => {
    const place = { spaceId, appSlug: null };
    await db
      .insert(spaceTables)
      .values({ entityId: id, ...place })
      .onConflictDoUpdate({ target: spaceTables.entityId, set: place });
    announce([topics.spaces]);
  });
});

export const unshareTable = Effect.fnUntraced(function* (spaceId: string, entity: string) {
  const { id } = yield* requireEntityByName(entity);
  yield* query(async (db) => {
    await db
      .delete(spaceTables)
      .where(and(eq(spaceTables.entityId, id), eq(spaceTables.spaceId, spaceId)));
    announce([topics.spaces]);
  });
});

/** Together with the tables that it may read, which leave with it again. */
export const shareApp = Effect.fnUntraced(function* (spaceId: string, name: string) {
  yield* requireSpace(spaceId);
  const { slug, tables } = yield* readApp(name);
  const entities = yield* Effect.forEach(tables, (table) => requireEntityByName(table));
  const place = { spaceId, appSlug: slug };
  const apps = yield* listApps;
  yield* query(async (db) => {
    await db.batch([
      ...(await deleteSpaceApp(db, slug, apps)),
      db.insert(spaceApps).values({ slug, spaceId }),
      ...entities.map(({ id }) =>
        db
          .insert(spaceTables)
          .values({ entityId: id, ...place })
          .onConflictDoUpdate({
            target: spaceTables.entityId,
            set: place,
            // One that is here already stays when the app leaves.
            setWhere: ne(spaceTables.spaceId, spaceId),
          }),
      ),
    ]);
    announce([topics.spaces]);
  });
});

export const unshareApp = Effect.fnUntraced(function* (spaceId: string, slug: string) {
  const isHere = and(eq(spaceApps.slug, slug), eq(spaceApps.spaceId, spaceId));
  if ((yield* query((db) => db.$count(spaceApps, isHere))) > 0) {
    yield* takeOutOfSpace(slug, yield* listApps);
  }
});
