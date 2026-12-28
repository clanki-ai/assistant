import type { ReactElement } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, View } from "react-native";

import { getSpokenText } from "@clanki/contracts/chats/tool-approval/text";
import type { Inline } from "@clanki/contracts/chats/tool-approval/types";
import { InlinePieces } from "#/components/approval-blocks.tsx";
import { BodyText } from "#/components/body-text.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { useColors } from "#/lib/theme.ts";

type ItemListProps<Item> = {
  items: readonly Item[] | undefined;
  getKey: (item: Item) => string;
  renderItem: (item: Item) => ReactElement;
  emptyText: string;
  errorTitle: string;
  error: Error | null;
  isRefreshing: boolean;
  onRefresh: () => void;
  onEndReached?: (() => void) | undefined;
  footer?: ReactElement | undefined;
};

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

export function ListRow({
  icon,
  title,
  details,
  onPress,
}: {
  icon?: ReactElement | undefined;
  title: string;
  details?: ReadonlyArray<string | Inline> | undefined;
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
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        backgroundColor: pressed ? colors.card : colors.background,
      })}
    >
      {icon}
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={{ color: colors.text, fontSize: 17 }}>
          {title}
        </Text>
        {details?.map((detail, index) => (
          <Text
            // oxlint-disable-next-line react/no-array-index-key -- the details never move
            key={index}
            // A chip that does not fit on the line would disappear.
            numberOfLines={typeof detail === "string" ? 1 : undefined}
            accessibilityLabel={typeof detail === "string" ? detail : getSpokenText(detail)}
            style={{ color: colors.mutedText, fontSize: 15, lineHeight: 20 }}
          >
            {typeof detail === "string" ? detail : <InlinePieces text={detail} />}
          </Text>
        ))}
      </View>
    </Pressable>
  );
}
