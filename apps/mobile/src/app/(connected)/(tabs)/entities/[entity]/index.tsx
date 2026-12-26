import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, View } from "react-native";

import {
  entitiesQuery,
  loadOlderRows,
  reloadEntities,
  reloadRowList,
  rowListQuery,
} from "@clanki/client/data/entities";
import { useMutation } from "@clanki/client/react";
import { BodyText } from "#/components/body-text.tsx";
import { ItemList, ListRow } from "#/components/item-list.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { formatValue, getListColumns, getRowTitle } from "#/lib/row-display.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

/** The rows of one entity, with the newest first. */
export default function RowsScreen() {
  const { entity: name } = useLocalSearchParams<{ entity: string }>();
  const router = useRouter();
  const entities = useScreenQuery(entitiesQuery());
  const entity = entities.data?.find((candidate) => candidate.name === name);
  const columns = entity && getListColumns(entity.columns);
  const list = columns && {
    entity: name,
    columns: ["id", columns.title, ...columns.details]
      .filter((column) => column !== undefined)
      .join(","),
  };
  const rows = useScreenQuery(list ? rowListQuery(list.entity, list.columns) : null);
  const reloadAll = useMutation(reloadRowList);
  // The rows load by themselves as soon as their columns are known.
  const reloadColumns = useMutation(reloadEntities);
  const older = useMutation(loadOlderRows);

  const refresh = () => {
    older.reset();
    if (list) {
      reloadAll.run(list);
    } else {
      reloadColumns.run();
    }
  };

  const title = <Stack.Screen options={{ title: name }} />;
  if (entities.data && !columns) {
    return (
      <Page>
        {title}
        <BodyText isMuted>This entity no longer exists.</BodyText>
      </Page>
    );
  }

  const loadMore = () => {
    const last = rows.data?.rows.at(-1);
    // Also while the rows are loaded again, because the list tells only once that its end is reached.
    if (list && last && rows.data?.hasMore && !older.isPending) {
      older.run({ ...list, before: last.id });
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
            details={columns?.details.map((column) => `${column}: ${formatValue(row[column])}`)}
            onPress={() =>
              router.push({
                pathname: "/entities/[entity]/[rowId]",
                params: { entity: name, rowId: String(row.id) },
              })
            }
          />
        )}
        emptyText="No rows yet"
        errorTitle={`Could not load the rows of ${name}`}
        error={entities.error ?? rows.error}
        isRefreshing={reloadAll.isPending || reloadColumns.isPending}
        onRefresh={refresh}
        // After an error, only the button tries again.
        onEndReached={older.error ? undefined : loadMore}
        footer={
          older.isPending || older.error ? (
            <View style={{ padding: 20 }}>
              {older.isPending ? (
                <ActivityIndicator accessibilityLabel="Loading more rows" />
              ) : (
                <LoadError
                  title="Could not load more rows"
                  error={older.error}
                  isRetrying={false}
                  onRetry={loadMore}
                />
              )}
            </View>
          ) : undefined
        }
      />
    </>
  );
}
