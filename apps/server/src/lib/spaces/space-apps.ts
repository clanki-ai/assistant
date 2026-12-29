import { and, eq, ne } from "drizzle-orm";

import type { AppSummary } from "@clanki/contracts/apps/types";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import { ontologyEntities, spaceApps, spaceTables } from "@clanki/db/schema";
import { type Database, query } from "@clanki/db/service";

/**
 * The tables that came with the app leave too, unless another app in the space reads them: they stay
 * for that one then.
 */
export async function deleteSpaceApp(db: Database, slug: string, apps: readonly AppSummary[]) {
  const [tables, others] = await db.batch([
    db
      .select({
        id: spaceTables.entityId,
        spaceId: spaceTables.spaceId,
        name: ontologyEntities.name,
      })
      .from(spaceTables)
      .innerJoin(ontologyEntities, eq(ontologyEntities.id, spaceTables.entityId))
      .where(eq(spaceTables.appSlug, slug)),
    db.select().from(spaceApps).where(ne(spaceApps.slug, slug)),
  ]);
  return [
    db.delete(spaceApps).where(eq(spaceApps.slug, slug)),
    ...tables.map(({ id, spaceId, name }) => {
      const cameWithApp = and(eq(spaceTables.entityId, id), eq(spaceTables.appSlug, slug));
      const reader = others.find(
        (other) =>
          other.spaceId === spaceId &&
          apps.some((app) => app.slug === other.slug && app.tables.includes(name)),
      );
      return reader
        ? db.update(spaceTables).set({ appSlug: reader.slug }).where(cameWithApp)
        : db.delete(spaceTables).where(cameWithApp);
    }),
  ] as const;
}

export const takeOutOfSpace = (slug: string, apps: readonly AppSummary[]) =>
  query(async (db) => {
    await db.batch(await deleteSpaceApp(db, slug, apps));
    announce([topics.spaces]);
  });
