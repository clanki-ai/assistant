import { useEffect, useEffectEvent, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import {
  checkProviders,
  chooseModel,
  chooseProvider,
  modelsQuery,
  providersQuery,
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
import type { ProviderInfo } from "@clanki/contracts/api/schemas";

/** Signing in is only possible on the computer, because it starts the program of the provider. */
export function AiSettings() {
  const isOnScreen = useIsOnScreen();
  const providers = useScreenQuery(providersQuery());
  const check = useMutation(checkProviders);
  const checkNow = useEffectEvent(() => check.run());
  const reload = useMutation(reloadProviders);
  const choose = useMutation(chooseProvider);
  const changeModel = useMutation(chooseModel);
  /** What the user chose last. */
  const [wantedProvider, setWantedProvider] = useState<string | null>(null);
  const [wantedModel, setWantedModel] = useState<ModelChoice | null>(null);

  // The user can have signed in on the computer in the meantime.
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- asks the server for the state of now
  useEffect(() => {
    if (isOnScreen) {
      checkNow();
    }
  }, [isOnScreen]);

  const chosen = providers.data?.find(({ isChosen }) => isChosen);
  // Also until the list is there again, so that it never shows the old choice in between.
  const isChoosing =
    choose.isPending ||
    (choose.isSuccess && chosen?.name !== wantedProvider && providers.isLoading);
  // The server can have made a change when only its answer got lost.
  const chooseError = wantedProvider === chosen?.name ? null : choose.error;
  const modelError =
    wantedModel &&
    wantedModel.provider === chosen?.name &&
    chosen.models[wantedModel.purpose] !== wantedModel.model
      ? changeModel.error
      : null;
  const pickProvider = (name: string) => {
    setWantedProvider(name);
    choose.run(name, { onError: () => check.run() });
  };
  // One error is enough, next to what the user changed. It has a button to try again.
  const hasChangeError =
    isChoosing || changeModel.isPending || chooseError !== null || modelError !== null;

  return (
    <Section title="Providers">
      {!providers.data && !providers.error ? (
        <ActivityIndicator accessibilityLabel="Loading the providers" />
      ) : null}
      <LoadError
        title="Could not load the AI providers"
        error={providers.data && hasChangeError ? null : providers.error}
        isRetrying={reload.isPending}
        onRetry={reload.run}
      />
      {providers.data && !chosen ? (
        <BodyText isMuted>Choose a provider, so that Clanki can answer.</BodyText>
      ) : null}
      {providers.data ? (
        <RowGroup>
          {providers.data.map(({ name, displayName, status, isChosen }) => (
            <OptionRow
              key={name}
              label={displayName}
              detail={describeStatus(displayName, status)}
              isChosen={isChoosing ? wantedProvider === name : isChosen}
              isDisabled={isChoosing || status.state !== "ready"}
              onPress={() => pickProvider(name)}
            />
          ))}
        </RowGroup>
      ) : null}
      <ErrorAlert
        title="Could not change the provider"
        error={chooseError}
        action={<Button label="Try again" onPress={() => pickProvider(wantedProvider ?? "")} />}
      />
      {chosen?.status.state === "ready" ? (
        // Only hidden while the provider changes, so that it does not have to load again after that.
        <View style={{ gap: 10, display: isChoosing ? "none" : "flex" }}>
          <ModelSettings
            key={chosen.name}
            provider={chosen}
            isChanging={changeModel.isPending}
            failed={modelError && wantedModel ? { ...wantedModel, error: modelError } : null}
            onChoose={(choice, onSuccess) => {
              setWantedModel(choice);
              changeModel.run(choice, { onSuccess, onError: () => check.run() });
            }}
          />
        </View>
      ) : null}
    </Section>
  );
}

function describeStatus(displayName: string, status: ProviderInfo["status"]): string | undefined {
  if (status.state === "ready") {
    return status.account;
  }
  return status.state === "signed-out"
    ? `Sign in to ${displayName} in Clanki on your computer`
    : status.message;
}

const PURPOSES = [
  { purpose: "chat", label: "Model for chats" },
  { purpose: "automation", label: "Model for automations" },
] as const;
type Purpose = (typeof PURPOSES)[number]["purpose"];
type ModelChoice = { provider: string; purpose: Purpose; model: string };

type ModelSettingsProps = {
  provider: ProviderInfo;
  isChanging: boolean;
  failed: (ModelChoice & { error: Error }) | null;
  onChoose: (choice: ModelChoice, onSuccess: () => void) => void;
};

function ModelSettings({
  provider: { name, models },
  isChanging,
  failed,
  onChoose,
}: ModelSettingsProps) {
  const colors = useColors();
  const [open, setOpen] = useState<Purpose | null>(null);
  const available = useScreenQuery(modelsQuery(name));
  const reload = useMutation(reloadModels);
  const change = (purpose: Purpose, model: string) =>
    onChoose({ provider: name, purpose, model }, () => setOpen(null));

  if (!available.data) {
    return available.error ? (
      <LoadError
        title="Could not load the models"
        error={available.error}
        isRetrying={reload.isPending}
        onRetry={() => reload.run(name)}
      />
    ) : (
      <ActivityIndicator accessibilityLabel="Loading the models" />
    );
  }
  const offered = available.data;
  return (
    <>
      {PURPOSES.map(({ purpose, label }) => {
        const chosen = models[purpose] ?? offered.find(({ isDefault }) => isDefault)?.id;
        // The provider can have stopped offering the chosen one.
        const chosenName = offered.find(({ id }) => id === chosen)?.name ?? chosen ?? "None";
        const isOpen = open === purpose;
        return (
          <View key={purpose} style={{ gap: 10 }}>
            <RowGroup>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${label}, ${chosenName}`}
                accessibilityState={{ expanded: isOpen }}
                disabled={isChanging}
                onPress={() => setOpen(isOpen ? null : purpose)}
                style={({ pressed }) => ({
                  paddingVertical: 12,
                  paddingHorizontal: 16,
                  flexDirection: "row",
                  alignItems: "center",
                  backgroundColor: pressed ? colors.border : colors.card,
                })}
              >
                <RowText title={label} detail={chosenName} />
                <BodyText isMuted>{isOpen ? "▾" : "▸"}</BodyText>
              </Pressable>
              {isOpen
                ? offered.map((model) => (
                    <OptionRow
                      key={model.id}
                      label={model.name}
                      isChosen={model.id === chosen}
                      isDisabled={isChanging}
                      onPress={() => change(purpose, model.id)}
                    />
                  ))
                : null}
            </RowGroup>
            {failed?.purpose === purpose ? (
              <ErrorAlert
                title="Could not change the model"
                error={failed.error}
                action={<Button label="Try again" onPress={() => change(purpose, failed.model)} />}
              />
            ) : null}
          </View>
        );
      })}
    </>
  );
}
