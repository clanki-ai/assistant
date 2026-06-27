import { createFileRoute } from "@tanstack/react-router";
import { useLiveQuery } from "@tanstack/react-db";

import { ClientCollectionRoute } from "#/components/collection/CollectionPage.tsx";
import { CollectionSkeleton } from "#/components/collection/CollectionSkeleton.tsx";
import {
  collectionExploreRoute,
  kickoffCollectionPrefetch,
} from "#/components/collection/collection-route.ts";
import { fixtureAutomation } from "#/components/collection/fixtures.ts";
import { AutomationsIndexView } from "#/components/collection/views.tsx";
import { asAutomationDefinition } from "#/lib/automations/display.ts";
import { automationCollection, prefetchAutomations } from "#/lib/db/automations.ts";

export const Route = createFileRoute("/_authenticated/automations/")({
  ...collectionExploreRoute,
  loader: () => {
    kickoffCollectionPrefetch(prefetchAutomations);
  },
  component: AutomationsIndexRoute,
});

function AutomationsIndexSkeleton({
  loading,
  children,
}: {
  loading: boolean;
  children?: React.ReactNode;
}) {
  return (
    <CollectionSkeleton
      name="automations-index"
      loading={loading}
      fixture={<AutomationsIndexView automations={[fixtureAutomation]} />}
    >
      {children}
    </CollectionSkeleton>
  );
}

function AutomationsIndexRoute() {
  return (
    <ClientCollectionRoute fallback={<AutomationsIndexSkeleton loading />}>
      <AutomationsIndexPage />
    </ClientCollectionRoute>
  );
}

function AutomationsIndexPage() {
  const { data: automationPages, isReady } = useLiveQuery((q) =>
    q
      .from({ automation: automationCollection })
      .orderBy(({ automation }) => automation.updatedAt, "desc"),
  );
  const automations = automationPages.map((automation) => ({
    ...automation,
    definition: asAutomationDefinition(automation.definition),
  }));

  return (
    <AutomationsIndexSkeleton loading={!isReady}>
      <AutomationsIndexView automations={automations} />
    </AutomationsIndexSkeleton>
  );
}
