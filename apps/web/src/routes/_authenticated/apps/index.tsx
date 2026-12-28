import { Link, createFileRoute } from "@tanstack/react-router";
import { AppWindow, ArrowRight } from "lucide-react";

import { preload } from "@clanki/client/cache";
import { appsQuery } from "@clanki/client/data/apps";
import { useQuery } from "@clanki/client/react";
import type { AppSummary } from "@clanki/contracts/apps/types";
import { AppIcon } from "#/components/apps/AppIcon.tsx";
import { CollectionStatusCard } from "#/components/collection/CollectionPage.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Page } from "#/components/Page.tsx";
import { client } from "#/lib/client.ts";
import { Card } from "@/components/ui/card";

export const Route = createFileRoute("/_authenticated/apps/")({
  // The page itself shows why it failed.
  loader: () => client.run(preload(appsQuery())).catch(() => undefined),
  component: AppsIndexPage,
});

function AppsIndexPage() {
  const { data: apps, error } = useQuery(appsQuery());

  return (
    <Page>
      <div className="space-y-5">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Apps</h1>

        <ErrorAlert title={`Could not ${apps ? "refresh" : "load"} the apps`} error={error} />
        {apps ? (
          apps.length > 0 ? (
            <AppList apps={apps} />
          ) : error ? null : (
            <NoApps />
          )
        ) : error ? null : (
          <CollectionStatusCard message="Loading apps…" />
        )}
      </div>
    </Page>
  );
}

function NoApps() {
  return (
    <Card>
      <div className="flex flex-col items-center gap-3 px-5 py-8 text-center">
        <AppWindow className="size-8 text-muted-foreground" aria-hidden />
        <p className="m-0 max-w-md text-sm text-muted-foreground">
          No apps yet. An app is a page that shows your data. Ask for one in the chat, such as “Make
          me an app with the parcels that arrive this week”.
        </p>
      </div>
    </Card>
  );
}

function AppList({ apps }: { apps: readonly AppSummary[] }) {
  return (
    <ul className="m-0 divide-y divide-border rounded-xl border border-border p-0">
      {apps.map(({ slug, name, icon }) => (
        <li key={slug}>
          <Link
            to="/apps/$slug"
            params={{ slug }}
            className="flex items-center gap-3 px-4 py-3 no-underline transition-colors hover:bg-muted/40"
          >
            <AppIcon icon={icon} />
            <h2 className="m-0 min-w-0 flex-1 font-heading text-lg font-medium md:truncate">
              {name}
            </h2>
            <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
