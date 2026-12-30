import { useLocalSearchParams } from "expo-router";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { Text, View } from "react-native";

import {
  AUTOMATION_RUN_LABELS,
  automationRunsQuery,
  loadOlderAutomationRuns,
} from "@clanki/client/data/automations";
import { useMutation } from "@clanki/client/react";
import type { AutomationRunSummary, RunTrigger } from "@clanki/contracts/automations/types";
import { getSpokenText } from "@clanki/client/tool-approval/text";
import { toReadableName } from "@clanki/contracts/names";
import type { Inline } from "@clanki/client/tool-approval/types";
import { InlinePieces } from "#/components/approval-blocks.tsx";
import { ItemList } from "#/components/item-list.tsx";
import { MoreFooter } from "#/components/more-footer.tsx";
import { formatTime } from "@clanki/client/format-time";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

const RUN_ICONS: Record<AutomationRunSummary["status"], SymbolViewProps["name"]> = {
  pending: "clock",
  running: "arrow.triangle.2.circlepath",
  success: "checkmark.circle.fill",
  failed: "exclamationmark.circle.fill",
};

function describeTrigger(trigger: RunTrigger): Inline {
  const item = trigger.type === "schedule" ? trigger.each : trigger;
  if (item) {
    return [{ table: `${toReadableName(item.entity)} #${item.rowId}` }];
  }
  return trigger.type === "schedule"
    ? [`Scheduled for ${formatTime(new Date(trigger.scheduledAt))}`]
    : [];
}

export default function AutomationRunsScreen() {
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  const { data: list, error, reload, isReloading } = useScreenQuery(automationRunsQuery(id));
  const older = useMutation(loadOlderAutomationRuns);

  const loadMore = () => {
    // Also while the runs load again, because the list tells only once that its end is reached.
    if (list?.hasMore && !older.isPending) {
      older.run(id);
    }
  };

  return (
    <ItemList
      items={list?.rows}
      getKey={(run) => String(run.id)}
      renderItem={(run) => <Run run={run} />}
      emptyText="No runs yet"
      errorTitle="Could not load the runs"
      error={error}
      isRefreshing={isReloading}
      onRefresh={() => {
        older.reset();
        reload();
      }}
      onEndReached={older.error ? undefined : loadMore}
      footer={
        <MoreFooter
          what="runs"
          isPending={older.isPending}
          error={older.error}
          onRetry={loadMore}
        />
      }
    />
  );
}

function Run({ run }: { run: AutomationRunSummary }) {
  const { status, startedAt, trigger, error } = run;
  const colors = useColors();
  const summary = describeTrigger(trigger);
  const muted = { color: colors.mutedText, fontSize: 15, lineHeight: 20 };
  return (
    <View style={{ flexDirection: "row", gap: 12, paddingVertical: 12, paddingHorizontal: 16 }}>
      <SymbolView
        name={RUN_ICONS[status]}
        size={22}
        tintColor={
          status === "failed" ? colors.error : status === "success" ? colors.text : colors.mutedText
        }
      />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: status === "failed" ? colors.error : colors.text, fontSize: 17 }}>
          {AUTOMATION_RUN_LABELS[status]}
        </Text>
        {startedAt ? <Text style={muted}>Started {formatTime(startedAt)}</Text> : null}
        <Text style={muted} accessibilityLabel={getSpokenText(summary)}>
          <InlinePieces text={summary} />
        </Text>
        {error ? (
          <Text selectable numberOfLines={12} style={{ color: colors.text, fontSize: 15 }}>
            {error}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
