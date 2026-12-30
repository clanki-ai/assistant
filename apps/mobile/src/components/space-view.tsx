import * as Effect from "effect/Effect";
import { Stack, useRouter } from "expo-router";
import { useEffect } from "react";
import { ActivityIndicator, Alert, RefreshControl, ScrollView } from "react-native";

import { reload } from "@clanki/client/cache";
import { appsQuery } from "@clanki/client/data/apps";
import { entitiesQuery } from "@clanki/client/data/entities";
import { leaveSpace, sessionQuery } from "@clanki/client/data/session";
import { useMutation } from "@clanki/client/react";
import { toReadableName } from "@clanki/contracts/names";
import { AppIcon } from "#/components/app-icon.tsx";
import { BodyText } from "#/components/body-text.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { ActionRow, RowGroup, Section } from "#/components/section.tsx";
import { chooseConnection } from "#/lib/choose-connection.ts";
import { useConnection } from "#/lib/connection.ts";
import { renameSpace } from "#/lib/connections.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

const reloadSpace = Effect.all([reload(appsQuery()), reload(entitiesQuery())], {
  concurrency: "unbounded",
});

/** All that a guest has. */
export function SpaceView({ name }: { name: string }) {
  const router = useRouter();
  const { id } = useConnection();
  const newestName = useScreenQuery(sessionQuery()).data?.guest?.space;
  const { data: apps, error: appsError } = useScreenQuery(appsQuery());
  const { data: tables, error: tablesError } = useScreenQuery(entitiesQuery());
  const refresh = useMutation(reloadSpace);
  const leave = useMutation(leaveSpace);
  const error = appsError ?? tablesError;

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- the phone keeps it outside of React
  useEffect(() => {
    if (newestName !== undefined && newestName !== name) {
      renameSpace(id, newestName);
    }
  }, [id, name, newestName]);

  const askToLeave = () =>
    Alert.alert(`Leave “${name}”?`, "To open it again, you need a new link.", [
      { text: "Cancel", style: "cancel" },
      { text: "Leave", style: "destructive", onPress: () => leave.run() },
    ]);

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: 20, gap: 24 }}
      refreshControl={<RefreshControl refreshing={refresh.isPending} onRefresh={refresh.run} />}
    >
      <Stack.Screen options={{ title: name }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button onPress={chooseConnection}>Switch</Stack.Toolbar.Button>
      </Stack.Toolbar>
      <LoadError
        title={`Could not load “${name}”`}
        error={error}
        isRetrying={refresh.isPending}
        onRetry={refresh.run}
      />
      {!error && !(apps && tables) ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
      {!error && apps?.length === 0 && tables?.length === 0 ? (
        <BodyText isMuted>Nothing is shared here yet.</BodyText>
      ) : null}
      {apps !== undefined && apps.length > 0 ? (
        <Section title="Apps">
          <RowGroup>
            {apps.map(({ slug, name: title, icon }) => (
              <ActionRow
                key={slug}
                isLink
                image={<AppIcon icon={icon} />}
                title={title}
                onPress={() => router.push({ pathname: "/apps/[slug]", params: { slug } })}
              />
            ))}
          </RowGroup>
        </Section>
      ) : null}
      {tables !== undefined && tables.length > 0 ? (
        <Section title="Data">
          <RowGroup>
            {tables.map((table) => (
              <ActionRow
                key={table.name}
                isLink
                icon="tablecells"
                title={toReadableName(table.name)}
                onPress={() =>
                  router.push({ pathname: "/entities/[entity]", params: { entity: table.name } })
                }
              />
            ))}
          </RowGroup>
        </Section>
      ) : null}
      <Section title="This phone">
        <RowGroup>
          <ActionRow
            isLink
            icon="info.circle"
            title="About"
            onPress={() => router.push("/settings/about")}
          />
          <ActionRow
            icon="rectangle.portrait.and.arrow.right"
            title={leave.isPending ? "Leaving…" : `Leave “${name}”`}
            isDisabled={leave.isPending}
            onPress={askToLeave}
          />
        </RowGroup>
      </Section>
    </ScrollView>
  );
}
