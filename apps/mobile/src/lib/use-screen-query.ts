import type { Query } from "@clanki/client/cache";
import { useQuery } from "@clanki/client/react";
import { useIsOnScreen } from "#/lib/use-is-on-screen.ts";

/**
 * The data of a query, for a screen. A screen stays there below the ones that open from it, and in
 * the background, so it only loads and follows its data while the user can see it.
 */
export function useScreenQuery<A>(query: Query<A> | null) {
  return useQuery(query, { isPaused: !useIsOnScreen() });
}
