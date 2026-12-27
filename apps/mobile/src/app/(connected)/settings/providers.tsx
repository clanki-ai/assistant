import { useEffect, useEffectEvent } from "react";
import { ActivityIndicator, View } from "react-native";

import {
  aiSettingsQuery,
  checkProviders,
  chooseModelForNewChats,
  providersQuery,
  reloadAiSettings,
  reloadProviders,
} from "@clanki/client/data/ai-provider";
import { useMutation } from "@clanki/client/react";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { ModelPicker } from "#/components/model-picker.tsx";
import { Page } from "#/components/page.tsx";
import { ProviderLimits } from "#/components/provider-limits.tsx";
import { InfoRow, RowGroup, RowText, Section } from "#/components/section.tsx";
import { useColors } from "#/lib/theme.ts";
import { useIsOnScreen } from "#/lib/use-is-on-screen.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";
import type { ProviderInfo } from "@clanki/contracts/api/schemas";

export default function ProvidersScreen() {
  const isOnScreen = useIsOnScreen();
  const providers = useScreenQuery(providersQuery());
  const check = useMutation(checkProviders);
  const checkNow = useEffectEvent(() => check.run());
  const reload = useMutation(reloadProviders);

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- asks the server for the state of now
  useEffect(() => {
    if (isOnScreen) {
      checkNow();
    }
  }, [isOnScreen]);

  return (
    <Page>
      {!providers.data && !providers.error ? (
        <ActivityIndicator accessibilityLabel="Loading the providers" />
      ) : null}
      <LoadError
        title="Could not load the AI providers"
        error={providers.error}
        isRetrying={reload.isPending}
        onRetry={reload.run}
      />
      {providers.data ? (
        <>
          {providers.data.some(({ status }) => status.state === "ready") ? (
            <ModelSettings providers={providers.data} />
          ) : null}
          <Section title="Accounts">
            <RowGroup>
              {providers.data.map(({ name, displayName, status }) => (
                <InfoRow
                  key={name}
                  title={displayName}
                  detail={describeStatus(displayName, status)}
                >
                  {status.state === "ready" ? <ProviderLimits provider={name} /> : null}
                </InfoRow>
              ))}
            </RowGroup>
          </Section>
        </>
      ) : null}
    </Page>
  );
}

function describeStatus(displayName: string, status: ProviderInfo["status"]): string {
  if (status.state === "ready") {
    return status.account ? `Signed in as ${status.account}` : "Signed in";
  }
  return status.state === "signed-out"
    ? `Sign in to ${displayName} in Clanki on your computer`
    : status.message;
}

function ModelSettings({ providers }: { providers: readonly ProviderInfo[] }) {
  const colors = useColors();
  const { data: settings, error } = useScreenQuery(aiSettingsQuery());
  const reload = useMutation(reloadAiSettings);
  const change = useMutation(chooseModelForNewChats);

  if (!settings) {
    return error ? (
      <LoadError
        title="Could not load the chosen model"
        error={error}
        isRetrying={reload.isPending}
        onRetry={reload.run}
      />
    ) : (
      <ActivityIndicator accessibilityLabel="Loading the chosen model" />
    );
  }
  return (
    <Section title="New chats">
      <RowGroup>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            paddingVertical: 4,
            paddingLeft: 16,
            paddingRight: 10,
            backgroundColor: colors.card,
          }}
        >
          <RowText title="Model" />
          <ModelPicker
            label="Model for new chats"
            providers={providers}
            value={settings.chat}
            onChoose={(choice) =>
              // The server can have made the change when only its answer got lost.
              change.run(choice, { onError: () => reload.run() })
            }
          />
        </View>
      </RowGroup>
      <ErrorAlert title="Could not change the model" error={change.error} />
    </Section>
  );
}
