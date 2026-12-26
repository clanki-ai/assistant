import { useRouter } from "expo-router";

import { ItemList, ListRow } from "#/components/item-list.tsx";
import { useEntities } from "#/lib/use-entities.ts";
import { useRefresh } from "#/lib/use-refresh.ts";

export default function EntitiesScreen() {
  const router = useRouter();
  const entities = useEntities();
  const { isRefreshing, refresh } = useRefresh(entities.refetch);

  return (
    <ItemList
      items={entities.data}
      getKey={({ name }) => name}
      renderItem={({ name }) => (
        <ListRow
          title={name}
          onPress={() => router.push({ pathname: "/entities/[entity]", params: { entity: name } })}
        />
      )}
      emptyText="No entities yet"
      errorTitle="Could not load the entities"
      error={entities.error}
      isRefreshing={isRefreshing}
      onRefresh={refresh}
    />
  );
}
