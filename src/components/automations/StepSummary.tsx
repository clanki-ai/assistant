import { OntologyEntityButton } from "#/components/ontology/OntologyEntityButton.tsx";
import { formatStepTypeLabel } from "#/lib/automations/display.ts";
import type { AutomationStep } from "#/lib/automations/types.ts";

type StepSummaryProps = {
  step: AutomationStep;
  className?: string;
};

export function StepSummary({ step, className }: StepSummaryProps) {
  switch (step.type) {
    case "run_agent":
      return <span className={className}>{formatStepTypeLabel(step)}</span>;
    case "insert_row":
      return (
        <span className={className}>
          Insert row into <OntologyEntityButton name={step.entity} />
        </span>
      );
    case "update_row":
      return (
        <span className={className}>
          Update row in <OntologyEntityButton name={step.entity} />
        </span>
      );
    case "upsert_row":
      return (
        <span className={className}>
          Upsert row in <OntologyEntityButton name={step.entity} />
        </span>
      );
    case "webhook":
      return (
        <span className={className}>
          {formatStepTypeLabel(step)} ({step.method})
        </span>
      );
    default: {
      const unreachable: never = step;
      return unreachable;
    }
  }
}
