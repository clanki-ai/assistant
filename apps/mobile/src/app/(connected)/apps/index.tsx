import { useRouter } from "expo-router";

import { appsQuery, reloadApps } from "@clanki/client/data/apps";
import { useMutation } from "@clanki/client/react";
import { AppIcon } from "#/components/app-icon.tsx";
import { ItemList, ListRow } from "#/components/item-list.tsx";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function AppsScreen() {
  const router = useRouter();
  const { data: apps, error } = useScreenQuery(appsQuery());
  const refresh = useMutation(reloadApps);

  return (
    <ItemList
      items={apps}
      getKey={({ slug }) => slug}
      renderItem={({ slug, name, icon }) => (
        <ListRow
          icon={<AppIcon icon={icon} />}
          title={name}
          onPress={() => router.push({ pathname: "/apps/[slug]", params: { slug } })}
        />
      )}
      emptyText="No apps yet. An app is a page that shows your data. Ask for one in the chat."
      errorTitle="Could not load the apps"
      error={error}
      isRefreshing={refresh.isPending}
      onRefresh={refresh.run}
    />
  );
}
