import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  Text,
  useWindowDimensions,
  View,
} from "react-native";

import {
  entitiesQuery,
  findTitleColumn,
  formatValue,
  getPageTitle,
  getShownColumns,
  linksQuery,
  reloadRow,
  rowQuery,
} from "@clanki/client/data/entities";
import { useMutation } from "@clanki/client/react";
import { toReadableName } from "@clanki/contracts/names";
import { BodyText } from "#/components/body-text.tsx";
import { CardPart } from "#/components/item-list.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { PageTitle } from "#/components/page-title.tsx";
import { formatNumber, getListColumns, toPieces } from "#/lib/row-display.ts";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";
import { useTimeZone } from "#/lib/use-time-zone.ts";

/** That fits above the card as a whole. */
const MAX_TITLE_LENGTH = 100;
const TITLE_LINES = 4;
/** Of a label and its value together, on one line. */
const MAX_LINE_LENGTH = 32;

export default function RowScreen() {
  const {
    entity: name,
    rowId,
    decimals = "",
  } = useLocalSearchParams<{
    entity: string;
    rowId: string;
    /** That the list showed, so that the number looks the same here. */
    decimals?: string;
  }>();
  const entities = useScreenQuery(entitiesQuery());
  const links = useScreenQuery(linksQuery());
  const loaded = useScreenQuery(rowQuery(name, rowId));
  const timeZone = useTimeZone();
  const reload = useMutation(reloadRow);
  const refresh = () => reload.run({ entity: name, rowId });

  const entity = entities.data?.find((candidate) => candidate.name === name);
  const columns = entity && links.data && getShownColumns(entity, links.data);
  const isMissing = loaded.data === null || (entities.data !== undefined && !entity);
  const error = entities.error ?? links.error ?? loaded.error;

  const row = loaded.data;
  const title = entity && row ? getPageTitle(entity, row) : "";
  const titleColumn = entity && findTitleColumn(entity.columns);
  const isInTitle = ({ name: column }: { name: string }) =>
    column === titleColumn && row?.[column] === title && title.length <= MAX_TITLE_LENGTH;
  const compared = columns && getListColumns(columns).number;
  const pieces =
    row && columns
      ? columns.flatMap((column) => {
          if (isInTitle(column)) {
            return [];
          }
          const value = row[column.name];
          const { target } = column;
          const number =
            column.name === compared?.name
              ? formatNumber(row, column, decimals === "" ? null : Number(decimals), timeZone)
              : null;
          return toPieces(number ?? formatValue(row, column, timeZone)).map((text, index) => ({
            key: `${column.name} ${index}`,
            label: index === 0 ? column.label : null,
            text,
            link: target !== null && typeof value === "number" ? { target, rowId: value } : null,
          }));
        })
      : [];

  return (
    <>
      <Stack.Screen options={{ title: toReadableName(name) }} />
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingVertical: 12 }}
        data={pieces}
        keyExtractor={({ key }) => key}
        renderItem={({ item: { label, text, link }, index }) => (
          <CardPart
            isFirst={index === 0}
            isLast={index === pieces.length - 1}
            isContinued={label === null}
          >
            <Piece
              label={label}
              text={text}
              link={link}
              goesOn={pieces[index + 1]?.label === null}
            />
          </CardPart>
        )}
        refreshControl={<RefreshControl refreshing={reload.isPending} onRefresh={refresh} />}
        ListHeaderComponent={
          <View style={{ paddingHorizontal: 16, gap: 12 }}>
            {!isMissing && !error && !(columns && row) ? (
              <ActivityIndicator accessibilityLabel="Loading" />
            ) : null}
            <LoadError
              title="Could not load this item"
              error={error}
              isRetrying={reload.isPending}
              onRetry={refresh}
            />
            {title === "" ? null : (
              <View style={{ paddingBottom: 16 }}>
                <PageTitle
                  numberOfLines={title.length > MAX_TITLE_LENGTH ? TITLE_LINES : undefined}
                >
                  {title}
                </PageTitle>
              </View>
            )}
            {isMissing ? <BodyText isMuted>This item no longer exists.</BodyText> : null}
          </View>
        }
      />
    </>
  );
}

type PieceProps = {
  /** Null for the rest of a long text. */
  label: string | null;
  text: string;
  link: { target: string; rowId: number } | null;
  /** Whether the next piece has more of the same text. */
  goesOn: boolean;
};

function Piece({ label, text, link, goesOn }: PieceProps) {
  const colors = useColors();
  const router = useRouter();
  const { fontScale } = useWindowDimensions();
  const isShort =
    label !== null &&
    !text.includes("\n") &&
    (label.length + text.length) * fontScale <= MAX_LINE_LENGTH;
  return (
    <View
      style={{
        flexDirection: isShort ? "row" : "column",
        justifyContent: "space-between",
        gap: isShort ? 16 : 2,
        paddingTop: label === null ? 0 : 12,
        paddingBottom: goesOn ? 0 : 12,
        paddingHorizontal: 16,
      }}
    >
      {label === null ? null : (
        <Text style={{ color: colors.mutedText, fontSize: isShort ? 17 : 15, lineHeight: 24 }}>
          {label}
        </Text>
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
          <Text style={{ color: colors.link, fontSize: 17, lineHeight: 24 }}>{text}</Text>
        </Pressable>
      ) : (
        <BodyText>{text}</BodyText>
      )}
    </View>
  );
}
