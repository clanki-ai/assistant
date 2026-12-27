import { EntityButton } from "#/components/entities/EntityButton.tsx";
import { formatFilterClause, TRIGGER_LABELS } from "#/lib/automations/display.ts";
import { describeSchedule } from "@clanki/contracts/automations/schedule";
import type { AutomationDefinition } from "@clanki/contracts/automations/types";

type TriggerSummaryProps = {
  trigger: AutomationDefinition["trigger"];
  nestedEntityButton?: boolean;
};

export function TriggerSummary({ trigger, nestedEntityButton = false }: TriggerSummaryProps) {
  if (trigger.type === "schedule") {
    return <span>{describeSchedule(trigger)}</span>;
  }
  const filters = trigger.filter?.all;

  return (
    <span>
      {TRIGGER_LABELS[trigger.type]} in{" "}
      <EntityButton name={trigger.entity} nested={nestedEntityButton} />
      {filters && filters.length > 0 ? (
        <> when {filters.map((filter) => formatFilterClause(filter)).join(" and ")}</>
      ) : null}
    </span>
  );
}
