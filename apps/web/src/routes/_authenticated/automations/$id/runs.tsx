import { Link, createFileRoute } from "@tanstack/react-router";

import { preload } from "@clanki/client/cache";
import {
  AUTOMATION_RUN_LABELS,
  automationRunsQuery,
  automationsQuery,
  loadOlderAutomationRuns,
} from "@clanki/client/data/automations";
import { preloadRowNames } from "@clanki/client/data/entities";
import { useMutation, useQuery } from "@clanki/client/react";
import { CollectionStatusCard } from "#/components/collection/CollectionPage.tsx";
import { parseAutomationId } from "#/components/automations/automation-id.ts";
import { LinkedRowName } from "#/components/entities/RowValue.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Page, PageTitle } from "#/components/Page.tsx";
import { client, ignoreApiError } from "#/lib/client.ts";
import type {
  AutomationRunStatus,
  AutomationRunSummary,
  RunTrigger as Trigger,
} from "@clanki/contracts/automations/types";
import { toReadableName } from "@clanki/contracts/names";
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

const automationsBackTo = { to: "/automations" as const, label: "Automations" };

export const Route = createFileRoute("/_authenticated/automations/$id/runs")({
  loader: async ({ params }) => {
    const automationId = parseAutomationId(params.id);
    await Promise.all([
      client.run(preload(automationsQuery())).then((automations) => {
        const definition = automations.find(({ id }) => id === automationId)?.definition;
        if (!definition) {
          return null;
        }
        const { trigger, forEach } = definition;
        const rows = trigger.type === "schedule" ? forEach : trigger;
        return rows ? client.run(preloadRowNames([rows.entity])) : null;
      }),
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
        label: automation.name,
      }}
    >
      <div className="space-y-5">
        <div className="space-y-1">
          <PageTitle>Recent runs</PageTitle>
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
      <Card className="hidden overflow-hidden py-0 md:block">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Status</TableHead>
                <TableHead>Started</TableHead>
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
                    <FinishTime run={run} />
                  </TableCell>
                  <TableCell className="text-sm">
                    <RunTrigger trigger={run.trigger} />
                  </TableCell>
                  <TableCell className="min-w-64 text-sm whitespace-normal">{run.error}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>
    </>
  );
}

/** Most runs end in the minute that they started in, and then it says nothing new. */
function FinishTime({ run: { startedAt, finishedAt } }: { run: AutomationRunSummary }) {
  const start = startedAt && formatEntityDate(startedAt);
  const finish = finishedAt && formatEntityDate(finishedAt);
  return finish === null || finish === start ? null : (
    <span className="block text-xs text-muted-foreground">Finished {finish}</span>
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
        {run.error ? <p className="m-0 text-sm">{run.error}</p> : null}
      </CardContent>
    </Card>
  );
}

function RunTrigger({ trigger }: { trigger: Trigger }) {
  const item = trigger.type === "schedule" ? trigger.each : trigger;
  if (item) {
    return (
      <Link
        to="/data/$entity/$rowId"
        params={{ entity: item.entity, rowId: String(item.rowId) }}
        className="touch-target underline decoration-ring underline-offset-4 hover:decoration-foreground"
      >
        <LinkedRowName
          entity={item.entity}
          rowId={item.rowId}
          fallback={`${toReadableName(item.entity)} #${item.rowId}`}
        />
      </Link>
    );
  }
  return trigger.type === "schedule" ? (
    <span>Scheduled for {formatEntityDate(new Date(trigger.scheduledAt))}</span>
  ) : null;
}

function RunStatusBadge({ status }: { status: AutomationRunStatus }) {
  const variant =
    status === "success" ? "success" : status === "failed" ? "destructive" : "secondary";

  return <Badge variant={variant}>{AUTOMATION_RUN_LABELS[status]}</Badge>;
}
