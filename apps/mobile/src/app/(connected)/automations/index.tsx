import { useRouter } from "expo-router";

import { automationsQuery } from "@clanki/client/data/automations";
import { summarizeTrigger } from "@clanki/contracts/chats/tool-approval/automation";
import { getSpokenText } from "@clanki/contracts/chats/tool-approval/text";
import { ItemList, ListRow } from "#/components/item-list.tsx";
import { SymbolTile } from "#/components/tile.tsx";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function AutomationsScreen() {
  const router = useRouter();
  const { data: automations, error, reload, isReloading } = useScreenQuery(automationsQuery());
  const newestFirst =
    automations &&
    // oxlint-disable-next-line unicorn/no-array-sort -- Hermes has no toSorted
    [...automations].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

  return (
    <ItemList
      items={newestFirst}
      getKey={({ id }) => String(id)}
      renderItem={({ id, name, enabled, definition }) => (
        <ListRow
          image={
            <SymbolTile
              symbol={definition.trigger.type === "schedule" ? "clock.fill" : "bolt.fill"}
            />
          }
          title={name}
          details={[getSpokenText(summarizeTrigger(definition.trigger))]}
          value={enabled ? undefined : "Off"}
          onPress={() => router.push({ pathname: "/automations/[id]", params: { id: String(id) } })}
        />
      )}
      emptyText="No automations yet. Ask for one in the chat."
      errorTitle="Could not load the automations"
      error={error}
      isRefreshing={isReloading}
      onRefresh={reload}
    />
  );
}
