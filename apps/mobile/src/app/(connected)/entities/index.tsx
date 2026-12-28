import { useRouter } from "expo-router";

import { entitiesQuery, reloadEntities } from "@clanki/client/data/entities";
import { useMutation } from "@clanki/client/react";
import { toReadableName } from "@clanki/contracts/chats/tool-approval/text";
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
          title={toReadableName(name)}
          onPress={() => router.push({ pathname: "/entities/[entity]", params: { entity: name } })}
        />
      )}
      emptyText="No data yet"
      errorTitle="Could not load your data"
      error={error}
      isRefreshing={refresh.isPending}
      onRefresh={refresh.run}
    />
  );
}
