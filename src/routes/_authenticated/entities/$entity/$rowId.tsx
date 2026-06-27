import { createFileRoute } from "@tanstack/react-router";
import { eq, useLiveQuery } from "@tanstack/react-db";

import {
  ClientCollectionRoute,
  CollectionExploreStatus,
  allCollectionsReady,
} from "#/components/collection/CollectionPage.tsx";
import { CollectionSkeleton } from "#/components/collection/CollectionSkeleton.tsx";
import {
  collectionExploreRoute,
  kickoffCollectionPrefetch,
} from "#/components/collection/collection-route.ts";
import { fixtureEntity, fixtureLinks, fixtureRow } from "#/components/collection/fixtures.ts";
import { EntityRowView } from "#/components/collection/views.tsx";
import {
  entitiesCollection,
  getRowsCollection,
  linksCollection,
  prefetchEntities,
  prefetchLinks,
  prefetchRows,
} from "#/lib/db/ontology.ts";

const entityListBackTo = { to: "/entities" as const, label: "Back to entities" };

export const Route = createFileRoute("/_authenticated/entities/$entity/$rowId")({
  ...collectionExploreRoute,
  loader: ({ params }) => {
    kickoffCollectionPrefetch(prefetchEntities, prefetchLinks, () => prefetchRows(params.entity));
  },
  component: EntityRowRoute,
});

function EntityRowSkeleton({
  loading,
  children,
}: {
  loading: boolean;
  children?: React.ReactNode;
}) {
  return (
    <CollectionSkeleton
      name="entity-row"
      loading={loading}
      fixture={<EntityRowView entity={fixtureEntity} row={fixtureRow} links={fixtureLinks} />}
    >
      {children}
    </CollectionSkeleton>
  );
}

function EntityRowRoute() {
  return (
    <ClientCollectionRoute fallback={<EntityRowSkeleton loading />}>
      <EntityRowPage />
    </ClientCollectionRoute>
  );
}

function parseRowId(raw: string) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }
  return id;
}

function EntityRowPage() {
  const { entity: entityName, rowId: rowIdParam } = Route.useParams();
  const rowId = parseRowId(rowIdParam);
  const rowsCollection = getRowsCollection(entityName);

  const { data: entity, isReady: entityReady } = useLiveQuery(
    (q) =>
      q
        .from({ record: entitiesCollection })
        .where(({ record }) => eq(record.name, entityName))
        .findOne(),
    [entityName],
  );
  const { data: row, isReady: rowReady } = useLiveQuery(
    (q) =>
      q
        .from({ record: rowsCollection })
        .where(({ record }) => eq(record.id, rowId ?? -1))
        .findOne(),
    [rowsCollection, rowId],
  );
  const { data: links, isReady: linksReady } = useLiveQuery((q) =>
    q.from({ link: linksCollection }),
  );

  const ready = allCollectionsReady(entityReady, rowReady, linksReady);

  if (!entity || !row) {
    if (!ready) {
      return <EntityRowSkeleton loading />;
    }

    return <CollectionExploreStatus backTo={entityListBackTo} message="Row not found." />;
  }

  return (
    <EntityRowSkeleton loading={false}>
      <EntityRowView entity={entity} row={row} links={links} />
    </EntityRowSkeleton>
  );
}
