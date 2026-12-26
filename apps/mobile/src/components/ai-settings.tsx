import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { OptionRow, RowGroup, RowText, Section } from "#/components/section.tsx";
import { chooseModel, chooseProvider, loadModels, loadProviders } from "#/lib/api/settings.ts";
import { useConnection } from "#/lib/connection.ts";
import { useColors } from "#/lib/theme.ts";
import { useSessionEnd } from "#/lib/use-session-end.ts";
import type { ProviderInfo } from "@clanki/contracts/api/schemas";

/** Signing in is only possible on the computer, because it starts the program of the provider. */
export function AiSettings() {
  const session = useConnection();
  const endSession = useSessionEnd();
  const providers = useQuery({
    queryKey: ["providers"],
    queryFn: () => loadProviders(session),
    gcTime: 0,
  });
  const reload = () => providers.refetch();
  const choose = useMutation({
    mutationFn: (name: string) => chooseProvider(session, name),
    onError: (error) => endSession(error),
    // Waits for the list, so that it never shows the old choice again. Also after an error, because
    // the server can have made the change when only its answer got lost.
    onSettled: reload,
  });
  const changeModel = useMutation({
    mutationFn: ({ provider, purpose, model }: ModelChoice) =>
      chooseModel(session, provider, purpose, model),
    onError: (error) => endSession(error),
    onSettled: reload,
  });
  const chosen = providers.data?.find(({ isChosen }) => isChosen);
  const chooseError = choose.variables === chosen?.name ? null : choose.error;
  const wanted = changeModel.variables;
  const modelError =
    wanted?.provider === chosen?.name && wanted && chosen?.models[wanted.purpose] !== wanted.model
      ? changeModel.error
      : null;
  // One error is enough, next to what the user changed. It has a button to try again.
  const hasChangeError =
    choose.isPending || changeModel.isPending || chooseError !== null || modelError !== null;

  return (
    <Section title="Providers">
      {providers.isLoading ? (
        <ActivityIndicator accessibilityLabel="Loading the providers" />
      ) : null}
      <LoadError
        title="Could not load the AI providers"
        error={providers.data && hasChangeError ? null : providers.error}
        isRetrying={providers.isFetching}
        onRetry={() => void reload()}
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
              isChosen={choose.isPending ? choose.variables === name : isChosen}
              isDisabled={choose.isPending || status.state !== "ready"}
              onPress={() => choose.mutate(name)}
            />
          ))}
        </RowGroup>
      ) : null}
      <ErrorAlert
        title="Could not change the provider"
        error={chooseError}
        action={<Button label="Try again" onPress={() => choose.mutate(choose.variables ?? "")} />}
      />
      {chosen?.status.state === "ready" ? (
        // Only hidden while the provider changes, so that it does not have to load again after that.
        <View style={{ gap: 10, display: choose.isPending ? "none" : "flex" }}>
          <ModelSettings
            key={chosen.name}
            provider={chosen}
            pending={changeModel.isPending ? changeModel.variables : null}
            failed={modelError && wanted ? { ...wanted, error: modelError } : null}
            onChoose={changeModel.mutate}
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
  /** The change that the server is making. */
  pending: ModelChoice | null;
  failed: (ModelChoice & { error: Error }) | null;
  onChoose: (choice: ModelChoice, options: { onSuccess: () => void }) => void;
};

function ModelSettings({
  provider: { name, models },
  pending,
  failed,
  onChoose,
}: ModelSettingsProps) {
  const session = useConnection();
  const colors = useColors();
  const [open, setOpen] = useState<Purpose | null>(null);
  const available = useQuery({
    queryKey: ["models", name],
    queryFn: () => loadModels(session, name),
    gcTime: 0,
  });
  const change = (purpose: Purpose, model: string) =>
    onChoose({ provider: name, purpose, model }, { onSuccess: () => setOpen(null) });

  if (!available.data) {
    return available.error ? (
      <LoadError
        title="Could not load the models"
        error={available.error}
        isRetrying={available.isFetching}
        onRetry={() => void available.refetch()}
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
        const shown = pending ? pending.model : chosen;
        return (
          <View key={purpose} style={{ gap: 10 }}>
            <RowGroup>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${label}, ${chosenName}`}
                accessibilityState={{ expanded: isOpen }}
                disabled={pending !== null}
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
                      isChosen={model.id === shown}
                      isDisabled={pending !== null}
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
