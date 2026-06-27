import { Link, createFileRoute } from "@tanstack/react-router";

import ExploreShell from "#/components/ExploreShell.tsx";
import { OntologyEntityButton } from "#/components/ontology/OntologyEntityButton.tsx";
import { asOntologyEvent, formatRunStatusLabel } from "#/lib/automations/display.ts";
import { loadAutomationRuns } from "#/lib/automations/explore.functions.ts";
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
  loader: ({ params }) => loadAutomationRuns({ data: { id: params.id } }),
  component: AutomationRunsPage,
});

function AutomationRunsPage() {
  const { automation, runs: runPages } = Route.useLoaderData();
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

        {runs.length === 0 ? (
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
