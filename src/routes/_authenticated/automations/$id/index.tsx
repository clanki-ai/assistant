import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { Power, Trash2 } from "lucide-react";
import { useState } from "react";

import ExploreShell from "#/components/ExploreShell.tsx";
import { deleteAutomation, updateAutomation } from "#/lib/automations/client.ts";
import {
  asAutomationDefinition,
  asOntologyEvent,
  formatRunStatusLabel,
  formatStepDetailLines,
  formatStepSummary,
  formatStepTypeLabel,
  formatTriggerSummary,
} from "#/lib/automations/display.ts";
import { loadAutomationDetail } from "#/lib/automations/explore.functions.ts";
import type { AutomationRunStatus, AutomationStep } from "#/lib/automations/types.ts";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const Route = createFileRoute("/_authenticated/automations/$id/")({
  loader: ({ params }) => loadAutomationDetail({ data: { id: params.id } }),
  component: AutomationDetailPage,
});

function AutomationDetailPage() {
  const router = useRouter();
  const { automation: automationPage, runs: runPages } = Route.useLoaderData();
  const automation = {
    ...automationPage,
    definition: asAutomationDefinition(automationPage.definition),
  };
  const runs = runPages.map((run) => ({
    ...run,
    triggerSnapshot: asOntologyEvent(run.triggerSnapshot),
  }));
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = async () => {
    await router.invalidate();
  };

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
    void runAction("toggle", async () => {
      await updateAutomation(automation.id, { enabled: !automation.enabled });
      await reload();
    });
  };

  const handleDelete = () => {
    void runAction("delete", async () => {
      await deleteAutomation(automation.id);
      await router.navigate({ to: "/automations" });
    });
  };

  const isBusy = busyAction !== null;

  return (
    <ExploreShell backTo={{ to: "/automations", label: "Back to automations" }}>
      <div className="space-y-6">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="m-0 font-heading text-[clamp(1.5rem,5vw,2.25rem)] font-semibold tracking-tight">
              {automation.name}
            </h1>
            <EnabledBadge enabled={automation.enabled} />
          </div>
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
            variant="outline"
            size="sm"
            disabled={isBusy}
            onClick={handleToggleEnabled}
          >
            <Power className="size-4" aria-hidden />
            {busyAction === "toggle" ? "Saving…" : automation.enabled ? "Disable" : "Enable"}
          </Button>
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
            onClick={() => void reload()}
          >
            Refresh
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Trigger</CardTitle>
            <CardDescription>{formatTriggerSummary(automation.definition.trigger)}</CardDescription>
          </CardHeader>
          <CardContent>
            <Link
              to="/entities/$entity"
              params={{ entity: automation.definition.trigger.entity }}
              className="text-sm font-medium underline-offset-4 hover:underline"
            >
              View {automation.definition.trigger.entity} rows
            </Link>
          </CardContent>
        </Card>

        <section className="space-y-3">
          <h2 className="text-base font-medium">Steps</h2>
          <ol className="m-0 flex list-none flex-col gap-2 p-0">
            {automation.definition.steps.map((step, index) => (
              <li key={step.key}>
                <Card size="sm">
                  <CardContent className="py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-muted-foreground">
                        {index + 1}.
                      </span>
                      <Badge variant="outline">{formatStepTypeLabel(step)}</Badge>
                      <p className="m-0 text-sm font-medium">{formatStepSummary(step)}</p>
                    </div>
                    <p className="m-0 mt-1 font-mono text-xs text-muted-foreground">
                      Step key: {step.key}
                    </p>
                    {step.when ? (
                      <p className="m-0 mt-1 text-xs text-muted-foreground">
                        When {step.when.path} {step.when.op}
                        {step.when.value !== undefined ? ` ${JSON.stringify(step.when.value)}` : ""}
                      </p>
                    ) : null}
                    {step.type !== "run_agent"
                      ? formatStepDetailLines(step).map((line) => (
                          <p key={line} className="m-0 mt-1 text-xs text-muted-foreground">
                            {line}
                          </p>
                        ))
                      : null}
                    {step.type === "run_agent" ? <RunAgentStepDetails step={step} /> : null}
                  </CardContent>
                </Card>
              </li>
            ))}
          </ol>
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-medium">Recent runs</h2>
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
                        <TableCell className="font-mono text-sm">
                          {run.triggerSnapshot.entity} #{run.triggerSnapshot.rowId}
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
        </section>
      </div>
    </ExploreShell>
  );
}

function RunAgentStepDetails({ step }: { step: Extract<AutomationStep, { type: "run_agent" }> }) {
  return (
    <div className="mt-3 space-y-3">
      <div className="space-y-1">
        <p className="m-0 text-xs font-medium text-muted-foreground">Prompt</p>
        <pre className="m-0 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 font-sans text-sm text-muted-foreground">
          {step.prompt}
        </pre>
      </div>
      {step.outputSchema ? (
        <div className="space-y-1">
          <p className="m-0 text-xs font-medium text-muted-foreground">Output schema</p>
          <pre className="m-0 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 font-mono text-xs text-muted-foreground">
            {JSON.stringify(step.outputSchema, null, 2)}
          </pre>
        </div>
      ) : null}
      {step.tools && step.tools.length > 0 ? (
        <p className="m-0 text-xs text-muted-foreground">Tools: {step.tools.join(", ")}</p>
      ) : null}
    </div>
  );
}

function EnabledBadge({ enabled }: { enabled: boolean }) {
  return (
    <Badge variant={enabled ? "default" : "secondary"}>{enabled ? "Enabled" : "Disabled"}</Badge>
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
