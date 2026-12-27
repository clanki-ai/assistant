import { type MenuAction, MenuView } from "@expo/ui/community/menu";
import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Image, Pressable, Text, View } from "react-native";

import { getChosenModel, modelsQuery, reloadModels } from "@clanki/client/data/ai-provider";
import { useMutation } from "@clanki/client/react";
import { PROVIDER_ICONS } from "#/lib/provider-icons.ts";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";
import type { ProviderInfo } from "@clanki/contracts/api/schemas";

const HEIGHT = 44;
const SETTINGS = ":settings";
const RETRY = ":retry";

type ModelPickerProps = {
  provider: ProviderInfo | undefined;
  /** Shows the logo of the provider in place of the model. */
  isCompact: boolean;
  onChoose: (choice: { provider: string; model: string }) => void;
};

export function ModelPicker({ provider, isCompact, onChoose }: ModelPickerProps) {
  const router = useRouter();
  const openSettings = () => router.push("/settings");
  return provider ? (
    <ModelMenu
      provider={provider}
      isCompact={isCompact}
      onChoose={onChoose}
      onOpenSettings={openSettings}
    />
  ) : (
    <Pressable
      accessibilityRole="button"
      onPress={openSettings}
      style={({ pressed }) => ({ flexShrink: 1, opacity: pressed ? 0.5 : 1 })}
    >
      <Chip label="Choose a provider" />
    </Pressable>
  );
}

type ModelMenuProps = {
  provider: ProviderInfo;
  isCompact: boolean;
  onChoose: ModelPickerProps["onChoose"];
  onOpenSettings: () => void;
};

function ModelMenu({ provider, isCompact, onChoose, onOpenSettings }: ModelMenuProps) {
  const { name, displayName, status } = provider;
  const isReady = status.state === "ready";
  const { data: available, error } = useScreenQuery(isReady ? modelsQuery(name) : null);
  const reload = useMutation(reloadModels);
  const chosen = getChosenModel(provider, "chat", available);
  const chosenModel = available?.find(({ id }) => id === chosen);
  const label = chosenModel?.name ?? chosen ?? displayName;

  const models: MenuAction[] = (available ?? []).map((model) => ({
    id: model.id,
    title: model.name,
    state: model.id === chosen ? "on" : "off",
  }));
  if (chosen !== undefined && !chosenModel) {
    models.unshift({ id: chosen, title: chosen, state: "on" });
  }
  if (!available) {
    models.push({
      title: isReady ? (error?.message ?? "Loading models…") : status.message,
      attributes: { disabled: true },
    });
    if (error) {
      models.push({ id: RETRY, title: "Try again", image: "arrow.clockwise" });
    }
  }

  return (
    <MenuView
      style={{ flexShrink: 1, height: HEIGHT }}
      actions={[
        { id: ":models", title: displayName, displayInline: true, subactions: models },
        { id: SETTINGS, title: "Provider settings", image: "gearshape" },
      ]}
      onPressAction={({ nativeEvent: { event } }) => {
        if (event === SETTINGS) {
          onOpenSettings();
        } else if (event === RETRY) {
          reload.run(name);
        } else if (event !== chosen) {
          onChoose({ provider: name, model: event });
        }
      }}
    >
      <Chip
        label={label}
        accessibilityLabel={`Model: ${label}`}
        provider={name}
        isCompact={isCompact}
      />
    </MenuView>
  );
}

type ChipProps = {
  label: string;
  accessibilityLabel?: string;
  provider?: string;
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
