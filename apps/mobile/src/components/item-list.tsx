import type { ReactElement, ReactNode } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  Text,
  useWindowDimensions,
  View,
} from "react-native";

import { BodyText } from "#/components/body-text.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Chevron } from "#/components/section.tsx";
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
  /** Above the numbers on the right, to say what they are. */
  numberLabel?: string | undefined;
};

/** With large text, one line has no room for a title and a number. */
const useIsStacked = () => useWindowDimensions().fontScale > 1.3;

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
  numberLabel,
}: ItemListProps<Item>) {
  const colors = useColors();
  const isStacked = useIsStacked();
  return (
    <FlatList
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ paddingVertical: 12 }}
      data={items ?? []}
      keyExtractor={getKey}
      renderItem={({ item, index }) => (
        <CardPart isFirst={index === 0} isLast={index === (items?.length ?? 0) - 1}>
          {renderItem(item)}
        </CardPart>
      )}
      refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />}
      onEndReached={onEndReached}
      ListFooterComponent={footer}
      ListHeaderComponent={
        error || !items ? (
          <View style={{ paddingVertical: 20, paddingHorizontal: 16 }}>
            {!items && !error ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
            <LoadError
              title={errorTitle}
              error={error}
              isRetrying={isRefreshing}
              onRetry={onRefresh}
            />
          </View>
        ) : numberLabel === undefined || isStacked ? undefined : (
          <Text
            // Every row says it to VoiceOver.
            accessibilityElementsHidden
            style={{
              paddingRight: 56,
              paddingBottom: 8,
              textAlign: "right",
              color: colors.mutedText,
              fontSize: 15,
              fontWeight: "500",
            }}
          >
            {numberLabel}
          </Text>
        )
      }
      ListEmptyComponent={
        items && !error ? (
          <View style={{ paddingVertical: 20, paddingHorizontal: 16 }}>
            <BodyText isMuted>{emptyText}</BodyText>
          </View>
        ) : undefined
      }
    />
  );
}

/** One row of a card like a `RowGroup`, for a list that is too long to draw as a whole. */
export function CardPart({
  isFirst,
  isLast,
  isContinued = false,
  children,
}: {
  isFirst: boolean;
  isLast: boolean;
  /** Belongs to the part above it, so there is no line between them. */
  isContinued?: boolean;
  children: ReactNode;
}) {
  const colors = useColors();
  const top = isFirst ? 20 : 0;
  const bottom = isLast ? 20 : 0;
  return (
    <View
      style={{
        marginHorizontal: 16,
        overflow: "hidden",
        borderCurve: "continuous",
        borderTopLeftRadius: top,
        borderTopRightRadius: top,
        borderBottomLeftRadius: bottom,
        borderBottomRightRadius: bottom,
        backgroundColor: colors.card,
      }}
    >
      {isFirst || isContinued ? null : (
        <View style={{ height: 1, backgroundColor: colors.border }} />
      )}
      {children}
    </View>
  );
}

type ListRowProps = {
  image?: ReactElement;
  title: string;
  /** On one line, or with large text on as many as they need. */
  details?: readonly string[] | undefined;
  /** The current state, on the right. */
  value?: string | undefined;
  /** To compare with that of the other rows. `ItemList` shows the label once, for all of them. */
  number?: { text: string; label: string } | undefined;
  onPress: () => void;
};

export function ListRow({ image, title, details, value, number, onPress }: ListRowProps) {
  const colors = useColors();
  const small = { color: colors.mutedText, fontSize: 15, lineHeight: 20 };
  const { fontScale } = useWindowDimensions();
  const isStacked = useIsStacked();
  const lines = isStacked ? undefined : 1;
  const amount = number ? (
    <Text style={{ color: colors.text, fontSize: 17, fontVariant: ["tabular-nums"] }}>
      {isStacked ? <Text style={small}>{number.label} </Text> : null}
      {number.text}
    </Text>
  ) : null;
  return (
    <Pressable
      accessibilityRole="button"
      // Or VoiceOver also reads the names of the icons.
      accessibilityLabel={[
        title,
        ...(details ?? []),
        number && `${number.label}: ${number.text}`,
        value,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 52,
        paddingVertical: 12,
        paddingHorizontal: 16,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        backgroundColor: pressed ? colors.border : colors.card,
      })}
    >
      {image}
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={lines} style={{ color: colors.text, fontSize: 17 }}>
          {title}
        </Text>
        {isStacked ? amount : null}
        {details === undefined || details.length === 0 ? null : isStacked ? (
          // Wraps between the details, never within a date.
          <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 6 }}>
            {details.map((detail, index) => (
              <Text key={detail} style={small}>
                {index === details.length - 1 ? detail : `${detail} ·`}
              </Text>
            ))}
          </View>
        ) : (
          <Text numberOfLines={1} style={small}>
            {details.join(" · ")}
          </Text>
        )}
      </View>
      {isStacked ? null : amount}
      {value === undefined ? null : <Text style={small}>{value}</Text>}
      <View
        // Next to the title, also when the row takes many lines.
        style={
          isStacked
            ? { alignSelf: "flex-start", height: 20 * fontScale, justifyContent: "center" }
            : null
        }
      >
        <Chevron />
      </View>
    </Pressable>
  );
}
