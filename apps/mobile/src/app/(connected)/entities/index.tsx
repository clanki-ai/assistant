import { useRouter } from "expo-router";

import { entitiesQuery } from "@clanki/client/data/entities";
import { toReadableName } from "@clanki/contracts/chats/tool-approval/text";
import { ItemList, ListRow } from "#/components/item-list.tsx";
import { TableTile } from "#/components/tile.tsx";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function EntitiesScreen() {
  const router = useRouter();
  const { data: entities, error, reload, isReloading } = useScreenQuery(entitiesQuery());

  return (
    <ItemList
      items={entities}
      getKey={({ name }) => name}
      renderItem={({ name, description }) => (
        <ListRow
          image={<TableTile name={toReadableName(name)} />}
          title={toReadableName(name)}
          details={description ? [description] : undefined}
          onPress={() => router.push({ pathname: "/entities/[entity]", params: { entity: name } })}
        />
      )}
      emptyText="No data yet"
      errorTitle="Could not load your data"
      error={error}
      isRefreshing={isReloading}
      onRefresh={reload}
    />
  );
}
