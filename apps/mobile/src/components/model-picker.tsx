import { type MenuAction, MenuView } from "@expo/ui/community/menu";
import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable, Text, View } from "react-native";

import { getChosenModel, modelsQuery, reloadModels } from "@clanki/client/data/ai-provider";
import { useMutation } from "@clanki/client/react";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";
import type { ProviderInfo } from "@clanki/contracts/api/schemas";

const HEIGHT = 44;
const SETTINGS = ":settings";
const RETRY = ":retry";

type ModelPickerProps = {
  provider: ProviderInfo | undefined;
  onChoose: (choice: { provider: string; model: string }) => void;
};

export function ModelPicker({ provider, onChoose }: ModelPickerProps) {
  const router = useRouter();
  const openSettings = () => router.push("/settings");
  return provider ? (
    <ModelMenu provider={provider} onChoose={onChoose} onOpenSettings={openSettings} />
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
  onChoose: ModelPickerProps["onChoose"];
  onOpenSettings: () => void;
};

function ModelMenu({ provider, onChoose, onOpenSettings }: ModelMenuProps) {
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
      <Chip label={label} accessibilityLabel={`Model: ${label}`} />
    </MenuView>
  );
}

function Chip({ label, accessibilityLabel }: { label: string; accessibilityLabel?: string }) {
  const colors = useColors();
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
      <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.text, fontSize: 15 }}>
        {label}
      </Text>
      <SymbolView name="chevron.down" size={10} weight="semibold" tintColor={colors.mutedText} />
    </View>
  );
}
