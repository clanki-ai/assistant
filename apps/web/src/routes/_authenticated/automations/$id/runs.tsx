import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute, ClientOnly } from "@tanstack/react-router";
import { eq, useLiveQuery } from "@tanstack/react-db";

import {
  CollectionStatusPage,
  CollectionStatusCard,
} from "#/components/collection/CollectionPage.tsx";
import { parseAutomationId } from "#/components/automations/automation-id.ts";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Page } from "#/components/Page.tsx";
import { EntityButton } from "#/components/entities/EntityButton.tsx";
import { automationRunsQueryOptions } from "#/lib/automations/api.ts";
import { formatRunStatusLabel } from "#/lib/automations/display.ts";
import { getAutomationRunsCollection, prefetchAutomationRuns } from "#/lib/db/automation-runs.ts";
import { automationCollection, prefetchAutomations } from "#/lib/db/automations.ts";
import type { AutomationRunStatus } from "@clanki/contracts/automations/types";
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
      prefetchAutomations(),
      automationId === null ? Promise.resolve() : prefetchAutomationRuns(automationId),
    ]);
  },
  component: AutomationRunsRoute,
});

function AutomationRunsRoute() {
  return (
    <ClientOnly
      fallback={<CollectionStatusPage backTo={automationsBackTo} message="Loading runs…" />}
    >
      <AutomationRunsPage />
    </ClientOnly>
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
  const { data: runs, isReady: runsReady } = useLiveQuery(
    (q) => q.from({ run: runsCollection }).orderBy(({ run }) => run.id, "desc"),
    [runsCollection],
  );
  // The collection keeps the runs it had when loading them again fails, and does not say so.
  const { error: runsError } = useQuery(automationRunsQueryOptions(automationId ?? -1));

  if (!automation) {
    return (
      <CollectionStatusPage
        backTo={automationsBackTo}
        message={automationReady ? "Automation not found." : "Loading runs…"}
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

        <ErrorAlert title="Could not load the runs" error={runsError} />

        {runsReady ? (
          runs.length === 0 ? (
            runsError ? null : (
              <Card>
                <CardContent className="py-6 text-sm text-muted-foreground">
                  No runs yet. Runs appear when a matching row event triggers this automation.
                </CardContent>
              </Card>
            )
          ) : (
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
          )
        ) : (
          <CollectionStatusCard message="Loading runs…" />
        )}
      </div>
    </Page>
  );
}

/** A run on a screen that is too narrow for the table. */
function RunCard({
  run,
}: {
  run: {
    status: AutomationRunStatus;
    triggerSnapshot: OntologyEvent;
    startedAt: Date | null;
    finishedAt: Date | null;
    error: string | null;
  };
}) {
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
