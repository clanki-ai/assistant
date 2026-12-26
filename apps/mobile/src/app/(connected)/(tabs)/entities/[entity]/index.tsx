import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, View } from "react-native";

import { BodyText } from "#/components/body-text.tsx";
import { ItemList, ListRow } from "#/components/item-list.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { formatValue, getRowTitle } from "#/lib/row-display.ts";
import { useRows } from "#/lib/use-entities.ts";
import { useRefresh } from "#/lib/use-refresh.ts";

/** The rows of one entity, with the newest first. */
export default function RowsScreen() {
  const { entity: name } = useLocalSearchParams<{ entity: string }>();
  const router = useRouter();
  const { entities, columns, rows } = useRows(name);
  const { isRefreshing, refresh } = useRefresh(() =>
    // Without the columns, the rows load by themselves as soon as those are known.
    Promise.all([entities.refetch(), columns ? rows.refetch() : null]),
  );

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
    if (rows.hasNextPage && !rows.isFetching) {
      void rows.fetchNextPage();
    }
  };
  return (
    <>
      {title}
      <ItemList
        items={rows.data?.pages.flat()}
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
        error={entities.error ?? (rows.isFetchNextPageError ? null : rows.error)}
        isRefreshing={isRefreshing}
        onRefresh={refresh}
        // After an error, only the button tries again.
        onEndReached={rows.isFetchNextPageError ? undefined : loadMore}
        footer={
          rows.isFetchingNextPage || rows.isFetchNextPageError ? (
            <View style={{ padding: 20 }}>
              {rows.isFetchingNextPage ? (
                <ActivityIndicator accessibilityLabel="Loading more rows" />
              ) : (
                <LoadError
                  title="Could not load more rows"
                  error={rows.error}
                  isRetrying={rows.isFetching}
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
