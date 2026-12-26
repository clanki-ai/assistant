import type { ReactElement } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, View } from "react-native";

import { BodyText } from "#/components/body-text.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { useColors } from "#/lib/theme.ts";

type ItemListProps<Item> = {
  /** Undefined until they loaded once. */
  items: readonly Item[] | undefined;
  getKey: (item: Item) => string;
  renderItem: (item: Item) => ReactElement;
  /** Says that there are none. */
  emptyText: string;
  /** Names what did not load. */
  errorTitle: string;
  error: Error | null;
  /** Only when the user asked for it. */
  isRefreshing: boolean;
  onRefresh: () => void;
  onEndReached?: (() => void) | undefined;
  footer?: ReactElement | undefined;
};

/** A screen with a list that comes from the server. */
export function ItemList<Item>({
  items,
  getKey,
  renderItem,
  emptyText,
  errorTitle,
  error,
  isRefreshing,
  onRefresh,
  onEndReached,
  footer,
}: ItemListProps<Item>) {
  return (
    <FlatList
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ paddingBottom: 20 }}
      data={items ?? []}
      keyExtractor={getKey}
      renderItem={({ item }) => renderItem(item)}
      ItemSeparatorComponent={Separator}
      refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />}
      onEndReached={onEndReached}
      ListFooterComponent={footer}
      ListHeaderComponent={
        error || !items ? (
          <View style={{ padding: 20 }}>
            {!items && !error ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
            <LoadError
              title={errorTitle}
              error={error}
              isRetrying={isRefreshing}
              onRetry={onRefresh}
            />
          </View>
        ) : undefined
      }
      ListEmptyComponent={
        items && !error ? (
          <View style={{ padding: 20 }}>
            <BodyText isMuted>{emptyText}</BodyText>
          </View>
        ) : undefined
      }
    />
  );
}

function Separator() {
  return <View style={{ height: 1, marginLeft: 20, backgroundColor: useColors().border }} />;
}

/** An item that opens a screen. */
export function ListRow({
  title,
  details,
  onPress,
}: {
  title: string;
  details?: readonly string[] | undefined;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 56,
        paddingVertical: 14,
        paddingHorizontal: 20,
        justifyContent: "center",
        gap: 2,
        backgroundColor: pressed ? colors.card : colors.background,
      })}
    >
      <Text numberOfLines={1} style={{ color: colors.text, fontSize: 17 }}>
        {title}
      </Text>
      {details?.map((detail) => (
        <Text key={detail} numberOfLines={1} style={{ color: colors.mutedText, fontSize: 15 }}>
          {detail}
        </Text>
      ))}
    </Pressable>
  );
}
