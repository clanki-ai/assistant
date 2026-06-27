import { createFileRoute } from "@tanstack/react-router";
import { useLiveQuery } from "@tanstack/react-db";

import {
  allCollectionsReady,
  ClientCollectionRoute,
} from "#/components/collection/CollectionPage.tsx";
import { CollectionSkeleton } from "#/components/collection/CollectionSkeleton.tsx";
import { fixtureEntities, fixtureLinks } from "#/components/collection/fixtures.ts";
import { EntitiesIndexView } from "#/components/collection/views.tsx";
import {
  entitiesCollection,
  linksCollection,
  prefetchEntities,
  prefetchLinks,
} from "#/lib/db/ontology.ts";

export const Route = createFileRoute("/_authenticated/entities/")({
  loader: async () => {
    await Promise.all([prefetchEntities(), prefetchLinks()]);
  },
  component: EntitiesIndexRoute,
});

function EntitiesIndexSkeleton({
  loading,
  children,
}: {
  loading: boolean;
  children?: React.ReactNode;
}) {
  return (
    <CollectionSkeleton
      name="entities-index"
      loading={loading}
      fixture={<EntitiesIndexView entities={fixtureEntities} links={fixtureLinks} />}
    >
      {children}
    </CollectionSkeleton>
  );
}

function EntitiesIndexRoute() {
  return (
    <ClientCollectionRoute fallback={<EntitiesIndexSkeleton loading />}>
      <EntitiesIndexPage />
    </ClientCollectionRoute>
  );
}

function EntitiesIndexPage() {
  const { data: entities, isReady: entitiesReady } = useLiveQuery((q) =>
    q.from({ entity: entitiesCollection }).orderBy(({ entity }) => entity.name, "asc"),
  );
  const { data: links, isReady: linksReady } = useLiveQuery((q) =>
    q.from({ link: linksCollection }),
  );

  const loading = !allCollectionsReady(entitiesReady, linksReady);

  return (
    <EntitiesIndexSkeleton loading={loading}>
      <EntitiesIndexView entities={entities} links={links} />
    </EntitiesIndexSkeleton>
  );
}
