import { eq, inArray } from "drizzle-orm";

import type { Database } from "@clanki/db/service";
import { ontologyEntities, spaceTables } from "@clanki/db/schema";

/** Whose tables a reader gets: all of them for the owner, and those of one space for a guest. */
export type Reach = "everything" | { readonly spaceId: string };

export const isInReach = (db: Database, reach: Reach) =>
  reach === "everything"
    ? undefined
    : inArray(
        ontologyEntities.id,
        db
          .select({ id: spaceTables.entityId })
          .from(spaceTables)
          .where(eq(spaceTables.spaceId, reach.spaceId)),
      );
