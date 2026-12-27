import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import {
  aiSettingsQuery,
  checkProviders,
  chooseModel,
  findModelId,
  modelsQuery,
  providersQuery,
  reloadAiSettings,
  reloadModels,
  reloadProviders,
} from "@clanki/client/data/ai-provider";
import { useMutation } from "@clanki/client/react";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { OptionRow, RowGroup, RowText, Section } from "#/components/section.tsx";
import { useColors } from "#/lib/theme.ts";
import { useIsOnScreen } from "#/lib/use-is-on-screen.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";
import type { AiPurpose, ProviderInfo } from "@clanki/contracts/api/schemas";
import type { ModelChoice } from "@clanki/contracts/providers/model";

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

const isSame = (a: ModelChoice | null, b: ModelChoice) =>
  a?.provider === b.provider && a.model === b.model;

function ModelSettings({ providers }: { providers: readonly ProviderInfo[] }) {
  const { data: settings, error } = useScreenQuery(aiSettingsQuery());
  const reload = useMutation(reloadAiSettings);
  const change = useMutation(chooseModel);
  const [open, setOpen] = useState<AiPurpose | null>(null);
  const [wanted, setWanted] = useState<{ purpose: AiPurpose; choice: ModelChoice } | null>(null);

  const choose = (purpose: AiPurpose, choice: ModelChoice) => {
    setWanted({ purpose, choice });
    // The server can have made the change when only its answer got lost.
    change.run(
      { purpose, choice },
      { onSuccess: () => setOpen(null), onError: () => reload.run() },
    );
  };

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
  return PURPOSES.map(({ purpose, label }) => (
    <View key={purpose} style={{ gap: 10 }}>
      <ModelSetting
        label={label}
        chosen={settings[purpose]}
        providers={providers}
        isOpen={open === purpose}
        isChanging={change.isPending}
        onToggle={() => setOpen(open === purpose ? null : purpose)}
        onChoose={(choice) => choose(purpose, choice)}
      >
        {wanted?.purpose === purpose && !isSame(settings[purpose], wanted.choice) ? (
          <ErrorAlert
            title="Could not change the model"
            error={change.error}
            action={<Button label="Try again" onPress={() => choose(purpose, wanted.choice)} />}
          />
        ) : null}
      </ModelSetting>
    </View>
  ));
}

type ModelSettingProps = {
  label: string;
  chosen: ModelChoice | null;
  providers: readonly ProviderInfo[];
  isOpen: boolean;
  isChanging: boolean;
  /** Above the models, which can be a long list. */
  children: ReactNode;
  onToggle: () => void;
  onChoose: (choice: ModelChoice) => void;
};

function ModelSetting({
  label,
  chosen,
  providers,
  isOpen,
  isChanging,
  children,
  onToggle,
  onChoose,
}: ModelSettingProps) {
  const colors = useColors();
  const ready = providers.filter(({ status }) => status.state === "ready");
  const provider = providers.find(({ name }) => name === chosen?.provider);
  const { data: available } = useScreenQuery(
    provider?.status.state === "ready" ? modelsQuery(provider.name) : null,
  );
  const id = chosen ? findModelId(chosen, available) : undefined;
  const modelName =
    available?.find((model) => model.id === id)?.name ?? id ?? provider?.displayName ?? "None";

  return (
    <>
      <RowGroup>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}, ${modelName}`}
          accessibilityState={{ expanded: isOpen }}
          disabled={isChanging}
          onPress={onToggle}
          style={({ pressed }) => ({
            paddingVertical: 12,
            paddingHorizontal: 16,
            flexDirection: "row",
            alignItems: "center",
            backgroundColor: pressed ? colors.border : colors.card,
          })}
        >
          <RowText title={label} detail={modelName} />
          <BodyText isMuted>{isOpen ? "▾" : "▸"}</BodyText>
        </Pressable>
      </RowGroup>
      {children}
      {isOpen
        ? ready.map(({ name, displayName }) => (
            <ProviderModels
              key={name}
              name={name}
              displayName={displayName}
              chosen={chosen?.provider === name ? chosen : null}
              isChanging={isChanging}
              onChoose={(model) => onChoose({ provider: name, model })}
            />
          ))
        : null}
    </>
  );
}

type ProviderModelsProps = {
  name: string;
  displayName: string;
  chosen: ModelChoice | null;
  isChanging: boolean;
  onChoose: (model: string) => void;
};

function ProviderModels({ name, displayName, chosen, isChanging, onChoose }: ProviderModelsProps) {
  const available = useScreenQuery(modelsQuery(name));
  const reload = useMutation(reloadModels);

  if (!available.data) {
    return available.error ? (
      <LoadError
        title={`Could not load the models of ${displayName}`}
        error={available.error}
        isRetrying={reload.isPending}
        onRetry={() => reload.run(name)}
      />
    ) : (
      <ActivityIndicator accessibilityLabel={`Loading the models of ${displayName}`} />
    );
  }
  const chosenId = chosen ? findModelId(chosen, available.data) : undefined;
  return (
    <>
      <BodyText isMuted>{displayName}</BodyText>
      <RowGroup>
        {available.data.map((model) => (
          <OptionRow
            key={model.id}
            label={model.name}
            isChosen={model.id === chosenId}
            isDisabled={isChanging}
            onPress={() => onChoose(model.id)}
          />
        ))}
      </RowGroup>
    </>
  );
}
