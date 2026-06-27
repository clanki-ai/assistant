import { Bot, Filter, Globe, Pencil, Plus, Replace, type LucideIcon } from "lucide-react";

import { StepSummary } from "#/components/automations/StepSummary.tsx";
import {
  formatAgentContextSummary,
  formatWhenCondition,
  getStepFieldMappingGroups,
  STEP_VISUAL_STYLES,
  type StepFieldMappingGroup,
} from "#/lib/automations/display.ts";
import type { AutomationStep } from "#/lib/automations/types.ts";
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
};

type AutomationStepCardProps = {
  step: AutomationStep;
};

export function AutomationStepCard({ step }: AutomationStepCardProps) {
  const visual = STEP_VISUAL_STYLES[step.type];
  const Icon = STEP_ICONS[step.type];
  const fieldGroups = getStepFieldMappingGroups(step);

  return (
    <Card size="sm">
      <CardContent className="py-4">
        <div className="flex gap-3">
          <div
            className={cn(
              "flex size-10 shrink-0 items-center justify-center rounded-full ring-1 ring-inset",
              visual.iconClassName,
            )}
            aria-hidden
          >
            <Icon className="size-4" />
          </div>

          <div className="min-w-0 flex-1 space-y-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <h3 className={cn("m-0 text-sm font-semibold", visual.accentClassName)}>
                  <StepSummary step={step} />
                </h3>
                <span className="font-mono text-xs text-muted-foreground">{step.key}</span>
              </div>
            </div>

            {step.when ? <WhenCondition condition={step.when} /> : null}

            {step.type === "run_agent" ? <RunAgentStepDetails step={step} /> : null}

            {step.type === "update_row" ? (
              <p className="m-0 text-xs text-muted-foreground">
                Row id{" "}
                <span className="font-mono text-foreground">
                  {typeof step.rowId === "number" ? step.rowId : step.rowId}
                </span>
              </p>
            ) : null}

            {fieldGroups.length > 0 ? (
              <div className="space-y-3">
                {fieldGroups.map((group) => (
                  <FieldMappingTable key={group.title} group={group} />
                ))}
              </div>
            ) : null}

            {step.type === "webhook" ? (
              <p className="m-0 break-all font-mono text-xs text-muted-foreground">{step.url}</p>
            ) : null}
          </div>
        </div>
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

function FieldMappingTable({ group }: { group: StepFieldMappingGroup }) {
  if (group.mappings.length === 0) {
    return null;
  }

  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <div className="border-b border-border bg-muted/40 px-3 py-1.5 text-xs font-medium text-muted-foreground">
        {group.title}
      </div>
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="h-8 w-[38%] px-3 text-xs">Column</TableHead>
            <TableHead className="h-8 px-3 text-xs">Value</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {group.mappings.map((mapping) => (
            <TableRow key={`${group.title}-${mapping.field}`}>
              <TableCell className="px-3 py-2 align-top font-mono text-xs text-foreground">
                {mapping.field}
              </TableCell>
              <TableCell className="px-3 py-2 align-top font-mono text-xs break-all text-muted-foreground">
                {mapping.value}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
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
      {formatAgentContextSummary(step.context) ? (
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
