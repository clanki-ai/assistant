import { ClientOnly, Link, createFileRoute } from "@tanstack/react-router";
import { eq, useLiveQuery } from "@tanstack/react-db";

import ExploreShell from "#/components/ExploreShell.tsx";
import { OntologyEntityButton } from "#/components/ontology/OntologyEntityButton.tsx";
import { asOntologyEvent, formatRunStatusLabel } from "#/lib/automations/display.ts";
import { getAutomationRunsCollection, prefetchAutomationRuns } from "#/lib/db/automation-runs.ts";
import { automationCollection, prefetchAutomations } from "#/lib/db/automations.ts";
import type { AutomationRunStatus } from "#/lib/automations/types.ts";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const Route = createFileRoute("/_authenticated/automations/$id/runs")({
  loader: async ({ params }) => {
    const automationId = parseAutomationId(params.id);
    await Promise.all([
      prefetchAutomations(),
      automationId === null ? Promise.resolve() : prefetchAutomationRuns(automationId),
    ]);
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

function AutomationRunsRoute() {
  return (
    <ClientOnly fallback={<AutomationRunsFallback />}>
      <AutomationRunsPage />
    </ClientOnly>
  );
}

function AutomationRunsFallback() {
  return (
    <ExploreShell backTo={{ to: "/automations", label: "Back to automations" }}>
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          Loading runs…
        </CardContent>
      </Card>
    </ExploreShell>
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
      return <AutomationRunsFallback />;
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

  const runs = runPages.map((run) => ({
    ...run,
    triggerSnapshot: asOntologyEvent(run.triggerSnapshot),
  }));

  return (
    <ExploreShell
      backTo={{
        to: "/automations/$id",
        params: { id: String(automation.id) },
        label: `Back to ${automation.name}`,
      }}
    >
      <div className="space-y-5">
        <div className="space-y-1">
          <h1 className="m-0 font-heading text-[clamp(1.5rem,5vw,2.25rem)] font-semibold tracking-tight">
            Recent runs
          </h1>
          <p className="m-0 text-sm text-muted-foreground">{automation.name}</p>
        </div>

        {!runsReady ? (
          <Card>
            <CardContent className="py-6 text-sm text-muted-foreground">Loading runs…</CardContent>
          </Card>
        ) : runs.length === 0 ? (
          <Card>
            <CardContent className="py-6 text-sm text-muted-foreground">
              No runs yet. Runs appear when a matching row event triggers this automation.
            </CardContent>
          </Card>
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Status</TableHead>
                    <TableHead>Started</TableHead>
                    <TableHead>Finished</TableHead>
                    <TableHead>Trigger row</TableHead>
                    <TableHead>Error</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {runs.map((run) => (
                    <TableRow key={run.id}>
                      <TableCell>
                        <RunStatusBadge status={run.status} />
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        {run.startedAt ? formatEntityDate(run.startedAt) : "—"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        {run.finishedAt ? formatEntityDate(run.finishedAt) : "—"}
                      </TableCell>
                      <TableCell className="text-sm">
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                          <OntologyEntityButton name={run.triggerSnapshot.entity} />
                          <Link
                            to="/entities/$entity/$rowId"
                            params={{
                              entity: run.triggerSnapshot.entity,
                              rowId: String(run.triggerSnapshot.rowId),
                            }}
                            className="font-mono text-muted-foreground underline-offset-4 hover:underline"
                          >
                            #{run.triggerSnapshot.rowId}
                          </Link>
                        </span>
                      </TableCell>
                      <TableCell className="max-w-[16rem] truncate text-sm text-destructive">
                        {run.error ?? "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
        )}
      </div>
    </ExploreShell>
  );
}

function RunStatusBadge({ status }: { status: AutomationRunStatus }) {
  const variant =
    status === "success"
      ? "default"
      : status === "failed"
        ? "destructive"
        : status === "running" || status === "pending"
          ? "secondary"
          : "outline";

  return <Badge variant={variant}>{formatRunStatusLabel(status)}</Badge>;
}
