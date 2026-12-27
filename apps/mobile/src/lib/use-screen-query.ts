import type { Query } from "@clanki/client/cache";
import { useQuery } from "@clanki/client/react";
import { useIsOnScreen } from "#/lib/use-is-on-screen.ts";

/** Screens stay mounted below others and in the background, where this loads nothing. */
export function useScreenQuery<A>(query: Query<A> | null) {
  return useQuery(query, { isPaused: !useIsOnScreen() });
}
