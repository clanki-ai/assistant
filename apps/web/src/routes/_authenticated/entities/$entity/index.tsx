import { Link, createFileRoute } from "@tanstack/react-router";

import { preload } from "@clanki/client/cache";
import { entitiesQuery, linksQuery, preloadEntity, rowsQuery } from "@clanki/client/data/entities";
import { useQuery } from "@clanki/client/react";
import { CollectionStatusCard } from "#/components/collection/CollectionPage.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Page } from "#/components/Page.tsx";
import { client, ignoreApiError } from "#/lib/client.ts";
import { ColumnTypeIcon } from "#/lib/entities/column-type-icon.tsx";
import {
  formatCellValue,
  formatEntityDate,
  getEntityListColumns,
  getRowPrimaryColumn,
  getRowPrimaryLabel,
} from "#/lib/entities/display.ts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const entityListBackTo = { to: "/entities" as const, label: "Back to entities" };

export const Route = createFileRoute("/_authenticated/entities/$entity/")({
  loader: async ({ params }) => {
    await Promise.all([
      client.run(preloadEntity(params.entity)),
      client.run(preload(linksQuery())),
      client.run(preload(rowsQuery(params.entity))).catch(ignoreApiError("entity_not_found")),
    ]);
  },
  component: EntityDetailPage,
});

function EntityDetailPage() {
  const { entity: entityName } = Route.useParams();
  const { data: entities, error: entitiesError } = useQuery(entitiesQuery());
  const { data: rows, error: rowsError } = useQuery(rowsQuery(entityName));
  const { data: links, error: linksError } = useQuery(linksQuery());

  const entity = entities?.find(({ name }) => name === entityName);
  if (!entity) {
    return (
      <Page backTo={entityListBackTo}>
        {entitiesError ? (
          <ErrorAlert title="Could not load the entity" error={entitiesError} />
        ) : (
          <CollectionStatusCard message={entities ? "Entity not found." : "Loading entity…"} />
        )}
      </Page>
    );
  }

  const entityLinks = links?.filter(
    (link) => link.source === entity.name || link.target === entity.name,
  );

  const userColumns = entity.columns.filter((column) => column.name !== "id");
  const displayColumns = getEntityListColumns(entity.columns).filter(
    (column) => !column.name.endsWith("_id"),
  );
  const tableColumns = getEntityListColumns(entity.columns);
  // A card already has these in its title.
  const titleColumn = getRowPrimaryColumn(entity.columns);
  const cardColumns = displayColumns.filter(({ name }) => name !== "id" && name !== titleColumn);

  return (
    <Page backTo={entityListBackTo}>
      <div className="space-y-6">
        <div className="space-y-2">
          <p className="m-0 text-xs uppercase tracking-[0.14em] text-muted-foreground">Entity</p>
          <h1 className="font-heading text-[clamp(1.5rem,5vw,2.25rem)] font-semibold tracking-tight">
            {entity.name}
          </h1>
          <p className="m-0 text-sm text-muted-foreground">
            Created {formatEntityDate(entity.createdAt)}
            {rows ? ` · ${rows.length} row${rows.length === 1 ? "" : "s"}` : null}
          </p>
        </div>
        <ErrorAlert title="Could not refresh the entity" error={entitiesError} />

        <section className="space-y-3">
          <h2 className="text-base font-medium">Schema</h2>
          <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-2 p-0">
            <li className="flex items-center gap-1.5 text-sm">
              <ColumnTypeIcon type="integer" />
              <span>id</span>
            </li>
            {userColumns.map((column) => (
              <li key={column.name} className="flex items-center gap-1.5 text-sm">
                <ColumnTypeIcon type={column.type} />
                <span>
                  {column.name}
                  {column.required ? (
                    <span className="text-muted-foreground"> (required)</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </section>

        {linksError || (entityLinks && entityLinks.length > 0) ? (
          <section className="space-y-3">
            <h2 className="text-base font-medium">Links</h2>
            <ErrorAlert
              title={links ? "Could not refresh the links" : "Could not load the links"}
              error={linksError}
            />
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {entityLinks?.map((link) => (
                <li key={link.id}>
                  <Card size="sm">
                    <CardContent className="py-3 text-sm">
                      {link.source === entity.name ? (
                        <>
                          <span className="font-medium">{link.linkName}</span>
                          <span className="text-muted-foreground"> → </span>
                          {link.target ? (
                            <Link
                              to="/entities/$entity"
                              params={{ entity: link.target }}
                              className="touch-target font-medium"
                            >
                              {link.target}
                            </Link>
                          ) : (
                            <span>unknown</span>
                          )}
                          <span className="text-muted-foreground"> via {link.columnName}</span>
                        </>
                      ) : (
                        <>
                          Referenced by{" "}
                          {link.source ? (
                            <Link
                              to="/entities/$entity"
                              params={{ entity: link.source }}
                              className="touch-target font-medium"
                            >
                              {link.source}
                            </Link>
                          ) : (
                            <span>unknown</span>
                          )}
                          <span className="text-muted-foreground"> ({link.linkName})</span>
                        </>
                      )}
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="space-y-3">
          <div className="flex items-end justify-between gap-3">
            <h2 className="text-base font-medium">Rows</h2>
            {rows ? (
              <span className="text-xs text-muted-foreground">Showing up to {rows.length}</span>
            ) : null}
          </div>
          <ErrorAlert
            title={rows ? "Could not refresh the rows" : "Could not load the rows"}
            error={rowsError}
          />

          {!rows || rows.length === 0 ? (
            rowsError ? null : (
              <Card>
                <CardContent className="py-6">
                  <p className="m-0 text-sm text-muted-foreground">
                    {rows ? "No rows yet for this entity." : "Loading rows…"}
                  </p>
                </CardContent>
              </Card>
            )
          ) : (
            <>
              <ul className="m-0 flex list-none flex-col gap-2 p-0 md:hidden">
                {rows.map((row) => (
                  <li key={row.id}>
                    <Link
                      to="/entities/$entity/$rowId"
                      params={{ entity: entity.name, rowId: String(row.id) }}
                      className="block no-underline"
                    >
                      <Card size="sm" className="transition-colors hover:bg-muted/30">
                        <CardHeader className="pb-2">
                          <CardTitle className="truncate text-base">
                            {getRowPrimaryLabel(row, entity.columns)}
                          </CardTitle>
                          <CardDescription>id {row.id}</CardDescription>
                        </CardHeader>
                        {cardColumns.length > 0 ? (
                          <CardContent className="pt-0">
                            <dl className="grid grid-cols-1 gap-2">
                              {cardColumns.slice(0, 3).map((column) => (
                                <div
                                  key={column.name}
                                  className="flex items-baseline justify-between gap-3 text-xs"
                                >
                                  <dt className="shrink-0 text-muted-foreground">{column.name}</dt>
                                  <dd className="m-0 truncate text-right">
                                    {formatCellValue(row[column.name], column.type)}
                                  </dd>
                                </div>
                              ))}
                            </dl>
                          </CardContent>
                        ) : null}
                      </Card>
                    </Link>
                  </li>
                ))}
              </ul>

              <Card className="hidden overflow-hidden md:block">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {tableColumns.map((column) => (
                          <TableHead key={column.name}>{column.name}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((row) => (
                        <TableRow key={row.id}>
                          {tableColumns.map((column) => (
                            <TableCell key={column.name}>
                              {column.name === "id" ? (
                                <Link
                                  to="/entities/$entity/$rowId"
                                  params={{ entity: entity.name, rowId: String(row.id) }}
                                  className="touch-target font-medium"
                                >
                                  {formatCellValue(row[column.name], column.type)}
                                </Link>
                              ) : (
                                formatCellValue(row[column.name], column.type)
                              )}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </Card>
            </>
          )}
        </section>
      </div>
    </Page>
  );
}
