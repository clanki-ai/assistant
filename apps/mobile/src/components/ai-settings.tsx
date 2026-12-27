import { useEffect, useEffectEvent } from "react";
import { ActivityIndicator, View } from "react-native";

import {
  aiSettingsQuery,
  checkProviders,
  chooseModel,
  providersQuery,
  reloadAiSettings,
  reloadProviders,
} from "@clanki/client/data/ai-provider";
import { useMutation } from "@clanki/client/react";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { ModelPicker } from "#/components/model-picker.tsx";
import { RowGroup, RowText, Section } from "#/components/section.tsx";
import { useColors } from "#/lib/theme.ts";
import { useIsOnScreen } from "#/lib/use-is-on-screen.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";
import type { ProviderInfo } from "@clanki/contracts/api/schemas";

export function AiSettings() {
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
    <Section title="AI">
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
          <RowGroup>
            {providers.data.map(({ name, displayName, status }) => (
              <InfoRow
                key={name}
                title={displayName}
                detail={describeStatus(displayName, status)}
              />
            ))}
          </RowGroup>
          {providers.data.some(({ status }) => status.state === "ready") ? (
            <ModelSettings providers={providers.data} />
          ) : null}
        </>
      ) : null}
    </Section>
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

function InfoRow({ title, detail }: { title: string; detail: string }) {
  return (
    <View
      accessible
      style={{
        flexDirection: "row",
        paddingVertical: 12,
        paddingHorizontal: 16,
        backgroundColor: useColors().card,
      }}
    >
      <RowText title={title} detail={detail} />
    </View>
  );
}

const PURPOSES = [
  { purpose: "chat", label: "Model for new chats" },
  { purpose: "automation", label: "Model for automations" },
] as const;

function ModelSettings({ providers }: { providers: readonly ProviderInfo[] }) {
  const colors = useColors();
  const { data: settings, error } = useScreenQuery(aiSettingsQuery());
  const reload = useMutation(reloadAiSettings);
  const change = useMutation(chooseModel);

  if (!settings) {
    return error ? (
      <LoadError
        title="Could not load the chosen models"
        error={error}
        isRetrying={reload.isPending}
        onRetry={reload.run}
      />
    ) : (
      <ActivityIndicator accessibilityLabel="Loading the chosen models" />
    );
  }
  return (
    <>
      <RowGroup>
        {PURPOSES.map(({ purpose, label }) => (
          <View
            key={purpose}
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
            <RowText title={label} />
            <ModelPicker
              label={label}
              providers={providers}
              value={settings[purpose]}
              onChoose={(choice) =>
                // The server can have made the change when only its answer got lost.
                change.run({ purpose, choice }, { onError: () => reload.run() })
              }
            />
          </View>
        ))}
      </RowGroup>
      <ErrorAlert title="Could not change the model" error={change.error} />
    </>
  );
}
