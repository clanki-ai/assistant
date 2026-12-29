import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRight, Database } from "lucide-react";

import { preload } from "@clanki/client/cache";
import { entitiesQuery, getShownColumns, linksQuery } from "@clanki/client/data/entities";
import { useQuery } from "@clanki/client/react";
import { toReadableName } from "@clanki/contracts/chats/tool-approval/text";
import { CollectionStatusCard } from "#/components/collection/CollectionPage.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Page, PageTitle } from "#/components/Page.tsx";
import { client } from "#/lib/client.ts";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export const Route = createFileRoute("/_authenticated/data/")({
  loader: async () => {
    await Promise.all([client.run(preload(entitiesQuery())), client.run(preload(linksQuery()))]);
  },
  component: EntitiesIndexPage,
});

function EntitiesIndexHeading() {
  return <PageTitle>Data</PageTitle>;
}

function EntitiesIndexPage() {
  const { data: entities, error: entitiesError } = useQuery(entitiesQuery());
  const { data: links, error: linksError } = useQuery(linksQuery());
  const error = entitiesError ?? linksError;

  if (!entities || !links) {
    return (
      <Page>
        <div className="space-y-5">
          <EntitiesIndexHeading />
          {error ? (
            <ErrorAlert title="Could not load your data" error={error} />
          ) : (
            <CollectionStatusCard message="Loading data…" />
          )}
        </div>
      </Page>
    );
  }

  return (
    <Page>
      <div className="space-y-5">
        <EntitiesIndexHeading />
        <ErrorAlert title="Could not refresh your data" error={error} />

        {entities.length === 0 ? (
          error ? null : (
            <Card>
              <div className="flex flex-col items-center gap-3 px-5 py-8 text-center">
                <Database className="size-8 text-muted-foreground" aria-hidden />
                <p className="m-0 text-sm text-muted-foreground">
                  No data yet. Connect a service in Settings, or ask Clanki to track something for
                  you.
                </p>
                <Link to="/" className={buttonVariants()}>
                  Open chat
                </Link>
              </div>
            </Card>
          )
        ) : (
          <ul className="m-0 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card p-0">
            {entities
              .toSorted((a, b) => a.name.localeCompare(b.name))
              .map((entity) => {
                const columns = getShownColumns(entity, links);

                return (
                  <li key={entity.id}>
                    <Link
                      to="/data/$entity"
                      params={{ entity: entity.name }}
                      className="block px-4 py-4 no-underline -outline-offset-2 transition-colors hover:bg-muted/40"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <h2 className="m-0 min-w-0 font-heading md:truncate text-base font-medium">
                          {toReadableName(entity.name)}
                        </h2>
                        <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      </div>

                      {entity.description ? (
                        <p className="m-0 mt-1 text-sm wrap-anywhere">{entity.description}</p>
                      ) : null}

                      {columns.length > 0 ? (
                        <p className="m-0 mt-1 text-sm text-muted-foreground">
                          {columns.map(({ label }) => label).join(", ")}
                        </p>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
          </ul>
        )}
      </div>
    </Page>
  );
}
