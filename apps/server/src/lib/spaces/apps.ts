import { and, eq } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { spaceApps } from "@clanki/db/schema";
import { query } from "@clanki/db/service";
import type { Reach } from "@clanki/ontology/reach";

import { AppNotFound, listApps, readApp } from "#/lib/apps.ts";

export const listAppsInReach = Effect.fnUntraced(function* (reach: Reach) {
  const apps = yield* listApps;
  if (reach === "everything") {
    return apps;
  }
  const shared = yield* query((db) =>
    db.select().from(spaceApps).where(eq(spaceApps.spaceId, reach.spaceId)),
  );
  return apps
    .filter((app) => shared.some(({ slug }) => slug === app.slug))
    .map((app) => ({ ...app, tables: [] }));
});

/** Says the same of an app out of reach as of one that does not exist. */
const readShared = Effect.fnUntraced(function* (slug: string, reach: Reach) {
  if (reach !== "everything") {
    const isShared = and(eq(spaceApps.slug, slug), eq(spaceApps.spaceId, reach.spaceId));
    if ((yield* query((db) => db.$count(spaceApps, isShared))) === 0) {
      return yield* Effect.fail(new AppNotFound(slug));
    }
  }
  return yield* readApp(slug);
});

export const readAppInReach = Effect.fnUntraced(function* (slug: string, reach: Reach) {
  const app = yield* readShared(slug, reach);
  return reach === "everything" ? app : { ...app, tables: [] };
});

export const readAppTables = (slug: string, reach: Reach) =>
  Effect.map(readShared(slug, reach), ({ tables }) => tables);
