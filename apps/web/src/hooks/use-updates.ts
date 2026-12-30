import { desktopUpdateQuery } from "@clanki/client/data/account";
import { appUpdateQuery, updateServerAndApp } from "@clanki/client/data/desktop";
import { useMutation, useQuery } from "@clanki/client/react";
import type { sessionInfoSchema } from "@clanki/contracts/api/schemas";
import { isDesktopApp } from "#/lib/desktop-app.ts";

/** Of the server, and of this app when it uses a server that does not come with it. */
export function useUpdates(kind: (typeof sessionInfoSchema.Type)["kind"]) {
  // A browser may not ask.
  const server = useQuery(kind === "browser" ? null : desktopUpdateQuery());
  const app = useQuery(isDesktopApp ? appUpdateQuery() : null);
  const { run, isPending, error } = useMutation(updateServerAndApp);
  return {
    // It cannot be reached while it restarts, and `hasFailed` is about the update before this one.
    server: {
      data: server.data && isPending ? { ...server.data, hasFailed: false } : server.data,
      error: isPending ? null : server.error,
    },
    app: { data: app.data, error: app.error },
    /** The one to tell about, which is that of the server when both have one. */
    ready: [server.data, app.data].find((update) => update?.version) ?? null,
    isUpdating: isPending,
    updateError: error,
    // The new version can have another page.
    install: () => run(undefined, { onSuccess: () => location.reload() }),
  };
}
