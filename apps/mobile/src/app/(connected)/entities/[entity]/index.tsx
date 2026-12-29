import { Stack, useLocalSearchParams, useRouter } from "expo-router";

import {
  entitiesQuery,
  formatValue,
  getRowTitle,
  getShownColumns,
  linksQuery,
  loadOlderRows,
  reloadRowList,
  reloadTables,
  rowListQuery,
} from "@clanki/client/data/entities";
import { useMutation } from "@clanki/client/react";
import { toReadableName } from "@clanki/contracts/chats/tool-approval/text";
import { BodyText } from "#/components/body-text.tsx";
import { ItemList, ListRow } from "#/components/item-list.tsx";
import { MoreFooter } from "#/components/more-footer.tsx";
import { Page } from "#/components/page.tsx";
import { useSpace } from "#/lib/connection.ts";
import { getListColumns } from "#/lib/row-display.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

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
    columns: ["id", columns.title, ...columns.details.map((column) => column.name)]
      .filter((column) => column !== undefined)
      .join(","),
  };
  const rows = useScreenQuery(list ? rowListQuery(list.entity, list.columns) : null);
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
      <ItemList
        items={rows.data?.rows}
        getKey={({ id }) => String(id)}
        renderItem={(row) => (
          <ListRow
            title={getRowTitle(row, columns?.title)}
            details={columns?.details.map(
              (column) => `${column.label}: ${formatValue(row, column)}`,
            )}
            onPress={() =>
              router.push({
                pathname: "/entities/[entity]/[rowId]",
                params: { entity: name, rowId: String(row.id) },
              })
            }
          />
        )}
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
