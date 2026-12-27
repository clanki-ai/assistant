import { BottomSheet } from "@expo/ui/community/bottom-sheet";
import { ignoreSafeArea } from "@expo/ui/swift-ui/modifiers";
import { SymbolView } from "expo-symbols";
import { type ReactNode, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Keyboard,
  Pressable,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  findModelId,
  getOfferedProviders,
  modelsQuery,
  reloadModels,
} from "@clanki/client/data/ai-provider";
import { useMutation } from "@clanki/client/react";
import { BodyText } from "#/components/body-text.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { PROVIDER_ICONS } from "#/lib/provider-icons.ts";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";
import type { ProviderInfo } from "@clanki/contracts/api/schemas";
import type { ModelChoice } from "@clanki/contracts/providers/model";

const HEIGHT = 44;
const ROW_HEIGHT = 48;
/** Lets the list run on to the edge of the sheet. The keyboard still makes room for itself. */
const SHEET_MODIFIERS = [ignoreSafeArea({ regions: "container", edges: "bottom" })];
/** Where the sheet opens, and how far the user can pull it up. */
const SHEET_HEIGHTS = ["66%", "100%"];

type ModelPickerProps = {
  label?: string;
  providers: readonly ProviderInfo[];
  value: ModelChoice | null;
  isProviderFixed?: boolean;
  /** Shows the logo of the provider in place of the model. */
  isCompact?: boolean;
  onChoose: (choice: { provider: string; model: string }) => void;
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
  const colors = useColors();
  const [sheet, setSheet] = useState<"open" | "closing" | "closed">("closed");
  const opensSettings = useRef(false);
  const chosen = providers.find(({ name }) => name === value?.provider);
  const { data: available } = useScreenQuery(
    chosen?.status.state === "ready" ? modelsQuery(chosen.name) : null,
  );

  const offered = getOfferedProviders(providers, value, { isProviderFixed });
  const id = value ? findModelId(value, available) : undefined;
  const name =
    available?.find((model) => model.id === id)?.name ??
    id ??
    chosen?.displayName ??
    "Choose a model";
  const close = () => setSheet("closing");
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${name}`}
        onPress={() => {
          if (offered.length === 0) {
            onOpenSettings?.();
            return;
          }
          Keyboard.dismiss();
          setSheet("open");
        }}
        style={({ pressed }) => ({
          flexShrink: 1,
          height: HEIGHT,
          flexDirection: "row",
          alignItems: "center",
          gap: 5,
          paddingHorizontal: 6,
          opacity: pressed ? 0.5 : 1,
        })}
      >
        {chosen ? <ProviderLogo provider={chosen} size={18} /> : null}
        {isCompact && chosen && PROVIDER_ICONS[chosen.name] ? null : (
          <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.text, fontSize: 15 }}>
            {name}
          </Text>
        )}
        <SymbolView name="chevron.down" size={10} weight="semibold" tintColor={colors.mutedText} />
      </Pressable>
      {sheet === "closed" ? null : (
        <BottomSheet
          index={sheet === "open" ? 0 : -1}
          snapPoints={SHEET_HEIGHTS}
          modifiers={SHEET_MODIFIERS}
          enablePanDownToClose
          backgroundStyle={{ backgroundColor: colors.background }}
          // iOS shows no screen while the sheet is still closing.
          onDismiss={() => {
            setSheet("closed");
            if (opensSettings.current) {
              opensSettings.current = false;
              onOpenSettings?.();
            }
          }}
        >
          <ModelSheet
            title={label}
            providers={offered}
            value={value}
            onChoose={(choice) => {
              close();
              onChoose(choice);
            }}
            onClose={close}
            onOpenSettings={
              onOpenSettings &&
              (() => {
                opensSettings.current = true;
                close();
              })
            }
          />
        </BottomSheet>
      )}
    </>
  );
}

type ModelSheetProps = {
  title: string;
  providers: readonly ProviderInfo[];
  value: ModelChoice | null;
  onChoose: ModelPickerProps["onChoose"];
  onClose: () => void;
  onOpenSettings: (() => void) | undefined;
};

function ModelSheet({
  title,
  providers,
  value,
  onChoose,
  onClose,
  onOpenSettings,
}: ModelSheetProps) {
  const colors = useColors();
  const [openName, setOpenName] = useState(value?.provider);
  const open = providers.find(({ name }) => name === openName) ?? providers[0];
  return (
    <View style={{ flex: 1 }}>
      <View
        style={{
          minHeight: 52,
          flexDirection: "row",
          alignItems: "center",
          paddingLeft: 20,
          paddingRight: 8,
          borderBottomWidth: 1,
          borderColor: colors.border,
        }}
      >
        <Text
          accessibilityRole="header"
          style={{ flex: 1, color: colors.text, fontSize: 17, fontWeight: "600" }}
        >
          {title}
        </Text>
        {onOpenSettings ? (
          <HeaderButton label="Model settings" symbol="gearshape" onPress={onOpenSettings} />
        ) : null}
        <HeaderButton label="Close" symbol="xmark" onPress={onClose} />
      </View>
      <View style={{ flex: 1, flexDirection: "row" }}>
        {providers.length > 1 ? (
          <View
            accessibilityRole="tablist"
            style={{ gap: 6, padding: 8, borderRightWidth: 1, borderColor: colors.border }}
          >
            {providers.map((provider) => (
              <Pressable
                key={provider.name}
                accessibilityRole="tab"
                accessibilityLabel={provider.displayName}
                accessibilityState={{ selected: provider === open }}
                onPress={() => setOpenName(provider.name)}
                style={({ pressed }) => ({
                  width: 48,
                  height: 48,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 14,
                  borderCurve: "continuous",
                  backgroundColor: provider === open || pressed ? colors.card : undefined,
                })}
              >
                <ProviderLogo provider={provider} size={24} />
              </Pressable>
            ))}
          </View>
        ) : null}
        {open ? (
          <ProviderModels
            key={open.name}
            provider={open}
            value={value?.provider === open.name ? value : null}
            onChoose={(model) => onChoose({ provider: open.name, model })}
          />
        ) : null}
      </View>
    </View>
  );
}

type ProviderModelsProps = {
  provider: ProviderInfo;
  value: ModelChoice | null;
  onChoose: (model: string) => void;
};

function ProviderModels({
  provider: { name, displayName, status },
  value,
  onChoose,
}: ProviderModelsProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState("");
  const isReady = status.state === "ready";
  const { data: available, error } = useScreenQuery(isReady ? modelsQuery(name) : null);
  const reload = useMutation(reloadModels);
  const hasScrolled = useRef(false);
  const list = useRef<FlatList<{ id: string; name: string }>>(null);

  if (!available) {
    return (
      <Message>
        {isReady ? null : <BodyText isMuted>{status.message}</BodyText>}
        {isReady && !error ? <ActivityIndicator accessibilityLabel="Loading the models" /> : null}
        <LoadError
          title={`Could not load the models of ${displayName}`}
          error={error}
          isRetrying={reload.isPending}
          onRetry={() => reload.run(name)}
        />
      </Message>
    );
  }

  const chosen = value ? findModelId(value, available) : undefined;
  const isListed = available.some(({ id }) => id === chosen);
  const models = [
    ...(chosen !== undefined && !isListed ? [{ id: chosen, name: chosen }] : []),
    ...available,
  ];
  const chosenIndex = models.findIndex(({ id }) => id === chosen);
  const wanted = search.trim().toLowerCase();
  return (
    <View style={{ flex: 1 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          margin: 8,
          paddingHorizontal: 12,
          borderRadius: 14,
          borderCurve: "continuous",
          backgroundColor: colors.card,
        }}
      >
        <SymbolView name="magnifyingglass" size={16} tintColor={colors.mutedText} />
        <TextInput
          accessibilityLabel={`Search the models of ${displayName}`}
          placeholder="Search models…"
          placeholderTextColor={colors.mutedText}
          value={search}
          onChangeText={setSearch}
          autoCapitalize="none"
          autoCorrect={false}
          clearButtonMode="while-editing"
          returnKeyType="done"
          style={{ flex: 1, minHeight: HEIGHT, fontSize: 17, color: colors.text }}
        />
      </View>
      <FlatList
        ref={list}
        data={models.filter((model) => model.name.toLowerCase().includes(wanted))}
        keyExtractor={({ id }) => id}
        getItemLayout={(_, index) => ({ length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index })}
        // Unlike `initialScrollIndex`, this also reaches the end of the list.
        onLayout={({ nativeEvent }) => {
          // The height also changes when the user pulls the sheet up.
          if (!hasScrolled.current && chosenIndex > 0) {
            list.current?.scrollToOffset({
              offset: chosenIndex * ROW_HEIGHT - (nativeEvent.layout.height - ROW_HEIGHT) / 2,
              animated: false,
            });
          }
          hasScrolled.current = true;
        }}
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: insets.bottom }}
        ListEmptyComponent={
          <Message>
            <BodyText isMuted>No models found.</BodyText>
          </Message>
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={item.name}
            accessibilityState={{ selected: item.id === chosen }}
            onPress={() => onChoose(item.id)}
            style={({ pressed }) => ({
              height: ROW_HEIGHT,
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              paddingHorizontal: 20,
              backgroundColor: pressed ? colors.card : undefined,
            })}
          >
            <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 17 }}>
              {item.name}
            </Text>
            {item.id === chosen ? (
              <SymbolView name="checkmark" size={16} weight="semibold" tintColor={colors.link} />
            ) : null}
          </Pressable>
        )}
      />
    </View>
  );
}

function Message({ children }: { children: ReactNode }) {
  return <View style={{ flex: 1, gap: 12, padding: 20 }}>{children}</View>;
}

type HeaderButtonProps = { label: string; symbol: "gearshape" | "xmark"; onPress: () => void };

function HeaderButton({ label, symbol, onPress }: HeaderButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        width: HEIGHT,
        height: HEIGHT,
        alignItems: "center",
        justifyContent: "center",
        opacity: pressed ? 0.5 : 1,
      })}
    >
      <SymbolView name={symbol} size={19} weight="medium" tintColor={useColors().text} />
    </Pressable>
  );
}

function ProviderLogo({
  provider: { name, displayName },
  size,
}: {
  provider: ProviderInfo;
  size: number;
}) {
  const colors = useColors();
  const icon = PROVIDER_ICONS[name];
  return icon ? (
    <Image
      source={icon.source}
      style={{ width: size, height: size, tintColor: icon.hasOwnColor ? undefined : colors.text }}
    />
  ) : (
    <Text style={{ color: colors.text, fontSize: size * 0.8, fontWeight: "600" }}>
      {displayName.slice(0, 1)}
    </Text>
  );
}
