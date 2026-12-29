import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, View } from "react-native";

import {
  entitiesQuery,
  formatValue,
  getPageTitle,
  getShownColumns,
  linksQuery,
  reloadRow,
  rowQuery,
} from "@clanki/client/data/entities";
import { useMutation } from "@clanki/client/react";
import { BodyText } from "#/components/body-text.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { toPieces } from "#/lib/row-display.ts";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function RowScreen() {
  const { entity: name, rowId } = useLocalSearchParams<{ entity: string; rowId: string }>();
  const entities = useScreenQuery(entitiesQuery());
  const links = useScreenQuery(linksQuery());
  const loaded = useScreenQuery(rowQuery(name, rowId));
  const reload = useMutation(reloadRow);
  const refresh = () => reload.run({ entity: name, rowId });

  const entity = entities.data?.find((candidate) => candidate.name === name);
  const columns = entity && links.data && getShownColumns(entity, links.data);
  const isMissing = loaded.data === null || (entities.data !== undefined && !entity);
  const error = entities.error ?? links.error ?? loaded.error;

  const row = loaded.data;
  const pieces =
    row && columns
      ? columns.flatMap((column) => {
          const value = row[column.name];
          const { target } = column;
          return toPieces(formatValue(row, column)).map((text, index) => ({
            key: `${column.name} ${index}`,
            label: index === 0 ? column.label : null,
            text,
            link: target !== null && typeof value === "number" ? { target, rowId: value } : null,
          }));
        })
      : [];

  return (
    <>
      <Stack.Screen options={{ title: entity && row ? getPageTitle(entity, row) : "" }} />
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 20 }}
        data={pieces}
        keyExtractor={({ key }) => key}
        renderItem={({ item: { label, text, link } }) => (
          <Piece label={label} text={text} link={link} />
        )}
        refreshControl={<RefreshControl refreshing={reload.isPending} onRefresh={refresh} />}
        ListHeaderComponent={
          <View style={{ paddingTop: 20 }}>
            {!isMissing && !error && !(columns && row) ? (
              <ActivityIndicator accessibilityLabel="Loading" />
            ) : null}
            <LoadError
              title="Could not load this item"
              error={error}
              isRetrying={reload.isPending}
              onRetry={refresh}
            />
            {isMissing ? <BodyText isMuted>This item no longer exists.</BodyText> : null}
          </View>
        }
      />
    </>
  );
}

type PieceProps = {
  label: string | null;
  text: string;
  link: { target: string; rowId: number } | null;
};

function Piece({ label, text, link }: PieceProps) {
  const colors = useColors();
  const router = useRouter();
  return (
    <View style={{ gap: 2, paddingTop: label === null ? 0 : 16 }}>
      {label === null ? null : (
        <Text style={{ color: colors.mutedText, fontSize: 15 }}>{label}</Text>
      )}
      {link ? (
        <Pressable
          accessibilityRole="link"
          hitSlop={10}
          onPress={() =>
            router.push({
              pathname: "/entities/[entity]/[rowId]",
              params: { entity: link.target, rowId: String(link.rowId) },
            })
          }
        >
          <Text
            style={{
              color: colors.text,
              fontSize: 17,
              lineHeight: 24,
              textDecorationLine: "underline",
            }}
          >
            {text}
          </Text>
        </Pressable>
      ) : (
        <BodyText>{text}</BodyText>
      )}
    </View>
  );
}
