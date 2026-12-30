import { Link, createFileRoute } from "@tanstack/react-router";
import { Info } from "lucide-react";
import { useState } from "react";

import { preload } from "@clanki/client/cache";
import {
  countDecimals,
  entitiesQuery,
  findTitleColumn,
  getRowTitle,
  getShownColumns,
  isLongColumn,
  linksQuery,
  preloadEntity,
  preloadLinkedNames,
  rowsQuery,
  type ShownColumn,
} from "@clanki/client/data/entities";
import { preloadTimeZone } from "@clanki/client/data/time-zone";
import { useQuery } from "@clanki/client/react";
import { toReadableName } from "@clanki/contracts/names";
import { CollectionStatusCard } from "#/components/collection/CollectionPage.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { AboutTableDialog, AboutTablePanel } from "#/components/entities/AboutTable.tsx";
import { RowValue } from "#/components/entities/RowValue.tsx";
import { Page, PageTitle } from "#/components/Page.tsx";
import { client, ignoreApiError } from "#/lib/client.ts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

const entityListBackTo = { to: "/data" as const, label: "Data" };

export const Route = createFileRoute("/_authenticated/data/$entity/")({
  loader: async ({ params }) => {
    await Promise.all([
      client.run(preloadEntity(params.entity)),
      client.run(preloadLinkedNames(params.entity)),
      client.run(preloadTimeZone),
      client.run(preload(rowsQuery(params.entity))).catch(ignoreApiError("entity_not_found")),
    ]);
  },
  component: EntityDetailPage,
});

const isNumber = ({ name, type, target }: ShownColumn) =>
  target === null && !name.endsWith("_at") && (type === "integer" || type === "real");

function EntityDetailPage() {
  const { entity: entityName } = Route.useParams();
  const [showsDetails, setShowsDetails] = useState(false);
  const hasRoom = useMediaQuery("(min-width: 80rem)");
  const { data: entities, error: entitiesError } = useQuery(entitiesQuery());
  const { data: rows, error: rowsError } = useQuery(rowsQuery(entityName));
  const { data: links, error: linksError } = useQuery(linksQuery());

  const entity = entities?.find(({ name }) => name === entityName);
  const error = entitiesError ?? linksError;
  if (!entity || !links) {
    return (
      <Page backTo={entityListBackTo}>
        {error ? (
          <ErrorAlert title="Could not load the table" error={error} />
        ) : (
          <CollectionStatusCard
            message={entities && !entity ? "Table not found." : "Loading table…"}
          />
        )}
      </Page>
    );
  }

  const columns = getShownColumns(entity, links);
  const titleColumn = findTitleColumn(entity.columns);
  // The title comes first, because it opens the item.
  const titleLabel = columns.find(({ name }) => name === titleColumn)?.label ?? "Item";
  const otherColumns = columns
    .filter(({ name }) => name !== titleColumn && !isLongColumn(name))
    .map((column) => ({ ...column, decimals: rows ? countDecimals(rows, column) : null }));

  return (
    <Page
      backTo={entityListBackTo}
      actions={
        <Button
          variant="outline"
          size="sm"
          aria-expanded={showsDetails}
          onClick={() => setShowsDetails(!showsDetails)}
        >
          <Info aria-hidden />
          About this table
        </Button>
      }
      aside={
        showsDetails && hasRoom ? <AboutTablePanel entity={entity} links={links} /> : undefined
      }
    >
      <AboutTableDialog
        isOpen={showsDetails && !hasRoom}
        onClose={() => setShowsDetails(false)}
        entity={entity}
        links={links}
      />
      <div className="space-y-6">
        <div className="space-y-2">
          <PageTitle>{toReadableName(entity.name)}</PageTitle>
          {entity.description ? (
            <p className="m-0 max-w-prose text-sm wrap-anywhere">{entity.description}</p>
          ) : null}
        </div>
        <ErrorAlert title="Could not refresh the table" error={error} />

        <section className="flex flex-col gap-3">
          <h2 className="sr-only">Items</h2>
          <ErrorAlert
            title={rows ? "Could not refresh the items" : "Could not load the items"}
            error={rowsError}
          />

          {!rows || rows.length === 0 ? (
            rowsError ? null : (
              <Card>
                <CardContent className="py-6">
                  <p className="m-0 text-sm text-muted-foreground">
                    {rows ? "No items yet." : "Loading items…"}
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
                      to="/data/$entity/$rowId"
                      params={{ entity: entity.name, rowId: String(row.id) }}
                      className="block no-underline"
                    >
                      <Card size="sm" className="transition-colors hover:bg-muted/30">
                        <CardHeader>
                          <CardTitle className="truncate text-base">
                            {getRowTitle(row, titleColumn)}
                          </CardTitle>
                        </CardHeader>
                        {otherColumns.length > 0 ? (
                          <CardContent className="pt-0">
                            <dl className="grid grid-cols-1 gap-2">
                              {otherColumns.slice(0, 3).map((column) => (
                                <div
                                  key={column.name}
                                  className="flex items-baseline justify-between gap-3 text-xs"
                                >
                                  <dt className="shrink-0 text-muted-foreground">{column.label}</dt>
                                  <dd className="m-0 truncate text-right">
                                    <RowValue
                                      row={row}
                                      column={column}
                                      decimals={column.decimals}
                                    />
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

              {/* A little wider than the page, so that the focus ring of a link is not cut off. */}
              <div className="-mx-1 hidden md:block">
                <Table className="[&_:is(th,td):first-child]:pl-1 [&_:is(th,td):last-child]:pr-1">
                  <TableHeader>
                    <TableRow>
                      <TableHead>{titleLabel}</TableHead>
                      {otherColumns.map((column) => (
                        <TableHead
                          key={column.name}
                          className={cn(isNumber(column) && "pr-6 text-right")}
                        >
                          {column.label}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="max-w-80 truncate">
                          <Link
                            to="/data/$entity/$rowId"
                            params={{ entity: entity.name, rowId: String(row.id) }}
                            className="touch-target font-medium underline decoration-ring underline-offset-4 hover:decoration-foreground"
                          >
                            {getRowTitle(row, titleColumn)}
                          </Link>
                        </TableCell>
                        {otherColumns.map((column) => (
                          <TableCell
                            key={column.name}
                            className={cn(
                              "max-w-80 truncate",
                              isNumber(column) && "pr-6 text-right tabular-nums",
                            )}
                          >
                            {column.target !== null && typeof row[column.name] === "number" ? (
                              <Link
                                to="/data/$entity/$rowId"
                                params={{
                                  entity: column.target,
                                  rowId: String(row[column.name]),
                                }}
                                className="touch-target underline decoration-ring underline-offset-4 hover:decoration-foreground"
                              >
                                <RowValue row={row} column={column} />
                              </Link>
                            ) : (
                              <RowValue row={row} column={column} decimals={column.decimals} />
                            )}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <p className="m-0 text-xs text-muted-foreground">
                {rows.length < 100
                  ? `${rows.length} item${rows.length === 1 ? "" : "s"}`
                  : "The newest 100 items"}
              </p>
            </>
          )}
        </section>
      </div>
    </Page>
  );
}
