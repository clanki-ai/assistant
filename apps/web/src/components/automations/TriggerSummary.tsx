import { EntityButton } from "#/components/entities/EntityButton.tsx";
import { formatFilterClause, formatTriggerLabel } from "#/lib/automations/display.ts";
import type { AutomationDefinition } from "@clanki/contracts/automations/types";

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
      <EntityButton name={trigger.entity} nested={nestedEntityButton} />
      {filters && filters.length > 0 ? (
        <> when {filters.map((filter) => formatFilterClause(filter)).join(" and ")}</>
      ) : null}
    </span>
  );
}
