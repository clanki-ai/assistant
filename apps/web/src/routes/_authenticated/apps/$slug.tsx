import { createFileRoute } from "@tanstack/react-router";

import { preload } from "@clanki/client/cache";
import { appQuery } from "@clanki/client/data/apps";
import { useQuery } from "@clanki/client/react";
import { describeReads } from "@clanki/client/space-tables";
import { AppFrame } from "#/components/apps/AppFrame.tsx";
import { CollectionStatusCard } from "#/components/collection/CollectionPage.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Page, PageBar } from "#/components/Page.tsx";
import { client } from "#/lib/client.ts";

export const Route = createFileRoute("/_authenticated/apps/$slug")({
  // The page itself shows why it failed.
  loader: ({ params }) => client.run(preload(appQuery(params.slug))).catch(() => undefined),
  component: AppPage,
});

function AppPage() {
  const { slug } = Route.useParams();
  const { data: app, error } = useQuery(appQuery(slug));

  if (!app) {
    return (
      <Page>
        {error ? (
          <ErrorAlert title="Could not load the app" error={error} />
        ) : (
          <CollectionStatusCard message="Loading app…" />
        )}
      </Page>
    );
  }

  return (
    <div className="flex h-dvh flex-col">
      <PageBar>
        <h1 className="m-0 min-w-0 shrink-0 max-w-1/2 truncate font-heading text-base font-medium">
          {app.name}
        </h1>
        <p className="m-0 ml-1 min-w-0 flex-1 truncate text-sm text-muted-foreground">
          {describeReads(app)}
        </p>
      </PageBar>
      {error ? (
        <div className="px-4 pb-3">
          <ErrorAlert title="Could not refresh the app" error={error} />
        </div>
      ) : null}
      <AppFrame key={app.source} app={app} />
    </div>
  );
}
