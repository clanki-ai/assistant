import { useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import { automationRunsQuery, reloadAutomationRuns } from "@clanki/client/data/automations";
import { useMutation } from "@clanki/client/react";
import type {
  AutomationRunRecord,
  AutomationRunStatus,
  TriggerEvent,
} from "@clanki/contracts/automations/types";
import { ItemList } from "#/components/item-list.tsx";
import { formatTime } from "#/lib/format-time.ts";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

const STATUS_LABELS: Record<AutomationRunStatus, string> = {
  pending: "Waiting to start",
  running: "Running",
  success: "Succeeded",
  failed: "Failed",
};

const describeEvent = (event: TriggerEvent) =>
  event.type === "schedule"
    ? `Scheduled for ${formatTime(new Date(event.scheduledAt))}`
    : `${event.entity} #${event.rowId}`;

export default function AutomationRunsScreen() {
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  const { data: runs, error } = useScreenQuery(automationRunsQuery(id));
  const refresh = useMutation(reloadAutomationRuns);

  return (
    <ItemList
      items={runs?.toReversed()}
      getKey={(run) => String(run.id)}
      renderItem={(run) => <Run run={run} />}
      emptyText="No runs yet"
      errorTitle="Could not load the runs"
      error={error}
      isRefreshing={refresh.isPending}
      onRefresh={() => refresh.run(id)}
    />
  );
}

function Run({ run }: { run: AutomationRunRecord }) {
  const { status, startedAt, triggerSnapshot, error } = run;
  const colors = useColors();
  const muted = { color: colors.mutedText, fontSize: 15 };
  return (
    <View style={{ paddingVertical: 14, paddingHorizontal: 20, gap: 2 }}>
      <Text style={{ color: status === "failed" ? colors.error : colors.text, fontSize: 17 }}>
        {STATUS_LABELS[status]}
      </Text>
      {startedAt ? <Text style={muted}>Started {formatTime(startedAt)}</Text> : null}
      <Text style={muted}>{describeEvent(triggerSnapshot)}</Text>
      {error ? (
        <Text selectable numberOfLines={12} style={{ color: colors.text, fontSize: 15 }}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}
