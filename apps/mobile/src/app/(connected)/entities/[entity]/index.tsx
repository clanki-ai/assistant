import { Stack, useLocalSearchParams, useRouter } from "expo-router";

import {
  countDecimals,
  entitiesQuery,
  getRowTitle,
  getShownColumns,
  linksQuery,
  loadOlderRows,
  reloadRowList,
  reloadTables,
  rowListQuery,
} from "@clanki/client/data/entities";
import { useMutation } from "@clanki/client/react";
import { toReadableName } from "@clanki/contracts/names";
import { BodyText } from "#/components/body-text.tsx";
import { ItemList, ListRow } from "#/components/item-list.tsx";
import { MoreFooter } from "#/components/more-footer.tsx";
import { Page } from "#/components/page.tsx";
import { useSpace } from "#/lib/connection.ts";
import { describeRow, formatNumber, getListColumns } from "#/lib/row-display.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";
import { useTimeZone } from "#/lib/use-time-zone.ts";

export default function RowsScreen() {
  const { entity: name } = useLocalSearchParams<{ entity: string }>();
  const router = useRouter();
  const isGuest = useSpace() !== null;
  const entities = useScreenQuery(entitiesQuery());
  const entity = entities.data?.find((candidate) => candidate.name === name);
  const links = useScreenQuery(linksQuery());
  const columns = entity && links.data && getListColumns(getShownColumns(entity, links.data));
  const list = columns && {
    entity: name,
    columns: [
      "id",
      columns.title,
      columns.number?.name,
      ...columns.details.map((column) => column.name),
    ]
      .filter((column) => column !== undefined)
      .join(","),
  };
  const rows = useScreenQuery(list ? rowListQuery(list.entity, list.columns) : null);
  const timeZone = useTimeZone();
  const reloadAll = useMutation(reloadRowList);
  const reloadColumns = useMutation(reloadTables);
  const older = useMutation(loadOlderRows);

  const refresh = () => {
    older.reset();
    if (list) {
      reloadAll.run(list);
    } else {
      reloadColumns.run();
    }
  };

  const { number } = columns ?? {};
  const decimals = number ? countDecimals(rows.data?.rows ?? [], number) : null;

  const title = <Stack.Screen options={{ title: toReadableName(name) }} />;
  if (entities.data && !entity) {
    return (
      <Page>
        {title}
        <BodyText isMuted>
          {isGuest ? "This is not shared with you any more." : "This table no longer exists."}
        </BodyText>
      </Page>
    );
  }

  const loadMore = () => {
    // Also while the rows load again, because the list tells only once that its end is reached.
    if (list && rows.data?.hasMore && !older.isPending) {
      older.run(list);
    }
  };
  return (
    <>
      {title}
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon="info.circle"
          accessibilityLabel="About this table"
          onPress={() =>
            router.push({ pathname: "/entities/[entity]/about", params: { entity: name } })
          }
        />
      </Stack.Toolbar>
      <ItemList
        items={rows.data?.rows}
        getKey={({ id }) => String(id)}
        renderItem={(row) => {
          const text = number ? formatNumber(row, number, decimals, timeZone) : null;
          return (
            <ListRow
              title={getRowTitle(row, columns?.title)}
              details={describeRow(row, columns?.details ?? [], timeZone)}
              number={number && text !== null ? { text, label: number.label } : undefined}
              onPress={() =>
                router.push({
                  pathname: "/entities/[entity]/[rowId]",
                  params: { entity: name, rowId: String(row.id), decimals: String(decimals ?? "") },
                })
              }
            />
          );
        }}
        numberLabel={(rows.data?.rows ?? []).length > 0 ? number?.label : undefined}
        emptyText="No items yet"
        errorTitle={`Could not load the items of ${toReadableName(name)}`}
        error={entities.error ?? links.error ?? rows.error}
        isRefreshing={reloadAll.isPending || reloadColumns.isPending}
        onRefresh={refresh}
        onEndReached={older.error ? undefined : loadMore}
        footer={
          <MoreFooter
            what="rows"
            isPending={older.isPending}
            error={older.error}
            onRetry={loadMore}
          />
        }
      />
    </>
  );
}
