import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { History, Power, Trash2 } from "lucide-react";
import { eq, useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import {
  ClientCollectionRoute,
  CollectionExploreStatus,
} from "#/components/collection/CollectionPage.tsx";
import { CollectionSkeleton } from "#/components/collection/CollectionSkeleton.tsx";
import {
  collectionExploreRoute,
  kickoffCollectionPrefetch,
} from "#/components/collection/collection-route.ts";
import { fixtureAutomation } from "#/components/collection/fixtures.ts";
import { AutomationDetailView } from "#/components/collection/views.tsx";
import { automationsQueryKey } from "#/lib/automations/api.ts";
import { asAutomationDefinition } from "#/lib/automations/display.ts";
import { automationCollection, prefetchAutomations } from "#/lib/db/automations.ts";
import { getQueryClient } from "#/lib/query-client.ts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const automationBackTo = { to: "/automations" as const, label: "Back to automations" };

export const Route = createFileRoute("/_authenticated/automations/$id/")({
  ...collectionExploreRoute,
  loader: () => {
    kickoffCollectionPrefetch(prefetchAutomations);
  },
  component: AutomationDetailRoute,
});

function AutomationDetailSkeleton({
  loading,
  children,
}: {
  loading: boolean;
  children?: React.ReactNode;
}) {
  return (
    <CollectionSkeleton
      name="automation-detail"
      loading={loading}
      fixture={<AutomationDetailView automation={fixtureAutomation} backTo={automationBackTo} />}
    >
      {children}
    </CollectionSkeleton>
  );
}

function AutomationDetailRoute() {
  return (
    <ClientCollectionRoute fallback={<AutomationDetailSkeleton loading />}>
      <AutomationDetailPage />
    </ClientCollectionRoute>
  );
}

function parseAutomationId(raw: string) {
  const id = Number.parseInt(raw, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }
  return id;
}

async function refreshAutomations() {
  await getQueryClient().invalidateQueries({ queryKey: automationsQueryKey });
}

function AutomationDetailPage() {
  const router = useRouter();
  const { id: idParam } = Route.useParams();
  const automationId = parseAutomationId(idParam);

  const { data: automationPage, isReady } = useLiveQuery(
    (q) =>
      q
        .from({ automation: automationCollection })
        .where(({ automation }) => eq(automation.id, automationId ?? -1))
        .findOne(),
    [automationId],
  );

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runAction = async (actionKey: string, action: () => Promise<void>) => {
    setBusyAction(actionKey);
    setError(null);

    try {
      await action();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Something went wrong");
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleEnabled = () => {
    if (!automationPage) {
      return;
    }

    setError(null);
    const tx = automationCollection.update(automationPage.id, (draft) => {
      draft.enabled = !draft.enabled;
    });
    void tx.isPersisted.promise.catch((actionError) => {
      setError(actionError instanceof Error ? actionError.message : "Something went wrong");
    });
  };

  const handleDelete = () => {
    if (!automationPage) {
      return;
    }

    void runAction("delete", async () => {
      const tx = automationCollection.delete(automationPage.id);
      await tx.isPersisted.promise;
      await router.navigate({ to: "/automations" });
    });
  };

  const isBusy = busyAction !== null;

  if (!automationPage) {
    if (!isReady) {
      return <AutomationDetailSkeleton loading />;
    }

    return <CollectionExploreStatus backTo={automationBackTo} message="Automation not found." />;
  }

  const automation = {
    ...automationPage,
    definition: asAutomationDefinition(automationPage.definition),
  };

  return (
    <AutomationDetailSkeleton loading={false}>
      <AutomationDetailView
        automation={automation}
        backTo={automationBackTo}
        notice={
          error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null
        }
        toolbar={
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant={automation.enabled ? "default" : "outline"}
              size="sm"
              disabled={isBusy}
              onClick={handleToggleEnabled}
              className={cn(!automation.enabled && "text-muted-foreground")}
            >
              <Power className="size-4" aria-hidden />
              {automation.enabled ? "Enabled" : "Disabled"}
            </Button>
            <Link
              to="/automations/$id/runs"
              params={{ id: String(automation.id) }}
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              <History className="size-4" aria-hidden />
              Recent runs
            </Link>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={isBusy}
              onClick={handleDelete}
            >
              <Trash2 className="size-4" aria-hidden />
              {busyAction === "delete" ? "Deleting…" : "Delete"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isBusy}
              onClick={() => void refreshAutomations()}
            >
              Refresh
            </Button>
          </div>
        }
      />
    </AutomationDetailSkeleton>
  );
}
