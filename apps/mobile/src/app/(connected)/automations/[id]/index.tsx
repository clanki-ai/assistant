import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, View } from "react-native";

import {
  automationsQuery,
  deleteAutomation,
  updateAutomation,
} from "@clanki/client/data/automations";
import { mcpServersQuery } from "@clanki/client/data/mcp-servers";
import { useMutation } from "@clanki/client/react";
import type { AutomationRecord } from "@clanki/contracts/automations/types";
import { callsTool, describeDefinition } from "@clanki/client/tool-approval/automation";
import { ApprovalBlocks } from "#/components/approval-blocks.tsx";
import { BodyText } from "#/components/body-text.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { PageTitle } from "#/components/page-title.tsx";
import { Page } from "#/components/page.tsx";
import { ActionRow, RowGroup, Section, SwitchRow } from "#/components/section.tsx";
import { formatTimeAlone } from "@clanki/client/format-time";
import { confirm } from "#/lib/ask.ts";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function AutomationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const remove = useMutation(deleteAutomation);
  const { data: automations, error, reload, isReloading } = useScreenQuery(automationsQuery());
  const automation = automations?.find((candidate) => String(candidate.id) === id);

  return (
    <Page>
      <Stack.Screen options={{ title: "Automation" }} />
      {automation ? (
        <>
          <Stack.Toolbar placement="right">
            <Stack.Toolbar.Button
              icon="trash"
              accessibilityLabel="Delete this automation"
              disabled={remove.isPending}
              onPress={() =>
                confirm({
                  title: `Delete “${automation.name}”?`,
                  message: "It stops running, and its list of runs is gone too.",
                  action: "Delete",
                  onConfirm: () => remove.run(automation.id, { onSuccess: () => router.back() }),
                })
              }
            />
          </Stack.Toolbar>
          <PageTitle>{automation.name}</PageTitle>
        </>
      ) : null}
      <ErrorAlert title="Could not delete the automation" error={remove.error} />
      {!automations && !error ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
      <LoadError
        title="Could not load the automation"
        error={error}
        isRetrying={isReloading}
        onRetry={reload}
      />
      {automation ? <Automation automation={automation} /> : null}
      {automations && !automation && !remove.isPending && !remove.isSuccess ? (
        <BodyText isMuted>This automation no longer exists.</BodyText>
      ) : null}
    </Page>
  );
}

function Automation({ automation }: { automation: AutomationRecord }) {
  const { id, description, enabled, nextRunAt, definition } = automation;
  const router = useRouter();
  const colors = useColors();
  const save = useMutation(updateAutomation);
  const usesServers = callsTool(definition);
  const connected = useScreenQuery(usesServers ? mcpServersQuery() : null);
  const servers = usesServers ? connected.data : [];
  return (
    <>
      <Section title="This automation" hint="To change what it does, ask Clanki in the chat.">
        <RowGroup>
          <SwitchRow
            title="Run this automation"
            detail={enabled && nextRunAt ? `Next run: ${formatTimeAlone(nextRunAt)}` : undefined}
            isOn={enabled}
            isChanging={save.isPending}
            onChange={(isOn) => save.run({ id, input: { enabled: isOn } })}
          >
            <ErrorAlert title="Could not turn the automation on or off" error={save.error} />
          </SwitchRow>
          <ActionRow
            isLink
            title="Recent runs"
            onPress={() =>
              router.push({ pathname: "/automations/[id]/runs", params: { id: String(id) } })
            }
          />
        </RowGroup>
      </Section>
      <LoadError
        title="Could not load the services that this uses"
        error={connected.error}
        isRetrying={connected.isReloading}
        onRetry={connected.reload}
      />
      {servers ? (
        <Section title="What it does">
          <View
            style={{
              gap: 16,
              padding: 16,
              borderRadius: 20,
              borderCurve: "continuous",
              backgroundColor: colors.card,
            }}
          >
            {description ? <BodyText>{description}</BodyText> : null}
            <ApprovalBlocks isOnCard steps={describeDefinition(definition, servers)} blocks={[]} />
          </View>
        </Section>
      ) : connected.error ? null : (
        <ActivityIndicator accessibilityLabel="Loading the steps" />
      )}
    </>
  );
}
