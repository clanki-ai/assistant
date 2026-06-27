import { createFileRoute } from "@tanstack/react-router";
import { eq, useLiveQuery } from "@tanstack/react-db";

import {
  ClientCollectionRoute,
  CollectionExploreStatus,
} from "#/components/collection/CollectionPage.tsx";
import { CollectionSkeleton } from "#/components/collection/CollectionSkeleton.tsx";
import {
  collectionExploreRoute,
  kickoffCollectionPrefetch,
} from "#/components/collection/collection-route.ts";
import { fixtureAutomation, fixtureAutomationRuns } from "#/components/collection/fixtures.ts";
import { AutomationRunsView } from "#/components/collection/views.tsx";
import { asOntologyEvent } from "#/lib/automations/display.ts";
import { getAutomationRunsCollection, prefetchAutomationRuns } from "#/lib/db/automation-runs.ts";
import { automationCollection, prefetchAutomations } from "#/lib/db/automations.ts";

const automationsBackTo = { to: "/automations" as const, label: "Back to automations" };

export const Route = createFileRoute("/_authenticated/automations/$id/runs")({
  ...collectionExploreRoute,
  loader: ({ params }) => {
    const automationId = parseAutomationId(params.id);
    kickoffCollectionPrefetch(
      prefetchAutomations,
      automationId === null ? () => Promise.resolve() : () => prefetchAutomationRuns(automationId),
    );
  },
  component: AutomationRunsRoute,
});

function parseAutomationId(raw: string) {
  const id = Number.parseInt(raw, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }
  return id;
}

function AutomationRunsSkeleton({
  loading,
  children,
}: {
  loading: boolean;
  children?: React.ReactNode;
}) {
  const fixtureRuns = fixtureAutomationRuns.map((run) => ({
    ...run,
    triggerSnapshot: asOntologyEvent(run.triggerSnapshot),
  }));

  return (
    <CollectionSkeleton
      name="automation-runs"
      loading={loading}
      fixture={<AutomationRunsView automation={fixtureAutomation} runs={fixtureRuns} />}
    >
      {children}
    </CollectionSkeleton>
  );
}

function AutomationRunsRoute() {
  return (
    <ClientCollectionRoute fallback={<AutomationRunsSkeleton loading />}>
      <AutomationRunsPage />
    </ClientCollectionRoute>
  );
}

function AutomationRunsPage() {
  const { id: idParam } = Route.useParams();
  const automationId = parseAutomationId(idParam);
  const runsCollection = getAutomationRunsCollection(automationId ?? -1);

  const { data: automation, isReady: automationReady } = useLiveQuery(
    (q) =>
      q
        .from({ record: automationCollection })
        .where(({ record }) => eq(record.id, automationId ?? -1))
        .findOne(),
    [automationId],
  );
  const { data: runPages, isReady: runsReady } = useLiveQuery(
    (q) => q.from({ run: runsCollection }).orderBy(({ run }) => run.id, "desc"),
    [runsCollection],
  );

  if (!automation) {
    if (!automationReady) {
      return <AutomationRunsSkeleton loading />;
    }

    return <CollectionExploreStatus backTo={automationsBackTo} message="Automation not found." />;
  }

  const runs = runPages.map((run) => ({
    ...run,
    triggerSnapshot: asOntologyEvent(run.triggerSnapshot),
  }));

  return (
    <AutomationRunsSkeleton loading={!runsReady}>
      <AutomationRunsView automation={automation} runs={runs} />
    </AutomationRunsSkeleton>
  );
}
