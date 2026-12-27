import {
  Bell,
  Bot,
  Filter,
  Globe,
  Pencil,
  Plug,
  Plus,
  Replace,
  type LucideIcon,
} from "lucide-react";

import { mcpServersQuery } from "@clanki/client/data/mcp-servers";
import { useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { StepSummary } from "#/components/automations/StepSummary.tsx";
import {
  formatAgentContextSummary,
  formatWhenCondition,
  STEP_VISUAL_STYLES,
} from "#/lib/automations/display.ts";
import { listInputValues } from "@clanki/contracts/automations/tool-input";
import type { AutomationStep, CallToolStep } from "@clanki/contracts/automations/types";
import type { RowValues } from "@clanki/contracts/ontology/types";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

const STEP_ICONS: Record<AutomationStep["type"], LucideIcon> = {
  run_agent: Bot,
  insert_row: Plus,
  update_row: Pencil,
  upsert_row: Replace,
  webhook: Globe,
  send_notification: Bell,
  call_tool: Plug,
};

type AutomationStepCardProps = {
  step: AutomationStep;
};

export function AutomationStepCard({ step }: AutomationStepCardProps) {
  const visual = STEP_VISUAL_STYLES[step.type];
  const Icon = STEP_ICONS[step.type];

  return (
    <Card size="sm">
      <CardContent className="space-y-3 py-4">
        <div className="flex items-start gap-3">
          <div
            className={cn(
              "flex size-10 shrink-0 items-center justify-center rounded-full ring-1 ring-inset",
              visual.iconClassName,
            )}
            aria-hidden
          >
            <Icon className="size-4" />
          </div>

          <div className="min-w-0 flex-1 space-y-0.5">
            <h3 className={cn("m-0 text-sm font-semibold", visual.accentClassName)}>
              <StepSummary step={step} />
            </h3>
            <p className="m-0 font-mono text-xs text-muted-foreground">{step.key}</p>
          </div>
        </div>

        {step.when ? <WhenCondition condition={step.when} /> : null}

        {step.type === "run_agent" ? <RunAgentStepDetails step={step} /> : null}

        {step.type === "update_row" ? (
          <p className="m-0 text-xs text-muted-foreground">
            Row id <span className="font-mono text-foreground">{step.rowId}</span>
          </p>
        ) : null}

        {step.type === "upsert_row" ? (
          <FieldMappingTable title="Match on" values={step.matchOn} />
        ) : null}
        {"values" in step ? <FieldMappingTable title="Set values" values={step.values} /> : null}

        {step.type === "webhook" ? (
          <p className="m-0 break-all font-mono text-xs text-muted-foreground">{step.url}</p>
        ) : null}

        {step.type === "send_notification" ? <NotificationDetails step={step} /> : null}
        {step.type === "call_tool" ? <CallToolStepDetails step={step} /> : null}
      </CardContent>
    </Card>
  );
}

function WhenCondition({ condition }: { condition: NonNullable<AutomationStep["when"]> }) {
  return (
    <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-amber-900 dark:text-amber-100">
        <Filter className="size-3.5 shrink-0" aria-hidden />
        When
      </div>
      <p className="m-0 mt-1.5 font-mono text-xs leading-relaxed text-amber-950/90 dark:text-amber-50/90">
        {formatWhenCondition(condition)}
      </p>
    </div>
  );
}

function CallToolStepDetails({ step }: { step: CallToolStep }) {
  const { data: servers, error } = useQuery(mcpServersQuery());
  const server = servers?.find(({ id }) => id === step.serverId);
  const input = listInputValues(step.input).map(({ name, value }) => [name, value] as const);

  return (
    <div className="space-y-3">
      <ErrorAlert title="Could not load the connected servers" error={error} />
      {server ? (
        <p className="m-0 text-xs text-muted-foreground">
          Sends this to <span className="text-foreground">{server.name}</span> at{" "}
          <span className="font-mono text-foreground">{server.host}</span>
        </p>
      ) : servers ? (
        <p className="m-0 text-xs text-destructive">
          The server of this tool is not connected any more, so this step fails.
        </p>
      ) : null}
      <FieldMappingTable title="Input" name="Field" values={Object.fromEntries(input)} />
    </div>
  );
}

function FieldMappingTable({
  title,
  name = "Column",
  values,
}: {
  title: string;
  name?: string;
  values: RowValues;
}) {
  const fields = Object.entries(values);
  if (fields.length === 0) {
    return null;
  }

  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <div className="border-b border-border bg-muted/40 px-3 py-1.5 text-xs font-medium text-muted-foreground">
        {title}
      </div>
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="h-8 w-[38%] px-3 text-xs">{name}</TableHead>
            <TableHead className="h-8 px-3 text-xs">Value</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {fields.map(([field, value]) => (
            <TableRow key={field}>
              <TableCell className="px-3 py-2 align-top font-mono text-xs whitespace-normal text-foreground md:whitespace-nowrap">
                {field}
              </TableCell>
              <TableCell className="px-3 py-2 align-top font-mono text-xs whitespace-normal text-muted-foreground md:whitespace-nowrap md:break-all">
                {String(value)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function NotificationDetails({
  step,
}: {
  step: Extract<AutomationStep, { type: "send_notification" }>;
}) {
  return (
    <div className="space-y-2">
      <div className="space-y-1 rounded-lg bg-muted p-3 text-sm break-words whitespace-pre-wrap">
        {step.title ? <p className="m-0 font-medium">{step.title}</p> : null}
        <p className="m-0 text-muted-foreground">{step.message}</p>
      </div>
      <p className="m-0 text-xs text-muted-foreground">
        Goes to every phone with “Notify this phone” turned on in the settings of the app.
      </p>
    </div>
  );
}

function RunAgentStepDetails({ step }: { step: Extract<AutomationStep, { type: "run_agent" }> }) {
  return (
    <div className="space-y-3">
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
      {step.context.length > 0 ? (
        <div className="space-y-1">
          <p className="m-0 text-xs font-medium text-muted-foreground">Context</p>
          <p className="m-0 text-xs text-muted-foreground">
            {formatAgentContextSummary(step.context)}
          </p>
        </div>
      ) : null}
    </div>
  );
}
