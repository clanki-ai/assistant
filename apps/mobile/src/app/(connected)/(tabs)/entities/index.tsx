import { useRouter } from "expo-router";

import { entitiesQuery, reloadEntities } from "@clanki/client/data/entities";
import { useMutation } from "@clanki/client/react";
import { ItemList, ListRow } from "#/components/item-list.tsx";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function EntitiesScreen() {
  const router = useRouter();
  const { data: entities, error } = useScreenQuery(entitiesQuery());
  const refresh = useMutation(reloadEntities);

  return (
    <ItemList
      items={entities}
      getKey={({ name }) => name}
      renderItem={({ name }) => (
        <ListRow
          title={name}
          onPress={() => router.push({ pathname: "/entities/[entity]", params: { entity: name } })}
        />
      )}
      emptyText="No entities yet"
      errorTitle="Could not load the entities"
      error={error}
      isRefreshing={refresh.isPending}
      onRefresh={refresh.run}
    />
  );
}
