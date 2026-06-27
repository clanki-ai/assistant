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
import { fixtureEntity, fixtureLinks, fixtureRows } from "#/components/collection/fixtures.ts";
import { EntityDetailView, EntityRowsSection } from "#/components/collection/views.tsx";
import {
  entitiesCollection,
  getRowsCollection,
  linksCollection,
  prefetchEntities,
  prefetchLinks,
  prefetchRows,
} from "#/lib/db/ontology.ts";
import { getEntityListColumns } from "#/lib/entities/display.ts";

const entityListBackTo = { to: "/entities" as const, label: "Back to entities" };

export const Route = createFileRoute("/_authenticated/entities/$entity/")({
  ...collectionExploreRoute,
  loader: ({ params }) => {
    kickoffCollectionPrefetch(prefetchEntities, prefetchLinks, () => prefetchRows(params.entity));
  },
  component: EntityDetailRoute,
});

function EntityDetailSkeleton({
  loading,
  children,
}: {
  loading: boolean;
  children?: React.ReactNode;
}) {
  return (
    <CollectionSkeleton
      name="entity-detail"
      loading={loading}
      fixture={
        <EntityDetailView
          entity={fixtureEntity}
          rows={[]}
          links={fixtureLinks}
          backTo={entityListBackTo}
        />
      }
    >
      {children}
    </CollectionSkeleton>
  );
}

function EntityRowsSkeleton({
  loading,
  children,
}: {
  loading: boolean;
  children?: React.ReactNode;
}) {
  const displayColumns = getEntityListColumns(fixtureEntity.columns).filter(
    (column) => !column.name.endsWith("_id"),
  );
  const tableColumns = getEntityListColumns(fixtureEntity.columns);

  return (
    <CollectionSkeleton
      name="entity-detail-rows"
      loading={loading}
      fixture={
        <EntityRowsSection
          entity={fixtureEntity}
          rows={fixtureRows}
          displayColumns={displayColumns}
          tableColumns={tableColumns}
        />
      }
    >
      {children}
    </CollectionSkeleton>
  );
}

function EntityDetailRoute() {
  return (
    <ClientCollectionRoute fallback={<EntityDetailSkeleton loading />}>
      <EntityDetailPage />
    </ClientCollectionRoute>
  );
}

function EntityDetailPage() {
  const { entity: entityName } = Route.useParams();
  const rowsCollection = getRowsCollection(entityName);

  const { data: entityPage, isReady: entityReady } = useLiveQuery(
    (q) =>
      q
        .from({ entity: entitiesCollection })
        .where(({ entity }) => eq(entity.name, entityName))
        .findOne(),
    [entityName],
  );
  const { data: rows, isReady: rowsReady } = useLiveQuery(
    (q) => q.from({ row: rowsCollection }).orderBy(({ row }) => row.id, "desc"),
    [rowsCollection],
  );
  const { data: links, isReady: linksReady } = useLiveQuery((q) =>
    q.from({ link: linksCollection }),
  );

  if (!entityPage) {
    if (!entityReady) {
      return <EntityDetailSkeleton loading />;
    }

    return <CollectionExploreStatus backTo={entityListBackTo} message="Entity not found." />;
  }

  const isLoadingRows = !allCollectionsReady(rowsReady, linksReady);
  const displayColumns = getEntityListColumns(entityPage.columns).filter(
    (column) => !column.name.endsWith("_id"),
  );
  const tableColumns = getEntityListColumns(entityPage.columns);

  return (
    <EntityDetailSkeleton loading={false}>
      <EntityDetailView
        entity={entityPage}
        rows={rows}
        links={links}
        backTo={entityListBackTo}
        rowsSection={
          <EntityRowsSkeleton loading={isLoadingRows}>
            <EntityRowsSection
              entity={entityPage}
              rows={rows}
              displayColumns={displayColumns}
              tableColumns={tableColumns}
            />
          </EntityRowsSkeleton>
        }
      />
    </EntityDetailSkeleton>
  );
}
