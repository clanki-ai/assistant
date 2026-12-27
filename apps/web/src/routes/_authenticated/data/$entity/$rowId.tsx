import { Link, createFileRoute } from "@tanstack/react-router";

import { preload } from "@clanki/client/cache";
import {
  entitiesQuery,
  formatValue,
  getPageTitle,
  getShownColumns,
  isLongColumn,
  linksQuery,
  preloadEntity,
  rowQuery,
} from "@clanki/client/data/entities";
import { useQuery } from "@clanki/client/react";
import { toReadableName } from "@clanki/contracts/chats/tool-approval/text";
import { CollectionStatusCard } from "#/components/collection/CollectionPage.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Page } from "#/components/Page.tsx";
import { client, ignoreApiError } from "#/lib/client.ts";
import { ColumnTypeIcon } from "#/lib/entities/column-type-icon.tsx";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

const entityListBackTo = { to: "/data" as const, label: "Back to data" };

export const Route = createFileRoute("/_authenticated/data/$entity/$rowId")({
  loader: async ({ params }) => {
    await Promise.all([
      client.run(preloadEntity(params.entity)),
      client.run(preload(linksQuery())),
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
  // The server refuses a row of an entity that does not exist.
  const error = entitiesError ?? (entity ? (rowError ?? linksError) : null);

  if (!entity || !row || !links) {
    const isMissing = entity ? row === null : entities !== undefined;
    return (
      <Page backTo={entityListBackTo}>
        {error ? (
          <ErrorAlert title="Could not load the row" error={error} />
        ) : (
          <CollectionStatusCard message={isMissing ? "Row not found." : "Loading row…"} />
        )}
      </Page>
    );
  }

  return (
    <Page
      backTo={{
        to: "/data/$entity",
        params: { entity: entity.name },
        label: `Back to ${toReadableName(entity.name)}`,
      }}
    >
      <div className="space-y-5">
        <h1 className="font-heading text-[clamp(1.35rem,4.5vw,2rem)] font-semibold tracking-tight wrap-anywhere">
          {getPageTitle(entity, row)}
        </h1>
        <ErrorAlert title="Could not refresh the row" error={error} />

        <Card>
          <CardContent className="p-0">
            {getShownColumns(entity, links).map((column, index) => {
              const value = row[column.name];
              const text = formatValue(row, column);

              return (
                <div key={column.name}>
                  {index > 0 ? <Separator /> : null}
                  <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <ColumnTypeIcon column={column} />
                      <p className="m-0 text-sm font-medium">{column.label}</p>
                    </div>

                    <div className="min-w-0 text-sm sm:max-w-[60%] sm:text-right">
                      {column.target !== null && value !== undefined && value !== null ? (
                        <Link
                          to="/data/$entity/$rowId"
                          params={{ entity: column.target, rowId: String(value) }}
                          className="touch-target font-medium wrap-anywhere underline underline-offset-4"
                        >
                          {text}
                        </Link>
                      ) : isLongColumn(column.name) ? (
                        <pre className="m-0 max-h-96 overflow-auto whitespace-pre-wrap break-words text-left font-sans">
                          {text}
                        </pre>
                      ) : (
                        <span className="wrap-anywhere">{text}</span>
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
