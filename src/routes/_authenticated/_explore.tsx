import { Outlet, createFileRoute, useMatches } from "@tanstack/react-router";

import ExploreShell from "#/components/ExploreShell.tsx";
import { resolveExploreHeader, type ExploreRouteMeta } from "#/lib/entities/explore-meta.ts";

export const Route = createFileRoute("/_authenticated/_explore")({
  component: ExploreLayout,
});

function ExploreLayout() {
  const backTo = useMatches({
    select: (matches) => {
      const leaf = matches.at(-1);
      if (!leaf) {
        return undefined;
      }

      return resolveExploreHeader(leaf.staticData as ExploreRouteMeta | undefined, leaf.loaderData)
        .backTo;
    },
  });

  return (
    <ExploreShell backTo={backTo}>
      <Outlet />
    </ExploreShell>
  );
}
