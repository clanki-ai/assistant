import { Link, createFileRoute } from "@tanstack/react-router";

import { preload } from "@clanki/client/cache";
import {
  AUTOMATION_RUN_LABELS,
  automationRunsQuery,
  automationsQuery,
  loadOlderAutomationRuns,
} from "@clanki/client/data/automations";
import { useMutation, useQuery } from "@clanki/client/react";
import { CollectionStatusCard } from "#/components/collection/CollectionPage.tsx";
import { parseAutomationId } from "#/components/automations/automation-id.ts";
import { DataChip } from "#/components/entities/DataChip.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Page } from "#/components/Page.tsx";
import { client, ignoreApiError } from "#/lib/client.ts";
import type {
  AutomationRunStatus,
  AutomationRunSummary,
  RunTrigger as Trigger,
} from "@clanki/contracts/automations/types";
import { toReadableName } from "@clanki/contracts/chats/tool-approval/text";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  const { data: list, error: runsError } = useQuery(
    automationId === null ? null : automationRunsQuery(automationId),
  );
  const older = useMutation(loadOlderAutomationRuns);
  const automation = automations?.find((candidate) => candidate.id === automationId);

  if (!automation) {
    return automationsError ? (
      <Page backTo={automationsBackTo}>
        <ErrorAlert title="Could not load the automation" error={automationsError} />
      </Page>
    ) : (
      <Page backTo={automationsBackTo}>
        <CollectionStatusCard message={automations ? "Automation not found." : "Loading runs…"} />
      </Page>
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

        <ErrorAlert title={`Could not ${list ? "refresh" : "load"} the runs`} error={runsError} />
        {list ? (
          list.rows.length > 0 ? (
            <RunList runs={list.rows} />
          ) : runsError ? null : (
            <Card>
              <CardContent className="py-6 text-sm text-muted-foreground">No runs yet.</CardContent>
            </Card>
          )
        ) : runsError ? null : (
          <CollectionStatusCard message="Loading runs…" />
        )}
        {list?.hasMore ? (
          <div className="flex flex-col items-center gap-3">
            <ErrorAlert title="Could not load more runs" error={older.error} />
            <Button
              variant="outline"
              disabled={older.isPending}
              onClick={() => older.run(automation.id)}
            >
              {older.isPending ? "Loading…" : older.error ? "Try again" : "Load more runs"}
            </Button>
          </div>
        ) : null}
      </div>
    </Page>
  );
}

function RunList({ runs }: { runs: readonly AutomationRunSummary[] }) {
  return (
    <>
      <ul className="m-0 flex list-none flex-col gap-2 p-0 md:hidden">
        {runs.map((run) => (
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
                <TableHead>Started by</TableHead>
                <TableHead>What went wrong</TableHead>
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
                    <RunTrigger trigger={run.trigger} />
                  </TableCell>
                  <TableCell className="min-w-64 text-sm whitespace-normal text-destructive">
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

function RunCard({ run }: { run: AutomationRunSummary }) {
  return (
    <Card size="sm">
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <RunStatusBadge status={run.status} />
          <RunTrigger trigger={run.trigger} />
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

function RunTrigger({ trigger }: { trigger: Trigger }) {
  if (trigger.type === "schedule") {
    return <span>Scheduled for {formatEntityDate(new Date(trigger.scheduledAt))}</span>;
  }
  return (
    <Link
      to="/data/$entity/$rowId"
      params={{ entity: trigger.entity, rowId: String(trigger.rowId) }}
      className="touch-target underline-offset-4 hover:underline"
    >
      <DataChip>
        {toReadableName(trigger.entity)} #{trigger.rowId}
      </DataChip>
    </Link>
  );
}

function RunStatusBadge({ status }: { status: AutomationRunStatus }) {
  const variant =
    status === "success" ? "default" : status === "failed" ? "destructive" : "secondary";

  return <Badge variant={variant}>{AUTOMATION_RUN_LABELS[status]}</Badge>;
}
