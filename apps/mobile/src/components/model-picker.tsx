import { type MenuAction, MenuView } from "@expo/ui/community/menu";
import { SymbolView } from "expo-symbols";
import { Image, Pressable, Text, View } from "react-native";

import {
  findModelId,
  getOfferedProviders,
  modelsQuery,
  reloadModels,
} from "@clanki/client/data/ai-provider";
import { useMutation } from "@clanki/client/react";
import { PROVIDER_ICONS } from "#/lib/provider-icons.ts";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";
import type { ProviderInfo } from "@clanki/contracts/api/schemas";
import type { ModelChoice } from "@clanki/contracts/providers/model";

const HEIGHT = 44;
const SETTINGS = ":settings";
const RETRY = ":retry:";

type Choice = { provider: string; model: string };
type ModelPickerProps = {
  label?: string;
  providers: readonly ProviderInfo[];
  value: ModelChoice | null;
  isProviderFixed?: boolean;
  /** Shows the logo of the provider in place of the model. */
  isCompact?: boolean;
  onChoose: (choice: Choice) => void;
  /** Left out on the settings screen itself. */
  onOpenSettings?: () => void;
};

export function ModelPicker({
  label = "Model",
  providers,
  value,
  isProviderFixed = false,
  isCompact = false,
  onChoose,
  onOpenSettings,
}: ModelPickerProps) {
  const offered = getOfferedProviders(providers, value, { isProviderFixed });
  return offered.length > 0 ? (
    <ModelMenu
      providers={offered}
      sections={[]}
      label={label}
      value={value}
      isCompact={isCompact}
      onChoose={onChoose}
      onOpenSettings={onOpenSettings}
    />
  ) : (
    <Pressable
      accessibilityRole="button"
      onPress={onOpenSettings}
      style={({ pressed }) => ({ flexShrink: 1, opacity: pressed ? 0.5 : 1 })}
    >
      <Chip label="Choose a model" />
    </Pressable>
  );
}

type Section = { action: MenuAction; choices: Map<string, Choice>; chosenName: string | undefined };
type ModelMenuProps = {
  providers: readonly ProviderInfo[];
  sections: readonly Section[];
  label: string;
  value: ModelChoice | null;
  isCompact: boolean;
  onChoose: (choice: Choice) => void;
  onOpenSettings: (() => void) | undefined;
};

/** Loads the models of one provider after the other, because a native menu needs them all at once. */
function ModelMenu({ providers, sections, ...props }: ModelMenuProps) {
  const [provider, ...others] = providers;
  if (provider) {
    return (
      <ProviderSection
        key={provider.name}
        provider={provider}
        others={others}
        sections={sections}
        {...props}
      />
    );
  }
  return <Menu sections={sections} {...props} />;
}

type ProviderSectionProps = Omit<ModelMenuProps, "providers"> & {
  provider: ProviderInfo;
  others: readonly ProviderInfo[];
};

function ProviderSection({ provider, others, sections, ...props }: ProviderSectionProps) {
  const { name, displayName, status } = provider;
  const isReady = status.state === "ready";
  const { data: available, error } = useScreenQuery(isReady ? modelsQuery(name) : null);
  const chosen = props.value?.provider === name ? findModelId(props.value, available) : undefined;
  const isListed = available?.some(({ id }) => id === chosen) ?? false;
  const models = [
    ...(chosen !== undefined && !isListed ? [{ id: chosen, name: chosen }] : []),
    ...(available ?? []),
  ];
  const getId = (model: string) => `${name}:${model}`;

  const subactions: MenuAction[] = models.map((model) => ({
    id: getId(model.id),
    title: model.name,
    state: model.id === chosen ? "on" : "off",
  }));
  if (!available) {
    subactions.push({
      title: isReady ? (error?.message ?? "Loading models…") : status.message,
      attributes: { disabled: true },
    });
    if (error) {
      subactions.push({ id: RETRY + name, title: "Try again", image: "arrow.clockwise" });
    }
  }
  const section: Section = {
    action: { id: `:models:${name}`, title: displayName, displayInline: true, subactions },
    choices: new Map(models.map(({ id }) => [getId(id), { provider: name, model: id }])),
    chosenName:
      props.value?.provider === name
        ? (models.find(({ id }) => id === chosen)?.name ?? displayName)
        : undefined,
  };
  return <ModelMenu providers={others} sections={[...sections, section]} {...props} />;
}

function Menu({
  sections,
  label,
  value,
  isCompact,
  onChoose,
  onOpenSettings,
}: Omit<ModelMenuProps, "providers">) {
  const reload = useMutation(reloadModels);
  const shownName =
    sections.find(({ chosenName }) => chosenName !== undefined)?.chosenName ?? "Choose a model";
  return (
    <MenuView
      style={{ flexShrink: 1, height: HEIGHT }}
      actions={[
        ...sections.map(({ action }) => action),
        ...(onOpenSettings
          ? [{ id: SETTINGS, title: "Model settings", image: "gearshape" } as const]
          : []),
      ]}
      onPressAction={({ nativeEvent: { event } }) => {
        if (event === SETTINGS) {
          onOpenSettings?.();
        } else if (event.startsWith(RETRY)) {
          reload.run(event.slice(RETRY.length));
        } else {
          const choice = sections.flatMap(({ choices }) => choices.get(event) ?? []).at(0);
          if (choice) {
            onChoose(choice);
          }
        }
      }}
    >
      <Chip
        label={shownName}
        accessibilityLabel={`${label}: ${shownName}`}
        provider={value?.provider}
        isCompact={isCompact}
      />
    </MenuView>
  );
}

type ChipProps = {
  label: string;
  accessibilityLabel?: string;
  provider?: string | undefined;
  isCompact?: boolean;
};

function Chip({ label, accessibilityLabel, provider, isCompact = false }: ChipProps) {
  const colors = useColors();
  const icon = provider === undefined ? undefined : PROVIDER_ICONS[provider];
  return (
    <View
      accessible
      accessibilityLabel={accessibilityLabel ?? label}
      style={{
        height: HEIGHT,
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingHorizontal: 6,
      }}
    >
      {icon ? (
        <Image
          source={icon.source}
          style={{ width: 18, height: 18, tintColor: icon.hasOwnColor ? undefined : colors.text }}
        />
      ) : null}
      {isCompact && icon ? null : (
        <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.text, fontSize: 15 }}>
          {label}
        </Text>
      )}
      <SymbolView name="chevron.down" size={10} weight="semibold" tintColor={colors.mutedText} />
    </View>
  );
}
