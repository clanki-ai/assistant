import { Link, createFileRoute } from "@tanstack/react-router";
import { eq, useLiveQuery } from "@tanstack/react-db";
import { useQuery } from "@tanstack/react-query";

import {
  ClientCollectionRoute,
  CollectionExploreStatus,
} from "#/components/collection/CollectionPage.tsx";
import ExploreShell from "#/components/ExploreShell.tsx";
import {
  entitiesCollection,
  linksCollection,
  prefetchEntities,
  prefetchLinks,
  prefetchRow,
  prefetchRows,
} from "#/lib/db/ontology.ts";
import { rowQueryOptions } from "#/lib/entities/api.ts";
import { ColumnTypeIcon } from "#/lib/entities/column-type-icon.tsx";
import { formatCellValue } from "#/lib/entities/display.ts";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

const entityListBackTo = { to: "/entities" as const, label: "Back to entities" };

export const Route = createFileRoute("/_authenticated/entities/$entity/$rowId")({
  loader: async ({ params }) => {
    const rowId = parseRowId(params.rowId);
    await Promise.all([
      prefetchEntities(),
      prefetchLinks(),
      prefetchRows(params.entity),
      rowId === null ? Promise.resolve() : prefetchRow(params.entity, rowId),
    ]);
  },
  component: EntityRowRoute,
});

function EntityRowRoute() {
  return (
    <ClientCollectionRoute
      fallback={<CollectionExploreStatus backTo={entityListBackTo} message="Loading row…" />}
    >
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

  const { data: entity, isReady: entityReady } = useLiveQuery(
    (q) =>
      q
        .from({ record: entitiesCollection })
        .where(({ record }) => eq(record.name, entityName))
        .findOne(),
    [entityName],
  );
  const { data: row, isPending: rowPending } = useQuery({
    ...rowQueryOptions(entityName, rowId ?? 0),
    enabled: rowId !== null,
  });
  const { data: links, isReady: linksReady } = useLiveQuery((q) =>
    q.from({ link: linksCollection }),
  );

  const backTo = entityListBackTo;

  if (rowId === null) {
    return <CollectionExploreStatus backTo={backTo} message="Invalid row id." />;
  }

  if (!entity) {
    return (
      <CollectionExploreStatus
        backTo={backTo}
        message={entityReady ? "Entity not found." : "Loading row…"}
      />
    );
  }

  if (!row) {
    return (
      <CollectionExploreStatus
        backTo={backTo}
        message={rowPending ? "Loading row…" : "Row not found."}
      />
    );
  }

  if (!linksReady) {
    return <CollectionExploreStatus backTo={backTo} message="Loading row…" />;
  }

  const outgoingLinks = links.filter((link) => link.source === entity.name);
  const linkByColumn = new Map(outgoingLinks.map((link) => [link.columnName, link]));

  return (
    <ExploreShell
      backTo={{
        to: "/entities/$entity",
        params: { entity: entity.name },
        label: `Back to ${entity.name}`,
      }}
    >
      <div className="space-y-5">
        <div className="space-y-1">
          <p className="m-0 text-xs uppercase tracking-[0.14em] text-muted-foreground">Row</p>
          <h1 className="font-heading text-[clamp(1.35rem,4.5vw,2rem)] font-semibold tracking-tight">
            {entity.name} #{row.id}
          </h1>
        </div>

        <Card>
          <CardContent className="p-0">
            {entity.columns.map((column, index) => {
              const value = row[column.name];
              const link = linkByColumn.get(column.name);

              return (
                <div key={column.name}>
                  {index > 0 ? <Separator /> : null}
                  <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <ColumnTypeIcon type={column.type} />
                      <p className="m-0 text-sm font-medium">{column.name}</p>
                    </div>

                    <div className="min-w-0 text-sm sm:max-w-[60%] sm:text-right">
                      {link?.target && value != null ? (
                        <Link
                          to="/entities/$entity/$rowId"
                          params={{ entity: link.target, rowId: String(value) }}
                          className="break-all font-medium"
                        >
                          {formatCellValue(value)}
                          <span className="font-normal text-muted-foreground">
                            {" "}
                            → {link.target}
                          </span>
                        </Link>
                      ) : column.name === "body_text" || column.name === "body_html" ? (
                        <pre className="m-0 max-h-96 overflow-auto whitespace-pre-wrap break-words text-left font-sans">
                          {formatCellValue(value)}
                        </pre>
                      ) : (
                        <span className="break-all">{formatCellValue(value)}</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </ExploreShell>
  );
}
