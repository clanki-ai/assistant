import { Link, createFileRoute } from "@tanstack/react-router";

import { preload } from "@clanki/client/cache";
import { automationRunsQuery, automationsQuery } from "@clanki/client/data/automations";
import { useQuery } from "@clanki/client/react";
import {
  CollectionStatusPage,
  CollectionStatusCard,
} from "#/components/collection/CollectionPage.tsx";
import { parseAutomationId } from "#/components/automations/automation-id.ts";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Page } from "#/components/Page.tsx";
import { EntityButton } from "#/components/entities/EntityButton.tsx";
import { ignoreApiError } from "#/lib/api/client.ts";
import { formatRunStatusLabel } from "#/lib/automations/display.ts";
import { client } from "#/lib/client.ts";
import type { AutomationRunRecord, AutomationRunStatus } from "@clanki/contracts/automations/types";
import type { OntologyEvent } from "@clanki/contracts/ontology/types";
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

const automationsBackTo = { to: "/automations" as const, label: "Back to automations" };

export const Route = createFileRoute("/_authenticated/automations/$id/runs")({
  loader: async ({ params }) => {
    const automationId = parseAutomationId(params.id);
    await Promise.all([
      client.run(preload(automationsQuery())),
      automationId === null
        ? null
        : client
            .run(preload(automationRunsQuery(automationId)))
            .catch(ignoreApiError("automation_not_found")),
    ]);
  },
  component: AutomationRunsPage,
});

function AutomationRunsPage() {
  const { id } = Route.useParams();
  const automationId = parseAutomationId(id);
  const { data: automations, error: automationsError } = useQuery(automationsQuery());
  const { data: runs, error: runsError } = useQuery(
    automationId === null ? null : automationRunsQuery(automationId),
  );
  const automation = automations?.find((candidate) => candidate.id === automationId);

  if (!automation) {
    return automationsError ? (
      <Page backTo={automationsBackTo}>
        <ErrorAlert title="Could not load the automation" error={automationsError} />
      </Page>
    ) : (
      <CollectionStatusPage
        backTo={automationsBackTo}
        message={automations ? "Automation not found." : "Loading runs…"}
      />
    );
  }

  return (
    <Page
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

        <ErrorAlert title={`Could not ${runs ? "refresh" : "load"} the runs`} error={runsError} />
        {runs ? (
          runs.length > 0 ? (
            <RunList runs={runs} />
          ) : runsError ? null : (
            <Card>
              <CardContent className="py-6 text-sm text-muted-foreground">
                No runs yet. Runs appear when a matching row event triggers this automation.
              </CardContent>
            </Card>
          )
        ) : runsError ? null : (
          <CollectionStatusCard message="Loading runs…" />
        )}
      </div>
    </Page>
  );
}

function RunList({ runs }: { runs: readonly AutomationRunRecord[] }) {
  const newestFirst = runs.toSorted((a, b) => b.id - a.id);

  return (
    <>
      <ul className="m-0 flex list-none flex-col gap-2 p-0 md:hidden">
        {newestFirst.map((run) => (
          <li key={run.id}>
            <RunCard run={run} />
          </li>
        ))}
      </ul>
      <Card className="hidden overflow-hidden md:block">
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
              {newestFirst.map((run) => (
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
                    <TriggerRow event={run.triggerSnapshot} />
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
    </>
  );
}

/** A run on a screen that is too narrow for the table. */
function RunCard({ run }: { run: AutomationRunRecord }) {
  return (
    <Card size="sm">
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <RunStatusBadge status={run.status} />
          <TriggerRow event={run.triggerSnapshot} />
        </div>
        <p className="m-0 text-xs text-muted-foreground">
          {run.startedAt ? `Started ${formatEntityDate(run.startedAt)}` : "Not started"}
          {run.finishedAt ? ` · Finished ${formatEntityDate(run.finishedAt)}` : ""}
        </p>
        {run.error ? <p className="m-0 text-sm text-destructive">{run.error}</p> : null}
      </CardContent>
    </Card>
  );
}

function TriggerRow({ event }: { event: OntologyEvent }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <EntityButton name={event.entity} />
      <Link
        to="/entities/$entity/$rowId"
        params={{
          entity: event.entity,
          rowId: String(event.rowId),
        }}
        className="touch-target font-mono text-muted-foreground underline-offset-4 hover:underline"
      >
        #{event.rowId}
      </Link>
    </span>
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
