import { Outlet, createFileRoute, useMatches } from "@tanstack/react-router";

import ExploreShell from "#/components/ExploreShell.tsx";
import { resolveExploreHeader, type ExploreRouteMeta } from "#/lib/entities/explore-meta.ts";

export const Route = createFileRoute("/_authenticated/_explore")({
  component: ExploreLayout,
});

function ExploreLayout() {
  const { title, backTo } = useMatches({
    select: (matches) => {
      const leaf = matches.at(-1);
      if (!leaf) {
        return resolveExploreHeader(undefined, undefined);
      }

      return resolveExploreHeader(leaf.staticData as ExploreRouteMeta | undefined, leaf.loaderData);
    },
  });

  return (
    <ExploreShell title={title} backTo={backTo}>
      <Outlet />
    </ExploreShell>
  );
}
