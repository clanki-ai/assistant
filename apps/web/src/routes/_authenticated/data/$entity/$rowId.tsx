import { Link, createFileRoute } from "@tanstack/react-router";

import { preload } from "@clanki/client/cache";
import {
  amountsQuery,
  countDecimals,
  entitiesQuery,
  getPageTitle,
  getShownColumns,
  isLongColumn,
  linksQuery,
  listAmounts,
  preloadAmounts,
  preloadEntity,
  preloadLinkedNames,
  rowQuery,
} from "@clanki/client/data/entities";
import { preloadTimeZone } from "@clanki/client/data/time-zone";
import { useQuery } from "@clanki/client/react";
import { toReadableName } from "@clanki/contracts/names";
import { CollectionStatusCard } from "#/components/collection/CollectionPage.tsx";
import { RowValue } from "#/components/entities/RowValue.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Page, PageTitle } from "#/components/Page.tsx";
import { client, ignoreApiError } from "#/lib/client.ts";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

const entityListBackTo = { to: "/data" as const, label: "Data" };

export const Route = createFileRoute("/_authenticated/data/$entity/$rowId")({
  loader: async ({ params }) => {
    await Promise.all([
      client.run(preloadEntity(params.entity)),
      client.run(preloadLinkedNames(params.entity)),
      client.run(preloadTimeZone),
      client.run(preloadAmounts(params.entity)),
      client
        .run(preload(rowQuery(params.entity, params.rowId)))
        .catch(ignoreApiError("entity_not_found")),
    ]);
  },
  component: EntityRowPage,
});

function EntityRowPage() {
  const { entity: entityName, rowId } = Route.useParams();
  const { data: entities, error: entitiesError } = useQuery(entitiesQuery());
  const { data: row, error: rowError } = useQuery(rowQuery(entityName, rowId));
  const { data: links, error: linksError } = useQuery(linksQuery());

  const entity = entities?.find(({ name }) => name === entityName);
  // An amount gets as many decimals as in the table.
  const amounts = entity ? listAmounts(entity.columns) : "";
  const { data: rows } = useQuery(amounts === "" ? null : amountsQuery(entityName, amounts));
  // The server refuses a row of an entity that does not exist.
  const error = entitiesError ?? (entity ? (rowError ?? linksError) : null);

  if (!entity || !row || !links) {
    const isMissing = entity ? row === null : entities !== undefined;
    return (
      <Page backTo={entityListBackTo}>
        {error ? (
          <ErrorAlert title="Could not load the item" error={error} />
        ) : (
          <CollectionStatusCard message={isMissing ? "Item not found." : "Loading item…"} />
        )}
      </Page>
    );
  }

  return (
    <Page
      backTo={{
        to: "/data/$entity",
        params: { entity: entity.name },
        label: toReadableName(entity.name),
      }}
    >
      <div className="space-y-5">
        <PageTitle>{getPageTitle(entity, row)}</PageTitle>
        <ErrorAlert title="Could not refresh the item" error={error} />

        <Card className="py-0">
          <CardContent className="p-0">
            {getShownColumns(entity, links).map((column, index) => {
              const value = row[column.name];

              return (
                <div key={column.name}>
                  {index > 0 ? <Separator /> : null}
                  <div className="flex flex-col gap-1 px-4 py-3 sm:grid sm:grid-cols-[12rem_1fr] sm:items-start sm:gap-4">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <p className="m-0 text-sm text-muted-foreground">{column.label}</p>
                    </div>

                    <div className="min-w-0 text-sm">
                      {column.target !== null && value !== undefined && value !== null ? (
                        <Link
                          to="/data/$entity/$rowId"
                          params={{ entity: column.target, rowId: String(value) }}
                          className="touch-target font-medium wrap-anywhere underline underline-offset-4"
                        >
                          <RowValue row={row} column={column} />
                        </Link>
                      ) : isLongColumn(column.name) ? (
                        <pre className="m-0 max-h-96 overflow-auto whitespace-pre-wrap break-words text-left font-sans">
                          <RowValue row={row} column={column} />
                        </pre>
                      ) : (
                        <span className="wrap-anywhere">
                          <RowValue
                            row={row}
                            column={column}
                            decimals={rows ? countDecimals([...rows, row], column) : null}
                          />
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </Page>
  );
}
