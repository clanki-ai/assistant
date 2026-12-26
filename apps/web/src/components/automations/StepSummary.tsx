import { EntityButton } from "#/components/entities/EntityButton.tsx";
import { formatStepTypeLabel } from "#/lib/automations/display.ts";
import type { AutomationStep } from "@clanki/contracts/automations/types";

type StepSummaryProps = {
  step: AutomationStep;
};

export function StepSummary({ step }: StepSummaryProps) {
  switch (step.type) {
    case "run_agent":
      return <span>{formatStepTypeLabel(step)}</span>;
    case "insert_row":
      return (
        <span>
          Insert row into <EntityButton name={step.entity} />
        </span>
      );
    case "update_row":
      return (
        <span>
          Update row in <EntityButton name={step.entity} />
        </span>
      );
    case "upsert_row":
      return (
        <span>
          Upsert row in <EntityButton name={step.entity} />
        </span>
      );
    case "webhook":
      return (
        <span>
          {formatStepTypeLabel(step)} ({step.method})
        </span>
      );
    default: {
      const unreachable: never = step;
      return unreachable;
    }
  }
}
