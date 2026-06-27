import { ClientOnly, Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { History, Power, Trash2 } from "lucide-react";
import { eq, useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import ExploreShell from "#/components/ExploreShell.tsx";
import { AutomationStepCard } from "#/components/automations/AutomationStepCard.tsx";
import { TriggerSummary } from "#/components/automations/TriggerSummary.tsx";
import { automationsQueryKey } from "#/lib/automations/api.ts";
import { asAutomationDefinition } from "#/lib/automations/display.ts";
import { automationCollection, prefetchAutomations } from "#/lib/db/automations.ts";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { getQueryClient } from "#/lib/query-client.ts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/automations/$id/")({
  loader: () => prefetchAutomations(),
  component: AutomationDetailRoute,
});

function AutomationDetailRoute() {
  return (
    <ClientOnly fallback={<AutomationDetailFallback />}>
      <AutomationDetailPage />
    </ClientOnly>
  );
}

function AutomationDetailFallback() {
  return (
    <ExploreShell backTo={{ to: "/automations", label: "Back to automations" }}>
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          Loading automation…
        </CardContent>
      </Card>
    </ExploreShell>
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
      return (
        <ExploreShell backTo={{ to: "/automations", label: "Back to automations" }}>
          <Card>
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              Loading automation…
            </CardContent>
          </Card>
        </ExploreShell>
      );
    }

    return (
      <ExploreShell backTo={{ to: "/automations", label: "Back to automations" }}>
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            Automation not found.
          </CardContent>
        </Card>
      </ExploreShell>
    );
  }

  const automation = {
    ...automationPage,
    definition: asAutomationDefinition(automationPage.definition),
  };

  return (
    <ExploreShell backTo={{ to: "/automations", label: "Back to automations" }}>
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

        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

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
    </ExploreShell>
  );
}
