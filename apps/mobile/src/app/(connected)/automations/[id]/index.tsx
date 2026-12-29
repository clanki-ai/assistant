import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, View } from "react-native";

import { automationsQuery } from "@clanki/client/data/automations";
import { mcpServersQuery } from "@clanki/client/data/mcp-servers";
import type { AutomationRecord } from "@clanki/contracts/automations/types";
import { callsTool, describeDefinition } from "@clanki/contracts/chats/tool-approval/automation";
import { ApprovalBlocks } from "#/components/approval-blocks.tsx";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { formatTime } from "#/lib/format-time.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function AutomationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: automations, error, reload, isReloading } = useScreenQuery(automationsQuery());
  const automation = automations?.find((candidate) => String(candidate.id) === id);

  return (
    <Page>
      <Stack.Screen options={{ title: automation?.name ?? "" }} />
      {!automations && !error ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
      <LoadError
        title="Could not load the automation"
        error={error}
        isRetrying={isReloading}
        onRetry={reload}
      />
      {automation ? <Automation automation={automation} /> : null}
      {automations && !automation ? (
        <BodyText isMuted>This automation no longer exists.</BodyText>
      ) : null}
    </Page>
  );
}

function Automation({ automation }: { automation: AutomationRecord }) {
  const { id, description, enabled, nextRunAt, definition } = automation;
  const router = useRouter();
  const usesServers = callsTool(definition);
  const connected = useScreenQuery(usesServers ? mcpServersQuery() : null);
  const servers = usesServers ? connected.data : [];
  return (
    <>
      <View style={{ gap: 4 }}>
        {description ? <BodyText>{description}</BodyText> : null}
        <BodyText isMuted>
          {enabled ? "On" : "Off"}
          {enabled && nextRunAt ? ` · Next run ${formatTime(nextRunAt)}` : ""}
        </BodyText>
      </View>
      <LoadError
        title="Could not load the services that this uses"
        error={connected.error}
        isRetrying={connected.isReloading}
        onRetry={connected.reload}
      />
      {servers ? (
        <ApprovalBlocks steps={describeDefinition(definition, servers)} blocks={[]} />
      ) : connected.error ? null : (
        <ActivityIndicator accessibilityLabel="Loading the steps" />
      )}
      <Button
        label="Recent runs"
        onPress={() =>
          router.push({ pathname: "/automations/[id]/runs", params: { id: String(id) } })
        }
      />
    </>
  );
}
