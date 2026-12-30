import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, View } from "react-native";

import { automationsQuery } from "@clanki/client/data/automations";
import { mcpServersQuery } from "@clanki/client/data/mcp-servers";
import type { AutomationRecord } from "@clanki/contracts/automations/types";
import { callsTool, describeDefinition } from "@clanki/contracts/chats/tool-approval/automation";
import { ApprovalBlocks } from "#/components/approval-blocks.tsx";
import { BodyText } from "#/components/body-text.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { PageTitle } from "#/components/page-title.tsx";
import { Page } from "#/components/page.tsx";
import { ActionRow, InfoRow, RowGroup, Section } from "#/components/section.tsx";
import { formatTimeAlone } from "#/lib/format-time.ts";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function AutomationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: automations, error, reload, isReloading } = useScreenQuery(automationsQuery());
  const automation = automations?.find((candidate) => String(candidate.id) === id);

  return (
    <Page>
      <Stack.Screen options={{ title: "Automation" }} />
      {automation ? <PageTitle>{automation.name}</PageTitle> : null}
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
  const colors = useColors();
  const usesServers = callsTool(definition);
  const connected = useScreenQuery(usesServers ? mcpServersQuery() : null);
  const servers = usesServers ? connected.data : [];
  return (
    <>
      <Section title="This automation" hint="To change it or turn it off, ask Clanki in the chat.">
        <RowGroup>
          <InfoRow title="Status" value={enabled ? "On" : "Off"} />
          {enabled && nextRunAt ? (
            <InfoRow title="Next run" value={formatTimeAlone(nextRunAt)} />
          ) : null}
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
