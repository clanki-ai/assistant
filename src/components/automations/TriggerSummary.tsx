import { OntologyEntityButton } from "#/components/ontology/OntologyEntityButton.tsx";
import { formatFilterClause, formatTriggerLabel } from "#/lib/automations/display.ts";
import type { AutomationDefinition } from "#/lib/automations/types.ts";

type TriggerSummaryProps = {
  trigger: AutomationDefinition["trigger"];
  className?: string;
  nestedEntityButton?: boolean;
};

export function TriggerSummary({
  trigger,
  className,
  nestedEntityButton = false,
}: TriggerSummaryProps) {
  const filters = trigger.filter?.all;

  return (
    <span className={className}>
      {formatTriggerLabel(trigger.type)} in{" "}
      <OntologyEntityButton name={trigger.entity} nested={nestedEntityButton} />
      {filters && filters.length > 0 ? (
        <> when {filters.map(formatFilterClause).join(" and ")}</>
      ) : null}
    </span>
  );
}
