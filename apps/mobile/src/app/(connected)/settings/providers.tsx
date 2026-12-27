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
import { NewThread } from "#/components/new-thread.tsx";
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

  const isFirstLoad = !providers.data && !providers.error;

  return (
    <Page>
      <LoadError
        title="Could not load the AI"
        error={providers.error}
        isRetrying={reload.isPending}
        onRetry={reload.run}
      />
      {isFirstLoad || providers.data ? (
        <>
          {isFirstLoad || providers.data?.some(({ status }) => status.state === "ready") ? (
            <ModelSettings providers={providers.data} />
          ) : null}
          <Section title="Accounts">
            <RowGroup>
              {isFirstLoad ? <InfoRow isLoading title="Checking…" /> : null}
              {providers.data?.map(({ name, displayName, status }) => (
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
          <NewThread />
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

type ModelSettingsProps = {
  /** Undefined while they load. */
  providers: readonly ProviderInfo[] | undefined;
};

function ModelSettings({ providers }: ModelSettingsProps) {
  const colors = useColors();
  const { data: settings, error } = useScreenQuery(aiSettingsQuery());
  const reload = useMutation(reloadAiSettings);
  const change = useMutation(chooseModelForNewChats);

  if (!settings && error) {
    return (
      <LoadError
        title="Could not load the chosen model"
        error={error}
        isRetrying={reload.isPending}
        onRetry={reload.run}
      />
    );
  }
  const isLoading = !settings || !providers;
  return (
    <Section title="New thread">
      <RowGroup>
        <View
          style={{
            minHeight: 52,
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            paddingVertical: 4,
            paddingLeft: 16,
            paddingRight: 10,
            backgroundColor: colors.card,
          }}
        >
          <RowText title="Model" isMuted={isLoading} />
          {isLoading ? (
            <ActivityIndicator accessibilityLabel="Loading" style={{ marginRight: 6 }} />
          ) : (
            <ModelPicker
              label="Model for a new thread"
              providers={providers}
              value={settings.chat}
              onChoose={(choice) =>
                // The server can have made the change when only its answer got lost.
                change.run(choice, { onError: () => reload.run() })
              }
            />
          )}
        </View>
      </RowGroup>
      <ErrorAlert title="Could not change the model" error={change.error} />
    </Section>
  );
}
