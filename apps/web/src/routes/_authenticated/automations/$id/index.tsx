import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { History, Power, Trash2 } from "lucide-react";
import { eq, useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import {
  ClientCollectionRoute,
  CollectionStatusPage,
} from "#/components/collection/CollectionPage.tsx";
import { Page } from "#/components/Page.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { AutomationStepCard } from "#/components/automations/AutomationStepCard.tsx";
import { TriggerSummary } from "#/components/automations/TriggerSummary.tsx";
import { automationsQueryKey } from "#/lib/automations/api.ts";
import { asAutomationDefinition } from "#/lib/automations/display.ts";
import { automationCollection, prefetchAutomations } from "#/lib/db/automations.ts";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { getQueryClient } from "#/lib/query-client.ts";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const automationBackTo = { to: "/automations" as const, label: "Back to automations" };

export const Route = createFileRoute("/_authenticated/automations/$id/")({
  loader: () => prefetchAutomations(),
  component: AutomationDetailRoute,
});

function AutomationDetailRoute() {
  return (
    <ClientCollectionRoute
      fallback={<CollectionStatusPage backTo={automationBackTo} message="Loading automation…" />}
    >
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
  await getQueryClient().refetchQueries({ queryKey: automationsQueryKey }, { throwOnError: true });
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
  const [failure, setFailure] = useState<{ title: string; error: string } | null>(null);
  const fail = (title: string, error: unknown) =>
    setFailure({ title, error: error instanceof Error ? error.message : "Something went wrong" });

  const runAction = async (
    actionKey: string,
    failureTitle: string,
    action: () => Promise<void>,
  ) => {
    setBusyAction(actionKey);
    setFailure(null);

    try {
      await action();
    } catch (error) {
      fail(failureTitle, error);
    }
    setBusyAction(null);
  };

  const handleToggleEnabled = () => {
    if (!automationPage) {
      return;
    }

    setFailure(null);
    const title = `Could not ${automationPage.enabled ? "disable" : "enable"} the automation`;
    const tx = automationCollection.update(automationPage.id, (draft) => {
      draft.enabled = !draft.enabled;
    });
    void tx.isPersisted.promise.catch((error: unknown) => fail(title, error));
  };

  const handleDelete = () => {
    if (!automationPage) {
      return;
    }

    void runAction("delete", "Could not delete the automation", async () => {
      const tx = automationCollection.delete(automationPage.id);
      await tx.isPersisted.promise;
      await router.navigate({ to: "/automations" });
    });
  };

  const isBusy = busyAction !== null;

  if (!automationPage) {
    return (
      <CollectionStatusPage
        backTo={automationBackTo}
        message={isReady ? "Automation not found." : "Loading automation…"}
      />
    );
  }

  const automation = {
    ...automationPage,
    definition: asAutomationDefinition(automationPage.definition),
  };

  return (
    <Page backTo={automationBackTo}>
      <div className="space-y-6">
        <div className="space-y-2">
          <h1 className="m-0 font-heading text-[clamp(1.5rem,5vw,2.25rem)] font-semibold tracking-tight">
            {automation.name}
          </h1>
          {automation.description ? (
            <p className="m-0 text-sm text-muted-foreground">{automation.description}</p>
          ) : null}
          <p className="m-0 text-xs text-muted-foreground">
            Created {formatEntityDate(automation.createdAt)} · Updated{" "}
            {formatEntityDate(automation.updatedAt)}
          </p>
        </div>

        {failure ? <ErrorAlert {...failure} /> : null}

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
            onClick={() =>
              void runAction("refresh", "Could not refresh the automation", refreshAutomations)
            }
          >
            Refresh
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Trigger</CardTitle>
            <CardDescription>
              <TriggerSummary trigger={automation.definition.trigger} />
            </CardDescription>
          </CardHeader>
        </Card>

        <section className="space-y-3">
          <h2 className="text-base font-medium">Steps</h2>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {automation.definition.steps.map((step) => (
              <li key={step.key}>
                <AutomationStepCard step={step} />
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Page>
  );
}
