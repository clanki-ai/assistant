export type ExploreBackTo = {
  to: string;
  params?: Record<string, string>;
  label?: string;
};

export type ExploreRouteMeta = {
  exploreTitle: string;
  exploreBackTo?: ExploreBackTo;
};

export type EntityLoaderData = {
  entity: { name: string };
  row?: { id: number };
};

export function resolveExploreHeader(
  staticMeta: ExploreRouteMeta | undefined,
  loaderData: unknown,
): { title: string; backTo?: ExploreBackTo } {
  const data = loaderData as EntityLoaderData | undefined;
  const entity = data?.entity;
  const row = data?.row;

  if (entity && row) {
    return {
      title: `${entity.name} #${row.id}`,
      backTo: {
        to: "/entities/$entity",
        params: { entity: entity.name },
        label: `Back to ${entity.name}`,
      },
    };
  }

  if (entity) {
    return {
      title: entity.name,
      backTo: { to: "/entities", label: "Back to entities" },
    };
  }

  return {
    title: staticMeta?.exploreTitle ?? "Explore",
    backTo: staticMeta?.exploreBackTo,
  };
}
