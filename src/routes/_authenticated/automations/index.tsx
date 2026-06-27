import { ClientOnly, Link, createFileRoute } from "@tanstack/react-router";
import { useLiveQuery } from "@tanstack/react-db";
import { ArrowRight, Workflow } from "lucide-react";

import ExploreShell from "#/components/ExploreShell.tsx";
import { TriggerSummary } from "#/components/automations/TriggerSummary.tsx";
import { asAutomationDefinition } from "#/lib/automations/display.ts";
import { automationCollection, prefetchAutomations } from "#/lib/db/automations.ts";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/automations/")({
  loader: () => prefetchAutomations(),
  component: AutomationsIndexRoute,
});

function AutomationsIndexRoute() {
  return (
    <ClientOnly fallback={<AutomationsIndexFallback />}>
      <AutomationsIndexPage />
    </ClientOnly>
  );
}

function AutomationsIndexFallback() {
  return (
    <ExploreShell>
      <div className="space-y-5">
        <AutomationsIndexHeader />
        <Card>
          <div className="px-5 py-8 text-center text-sm text-muted-foreground">
            Loading automations…
          </div>
        </Card>
      </div>
    </ExploreShell>
  );
}

function AutomationsIndexHeader() {
  return (
    <div className="space-y-2">
      <h1 className="font-heading text-2xl font-semibold tracking-tight">Automations</h1>
      <p className="m-0 text-sm text-muted-foreground">
        Event-driven workflows that react to ontology row changes with agents, row actions, and
        webhooks.
      </p>
    </div>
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
    <ExploreShell>
      <div className="space-y-5">
        <AutomationsIndexHeader />

        {!isReady ? (
          <Card>
            <div className="px-5 py-8 text-center text-sm text-muted-foreground">
              Loading automations…
            </div>
          </Card>
        ) : automations.length === 0 ? (
          <Card>
            <div className="flex flex-col items-center gap-3 px-5 py-8 text-center">
              <Workflow className="size-8 text-muted-foreground" aria-hidden />
              <p className="m-0 text-sm text-muted-foreground">
                No automations yet. Ask chat to create one, or use the API to define triggers and
                steps.
              </p>
              <Link to="/" className={cn(buttonVariants())}>
                Open chat
              </Link>
            </div>
          </Card>
        ) : (
          <ul className="m-0 divide-y divide-border rounded-xl border border-border p-0">
            {automations.map((automation) => (
              <li key={automation.id}>
                <Link
                  to="/automations/$id"
                  params={{ id: String(automation.id) }}
                  className="block px-4 py-4 no-underline transition-colors hover:bg-muted/40"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="m-0 truncate font-heading text-lg font-medium">
                          {automation.name}
                        </h2>
                        <EnabledBadge enabled={automation.enabled} />
                      </div>
                      {automation.description ? (
                        <p className="m-0 text-sm text-muted-foreground">
                          {automation.description}
                        </p>
                      ) : null}
                    </div>
                    <ArrowRight
                      className="mt-1 size-4 shrink-0 text-muted-foreground"
                      aria-hidden
                    />
                  </div>

                  <p className="m-0 mt-2 text-sm text-muted-foreground">
                    <TriggerSummary trigger={automation.definition.trigger} nestedEntityButton />
                  </p>

                  <p className="m-0 mt-2 text-xs text-muted-foreground">
                    {automation.definition.steps.length} step
                    {automation.definition.steps.length === 1 ? "" : "s"}
                    {" · "}Updated {formatEntityDate(automation.updatedAt)}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </ExploreShell>
  );
}

function EnabledBadge({ enabled }: { enabled: boolean }) {
  return (
    <Badge variant={enabled ? "default" : "secondary"}>{enabled ? "Enabled" : "Disabled"}</Badge>
  );
}
