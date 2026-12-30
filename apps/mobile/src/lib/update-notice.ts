import { desktopUpdateQuery } from "@clanki/client/data/account";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

/** What to say about an update of the computer, for a dot that leads to About. */
export function useUpdateNotice(): string | undefined {
  const { data: update } = useScreenQuery(desktopUpdateQuery());
  if (update?.hasFailed) {
    return "The update did not work";
  }
  return update?.version ? "An update is ready" : undefined;
}
