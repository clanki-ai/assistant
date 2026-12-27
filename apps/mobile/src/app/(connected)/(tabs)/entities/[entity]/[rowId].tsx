import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, View } from "react-native";

import { formatValue, linksQuery, reloadRow, rowQuery } from "@clanki/client/data/entities";
import { useMutation } from "@clanki/client/react";
import { BodyText } from "#/components/body-text.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { toPieces } from "#/lib/row-display.ts";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

/** All values of one row, as plain text: also a mail that is a web page. */
export default function RowScreen() {
  const { entity: name, rowId } = useLocalSearchParams<{ entity: string; rowId: string }>();
  const row = useScreenQuery(rowQuery(name, rowId));
  const links = useScreenQuery(linksQuery());
  const reload = useMutation(reloadRow);
  const refresh = () => reload.run({ entity: name, rowId });

  const targets = new Map(
    links.data
      ?.filter(({ source }) => source === name)
      .map(({ columnName, target }) => [columnName, target]),
  );
  const pieces = Object.entries(row.data ?? {}).flatMap(([column, value]) =>
    toPieces(formatValue(value)).map((text, index) => ({
      key: `${column} ${index}`,
      column: index === 0 ? column : null,
      text,
      target: value === null ? null : targets.get(column),
    })),
  );
  const error = row.error ?? links.error;

  return (
    <>
      <Stack.Screen options={{ title: `${name} #${rowId}` }} />
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 20 }}
        data={pieces}
        keyExtractor={({ key }) => key}
        renderItem={({ item: { column, text, target } }) => (
          <Piece column={column} text={text} target={target} />
        )}
        refreshControl={<RefreshControl refreshing={reload.isPending} onRefresh={refresh} />}
        ListHeaderComponent={
          <View style={{ paddingTop: 20 }}>
            {row.data === undefined && !row.error ? (
              <ActivityIndicator accessibilityLabel="Loading" />
            ) : null}
            <LoadError
              title={row.error ? "Could not load this row" : "Could not load the links of this row"}
              error={error}
              isRetrying={reload.isPending}
              onRetry={refresh}
            />
            {row.data === null ? <BodyText isMuted>This row no longer exists.</BodyText> : null}
          </View>
        }
      />
    </>
  );
}

type PieceProps = {
  /** Null for what goes on from the piece above. */
  column: string | null;
  text: string;
  /** The entity of the row that this value is the ID of. */
  target: string | null | undefined;
};

function Piece({ column, text, target }: PieceProps) {
  const colors = useColors();
  const router = useRouter();
  return (
    <View style={{ gap: 2, paddingTop: column === null ? 0 : 16 }}>
      {column === null ? null : (
        <Text style={{ color: colors.mutedText, fontSize: 15 }}>{column}</Text>
      )}
      {target ? (
        <Pressable
          accessibilityRole="link"
          hitSlop={10}
          onPress={() =>
            router.push({
              pathname: "/entities/[entity]/[rowId]",
              params: { entity: target, rowId: text },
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
            {target} #{text}
          </Text>
        </Pressable>
      ) : (
        <BodyText>{text}</BodyText>
      )}
    </View>
  );
}
